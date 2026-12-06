import { Client } from '@modelcontextprotocol/client';
import { spawn } from 'node:child_process';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

const serverPath = join(dirname(fileURLToPath(import.meta.url)), 'index.js');
const client = new Client({ name: 'zone-mcp-smoke-client', version: '0.1.0' });
const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath] });
function textOf(result: any, name: string): string {
  if (result.isError) throw new Error(name + ' returned isError.');
  const block = result.content.find((item: any) => item.type === 'text');
  if (!block || block.type !== 'text') throw new Error(name + ' did not return text.');
  return block.text;
}
function jsonOf(result: any, name: string): any { return JSON.parse(textOf(result, name)); }

try {
  await client.connect(transport);
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name);
  const expected = ['system_info', 'fs_list', 'fs_search', 'powershell_execute', 'fs_read', 'fs_write', 'fs_stat', 'fs_move', 'fs_delete', 'fs_hash', 'process_list', 'process_details', 'process_start', 'process_wait', 'process_terminate'];
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error('Unexpected MCP tool registry: ' + names.join(', '));
  console.log('[PASS] MCP initialize/list_tools: ' + names.length + ' tools: ' + names.join(', '));

  const status = jsonOf(await client.callTool({ name: 'system_info', arguments: {} }), 'system_info');
  if (status.status !== 'ok' || status.service !== 'zone-mcp' || status.version !== '0.1.0') throw new Error('system_info returned an invalid status.');
  for (const capability of ['filesystem', 'commands', 'processes', 'git']) if (status.capabilities?.[capability] !== true) throw new Error('system_info capability ' + capability + ' is not true.');
  console.log('[PASS] system_info: status, service, version and declared capabilities');

  const root = process.cwd();
  const listing = jsonOf(await client.callTool({ name: 'fs_list', arguments: { path: root, offset: 0, limit: 200 } }), 'fs_list');
  if (!listing.entries?.some((entry: any) => entry.name.toLowerCase() === 'package.json' && entry.type === 'file')) throw new Error('fs_list did not return package.json.');
  const search = jsonOf(await client.callTool({ name: 'fs_search', arguments: { root, query: 'package.json' } }), 'fs_search');
  if (!search.matches?.some((entry: any) => entry.path.toLowerCase().includes('package.json'))) throw new Error('fs_search did not find package.json.');
  console.log('[PASS] fs_list: project entry metadata; fs_search: recursive filename match');

  const ps = jsonOf(await client.callTool({ name: 'powershell_execute', arguments: { script: "Write-Output 'zone-mcp-powershell-ok'; $PSVersionTable.PSVersion.ToString()" } }), 'powershell_execute');
  if (ps.exitCode !== 0 || !ps.stdout.includes('zone-mcp-powershell-ok') || ps.timedOut !== false || ps.truncated !== false) throw new Error('PowerShell success response invalid: ' + JSON.stringify(ps));
  const psFailure = jsonOf(await client.callTool({ name: 'powershell_execute', arguments: { script: 'exit 7' } }), 'powershell_execute(exit 7)');
  if (psFailure.exitCode !== 7) throw new Error('PowerShell non-zero exit code was not preserved.');
  console.log('[PASS] powershell_execute: stdout/version command and non-zero exit-code propagation');

  const processList = jsonOf(await client.callTool({ name: 'process_list', arguments: { nameContains: 'node.exe', limit: 100 } }), 'process_list');
  if (!Array.isArray(processList.processes) || !processList.processes.some((item: any) => item.pid === process.pid)) throw new Error('process_list did not include the smoke client Node process.');
  const processDetails = jsonOf(await client.callTool({ name: 'process_details', arguments: { pid: process.pid } }), 'process_details');
  if (processDetails.pid !== process.pid || !processDetails.creationTime || !processDetails.name.toLowerCase().includes('node')) throw new Error('process_details identity/metadata mismatch.');
  const launched = jsonOf(await client.callTool({ name: 'process_start', arguments: { executablePath: process.execPath, args: ['-e', 'setTimeout(() => {}, 30000)'], cwd: process.cwd() } }), 'process_start');
  if (!Number.isInteger(launched.pid) || !launched.creationTime) throw new Error('process_start did not return a live process identity: ' + JSON.stringify(launched));
  const terminated = jsonOf(await client.callTool({ name: 'process_terminate', arguments: { pid: launched.pid, creationTime: launched.creationTime, force: true } }), 'process_terminate');
  if (terminated.pid !== launched.pid || terminated.terminationRequested !== true || terminated.status !== 'exited') throw new Error('process_terminate did not confirm the exact target.');
  const waited = jsonOf(await client.callTool({ name: 'process_wait', arguments: { pid: launched.pid, creationTime: launched.creationTime, timeoutMs: 5000 } }), 'process_wait');
  if (waited.status !== 'exited') throw new Error('process_wait did not observe process exit: ' + JSON.stringify(waited));
  const protectedTarget = await client.callTool({ name: 'process_terminate', arguments: { pid: process.pid, creationTime: processDetails.creationTime, force: true } });
  if (!protectedTarget.isError) throw new Error('process_terminate did not protect its caller process.');
  console.log('[PASS] process_list/details: PID + creation-time identity and bounded metadata');
  console.log('[PASS] process_start/terminate/wait: exact child process lifecycle; caller protection');


  const fixture = await mkdtemp(path.join(os.tmpdir(), 'zone-mcp-acceptance-'));
  try {
    const original = path.join(fixture, 'original.txt');
    const moved = path.join(fixture, 'moved.txt');
    const nested = path.join(fixture, 'nested');
    const content = 'Zone MCP filesystem acceptance: UTF-8 ✓';
    const bytes = Buffer.byteLength(content, 'utf8');
    const expectedHash = createHash('sha256').update(content, 'utf8').digest('hex');

    const write = jsonOf(await client.callTool({ name: 'fs_write', arguments: { path: original, content } }), 'fs_write');
    if (write.bytesWritten !== bytes || write.overwritten !== false) throw new Error('fs_write byte count/create status mismatch.');
    const duplicate = await client.callTool({ name: 'fs_write', arguments: { path: original, content: 'must-not-overwrite' } });
    if (!duplicate.isError || (await readFile(original, 'utf8')) !== content) throw new Error('fs_write did not protect an existing file.');
    const read = jsonOf(await client.callTool({ name: 'fs_read', arguments: { path: original } }), 'fs_read');
    if (read.text !== content || read.bytes !== bytes || read.encoding !== 'utf-8') throw new Error('fs_read content/encoding/byte count mismatch.');
    const stat = jsonOf(await client.callTool({ name: 'fs_stat', arguments: { path: original } }), 'fs_stat');
    if (stat.type !== 'file' || stat.size !== bytes) throw new Error('fs_stat metadata mismatch.');
    const hash = jsonOf(await client.callTool({ name: 'fs_hash', arguments: { path: original } }), 'fs_hash');
    if (hash.algorithm !== 'sha256' || hash.hash !== expectedHash || hash.bytes !== bytes) throw new Error('fs_hash digest/byte count mismatch.');
    const movedResult = jsonOf(await client.callTool({ name: 'fs_move', arguments: { source: original, destination: moved } }), 'fs_move');
    if (movedResult.destination !== moved || (await readFile(moved, 'utf8')) !== content) throw new Error('fs_move did not preserve file content.');
    const collision = await client.callTool({ name: 'fs_move', arguments: { source: moved, destination: moved } });
    if (!collision.isError || (await readFile(moved, 'utf8')) !== content) throw new Error('fs_move did not reject destination collision.');
    const deleted = jsonOf(await client.callTool({ name: 'fs_delete', arguments: { path: moved } }), 'fs_delete');
    if (deleted.deleted !== true) throw new Error('fs_delete did not confirm deletion.');

    await mkdir(nested);
    await mkdir(path.join(nested, 'child'));
    await writeFile(path.join(nested, 'child', 'keep.txt'), 'x');
    const nonRecursive = await client.callTool({ name: 'fs_delete', arguments: { path: nested } });
    if (!nonRecursive.isError) throw new Error('fs_delete removed a non-empty directory without recursive=true.');
    const recursive = jsonOf(await client.callTool({ name: 'fs_delete', arguments: { path: nested, recursive: true } }), 'fs_delete(recursive)');
    if (recursive.deleted !== true || recursive.recursive !== true) throw new Error('fs_delete recursive confirmation mismatch.');

    const invalidPath = await client.callTool({ name: 'fs_read', arguments: { path: 'relative-path.txt' } });
    if (!invalidPath.isError) throw new Error('fs_read accepted a relative path.');
    console.log('[PASS] fs_write: UTF-8/create-only; fs_read: exact content; fs_stat: metadata; fs_hash: SHA-256');
    console.log('[PASS] fs_move: move/no-overwrite; fs_delete: exact delete/explicit recursive delete');
    console.log('[PASS] negative cases: duplicate create, destination collision, non-recursive directory delete, relative path');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
} finally {
  await client.close();
}

