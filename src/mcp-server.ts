import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { getBootstrapStatus, ZONE_MCP_VERSION } from './health.js';
import { runBoundedOperation, OperationFailure, OperationTracker } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';
import { FilesystemToolError, listDirectory, searchNames } from './filesystem-read-only.js';
import { executePowerShell } from './powershell.js';

function errorCode(error: unknown): string {
  if (error instanceof OperationFailure) return error.code;
  if (error instanceof HostShuttingDownError) return 'HOST_SHUTTING_DOWN';
  if (error instanceof FilesystemToolError) return error.code;
  return 'OPERATION_FAILED';
}

export function createZoneMcpServer(lifecycle?: HostLifecycle): McpServer {
  const tracker = new OperationTracker();
  const server = new McpServer({ name: 'zone-mcp', version: ZONE_MCP_VERSION });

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
  return server;
}
