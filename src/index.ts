import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { getBootstrapStatus } from './health.js';

function createServer(): McpServer {
  const server = new McpServer({
    name: 'zone-mcp',
    version: '0.1.0'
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

await serveStdio(createServer);
