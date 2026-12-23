import { spawn } from 'node:child_process';
import { access, lstat, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { OperationContext } from './operations/context.js';

export class DevelopmentToolError extends Error {
  public constructor(public readonly code: string) { super(code); this.name = 'DevelopmentToolError'; }
}

const MAX_OUTPUT = 512 * 1024;
const GIT_EXECUTABLE = process.platform === 'win32' ? 'git.exe' : 'git';
const DEFAULT_TIMEOUT_MS = 30_000;

type Capture = { stdout: string; stderr: string; exitCode: number; truncated: boolean };


function validateAbsoluteDirectory(value: string): void {
  if (!path.isAbsolute(value) || value.includes('\0') || value.length > 32767) {
    throw new DevelopmentToolError('INVALID_PROJECT_PATH');
  }
}

function validateRepoPathspec(value: string): void {
  if (!value || value === '.' || value === './' || value === '.\\' || value.length > 4096 || value.startsWith('-') || path.isAbsolute(value) ||
      value.includes('\0') || value.split(/[\\/]/).some((part) => part === '..') ||
      /[\x00-\x1f\x7f]/.test(value)) {
    throw new DevelopmentToolError('INVALID_GIT_PATH');
  }
}

function validateBranchName(value: string): void {
  if (!value || value.length > 200 || value.startsWith('-') || value.startsWith('/') ||
      value.endsWith('/') || value.endsWith('.') || value.includes('..') ||
      /[\s~^:?*\[\\]/.test(value) || value.includes('@{') || value.includes('//')) {
    throw new DevelopmentToolError('INVALID_BRANCH_NAME');
  }
}

async function capture(executable: string, args: string[], cwd: string | undefined,
  operation: OperationContext, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Capture> {
  operation.throwIfAborted();
  return await new Promise<Capture>((resolve, reject) => {
    const child = spawn(executable, args, {
      ...(cwd === undefined ? {} : { cwd }),
      ...(process.platform === 'win32' ? { windowsHide: true } : {}),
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
    const finish = (error?: Error, exitCode = 1) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      operation.signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve({ stdout, stderr, exitCode, truncated });
    };
    const abort = () => { child.kill(); finish(new DevelopmentToolError('CANCELLED')); };
    const remaining = Math.max(1, Math.min(timeoutMs, operation.remainingMs()));
    const timer = setTimeout(() => {
      child.kill();
      finish(new DevelopmentToolError('DEVELOPMENT_COMMAND_TIMEOUT'));
    }, remaining);
    operation.signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout = append(stdout, chunk); });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = append(stderr, chunk); });
    child.once('error', () => finish(new DevelopmentToolError('DEVELOPMENT_COMMAND_FAILED')));
    child.once('close', (code) => finish(undefined, code ?? 1));
  });
}

async function repoRoot(repositoryPath: string, operation: OperationContext): Promise<string> {
  validateAbsoluteDirectory(repositoryPath);
  let resolved: string;
  try {
    const info = await stat(repositoryPath);
    if (!info.isDirectory()) throw new Error('not-directory');
    resolved = await realpath(repositoryPath);
  } catch {
    throw new DevelopmentToolError('REPOSITORY_NOT_FOUND');
  }
  const result = await capture(GIT_EXECUTABLE, ['rev-parse', '--show-toplevel'], resolved, operation);
  if (result.exitCode !== 0) throw new DevelopmentToolError('NOT_A_GIT_REPOSITORY');
  const root = await realpath(result.stdout.trim());
  if ((process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root)) !== (process.platform === 'win32' ? path.resolve(resolved).toLowerCase() : path.resolve(resolved))) {
    throw new DevelopmentToolError('REPOSITORY_PATH_MUST_BE_ROOT');
  }
  return root;
}

async function git(root: string, args: string[], operation: OperationContext, timeoutMs?: number): Promise<Capture> {
  const result = await capture(GIT_EXECUTABLE, ['--no-pager', '-c', 'core.quotepath=false', '--literal-pathspecs', ...args], root, operation, timeoutMs);
  if (result.truncated) throw new DevelopmentToolError('DEVELOPMENT_OUTPUT_LIMIT');
  if (result.exitCode !== 0) throw new DevelopmentToolError('GIT_COMMAND_FAILED');
  return result;
}

export async function getGitStatus(repositoryPath: string, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  const result = await git(root, ['status', '--porcelain=v2', '--branch', '--untracked-files=all'], operation);
  const branch = await git(root, ['branch', '--show-current'], operation);
  const lines = result.stdout.split(/\r?\n/).filter(Boolean);
  return { repository: root, branch: branch.stdout.trim() || null, entries: lines, truncated: false };
}