const shutdownStarted = Date.now();
const shutdownScript = 'await import(' + JSON.stringify(pathToFileURL(serverPath).href) + '); process.emit("SIGTERM");';
const shutdownChild = spawn(process.execPath, ['--input-type=module', '-e', shutdownScript], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let shutdownStdout = '';
let shutdownStderr = '';
shutdownChild.stdout.setEncoding('utf8').on('data', (chunk) => { shutdownStdout += chunk; });
shutdownChild.stderr.setEncoding('utf8').on('data', (chunk) => { shutdownStderr += chunk; });
const shutdownExit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
  shutdownChild.once('error', reject);
  shutdownChild.once('exit', (code, signal) => resolve({ code, signal }));
});
let shutdownTimer: NodeJS.Timeout | undefined;
try {
  const result = await Promise.race([shutdownExit, new Promise<never>((_, reject) => { shutdownTimer = setTimeout(() => reject(new Error('SIGTERM stdio Host did not exit within the smoke bound.')), 2000); })]);
  if (result.code !== 0 || shutdownStdout.length !== 0 || shutdownStderr.length !== 0) throw new Error('SIGTERM stdio Host did not shut down cleanly or emitted protocol noise.');
  console.log('[PASS] SIGTERM Host shutdown: ' + (Date.now() - shutdownStarted) + ' ms; stdio remained clean.');
} catch (error) {
  shutdownChild.kill();
  throw error;
} finally {
  if (shutdownTimer) clearTimeout(shutdownTimer);
}
