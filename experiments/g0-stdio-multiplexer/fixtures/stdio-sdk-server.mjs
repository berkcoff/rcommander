import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

const server = new McpServer({ name: 'rcommander-g2-sdk-child', version: '1.0.0', capabilities: { tools: { listChanged: true } } });
let dynamicAdded = false;

server.registerTool('echo', {
  description: 'Return the supplied text unchanged.',
  inputSchema: z.object({ text: z.string() })
}, async ({ text }) => ({ content: [{ type: 'text', text }] }));

server.registerTool('add_dynamic_tool', {
  description: 'Register a second tool and announce the tools list change.',
  inputSchema: z.object({})
}, async () => {
  if (!dynamicAdded) {
    server.registerTool('dynamic_beta', {
      description: 'A dynamically registered fixture tool.',
      inputSchema: z.object({})
    }, async () => ({ content: [{ type: 'text', text: 'DYNAMIC_BETA_OK' }] }));
    dynamicAdded = true;
    await server.sendToolListChanged();
  }
  return { content: [{ type: 'text', text: 'DYNAMIC_TOOL_ADDED' }] };
});

await server.connect(new StdioServerTransport());
