import { Client } from '@modelcontextprotocol/client';
import { spawn } from 'node:child_process';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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

  if (!status.capabilities?.filesystem || !status.capabilities?.commands) {
    throw new Error('Expected filesystem and command capabilities were not reported.');
  }

  console.log('MCP handshake: OK');
  console.log('Tools discovered:', names.join(', '));
  for (const [name, args] of [['fs_list', { path: process.cwd() }], ['fs_search', { root: process.cwd(), query: 'package' }]] as const) {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new Error(name + ' failed for the current working directory.');
  }
  const powershell = await client.callTool({ name: 'powershell_execute', arguments: { script: '$PSVersionTable.PSVersion.ToString()' } });
  if (powershell.isError) throw new Error('PowerShell execution smoke failed.');
  console.log('system_info call: OK');
  console.log('fs_list / fs_search current-account access: OK');
  console.log('PowerShell execution: OK');
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'zone-mcp-smoke-'));
  try {
    const original = path.join(fixture, 'original.txt');
    const moved = path.join(fixture, 'moved.txt');
    const calls = [
      ['fs_write', { path: original, content: 'Zone MCP filesystem smoke' }],
      ['fs_read', { path: original }],
      ['fs_stat', { path: original }],
      ['fs_hash', { path: original }],
      ['fs_move', { source: original, destination: moved }],
      ['fs_delete', { path: moved }]
    ] as const;
    for (const [name, args] of calls) {
      const response = await client.callTool({ name, arguments: args });
      if (response.isError) throw new Error(name + ' smoke failed.');
    }
    console.log('fs_read / fs_write / fs_stat / fs_hash / fs_move / fs_delete: OK');
  } finally { await rm(fixture, { recursive: true, force: true }); }
} finally {
  await client.close();
}

const shutdownStarted = Date.now();
const shutdownScript = 'await import(' + JSON.stringify(pathToFileURL(serverPath).href) + '); process.emit("SIGTERM");';
const shutdownChild = spawn(process.execPath, ['--input-type=module', '-e', shutdownScript], {
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true
});
let shutdownStdout = '';
let shutdownStderr = '';
shutdownChild.stdout.setEncoding('utf8').on('data', (chunk: string) => { shutdownStdout += chunk; });
shutdownChild.stderr.setEncoding('utf8').on('data', (chunk: string) => { shutdownStderr += chunk; });
const shutdownExit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
  shutdownChild.once('error', reject);
  shutdownChild.once('exit', (code, signal) => resolve({ code, signal }));
});
let shutdownTimer: NodeJS.Timeout | undefined;
try {
  const result = await Promise.race([
    shutdownExit,
    new Promise<never>((_, reject) => {
      shutdownTimer = setTimeout(() => reject(new Error('SIGTERM stdio Host did not exit within the smoke bound.')), 2_000);
    })
  ]);
  if (result.code !== 0 || shutdownStdout.length !== 0) {
    throw new Error('SIGTERM stdio Host did not shut down cleanly or wrote protocol noise to stdout.');
  }
  console.log('SIGTERM stdio shutdown: OK (' + (Date.now() - shutdownStarted) + ' ms); stdout remained clean.');
} catch (error) {
  shutdownChild.kill();
  throw error;
} finally {
  if (shutdownTimer) clearTimeout(shutdownTimer);
}
if (shutdownStderr.length > 0) {
  throw new Error('SIGTERM stdio shutdown emitted unexpected stderr diagnostics.');
}
