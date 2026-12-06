import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { getBootstrapStatus, ZONE_MCP_VERSION } from './health.js';
import { runBoundedOperation, OperationFailure, OperationTracker } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';
import { CONFIGURED_FILESYSTEM_ROOTS, FilesystemToolError, listDirectory, searchNames } from './filesystem-read-only.js';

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
      description: 'List one directory within a configured local filesystem root. Read-only; no file contents are returned. No roots are configured by default.',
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
          return listDirectory(requestedPath, CONFIGURED_FILESYSTEM_ROOTS, offset, limit);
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
      description: 'Search directory and file names within a configured local filesystem root. Literal case-insensitive substring only; no content search, glob or regex. No roots are configured by default.',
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
          return searchNames(root, CONFIGURED_FILESYSTEM_ROOTS, query);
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

  return server;
}