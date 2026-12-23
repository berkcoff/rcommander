import { spawn } from 'node:child_process';
import { access, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { runBoundedOperation, OperationFailure, OperationTracker, type OperationContext } from './operations/context.js';
import { HostLifecycle, HostShuttingDownError } from './operations/host-lifecycle.js';

export class PackageManagementError extends Error {
  public constructor(public readonly code: string) { super(code); this.name = 'PackageManagementError'; }
}

type CommandResult = { exitCode: number; stdout: string; stderr: string; truncated: boolean };
const MAX_OUTPUT = 256 * 1024;
const MAX_PACKAGES = 25;
const MAX_COMMAND_TIMEOUT = 90_000;

function ensureWindows(): void {
  if (process.platform !== 'win32') throw new PackageManagementError('WINDOWS_ONLY');
}
function validateAbsoluteDirectory(value: string): void {
  if (!path.isAbsolute(value) || value.includes('\0') || value.length > 32767) throw new PackageManagementError('INVALID_PROJECT_PATH');
}
export function validateNpmPackageSpec(value: string): void {
  const pattern = /^(?:@[a-z0-9][a-z0-9._~-]{0,213}\/)?[a-z0-9][a-z0-9._~-]{0,213}(?:@[A-Za-z0-9*^~<>=|.+-]{1,128})?$/;
  if (!value || value.length > 350 || value.startsWith('-') || !pattern.test(value) || /[\x00-\x20\x7f]/.test(value)) {
    throw new PackageManagementError('INVALID_NPM_PACKAGE_SPEC');
  }
}
function validatePackageList(packages: string[]): void {
  if (!Array.isArray(packages) || packages.length < 1 || packages.length > MAX_PACKAGES) throw new PackageManagementError('INVALID_PACKAGE_LIST');
  const seen = new Set<string>();
  for (const item of packages) {
    validateNpmPackageSpec(item);
    const separator = item.lastIndexOf('@');
    const name = item.startsWith('@') ? item.slice(0, separator > item.indexOf('/') ? separator : item.length) : item.slice(0, separator >= 0 ? separator : item.length);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new PackageManagementError('DUPLICATE_PACKAGE');
    seen.add(key);
  }
}
function validateNpmPackageNames(packages: string[]): void {
  validatePackageList(packages);
  for (const item of packages) {
    const separator = item.lastIndexOf('@');
    if (item.startsWith('@') ? separator > item.indexOf('/') : separator >= 0) throw new PackageManagementError('PACKAGE_VERSION_NOT_ALLOWED_HERE');
  }
}
export function validateChocolateyId(value: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value) || value.startsWith('-')) throw new PackageManagementError('INVALID_PACKAGE_ID');
}
function validateChocolateyIds(packages: string[]): void {
  if (!Array.isArray(packages) || packages.length < 1 || packages.length > MAX_PACKAGES) throw new PackageManagementError('INVALID_PACKAGE_LIST');
  const seen = new Set<string>();
  for (const item of packages) {
    validateChocolateyId(item);
    const key = item.toLowerCase();
    if (seen.has(key)) throw new PackageManagementError('DUPLICATE_PACKAGE');
    seen.add(key);
  }
}
function npmCliPath(): string {
  return path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
}
async function projectRoot(projectPath: string): Promise<string> {
  validateAbsoluteDirectory(projectPath);
  try {
    const root = await realpath(projectPath);
    if (!(await stat(root)).isDirectory()) throw new Error('not-directory');
    const manifestPath = path.join(root, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as unknown;
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('invalid-manifest');
    return root;
  } catch (error) {
    if (error instanceof PackageManagementError) throw error;
    throw new PackageManagementError('PACKAGE_JSON_NOT_FOUND_OR_INVALID');
  }
}
async function runCommand(
  executable: string,
  args: string[],
  cwd: string | undefined,
  operation: OperationContext,
  mutate: boolean,
  timeoutMs = MAX_COMMAND_TIMEOUT
): Promise<CommandResult> {
  operation.throwIfAborted();
  if (mutate) operation.markSideEffectStarted();
  return await new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(executable, args, {
      ...(cwd === undefined ? {} : { cwd }),
      ...(process.platform === 'win32' ? { windowsHide: true } : { detached: true }),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env
    });
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let settled = false;
    const append = (current: string, chunk: string) => {
      const remaining = MAX_OUTPUT - current.length;
      if (chunk.length > remaining) truncated = true;
      return current + chunk.slice(0, Math.max(0, remaining));
    };
    const finish = (error?: Error, exitCode = 1, mutationConfirmed = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      operation.signal.removeEventListener('abort', abort);
      if (mutate && mutationConfirmed && operation.sideEffectState === 'STARTED') operation.markSideEffectCompleted();
      if (error) reject(error);
      else resolve({ exitCode, stdout, stderr, truncated });
    };
    const killTree = () => {
      if (process.platform === 'win32' && child.pid) try {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true, shell: false, stdio: 'ignore'
        });
        killer.unref();
      } catch { /* best-effort process-tree cleanup */ }
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM');
        else child.kill();
      } catch { /* process may already have exited */ }
    };
    const abort = () => {
      killTree();
      finish(new PackageManagementError('CANCELLED'));
    };
    const remaining = Math.max(1, Math.min(timeoutMs, operation.remainingMs()));
    const timer = setTimeout(() => {
      killTree();
      finish(new PackageManagementError('PACKAGE_COMMAND_TIMEOUT'));
    }, remaining);
    operation.signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout = append(stdout, chunk); });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = append(stderr, chunk); });
    child.once('error', () => finish(new PackageManagementError('PACKAGE_COMMAND_START_FAILED'), 1, true));
    child.once('close', (code) => finish(undefined, code ?? 1, true));
  });
}
async function whereCommand(name: string, operation: OperationContext): Promise<string | null> {
  const result = process.platform === 'win32'
    ? await runCommand('where.exe', [name], undefined, operation, false, 10_000)
    : await runCommand('which', [name], undefined, operation, false, 10_000);
  return result.exitCode === 0 ? result.stdout.split(/\r?\n/).find(Boolean) ?? null : null;
}
async function resolveNpmScope(scope: 'project' | 'global', projectPath: string | undefined): Promise<string | undefined> {
  if (scope === 'project') return await projectRoot(projectPath ?? '');
  if (projectPath !== undefined) throw new PackageManagementError('PROJECT_PATH_NOT_ALLOWED_FOR_GLOBAL_SCOPE');
  return undefined;
}
async function runNpm(args: string[], cwd: string | undefined, operation: OperationContext, mutate: boolean): Promise<CommandResult> {
  if (process.platform === 'win32') {
    const cli = npmCliPath();
    try { await access(cli); } catch { throw new PackageManagementError('NPM_CLI_NOT_FOUND'); }
    return runCommand(process.execPath, [cli, ...args], cwd, operation, mutate);
  }
  const executable = await whereCommand('npm', operation);
  if (!executable) throw new PackageManagementError('NPM_CLI_NOT_FOUND');
  return runCommand(executable, args, cwd, operation, mutate);
}
async function runChocolatey(args: string[], operation: OperationContext, mutate: boolean): Promise<CommandResult> {
  ensureWindows();
  const executable = await whereCommand('choco.exe', operation);
  if (!executable) throw new PackageManagementError('CHOCOLATEY_NOT_FOUND');
  return runCommand(executable, args, undefined, operation, mutate);
}
function formatResult(manager: string, command: string, result: CommandResult) {
  return { manager, command, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr, truncated: result.truncated };
}
function protectChocolateyPackage(packageId: string): void {
  const id = packageId.toLowerCase();
  if (id === 'chocolatey' || id.startsWith('chocolatey-')) throw new PackageManagementError('PROTECTED_PACKAGE');
  if (['nodejs', 'nodejs-lts', 'nodejs.install', 'nodejs-lts.install'].includes(id)) {
    // Chocolatey Node packages can replace PATH/system Node state even when CI or
    // a launcher uses a version-manager executable outside Program Files.
    throw new PackageManagementError('NODE_RUNTIME_IN_USE');
  }
}

