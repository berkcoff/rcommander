import { McpServer } from '@modelcontextprotocol/server';
import { performance } from 'node:perf_hooks';
import * as z from 'zod/v4';
import { getBootstrapStatus, ZONE_MCP_VERSION } from './health.js';
import { runBoundedOperation, OperationFailure, OperationTracker } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';
import { listDirectory, searchNames } from './filesystem-read-only.js';
import { FilesystemToolError, statPath, readFileText, writeFileText, movePath, deletePath, hashFile } from './filesystem.js';
import { executePowerShell } from './powershell.js';
import { ProcessToolError, listProcesses, getProcessDetails, launchProcess, waitForProcess, terminateProcess } from './processes.js';

function errorCode(error: unknown): string {
  if (error instanceof OperationFailure) return error.code;
  if (error instanceof HostShuttingDownError) return 'HOST_SHUTTING_DOWN';
  if (error instanceof FilesystemToolError) return error.code;
  return 'OPERATION_FAILED';
}

function localClockTime(date = new Date()): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return [two(date.getHours()), two(date.getMinutes()), two(date.getSeconds())].join(':');
}
function writeToolLog(message: string): void {
  process.stderr.write('[' + localClockTime() + '] ' + message + String.fromCharCode(10));
}
function instrumentToolRegistration(server: McpServer): void {
  const target = server as unknown as { registerTool: (...args: any[]) => unknown };
  const original = target.registerTool.bind(server);
  target.registerTool = (name: string, config: unknown, callback: (...args: any[]) => Promise<any>) => original(name, config, async (...args: any[]) => {
    const started = performance.now();
    writeToolLog('AI -> ' + name + ' START');
    try {
      const result = await callback(...args);
      const status = result && typeof result === 'object' && result.isError === true ? 'ERROR' : 'OK';
      writeToolLog('AI <- ' + name + ' ' + status + ' (' + Math.round(performance.now() - started) + ' ms)');
      return result;
    } catch (error) {
      const code = error instanceof Error ? error.name : 'UnknownError';
      writeToolLog('AI <- ' + name + ' ERROR (' + code + '; ' + Math.round(performance.now() - started) + ' ms)');
      throw error;
    }
  });
}
export function createZoneMcpServer(lifecycle?: HostLifecycle): McpServer {
  const tracker = new OperationTracker();
  const server = new McpServer({ name: 'zone-mcp', version: ZONE_MCP_VERSION });
  instrumentToolRegistration(server);

  server.registerTool(
    'system_info',
    { description: 'Return non-sensitive Zone MCP bootstrap status. No operating-system access is performed.', inputSchema: z.object({}) },
    async (_args, request) => {
      let release: (() => void) | undefined;
      try {
        release = lifecycle?.beginOperation();
        const status = await runBoundedOperation(async (operation) => {
          operation.throwIfAborted();
          return getBootstrapStatus();
        }, {
          requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text', text: JSON.stringify(status, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: errorCode(error) }] };
      }
    }
  );

  server.registerTool(
    'fs_list',
    {
      description: 'List one local directory accessible to the Zone MCP Windows process account. Read-only metadata; no file contents are returned.',
      inputSchema: z.object({
        path: z.string().min(1).max(32767),
        offset: z.number().int().min(0).max(10_000).default(0),
        limit: z.number().int().min(1).max(200).default(100)
      }).strict()
    },
    async ({ path: requestedPath, offset, limit }, request) => {
      let release: (() => void) | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => {
          operation.throwIfAborted();
          return listDirectory(requestedPath, offset, limit);
        }, {
          requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: errorCode(error) }] };
      }
    }
  );

  server.registerTool(
    'fs_search',
    {
      description: 'Search directory and file names within a local directory accessible to the Zone MCP Windows process account. Literal case-insensitive substring only; no content search, glob or regex.',
      inputSchema: z.object({
        root: z.string().min(1).max(32767),
        query: z.string().min(1).max(128)
      }).strict()
    },
    async ({ root, query }, request) => {
      let release: (() => void) | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => {
          operation.throwIfAborted();
          return searchNames(root, query);
        }, {
          timeoutMs: 10_000,
          requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: errorCode(error) }] };
      }
    }
  );

  server.registerTool(
    'powershell_execute',
    {
      description: 'Execute a PowerShell script as the Windows account running Zone MCP. Full capabilities are bounded by that account and Windows security. Returns exit code and bounded stdout/stderr.',
      inputSchema: z.object({ script: z.string().min(1).max(32_000) }).strict()
    },
    async ({ script }, request) => {
      let release: (() => void) | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => {
          operation.throwIfAborted();
          return executePowerShell(script, operation);
        }, {
          timeoutMs: 90_000,
          requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        const code = error instanceof Error && ['INVALID_SCRIPT', 'WINDOWS_ONLY', 'OUTCOME_UNKNOWN'].includes(error.message) ? error.message : errorCode(error);
        return { isError: true, content: [{ type: 'text', text: code }] };
      }
    }
  );

  const registerFs = (name: string, description: string, schema: z.ZodType, handler: (args: any, operation: import('./operations/context.js').OperationContext) => Promise<unknown>, timeoutMs = 30_000) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args: any, request) => {
      let release: (() => void) | undefined;
      let activeOperation: import('./operations/context.js').OperationContext | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => { activeOperation = operation; operation.throwIfAborted(); return handler(args, operation); }, {
          timeoutMs, requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }), tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) { const code = activeOperation?.sideEffectState === 'STARTED' ? 'OUTCOME_UNKNOWN' : errorCode(error); return { isError: true, content: [{ type: 'text' as const, text: code }] }; }
    });
  };
  registerFs('fs_read', 'Read a bounded UTF-8 text file (maximum 256 KiB); binary/invalid UTF-8 is rejected.', z.object({ path: z.string().min(1).max(32767), maxBytes: z.number().int().min(1).max(262144).default(262144) }).strict(), (a) => readFileText(a.path, a.maxBytes));
  registerFs('fs_write', 'Create or overwrite a UTF-8 text file (maximum 256 KiB). Existing files are not overwritten unless overwrite=true.', z.object({ path: z.string().min(1).max(32767), content: z.string().max(262144), overwrite: z.boolean().default(false) }).strict(), (a, op) => writeFileText(a.path, a.content, a.overwrite, op));
  registerFs('fs_stat', 'Return basic metadata for one local file or directory; does not expose contents or ACL descriptors.', z.object({ path: z.string().min(1).max(32767) }).strict(), (a) => statPath(a.path));
  registerFs('fs_move', 'Move or rename one local file/directory. Destination must not already exist.', z.object({ source: z.string().min(1).max(32767), destination: z.string().min(1).max(32767) }).strict(), (a, op) => movePath(a.source, a.destination, op));
  registerFs('fs_delete', 'Delete one exact local file/directory. Non-empty directories require recursive=true.', z.object({ path: z.string().min(1).max(32767), recursive: z.boolean().default(false) }).strict(), (a, op) => deletePath(a.path, a.recursive, op));
  registerFs('fs_hash', 'Calculate a streaming SHA-256 digest for one file (maximum 64 MiB); never returns file contents.', z.object({ path: z.string().min(1).max(32767), maxBytes: z.number().int().min(1).max(67108864).default(67108864) }).strict(), (a) => hashFile(a.path, a.maxBytes));

  const registerProcess = (name: string, description: string, schema: z.ZodType, handler: (args: any, operation: import('./operations/context.js').OperationContext) => Promise<unknown>, timeoutMs = 30_000) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args: any, request) => {
      let release: (() => void) | undefined;
      let activeOperation: import('./operations/context.js').OperationContext | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => { activeOperation = operation; operation.throwIfAborted(); return handler(args, operation); }, {
          timeoutMs, requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }), tracker,
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) {
        const code = activeOperation?.sideEffectState === 'STARTED' ? 'OUTCOME_UNKNOWN' : error instanceof ProcessToolError ? error.code : errorCode(error);
        return { isError: true, content: [{ type: 'text' as const, text: code }] };
      }
    });
  };
  registerProcess('process_list', 'List up to 200 Windows processes. Returns PID, parent PID, name, executable path and creation-time identity; command lines are intentionally omitted.', z.object({ nameContains: z.string().max(128).default(''), limit: z.number().int().min(1).max(200).default(100) }).strict(), (a, op) => listProcesses(a.nameContains, a.limit, op), 20_000);
  registerProcess('process_details', 'Inspect one exact Windows process by PID. Returns executable metadata, creation-time identity, working-set memory and CPU time; does not return command-line arguments.', z.object({ pid: z.number().int().min(1).max(0x7fffffff) }).strict(), (a, op) => getProcessDetails(a.pid, op), 20_000);
  registerProcess('process_start', 'Launch one exact absolute .exe path with an argument array (no shell). Runs under the Host Windows account; returns PID and creation-time identity when still running.', z.object({ executablePath: z.string().min(1).max(32767), args: z.array(z.string().max(4096)).max(64).default([]), cwd: z.string().min(1).max(32767).optional() }).strict(), (a, op) => launchProcess(a.executablePath, a.args, a.cwd, op));
  registerProcess('process_wait', 'Wait for an exact PID + creation-time identity to exit, for at most 25 seconds. No persistent task is created.', z.object({ pid: z.number().int().min(1).max(0x7fffffff), creationTime: z.string().min(1).max(64), timeoutMs: z.number().int().min(0).max(25_000).default(10_000) }).strict(), (a, op) => waitForProcess(a.pid, a.creationTime, a.timeoutMs, op), 30_000);
  registerProcess('process_terminate', 'Request termination of one exact PID + creation-time identity. Graceful taskkill is default; force=true requests forced termination. Zone MCP Host and its direct parent Tunnel Client are protected.', z.object({ pid: z.number().int().min(1).max(0x7fffffff), creationTime: z.string().min(1).max(64), force: z.boolean().default(false) }).strict(), (a, op) => terminateProcess(a.pid, a.creationTime, a.force, op));
  return server;
}
