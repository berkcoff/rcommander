import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { getBootstrapStatus, ZONE_MCP_VERSION } from './health.js';

export function createZoneMcpServer(): McpServer {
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
    async () => {
      const status = getBootstrapStatus();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(status, null, 2)
          }
        ]
      };
    }
  );

  return server;
}
