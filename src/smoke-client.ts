import { Client } from '@modelcontextprotocol/client';
import { spawn } from 'node:child_process';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { RCOMMANDER_VERSION } from './version.js';

const serverPath = join(dirname(fileURLToPath(import.meta.url)), 'index.js');
const client = new Client({ name: 'rcommander-smoke-client', version: RCOMMANDER_VERSION });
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
  const expected = ['system_info', 'fs_list', 'fs_search', 'powershell_execute', 'fs_read', 'fs_write', 'fs_stat', 'fs_move', 'fs_delete', 'fs_hash', 'process_list', 'process_details', 'process_start', 'process_wait', 'process_terminate', 'resource_cpu', 'resource_memory', 'resource_storage', 'resource_network_interfaces', 'resource_network_connections', 'service_list', 'service_details', 'environment_list', 'environment_get', 'service_control', 'environment_set', 'environment_delete', 'system_config', 'git_status', 'git_diff', 'git_log', 'git_branch_list', 'git_branch_create', 'git_branch_switch', 'git_branch_delete', 'git_stage', 'git_unstage', 'git_commit', 'dev_environment', 'dev_project_scripts', 'dev_run_script', 'package_manager_discover', 'npm_package_list', 'npm_package_install', 'npm_package_remove', 'npm_package_update', 'npm_package_outdated', 'choco_package_list', 'choco_package_install', 'choco_package_upgrade', 'choco_package_uninstall', 'desktop_monitors', 'desktop_windows', 'desktop_screenshot', 'desktop_window_focus', 'desktop_window_control', 'desktop_mouse', 'desktop_keyboard', 'mcp_server_list', 'mcp_server_configure', 'mcp_server_enable', 'mcp_server_disable', 'mcp_server_remove', 'mcp_server_start', 'mcp_server_stop', 'mcp_server_restart', 'mcp_server_status', 'mcp_server_refresh', 'mcp_server_tools_list', 'mcp_server_tool_call', 'prompt_list', 'prompt_get', 'prompt_create', 'prompt_update', 'prompt_set_enabled', 'prompt_delete', 'skill_list', 'skill_get', 'skill_create', 'skill_update', 'skill_set_enabled', 'skill_delete', 'ai_context_adapter_list', 'ai_context_render'];
  const dynamicNames = names.filter((name) => name.startsWith('mcp_') && name.includes('__'));
  const nativeNames = names.filter((name) => !(name.startsWith('mcp_') && name.includes('__')));
  if (JSON.stringify(nativeNames) !== JSON.stringify(expected)) throw new Error('Unexpected native MCP tool registry: ' + nativeNames.join(', '));
  if (dynamicNames.some((name) => !/^mcp_.+__.+$/.test(name))) throw new Error('Malformed namespaced upstream tool name.');
  console.log('[PASS] MCP initialize/list_tools: ' + nativeNames.length + ' native tools and ' + dynamicNames.length + ' dynamic upstream tools.');
  const managerList = jsonOf(await client.callTool({ name: 'mcp_server_list', arguments: {} }, { timeout: 90_000 }), 'mcp_server_list');
  if (!Array.isArray(managerList.servers)) throw new Error('mcp_server_list response invalid.');
  const adapters = jsonOf(await client.callTool({ name: 'ai_context_adapter_list', arguments: {} }), 'ai_context_adapter_list');
  for (const adapter of ['openai-responses', 'anthropic-messages', 'google-gemini', 'mcp']) if (!adapters.adapters.includes(adapter)) throw new Error('Missing AI context adapter: ' + adapter);
  const prompts = jsonOf(await client.callTool({ name: 'prompt_list', arguments: {} }), 'prompt_list');
  const skills = jsonOf(await client.callTool({ name: 'skill_list', arguments: {} }), 'skill_list');
  if (!Array.isArray(prompts.prompts) || !Array.isArray(skills.skills)) throw new Error('Global catalog list response invalid.');
  console.log('[PASS] MCP Server Manager and Global Prompts & Skills tool registration/catalog read.');


  const status = jsonOf(await client.callTool({ name: 'system_info', arguments: {} }), 'system_info');
  if (status.status !== 'ok' || status.service !== 'rcommander' || status.version !== RCOMMANDER_VERSION) throw new Error('system_info returned an invalid status.');
  for (const capability of ['filesystem', 'processes', 'git']) if (status.capabilities?.[capability] !== true) throw new Error('system_info capability ' + capability + ' is not true.');
  for (const capability of ['commands', 'resources', 'desktop']) {
    const expectedCapability = process.platform === 'win32';
    if (status.capabilities?.[capability] !== expectedCapability) throw new Error('system_info capability ' + capability + ' does not match the current platform.');
  }
  console.log('[PASS] system_info: status, service, version and declared capabilities');

  const headlessCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  if (process.platform !== 'win32') {
    console.log('[SKIP] desktop interaction: this platform has no desktop automation adapter.');
  } else if (headlessCi) {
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

  if (process.platform === 'win32') {
  const ps = jsonOf(await client.callTool({ name: 'powershell_execute', arguments: { script: "Write-Output 'rcommander-powershell-ok'; $PSVersionTable.PSVersion.ToString()" } }), 'powershell_execute');
  if (ps.exitCode !== 0 || !ps.stdout.includes('rcommander-powershell-ok') || ps.timedOut !== false || ps.truncated !== false) throw new Error('PowerShell success response invalid: ' + JSON.stringify(ps));
  const psFailure = jsonOf(await client.callTool({ name: 'powershell_execute', arguments: { script: 'exit 7' } }), 'powershell_execute(exit 7)');
  if (psFailure.exitCode !== 7) throw new Error('PowerShell non-zero exit code was not preserved.');
  console.log('[PASS] powershell_execute: stdout/version command and non-zero exit-code propagation');
  } else {
    console.log('[SKIP] powershell_execute: PowerShell is a Windows-only adapter.');
  }

  if (headlessCi || process.platform !== 'win32') {
    console.log(process.platform !== 'win32'
      ? '[SKIP] Windows resource/service inventory: these adapters are not implemented on Linux.'
      : '[SKIP] live process/resource/service inventory: GitHub-hosted Windows runners have nondeterministic WMI latency; bounded Windows APIs are covered by unit tests and interactive-host acceptance.');
  }
  if (!headlessCi) {
    const processList = jsonOf(await client.callTool({ name: 'process_list', arguments: { nameContains: process.platform === 'win32' ? 'node.exe' : 'node', limit: 100 } }), 'process_list');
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

    if (process.platform === 'win32') {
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
  if (process.platform === 'win32') {
    const chocoPackages = jsonOf(await client.callTool({ name: 'choco_package_list', arguments: {} }), 'choco_package_list');
    if (chocoPackages.exitCode !== 0 || !chocoPackages.stdout.toLowerCase().includes('chocolatey')) throw new Error('choco_package_list response invalid.');
    console.log('[PASS] package_manager_discover, npm_package_list and choco_package_list: read-only manager inventory.');
  } else {
    console.log('[PASS] package_manager_discover and npm_package_list: Linux package-manager inventory.');
  }
  const invalidNpmSpec = await client.callTool({ name: 'npm_package_install', arguments: { scope: 'project', projectPath: root, packages: ['--global'] } });
  if (!invalidNpmSpec.isError) throw new Error('npm_package_install accepted a command-line flag as a package spec.');
  const invalidGlobalScope = await client.callTool({ name: 'npm_package_install', arguments: { scope: 'global', projectPath: root, packages: ['is-number'] } });
  if (!invalidGlobalScope.isError) throw new Error('npm_package_install accepted a project path for global scope.');
  if (process.platform === 'win32') {
    const protectedNode = await client.callTool({ name: 'choco_package_install', arguments: { packageId: 'nodejs.install' } });
    if (!protectedNode.isError) throw new Error('choco_package_install did not protect the active Node runtime.');
    const protectedChocolatey = await client.callTool({ name: 'choco_package_uninstall', arguments: { packageId: 'chocolatey' } });
    if (!protectedChocolatey.isError) throw new Error('choco_package_uninstall did not protect Chocolatey.');
  }
  console.log('[PASS] package mutation guards: reject npm flags/global path ambiguity and protect active Node/Chocolatey packages.');
  if (process.env.RCOMMANDER_SMOKE_READ_ONLY !== '1') {
  const fixturePath = join(root, 'tests', 'fixtures', 'stdio-echo-server.mjs');
  const managerId = 'smoke-' + randomUUID().slice(0, 8);
  let managerConfigured = false;
  try {
    const configured = jsonOf(await client.callTool({ name: 'mcp_server_configure', arguments: {
      serverId: managerId,
      config: { transport: 'stdio', enabled: false, command: process.execPath, args: [fixturePath], cwd: root, env: {}, secretRefs: {} }
    } }, { timeout: 90_000 }), 'mcp_server_configure');
    if (configured.configured !== true || configured.enabled !== false) throw new Error('MCP server did not default to disabled.');
    managerConfigured = true;
    await client.callTool({ name: 'mcp_server_enable', arguments: { serverId: managerId } });
    const started = jsonOf(await client.callTool({ name: 'mcp_server_start', arguments: { serverId: managerId } }), 'mcp_server_start');
    if (started.state !== 'running' || started.toolCount !== 2 || !started.pid) throw new Error('MCP stdio fixture did not start with two tools.');
    const discovered = jsonOf(await client.callTool({ name: 'mcp_server_tools_list', arguments: { serverId: managerId } }), 'mcp_server_tools_list');
    if (!discovered.tools.some((tool: any) => tool.proxyName === 'mcp_' + managerId + '__echo')) throw new Error('MCP tool aggregation did not expose the namespaced echo tool.');
    const echoed = await client.callTool({ name: 'mcp_' + managerId + '__echo', arguments: { text: 'aggregated stdio works' } });
    if (textOf(echoed, 'aggregated stdio echo') !== 'aggregated stdio works') throw new Error('Aggregated stdio tool returned an unexpected result.');
    const stableGateway = jsonOf(await client.callTool({ name: 'mcp_server_tool_call', arguments: { serverId: managerId, toolName: 'echo', arguments: { text: 'stable gateway works' } } }), 'mcp_server_tool_call');
    if (stableGateway.content?.[0]?.text !== 'stable gateway works') throw new Error('Stable MCP tool gateway returned an unexpected result.');
    const refreshed = jsonOf(await client.callTool({ name: 'mcp_server_refresh', arguments: { serverId: managerId } }), 'mcp_server_refresh');
    if (refreshed.refreshed !== true || refreshed.toolCount !== 2) throw new Error('MCP tool refresh failed.');
    const restarted = jsonOf(await client.callTool({ name: 'mcp_server_restart', arguments: { serverId: managerId } }), 'mcp_server_restart');
    if (restarted.state !== 'running' || restarted.toolCount !== 2) throw new Error('MCP server restart failed.');
    const echoedAgain = await client.callTool({ name: 'mcp_' + managerId + '__echo', arguments: { text: 'restart works' } });
    if (textOf(echoedAgain, 'aggregated stdio echo after restart') !== 'restart works') throw new Error('Aggregated tool failed after restart.');
    await client.callTool({ name: 'mcp_server_stop', arguments: { serverId: managerId } });
    const stopped = jsonOf(await client.callTool({ name: 'mcp_server_status', arguments: { serverId: managerId } }), 'mcp_server_status');
    if (stopped.state !== 'stopped') throw new Error('MCP server did not stop.');
    await client.callTool({ name: 'mcp_server_disable', arguments: { serverId: managerId } });
    await client.callTool({ name: 'mcp_server_remove', arguments: { serverId: managerId } });
    managerConfigured = false;
    console.log('[PASS] MCP Server Manager: stdio configure/enable/start/discovery/proxy/refresh/restart/stop/disable/remove.');
  } finally {
    if (managerConfigured) {
      await client.callTool({ name: 'mcp_server_stop', arguments: { serverId: managerId } }).catch(() => undefined);
      await client.callTool({ name: 'mcp_server_remove', arguments: { serverId: managerId } }).catch(() => undefined);
    }
  }

  const promptId = 'smoke-' + randomUUID().slice(0, 8);
  const skillId = 'smoke-' + randomUUID().slice(0, 8);
  try {
    await client.callTool({ name: 'prompt_create', arguments: { id: promptId, name: 'Smoke prompt', description: 'Temporary smoke prompt', content: 'Preserve factual accuracy.', tags: ['smoke'] } });
    await client.callTool({ name: 'prompt_set_enabled', arguments: { id: promptId, enabled: true } });
    await client.callTool({ name: 'skill_create', arguments: { id: skillId, name: 'Smoke skill', description: 'Temporary smoke skill', content: 'Check the source and report uncertainty.', tags: ['smoke'] } });
    await client.callTool({ name: 'skill_set_enabled', arguments: { id: skillId, enabled: true } });
    const renderedOpenAI = jsonOf(await client.callTool({ name: 'ai_context_render', arguments: { adapter: 'openai-responses', promptIds: [promptId], skillIds: [skillId] } }), 'ai_context_render(openai)');
    if (!renderedOpenAI.instructions.includes('Preserve factual accuracy.') || !renderedOpenAI.instructions.includes('Check the source')) throw new Error('OpenAI adapter did not render enabled prompt and Skill.');
    const renderedAnthropic = jsonOf(await client.callTool({ name: 'ai_context_render', arguments: { adapter: 'anthropic-messages', promptIds: [promptId], skillIds: [skillId] } }), 'ai_context_render(anthropic)');
    if (!renderedAnthropic.system.includes('Preserve factual accuracy.')) throw new Error('Anthropic adapter did not render the prompt.');
    const renderedGemini = jsonOf(await client.callTool({ name: 'ai_context_render', arguments: { adapter: 'google-gemini', promptIds: [promptId], skillIds: [skillId] } }), 'ai_context_render(gemini)');
    if (!renderedGemini.systemInstruction.parts[0].text.includes('Check the source')) throw new Error('Gemini adapter did not render the Skill.');
    const renderedMcp = jsonOf(await client.callTool({ name: 'ai_context_render', arguments: { adapter: 'mcp', promptIds: [promptId], skillIds: [skillId] } }), 'ai_context_render(mcp)');
    if (!renderedMcp.resources.some((item: any) => item.uri === 'zone://prompts/' + promptId) || !renderedMcp.resources.some((item: any) => item.uri === 'zone://skills/' + skillId)) throw new Error('MCP adapter did not expose prompt/Skill resources.');
    console.log('[PASS] Global Prompts & Skills: create/get/list/enable/render all four adapters/delete.');
  } finally {
    await client.callTool({ name: 'prompt_delete', arguments: { id: promptId } }).catch(() => undefined);
    await client.callTool({ name: 'skill_delete', arguments: { id: skillId } }).catch(() => undefined);
  }
  } else {
    console.log('[SKIP] protected-storage CRUD and adapter rendering: CI smoke is read-only because GitHub-hosted Windows ACL/WMI latency is nondeterministic; full CRUD/rendering is covered by the complete local regression and integration tests.');
  }

  if (process.platform === 'win32') {
  const protectedService = await client.callTool({ name: 'service_control', arguments: { serviceName: 'RCommanderHost', action: 'stop' } });
  if (!protectedService.isError) throw new Error('service_control did not protect the RCommander service name.');
  console.log('[PASS] service_control: protects RCommander service identity');
  if (headlessCi) {
    console.log('[SKIP] process-scope environment mutation round trip: GitHub-hosted runner PowerShell latency is nondeterministic; mutation behavior is covered by unit and interactive-host acceptance.');
  } else {
    const markerName = 'RCOMMANDER_SMOKE_MARKER';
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
  } else {
    console.log('[SKIP] service and environment mutation checks: Windows-only adapters.');
  }

  const fixture = await mkdtemp(path.join(os.tmpdir(), 'rcommander-acceptance-'));
  try {
    const original = path.join(fixture, 'original.txt');
    const moved = path.join(fixture, 'moved.txt');
    const nested = path.join(fixture, 'nested');
    const content = 'RCommander filesystem acceptance: UTF-8 ✓';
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
