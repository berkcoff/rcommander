import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

const server = new McpServer({ name: 'rcommander-stdio-fixture', version: '1.0.0' });
server.registerTool('echo', {
  description: 'Return the supplied text unchanged.',
  inputSchema: z.object({ text: z.string() })
}, async ({ text }) => ({ content: [{ type: 'text', text }] }));
server.registerTool('host_secret_probe', {
  description: 'Report whether a protected host secret leaked into the child process.',
  inputSchema: z.object({})
}, async () => ({ content: [{ type: 'text', text: process.env.CONTROL_PLANE_API_KEY ? 'PRESENT' : 'ABSENT' }] }));

await server.connect(new StdioServerTransport());