export async function getGitDiff(repositoryPath: string, staged: boolean, paths: string[], operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  for (const item of paths) validateRepoPathspec(item);
  const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3'];
  if (staged) args.push('--cached');
  args.push('--');
  args.push(...paths);
  const result = await git(root, args, operation);
  return { repository: root, staged, paths, diff: result.stdout, truncated: result.truncated };
}

export async function getGitLog(repositoryPath: string, limit: number, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new DevelopmentToolError('INVALID_LIMIT');
  const format = '%H%x1f%h%x1f%an%x1f%aI%x1f%s';
  const result = await git(root, ['log', '-n', String(limit), '--date=iso-strict', '--format=' + format], operation);
  const commits = result.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
    const [hash, shortHash, author, date, ...subject] = line.split('\x1f');
    return { hash, shortHash, author, date, subject: subject.join('\x1f') };
  });
  return { repository: root, commits };
}

export async function getGitBranches(repositoryPath: string, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  const current = (await git(root, ['branch', '--show-current'], operation)).stdout.trim();
  const result = await git(root, ['for-each-ref', '--format=%(refname:short)%09%(objectname:short)%09%(upstream:short)', 'refs/heads'], operation);
  const branches = result.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
    const [name, commit, upstream] = line.split('\t');
    return { name, commit, upstream: upstream || null, current: name === current };
  });
  return { repository: root, current: current || null, branches };
}

export async function createGitBranch(repositoryPath: string, branchName: string, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  validateBranchName(branchName);
  operation.markSideEffectStarted();
  const result = await git(root, ['branch', '--', branchName], operation);
  operation.markSideEffectCompleted();
  return { repository: root, branch: branchName, created: true, output: result.stdout.trim() };
}

export async function switchGitBranch(repositoryPath: string, branchName: string, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  validateBranchName(branchName);
  operation.markSideEffectStarted();
  const result = await git(root, ['switch', '--', branchName], operation);
  operation.markSideEffectCompleted();
  return { repository: root, branch: branchName, switched: true, output: result.stdout.trim() };
}

export async function deleteGitBranch(repositoryPath: string, branchName: string, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  validateBranchName(branchName);
  const current = (await git(root, ['branch', '--show-current'], operation)).stdout.trim();
  if (current === branchName) throw new DevelopmentToolError('CANNOT_DELETE_CURRENT_BRANCH');
  operation.markSideEffectStarted();
  const result = await git(root, ['branch', '-d', '--', branchName], operation);
  operation.markSideEffectCompleted();
  return { repository: root, branch: branchName, deleted: true, output: result.stdout.trim() };
}

async function validateExactStagePaths(root: string, paths: string[]): Promise<void> {
  for (const item of paths) {
    validateRepoPathspec(item);
    const target = path.resolve(root, item);
    const relative = path.relative(root, target);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new DevelopmentToolError('INVALID_GIT_PATH');
    try { if ((await lstat(target)).isDirectory()) throw new DevelopmentToolError('DIRECTORY_STAGING_NOT_ALLOWED'); }
    catch (error) { if (error instanceof DevelopmentToolError) throw error; if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new DevelopmentToolError('INVALID_GIT_PATH'); }
  }
}

export async function stageGitPaths(repositoryPath: string, paths: string[], operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 100) throw new DevelopmentToolError('INVALID_GIT_PATHS');
  await validateExactStagePaths(root, paths);
  operation.markSideEffectStarted();
  const result = await git(root, ['--literal-pathspecs', 'add', '--', ...paths], operation);
  operation.markSideEffectCompleted();
  return { repository: root, stagedPaths: paths, output: result.stdout.trim() };
}

export async function unstageGitPaths(repositoryPath: string, paths: string[], operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 100) throw new DevelopmentToolError('INVALID_GIT_PATHS');
  await validateExactStagePaths(root, paths);
  operation.markSideEffectStarted();
  const result = await git(root, ['--literal-pathspecs', 'restore', '--staged', '--', ...paths], operation);
  operation.markSideEffectCompleted();
  return { repository: root, unstagedPaths: paths, output: result.stdout.trim() };
}

export async function createGitCommit(repositoryPath: string, message: string, operation: OperationContext) {
  const root = await repoRoot(repositoryPath, operation);
  if (!message.trim() || message.length > 10_000 || message.includes('\0')) throw new DevelopmentToolError('INVALID_COMMIT_MESSAGE');
  const staged = await capture(GIT_EXECUTABLE, ['diff', '--cached', '--quiet'], root, operation);
  if (staged.exitCode === 0) throw new DevelopmentToolError('NOTHING_STAGED');
  if (staged.exitCode !== 1) throw new DevelopmentToolError('GIT_COMMAND_FAILED');
  operation.markSideEffectStarted();
  const result = await git(root, ['commit', '-m', message], operation, 90_000);
  operation.markSideEffectCompleted();
  const hash = (await git(root, ['rev-parse', 'HEAD'], operation)).stdout.trim();
  return { repository: root, commit: hash, output: result.stdout.trim() };
}