export async function discoverPackageManagers(operation: OperationContext) {
  if (process.platform === 'linux') {
    const [npmPath, apt, dpkg, snap, flatpak, dnf, pacman, zypper, corepack, pnpm, yarn] = await Promise.all([
      whereCommand('npm', operation), whereCommand('apt-get', operation), whereCommand('dpkg', operation),
      whereCommand('snap', operation), whereCommand('flatpak', operation), whereCommand('dnf', operation),
      whereCommand('pacman', operation), whereCommand('zypper', operation), whereCommand('corepack', operation),
      whereCommand('pnpm', operation), whereCommand('yarn', operation)
    ]);
    let npmVersion: string | null = null;
    if (npmPath) {
      const result = await runCommand(npmPath, ['--version'], undefined, operation, false, 15_000);
      if (result.exitCode === 0) npmVersion = result.stdout.trim();
    }
    const nodeVersionResult = await runCommand(process.execPath, ['--version'], undefined, operation, false, 15_000);
    const managers = [
      { name: 'npm', available: Boolean(npmPath && npmVersion), path: npmPath, launcherOnPath: npmPath, version: npmVersion, mode: 'full' },
      { name: 'apt', available: Boolean(apt), path: apt, version: null, mode: 'discovery-only' },
      { name: 'dpkg', available: Boolean(dpkg), path: dpkg, version: null, mode: 'discovery-only' },
      { name: 'snap', available: Boolean(snap), path: snap, version: null, mode: 'discovery-only' },
      { name: 'flatpak', available: Boolean(flatpak), path: flatpak, version: null, mode: 'discovery-only' },
      { name: 'dnf', available: Boolean(dnf), path: dnf, version: null, mode: 'discovery-only' },
      { name: 'pacman', available: Boolean(pacman), path: pacman, version: null, mode: 'discovery-only' },
      { name: 'zypper', available: Boolean(zypper), path: zypper, version: null, mode: 'discovery-only' },
      { name: 'corepack', available: Boolean(corepack), path: corepack, version: null, mode: 'discovery-only' },
      { name: 'pnpm', available: Boolean(pnpm), path: pnpm, version: null, mode: 'discovery-only' },
      { name: 'yarn', available: Boolean(yarn), path: yarn, version: null, mode: 'discovery-only' }
    ];
    return {
      node: { path: process.execPath, version: nodeVersionResult.exitCode === 0 ? nodeVersionResult.stdout.trim() : null, hostRuntime: true },
      managers,
      npmCli: { path: npmPath, version: npmVersion, execution: 'Native executable invocation; no shell' }
    };
  }
  ensureWindows();
  const [npmLauncher, choco, winget, scoop, corepack, pnpm, yarn] = await Promise.all([
    whereCommand('npm.cmd', operation), whereCommand('choco.exe', operation), whereCommand('winget.exe', operation),
    whereCommand('scoop.cmd', operation), whereCommand('corepack.cmd', operation), whereCommand('pnpm.cmd', operation),
    whereCommand('yarn.cmd', operation)
  ]);
  const cli = npmCliPath();
  let npmVersion: string | null = null;
  if (await access(cli).then(() => true).catch(() => false)) {
    const result = await runCommand(process.execPath, [cli, '--version'], undefined, operation, false, 15_000);
    if (result.exitCode === 0) npmVersion = result.stdout.trim();
  }
  const nodeVersionResult = await runCommand(process.execPath, ['--version'], undefined, operation, false, 15_000);
  const chocoVersion = choco ? await runCommand(choco, ['--version'], undefined, operation, false, 15_000) : null;
  return {
    node: { path: process.execPath, version: nodeVersionResult.exitCode === 0 ? nodeVersionResult.stdout.trim() : null, hostRuntime: true },
    managers: [
      { name: 'npm', available: Boolean(npmVersion), path: cli, launcherOnPath: npmLauncher, version: npmVersion, mode: 'full' },
      { name: 'chocolatey', available: Boolean(choco), path: choco, version: chocoVersion?.exitCode === 0 ? chocoVersion.stdout.trim() : null, mode: 'full' },
      { name: 'winget', available: Boolean(winget), path: winget, version: null, mode: 'discovery-only' },
      { name: 'scoop', available: Boolean(scoop), path: scoop, version: null, mode: 'discovery-only' },
      { name: 'corepack', available: Boolean(corepack), path: corepack, version: null, mode: 'discovery-only' },
      { name: 'pnpm', available: Boolean(pnpm), path: pnpm, version: null, mode: 'discovery-only' },
      { name: 'yarn', available: Boolean(yarn), path: yarn, version: null, mode: 'discovery-only' }
    ],
    npmCli: { path: cli, version: npmVersion, execution: 'Node.js direct invocation; avoids .cmd/.ps1 PATH ambiguity' }
  };
}

