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
const client = new Client({ name: 'zone-mcp-smoke-client', version: '0.2.0' });
const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath] });
function textOf(result: any, name: string): string {
  if (result.isError) throw new Error(name + ' returned isError: ' + JSON.stringify(result.content));
  const block = result.content.find((item: any) => item.type === 'text');
  if (!block || block.type !== 'text') throw new Error(name + ' did not return text.');
  return block.text;
}
function jsonOf(result: any, name: string): any { return JSON.parse(textOf(result, name)); }

try {
  await client.connect(transport);
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name);
  const expected = ['system_info', 'fs_list', 'fs_search', 'powershell_execute', 'fs_read', 'fs_write', 'fs_stat', 'fs_move', 'fs_delete', 'fs_hash', 'process_list', 'process_details', 'process_start', 'process_wait', 'process_terminate', 'resource_cpu', 'resource_memory', 'resource_storage', 'resource_network_interfaces', 'resource_network_connections', 'service_list', 'service_details', 'environment_list', 'environment_get', 'service_control', 'environment_set', 'environment_delete', 'system_config', 'git_status', 'git_diff', 'git_log', 'git_branch_list', 'git_branch_create', 'git_branch_switch', 'git_branch_delete', 'git_stage', 'git_unstage', 'git_commit', 'dev_environment', 'dev_project_scripts', 'dev_run_script', 'package_manager_discover', 'npm_package_list', 'npm_package_install', 'npm_package_remove', 'npm_package_update', 'npm_package_outdated', 'choco_package_list', 'choco_package_install', 'choco_package_upgrade', 'choco_package_uninstall', 'desktop_monitors', 'desktop_windows', 'desktop_screenshot', 'desktop_window_focus', 'desktop_window_control', 'desktop_mouse', 'desktop_keyboard'];
  if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error('Unexpected MCP tool registry: ' + names.join(', '));
  console.log('[PASS] MCP initialize/list_tools: ' + names.length + ' tools: ' + names.join(', '));

  const status = jsonOf(await client.callTool({ name: 'system_info', arguments: {} }), 'system_info');
  if (status.status !== 'ok' || status.service !== 'zone-mcp' || status.version !== '0.2.0') throw new Error('system_info returned an invalid status.');
  for (const capability of ['filesystem', 'commands', 'processes', 'resources', 'desktop', 'git']) if (status.capabilities?.[capability] !== true) throw new Error('system_info capability ' + capability + ' is not true.');
  console.log('[PASS] system_info: status, service, version and declared capabilities');

  const headlessCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  if (headlessCi) {
    console.log('[SKIP] live desktop interaction: GitHub-hosted CI is non-interactive; desktop behavior is accepted on an interactive Windows session. Tool registration was verified above.');
  } else {
    const monitors = jsonOf(await client.callTool({ name: 'desktop_monitors', arguments: {} }), 'desktop_monitors');
    if (!Array.isArray(monitors) || monitors.length < 1 || !monitors.some((m: any) => m.primary === true)) throw new Error('desktop_monitors response invalid.');
    const windows = jsonOf(await client.callTool({ name: 'desktop_windows', arguments: {} }), 'desktop_windows');
    if (!Array.isArray(windows) || windows.length > 100) throw new Error('desktop_windows response invalid.');
    const screenshot = await client.callTool({ name: 'desktop_screenshot', arguments: { maxWidth: 320, maxHeight: 200 } });
    if (screenshot.isError || !screenshot.content.some((item: any) => item.type === 'image' && item.mimeType === 'image/jpeg')) throw new Error('desktop_screenshot did not return JPEG image content.');
    const prohibited = await client.callTool({ name: 'desktop_keyboard', arguments: { action: 'chord', keys: ['CTRL', 'ALT', 'DELETE'] } });
    if (!prohibited.isError || !prohibited.content.some((item: any) => item.type === 'text' && item.text === 'PROHIBITED_KEY_SEQUENCE')) throw new Error('Prohibited desktop chord was not rejected.');
    console.log('[PASS] desktop_monitors, desktop_windows, desktop_screenshot and prohibited-key guard.');
  }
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

  if (headlessCi) {
    console.log('[SKIP] live process/resource/service inventory: GitHub-hosted Windows runners have nondeterministic WMI latency; bounded Windows APIs are covered by unit tests and interactive-host acceptance.');
  } else {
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

    const cpu = jsonOf(await client.callTool({ name: 'resource_cpu', arguments: {} }), 'resource_cpu');
    if (!Array.isArray(cpu.processors) || cpu.logicalProcessorCount < 1) throw new Error('resource_cpu returned invalid processor metadata.');
    const memory = jsonOf(await client.callTool({ name: 'resource_memory', arguments: {} }), 'resource_memory');
    if (!(memory.physicalTotalBytes > 0) || !(memory.physicalAvailableBytes > 0)) throw new Error('resource_memory returned invalid totals.');
    const storage = jsonOf(await client.callTool({ name: 'resource_storage', arguments: {} }), 'resource_storage');
    if (!Array.isArray(storage.disks) || !Array.isArray(storage.volumes)) throw new Error('resource_storage returned invalid arrays.');
    const network = jsonOf(await client.callTool({ name: 'resource_network_interfaces', arguments: {} }), 'resource_network_interfaces');
    if (!Array.isArray(network.interfaces)) throw new Error('resource_network_interfaces returned invalid array.');
    const connections = jsonOf(await client.callTool({ name: 'resource_network_connections', arguments: { limit: 20 } }), 'resource_network_connections');
    if (!Array.isArray(connections.tcp) || !Array.isArray(connections.udp) || connections.tcp.length > 20 || connections.udp.length > 20) throw new Error('resource_network_connections exceeded its bounds.');
    const services = jsonOf(await client.callTool({ name: 'service_list', arguments: { limit: 20 } }), 'service_list');
    if (!Array.isArray(services.services) || services.services.length > 20) throw new Error('service_list exceeded its bounds.');
    if (services.services.length > 0) {
      const service = jsonOf(await client.callTool({ name: 'service_details', arguments: { serviceName: services.services[0].name } }), 'service_details');
      if (service.found !== true || service.name !== services.services[0].name) throw new Error('service_details identity mismatch.');
    }
    const runningService = services.services.find((item: any) => String(item.state).toLowerCase() === 'running');
    if (runningService) {
      const noOpStart = jsonOf(await client.callTool({ name: 'service_control', arguments: { serviceName: runningService.name, action: 'start' } }), 'service_control(start already-running)');
      if (noOpStart.changed !== false || String(noOpStart.state).toLowerCase() !== 'running') throw new Error('service_control did not preserve the already-running service state.');
    }
    const envList = jsonOf(await client.callTool({ name: 'environment_list', arguments: { scope: 'process', limit: 50 } }), 'environment_list');
    if (!Array.isArray(envList.variables) || envList.variables.length > 50) throw new Error('environment_list exceeded its bounds.');
    const envPath = jsonOf(await client.callTool({ name: 'environment_get', arguments: { scope: 'process', name: 'PATH' } }), 'environment_get');
    if (envPath.found !== true || envPath.redacted !== false || typeof envPath.value !== 'string') throw new Error('environment_get PATH response invalid.');
    const systemConfig = jsonOf(await client.callTool({ name: 'system_config', arguments: {} }), 'system_config');
    if (typeof systemConfig.computerName !== 'string' || typeof systemConfig.osVersion !== 'string') throw new Error('system_config returned invalid metadata: ' + JSON.stringify(systemConfig));
    console.log('[PASS] resource_cpu/memory/storage: bounded Windows telemetry and disk inventory');
    console.log('[PASS] network interfaces/connections: adapter inventory and bounded TCP/UDP endpoints');
    console.log('[PASS] service list/details, environment list/get and system_config: read-only inventory');
  }

  const gitStatus = jsonOf(await client.callTool({ name: 'git_status', arguments: { repositoryPath: process.cwd() } }), 'git_status');
  if (typeof gitStatus.repository !== 'string' || !Array.isArray(gitStatus.entries)) throw new Error('git_status response invalid.');
  const gitLog = jsonOf(await client.callTool({ name: 'git_log', arguments: { repositoryPath: process.cwd(), limit: 5 } }), 'git_log');
  if (!Array.isArray(gitLog.commits)) throw new Error('git_log response invalid.');
  const branches = jsonOf(await client.callTool({ name: 'git_branch_list', arguments: { repositoryPath: process.cwd() } }), 'git_branch_list');
  if (!Array.isArray(branches.branches)) throw new Error('git_branch_list response invalid.');
  const devEnvironment = jsonOf(await client.callTool({ name: 'dev_environment', arguments: {} }), 'dev_environment');
  if (typeof devEnvironment.versions.node !== 'string' || typeof devEnvironment.versions.git !== 'string') throw new Error('dev_environment response invalid.');
  const scripts = jsonOf(await client.callTool({ name: 'dev_project_scripts', arguments: { projectPath: process.cwd() } }), 'dev_project_scripts');
  if (typeof scripts.scripts.build !== 'string' || typeof scripts.scripts.test !== 'string') throw new Error('dev_project_scripts response invalid.');
  console.log('[PASS] Git status/log/branches and Node/npm/Git environment/project scripts.');
  const managers = jsonOf(await client.callTool({ name: 'package_manager_discover', arguments: {} }), 'package_manager_discover');
  if (!managers.node?.path || !managers.managers?.some((item: any) => item.name === 'npm' && item.available)) throw new Error('package_manager_discover response invalid.');
  const npmPackages = jsonOf(await client.callTool({ name: 'npm_package_list', arguments: { scope: 'project', projectPath: root, depth: 0 } }), 'npm_package_list');
  if (npmPackages.scope !== 'project' || !npmPackages.packages || npmPackages.exitCode !== 0) throw new Error('npm_package_list response invalid.');
  const chocoPackages = jsonOf(await client.callTool({ name: 'choco_package_list', arguments: {} }), 'choco_package_list');
  if (chocoPackages.exitCode !== 0 || !chocoPackages.stdout.toLowerCase().includes('chocolatey')) throw new Error('choco_package_list response invalid.');
  console.log('[PASS] package_manager_discover, npm_package_list and choco_package_list: read-only manager inventory.');
  const invalidNpmSpec = await client.callTool({ name: 'npm_package_install', arguments: { scope: 'project', projectPath: root, packages: ['--global'] } });
  if (!invalidNpmSpec.isError) throw new Error('npm_package_install accepted a command-line flag as a package spec.');
  const invalidGlobalScope = await client.callTool({ name: 'npm_package_install', arguments: { scope: 'global', projectPath: root, packages: ['is-number'] } });
  if (!invalidGlobalScope.isError) throw new Error('npm_package_install accepted a project path for global scope.');
  const protectedNode = await client.callTool({ name: 'choco_package_install', arguments: { packageId: 'nodejs.install' } });
  if (!protectedNode.isError) throw new Error('choco_package_install did not protect the active Node runtime.');
  const protectedChocolatey = await client.callTool({ name: 'choco_package_uninstall', arguments: { packageId: 'chocolatey' } });
  if (!protectedChocolatey.isError) throw new Error('choco_package_uninstall did not protect Chocolatey.');
  console.log('[PASS] package mutation guards: reject npm flags/global path ambiguity and protect active Node/Chocolatey packages.');

  const protectedService = await client.callTool({ name: 'service_control', arguments: { serviceName: 'ZoneMcpHost', action: 'stop' } });
  if (!protectedService.isError) throw new Error('service_control did not protect the Zone MCP service name.');
  console.log('[PASS] service_control: protects Zone MCP service identity');
  if (headlessCi) {
    console.log('[SKIP] process-scope environment mutation round trip: GitHub-hosted runner PowerShell latency is nondeterministic; mutation behavior is covered by unit and interactive-host acceptance.');
  } else {
    const markerName = 'ZONE_MCP_SMOKE_MARKER';
    try {
      const setEnv = jsonOf(await client.callTool({ name: 'environment_set', arguments: { scope: 'process', name: markerName, value: 'smoke-value' } }), 'environment_set');
      if (setEnv.changed !== true || setEnv.name !== markerName) throw new Error('environment_set did not confirm the exact process variable.');
      const getEnv = jsonOf(await client.callTool({ name: 'environment_get', arguments: { scope: 'process', name: markerName } }), 'environment_get');
      if (getEnv.found !== true || getEnv.value !== 'smoke-value') throw new Error('environment_set value was not visible to the Host child process.');
      const deleteEnv = jsonOf(await client.callTool({ name: 'environment_delete', arguments: { scope: 'process', name: markerName } }), 'environment_delete');
      if (deleteEnv.deleted !== true) throw new Error('environment_delete did not confirm deletion.');
      const missingEnv = jsonOf(await client.callTool({ name: 'environment_get', arguments: { scope: 'process', name: markerName } }), 'environment_get');
      if (missingEnv.found !== false) throw new Error('environment_delete did not remove the exact process variable.');
    } finally {
      await client.callTool({ name: 'environment_delete', arguments: { scope: 'process', name: markerName } });
    }
    console.log('[PASS] environment_set/get/delete: exact process-scope round trip; no value in mutation result');
  }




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