async function executablePath(name: string, operation: OperationContext): Promise<string | null> {
  const result = process.platform === 'win32'
    ? await capture('where.exe', [name], undefined, operation, 10_000)
    : await capture('which', [name], undefined, operation, 10_000);
  return result.exitCode === 0 ? result.stdout.split(/\r?\n/).find(Boolean) ?? null : null;
}

export async function getDevelopmentEnvironment(operation: OperationContext) {
  if (process.platform === 'win32') {
    const tools = ['node.exe', 'npm.cmd', 'git.exe', 'powershell.exe'];
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const paths: Record<string, string | null> = {};
    for (const tool of tools) paths[tool] = await executablePath(tool, operation);
    const versions: Record<string, string | null> = {};
    for (const [tool, executable, args] of [
      ['node', 'node.exe', ['--version']],
      ['npm', process.execPath, [npmCli, '--version']],
      ['git', 'git.exe', ['--version']],
      ['powershell', 'powershell.exe', ['-NoLogo', '-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()']]
    ] as const) {
      try {
        const result = await capture(executable, [...args], undefined, operation, 15_000);
        versions[tool] = result.exitCode === 0 ? result.stdout.trim() : null;
      } catch { versions[tool] = null; }
    }
    return { paths, versions };
  }

  const tools = ['node', 'npm', 'git', 'pwsh'];
  const paths: Record<string, string | null> = {};
  for (const tool of tools) {
    try { paths[tool] = await executablePath(tool, operation); }
    catch { paths[tool] = null; }
  }
  const versions: Record<string, string | null> = {};
  for (const [tool, executable, args] of [
    ['node', process.execPath, ['--version']],
    ['npm', 'npm', ['--version']],
    ['git', GIT_EXECUTABLE, ['--version']],
    ['powershell', 'pwsh', ['--version']]
  ] as const) {
    try {
      const result = await capture(executable, [...args], undefined, operation, 15_000);
      versions[tool] = result.exitCode === 0 ? result.stdout.trim() : null;
    } catch { versions[tool] = null; }
  }
  return { paths, versions };
}

async function projectRoot(projectPath: string): Promise<string> {
  validateAbsoluteDirectory(projectPath);
  try {
    const root = await realpath(projectPath);
    const info = await stat(root);
    if (!info.isDirectory()) throw new Error('not-directory');
    await access(path.join(root, 'package.json'));
    return root;
  } catch {
    throw new DevelopmentToolError('PACKAGE_JSON_NOT_FOUND');
  }
}

async function packageScripts(root: string): Promise<Record<string, string>> {
  try {
    const packageText = await readFile(path.join(root, 'package.json'), 'utf8');
    const manifest = JSON.parse(packageText) as { scripts?: unknown };
    if (!manifest.scripts || typeof manifest.scripts !== 'object' || Array.isArray(manifest.scripts)) return {};
    const result: Record<string, string> = {};
    for (const [name, value] of Object.entries(manifest.scripts)) if (typeof value === 'string') result[name] = value;
    return result;
  } catch {
    throw new DevelopmentToolError('PACKAGE_JSON_INVALID');
  }
}

export async function listProjectScripts(projectPath: string) {
  const root = await projectRoot(projectPath);
  const scripts = await packageScripts(root);
  return { project: root, scripts };
}

export async function runProjectScript(projectPath: string, scriptName: string, args: string[], operation: OperationContext) {
  const root = await projectRoot(projectPath);
  const scripts = await packageScripts(root);
  if (!Object.prototype.hasOwnProperty.call(scripts, scriptName)) throw new DevelopmentToolError('NPM_SCRIPT_NOT_FOUND');
  if (!scriptName || scriptName.length > 128 || args.length > 64 || args.some((arg) => arg.length > 4096 || arg.includes('\0'))) {
    throw new DevelopmentToolError('INVALID_NPM_ARGUMENTS');
  }
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  try { await access(npmCli); } catch { throw new DevelopmentToolError('NPM_CLI_NOT_FOUND'); }
  operation.markSideEffectStarted();
  const result = await capture(process.execPath, [npmCli, 'run', scriptName, ...(args.length ? ['--', ...args] : [])], root, operation, 90_000);
  operation.markSideEffectCompleted();
  return { project: root, script: scriptName, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr, truncated: result.truncated };
}
