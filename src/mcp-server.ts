import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { getBootstrapStatus, ZONE_MCP_VERSION } from './health.js';
import { runBoundedOperation, OperationFailure, OperationTracker } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';

export function createZoneMcpServer(lifecycle?: HostLifecycle): McpServer {
  const tracker = new OperationTracker();
  const server = new McpServer({
    name: 'zone-mcp',
    version: ZONE_MCP_VERSION
  });

  server.registerTool(
    'system_info',
    {
      description: 'Return non-sensitive Zone MCP bootstrap status. No operating-system access is performed.',
      inputSchema: z.object({})
    },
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
        const code = error instanceof OperationFailure ? error.code
          : error instanceof HostShuttingDownError ? 'HOST_SHUTTING_DOWN' : 'OPERATION_FAILED';
        return { isError: true, content: [{ type: 'text', text: code }] };
      }
    }
  );

  return server;
}
