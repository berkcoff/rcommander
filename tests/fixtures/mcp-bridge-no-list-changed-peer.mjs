import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

const createServer = () => {
  const server = new McpServer(
    { name: 'rcommander-b1-no-list-changed-fixture', version: '1.0.0' },
    { capabilities: { tools: { listChanged: false } } }
  );
  server.registerTool('echo', {
    description: 'Tool on a modern peer without list-change support',
    inputSchema: z.object({ value: z.string() })
  }, async ({ value }) => ({ content: [{ type: 'text', text: value }] }));
  server.registerTool('add_second', {
    description: 'Adds a tool without sending tools/list_changed',
    inputSchema: z.object({})
  }, async () => {
    server.registerTool('second', {
      description: 'Dynamically added tool detected by fallback polling',
      inputSchema: z.object({})
    }, async () => ({ content: [{ type: 'text', text: 'second' }] }));
    return { content: [{ type: 'text', text: 'added' }] };
  });
  return server;
};

serveStdio(createServer);