export async function listNpmPackages(scope: 'project' | 'global', projectPath: string | undefined, depth: number, operation: OperationContext) {
  const root = await resolveNpmScope(scope, projectPath);
  const args = ['ls', '--json', '--depth=' + String(depth)];
  if (scope === 'global') args.push('--global');
  const result = await runNpm(args, root, operation, false);
  let parsed: unknown = null;
  try { parsed = JSON.parse(result.stdout); } catch { /* npm may return partial non-JSON output */ }
  return { scope, project: root ?? null, exitCode: result.exitCode, packages: parsed, stdout: result.stdout, stderr: result.stderr, truncated: result.truncated };
}
export async function installNpmPackages(scope: 'project' | 'global', projectPath: string | undefined, packages: string[], saveAs: 'prod' | 'dev' | 'optional', allowScripts: boolean, operation: OperationContext) {
  validatePackageList(packages);
  const root = await resolveNpmScope(scope, projectPath);
  const args = ['install', ...(scope === 'global' ? ['--global'] : []), ...(scope === 'project' ? [saveAs === 'dev' ? '--save-dev' : saveAs === 'optional' ? '--save-optional' : '--save-prod'] : []), ...(!allowScripts ? ['--ignore-scripts'] : []), '--no-audit', '--no-fund', ...packages];
  return { scope, project: root ?? null, packages, scriptsAllowed: allowScripts, ...formatResult('npm', 'install', await runNpm(args, root, operation, true)) };
}
export async function removeNpmPackages(scope: 'project' | 'global', projectPath: string | undefined, packages: string[], allowScripts: boolean, operation: OperationContext) {
  validateNpmPackageNames(packages);
  const root = await resolveNpmScope(scope, projectPath);
  const args = ['uninstall', ...(scope === 'global' ? ['--global'] : []), ...(!allowScripts ? ['--ignore-scripts'] : []), '--no-audit', '--no-fund', ...packages];
  return { scope, project: root ?? null, packages, scriptsAllowed: allowScripts, ...formatResult('npm', 'uninstall', await runNpm(args, root, operation, true)) };
}
export async function updateNpmPackages(scope: 'project' | 'global', projectPath: string | undefined, packages: string[], allowScripts: boolean, operation: OperationContext) {
  validateNpmPackageNames(packages);
  const root = await resolveNpmScope(scope, projectPath);
  const args = ['update', ...(scope === 'global' ? ['--global'] : []), ...(!allowScripts ? ['--ignore-scripts'] : []), '--no-audit', '--no-fund', ...packages];
  return { scope, project: root ?? null, packages, scriptsAllowed: allowScripts, ...formatResult('npm', 'update', await runNpm(args, root, operation, true)) };
}
export async function getNpmOutdated(scope: 'project' | 'global', projectPath: string | undefined, operation: OperationContext) {
  const root = await resolveNpmScope(scope, projectPath);
  const args = ['outdated', '--json'];
  if (scope === 'global') args.push('--global');
  const result = await runNpm(args, root, operation, false);
  let parsed: unknown = null;
  try { parsed = JSON.parse(result.stdout); } catch { /* npm can return empty output when all packages are current */ }
  return { scope, project: root ?? null, exitCode: result.exitCode, outdated: parsed, stdout: result.stdout, stderr: result.stderr, truncated: result.truncated };
}
export async function listChocolateyPackages(operation: OperationContext) {
  const result = await runChocolatey(['list', '--local-only', '--limit-output', '--no-progress'], operation, false);
  return formatResult('chocolatey', 'list-installed', result);
}
export async function installChocolateyPackage(packageId: string, version: string | undefined, operation: OperationContext) {
  validateChocolateyId(packageId); protectChocolateyPackage(packageId);
  if (version && !/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(version)) throw new PackageManagementError('INVALID_PACKAGE_VERSION');
  const args = ['install', packageId, '--yes', '--no-progress', '--limit-output'];
  if (version) args.push('--version=' + version);
  return { packageId, version: version ?? null, ...formatResult('chocolatey', 'install', await runChocolatey(args, operation, true)) };
}
export async function upgradeChocolateyPackages(packages: string[], operation: OperationContext) {
  validateChocolateyIds(packages);
  for (const packageId of packages) protectChocolateyPackage(packageId);
  const args = ['upgrade', ...packages, '--yes', '--no-progress', '--limit-output'];
  return { packages, ...formatResult('chocolatey', 'upgrade', await runChocolatey(args, operation, true)) };
}
export async function uninstallChocolateyPackage(packageId: string, operation: OperationContext) {
  validateChocolateyId(packageId); protectChocolateyPackage(packageId);
  return { packageId, ...formatResult('chocolatey', 'uninstall', await runChocolatey(['uninstall', packageId, '--yes', '--no-progress', '--limit-output'], operation, true)) };
}

