import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

const createServer = () => {
  const server = new McpServer(
    { name: 'rcommander-b1-modern-fixture', version: '1.0.0' },
    { capabilities: { tools: { listChanged: true } } }
  );

  server.registerTool('first', {
    description: 'Initial fixture tool',
    inputSchema: z.object({})
  }, async () => ({ content: [{ type: 'text', text: 'first' }] }));

  server.registerTool('add_second', {
    description: 'Adds a tool and triggers a tools/list_changed notification',
    inputSchema: z.object({})
  }, async () => {
    server.registerTool('second', {
      description: 'Dynamically added fixture tool',
      inputSchema: z.object({})
    }, async () => ({ content: [{ type: 'text', text: 'second' }] }));
    return { content: [{ type: 'text', text: 'added' }] };
  });

  server.registerTool('stop_server', {
    description: 'Terminates the disposable peer to simulate a lost subscription',
    inputSchema: z.object({})
  }, async () => {
    setTimeout(() => process.exit(0), 250);
    return { content: [{ type: 'text', text: 'stopping' }] };
  });

  return server;
};

serveStdio(createServer);
