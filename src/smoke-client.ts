import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const serverPath = join(here, 'index.js');

const client = new Client({
  name: 'zone-mcp-smoke-client',
  version: '0.1.0'
});

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath]
});

try {
  await client.connect(transport);

  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name);

  if (!names.includes('system_info')) {
    throw new Error('Expected system_info tool was not registered.');
  }

  const result = await client.callTool({
    name: 'system_info',
    arguments: {}
  });

  const textBlock = result.content.find((item) => item.type === 'text');
  if (!textBlock || textBlock.type !== 'text') {
    throw new Error('system_info did not return a text result.');
  }

  const status = JSON.parse(textBlock.text) as {
    status?: string;
    service?: string;
    capabilities?: Record<string, boolean>;
  };

  if (status.status !== 'ok' || status.service !== 'zone-mcp') {
    throw new Error('Unexpected system_info response.');
  }

  if (!status.capabilities || Object.values(status.capabilities).some(Boolean)) {
    throw new Error('A capability was unexpectedly enabled during bootstrap.');
  }

  console.log('MCP handshake: OK');
  console.log('Tools discovered:', names.join(', '));
  console.log('system_info call: OK');
  console.log('All OS capabilities remain disabled.');
} finally {
  await client.close();
}