function errorCode(error: unknown): string {
  if (error instanceof OperationFailure) return error.code;
  if (error instanceof HostShuttingDownError) return 'HOST_SHUTTING_DOWN';
  if (error instanceof PackageManagementError) return error.code;
  return 'OPERATION_FAILED';
}
export function registerPackageManagementTools(server: McpServer, lifecycle: HostLifecycle | undefined, tracker: OperationTracker): void {
  const register = (name: string, description: string, schema: z.ZodType,
    handler: (args: any, operation: OperationContext) => Promise<unknown>, timeoutMs = MAX_COMMAND_TIMEOUT) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args: any, request) => {
      let release: (() => void) | undefined;
      let active: OperationContext | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => {
          active = operation;
          operation.throwIfAborted();
          return handler(args, operation);
        }, {
          timeoutMs, requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          tracker, ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) {
        const code = active?.sideEffectState === 'STARTED' ? 'OUTCOME_UNKNOWN' : errorCode(error);
        return { isError: true, content: [{ type: 'text' as const, text: code }] };
      }
    });
  };
  const scopeSchema = z.enum(['project', 'global']);
  register('package_manager_discover', 'Discover Node.js and installed package managers. Read-only; npm and Chocolatey have management adapters, other detected managers are discovery-only.', z.object({}).strict(), (_a, op) => discoverPackageManagers(op), 30_000);
  register('npm_package_list', 'List dependencies in one project or the user global npm prefix. Read-only; bounded JSON output.', z.object({ scope: scopeSchema, projectPath: z.string().min(1).max(32767).optional(), depth: z.number().int().min(0).max(10).default(0) }).strict(), (a, op) => listNpmPackages(a.scope, a.projectPath, a.depth, op));
  register('npm_package_install', 'Install explicit npm package specs in one project or globally. Lifecycle scripts are disabled by default; allowScripts=true enables package scripts.', z.object({ scope: scopeSchema, projectPath: z.string().min(1).max(32767).optional(), packages: z.array(z.string().min(1).max(350)).min(1).max(MAX_PACKAGES), saveAs: z.enum(['prod', 'dev', 'optional']).default('prod'), allowScripts: z.boolean().default(false) }).strict(), (a, op) => installNpmPackages(a.scope, a.projectPath, a.packages, a.saveAs, a.allowScripts, op));
  register('npm_package_remove', 'Remove explicit npm packages from one project or the user global prefix. Lifecycle scripts are disabled by default.', z.object({ scope: scopeSchema, projectPath: z.string().min(1).max(32767).optional(), packages: z.array(z.string().min(1).max(350)).min(1).max(MAX_PACKAGES), allowScripts: z.boolean().default(false) }).strict(), (a, op) => removeNpmPackages(a.scope, a.projectPath, a.packages, a.allowScripts, op));
  register('npm_package_update', 'Update only explicitly named npm packages in one project or globally. No update-all operation; lifecycle scripts are disabled by default.', z.object({ scope: scopeSchema, projectPath: z.string().min(1).max(32767).optional(), packages: z.array(z.string().min(1).max(350)).min(1).max(MAX_PACKAGES), allowScripts: z.boolean().default(false) }).strict(), (a, op) => updateNpmPackages(a.scope, a.projectPath, a.packages, a.allowScripts, op));
  register('npm_package_outdated', 'Check outdated packages in one project or globally. Read-only; may contact the configured npm registry.', z.object({ scope: scopeSchema, projectPath: z.string().min(1).max(32767).optional() }).strict(), (a, op) => getNpmOutdated(a.scope, a.projectPath, op), 60_000);
  register('choco_package_list', 'List locally installed Chocolatey packages. Read-only.', z.object({}).strict(), (_a, op) => listChocolateyPackages(op), 30_000);
  register('choco_package_install', 'Install one exact Chocolatey package ID and optional version. Runs under the Host Windows account; no elevation or arbitrary install arguments.', z.object({ packageId: z.string().min(1).max(128), version: z.string().min(1).max(64).optional() }).strict(), (a, op) => installChocolateyPackage(a.packageId, a.version, op));
  register('choco_package_upgrade', 'Upgrade only explicitly named Chocolatey package IDs. No upgrade-all operation; runs under the Host Windows account.', z.object({ packages: z.array(z.string().min(1).max(128)).min(1).max(MAX_PACKAGES) }).strict(), (a, op) => upgradeChocolateyPackages(a.packages, op));
  register('choco_package_uninstall', 'Uninstall one exact Chocolatey package ID. Protected Chocolatey manager packages and the active Node.js runtime cannot be removed.', z.object({ packageId: z.string().min(1).max(128) }).strict(), (a, op) => uninstallChocolateyPackage(a.packageId, op));
}
