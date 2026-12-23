import { spawnSync } from 'node:child_process';
import { lstat, link, mkdir, open, readFile, rm, rmdir, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = '# RCommander-Managed-Launcher: v1';
const SCRIPT_NAME = 'Start-RCommander.ps1';
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function isGlobalNpmInstall(env) {
  return String(env.npm_config_global ?? env.NPM_CONFIG_GLOBAL ?? '').toLowerCase() === 'true';
}

function hasProductionStartCommand(packageRoot) {
  const cliEntry = join(packageRoot, 'dist', 'cli.js');
  const result = spawnSync(process.execPath, [cliEntry, '--help'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000
  });
  const help = result.stdout ?? '';
  return result.error === undefined
    && result.status === 0
    && help.includes('  start ');
}

function renderLauncher() {
  return [
    MARKER,
    '[CmdletBinding()]',
    'param(',
    '    [Parameter(ValueFromRemainingArguments = $true)]',
    '    [string[]]$Arguments',
    ')',
    '',
    '$ErrorActionPreference = \'Stop\'',
    '$cli = Get-Command -Name \'rcommander\' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1',
    'if ($null -eq $cli) {',
    '    Write-Error \'RCommander CLI was not found on PATH. Open a new PowerShell window or repair the global npm installation.\'',
    '    exit 1',
    '}',
    '& $cli.Source start @Arguments',
    'exit $LASTEXITCODE',
    ''
  ].join('\r\n');
}

function renderLegacyLauncher() {
  return [
    '# ZoneMCP-Managed-Launcher: v1',
    '[CmdletBinding()]',
    'param(',
    '    [Parameter(ValueFromRemainingArguments = $true)]',
    '    [string[]]$Arguments',
    ')',
    '',
    "$ErrorActionPreference = 'Stop'",
    "$cli = Get-Command -Name 'zone-mcp' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1",
    'if ($null -eq $cli) {',
    "    Write-Error 'Zone MCP CLI was not found on PATH. Open a new PowerShell window or repair the global npm installation.'",
    '    exit 1',
    '}',
    '& $cli.Source start @Arguments',
    'exit $LASTEXITCODE',
    ''
  ].join('\r\n');
}

async function cleanupLegacyLauncher(profile) {
  const legacyDirectory = join(profile, 'ZoneMCP');
  const legacyPath = join(legacyDirectory, 'Start-ZoneMCP.ps1');
  try {
    const info = await lstat(legacyPath);
    if (!info.isFile() || info.isSymbolicLink()) return false;
    const existing = await readFile(legacyPath, 'utf8');
    if (existing !== renderLegacyLauncher()) return false;
    await unlink(legacyPath);
    try { await rmdir(legacyDirectory); } catch { /* Preserve non-empty legacy profile directories. */ }
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function assertOrdinaryDirectory(path) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error('Launcher directory is not an ordinary directory.');
  }
}

async function installLauncher(env = process.env, packageRoot = PACKAGE_ROOT) {
  if (process.platform !== 'win32') {
    return { state: 'SKIPPED_NATIVE_CLI' };
  }
  if (!isGlobalNpmInstall(env)) {
    return { state: 'SKIPPED_LOCAL_INSTALL' };
  }
  if (!hasProductionStartCommand(packageRoot)) {
    return { state: 'SKIPPED_RUNTIME_NOT_READY' };
  }

  const profile = resolve(env.USERPROFILE || homedir());
  const profileInfo = await lstat(profile);
  if (!profileInfo.isDirectory() || profileInfo.isSymbolicLink()) {
    throw new Error('User profile path is not an ordinary directory.');
  }

  const directory = join(profile, 'RCommander');
  try {
    await mkdir(directory);
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
  await assertOrdinaryDirectory(directory);

  const destination = join(directory, SCRIPT_NAME);
  const content = renderLauncher();
  let existing;
  try {
    const info = await lstat(destination);
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new Error('Existing launcher path is not an ordinary file.');
    }
    existing = await readFile(destination, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  if (existing === content) {
    await cleanupLegacyLauncher(profile);
    return { state: 'ALREADY_CURRENT', path: destination };
  }
  if (existing !== undefined) {
    return {
      state: existing.startsWith(MARKER)
        ? 'PRESERVED_USER_MODIFIED'
        : 'PRESERVED_UNMANAGED_FILE',
      path: destination
    };
  }

  const temporary = join(directory, SCRIPT_NAME + '.' + process.pid + '.tmp');
  let handle;
  try {
    handle = await open(temporary, 'wx', 0o600);
    await handle.writeFile(content, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;

    try {
      const current = await lstat(destination);
      if (!current.isFile() || current.isSymbolicLink()) {
        throw new Error('Launcher destination changed to a non-regular file.');
      }
      return { state: 'PRESERVED_CONCURRENT_FILE', path: destination };
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }

    try {
      await link(temporary, destination);
    } catch (error) {
      if (error?.code === 'EEXIST') return { state: 'PRESERVED_CONCURRENT_FILE', path: destination };
      throw error;
    }
    const written = await readFile(destination, 'utf8');
    if (written !== content) throw new Error('Launcher read-back verification failed.');
    await cleanupLegacyLauncher(profile);
    return { state: 'CREATED', path: destination };
  } finally {
    if (handle !== undefined) await handle.close().catch(() => undefined);
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await installLauncher();
    if (result.state === 'CREATED') {
      process.stdout.write('Created per-user RCommander PowerShell launcher: ' + result.path + '\n');
    } else if (result.state === 'PRESERVED_USER_MODIFIED' || result.state === 'PRESERVED_UNMANAGED_FILE' || result.state === 'PRESERVED_CONCURRENT_FILE') {
      process.stderr.write('RCommander launcher was not overwritten (' + result.state + '). Review the existing file: ' + result.path + '\n');
    } else if (result.state === 'ALREADY_CURRENT') {
      process.stdout.write('Per-user RCommander PowerShell launcher is already current.\n');
    } else if (result.state === 'SKIPPED_NATIVE_CLI') {
      process.stdout.write('Linux uses the native rcommander CLI; no PowerShell launcher is created.\n');
    } else if (result.state === 'SKIPPED_RUNTIME_NOT_READY') {
      process.stderr.write('Per-user launcher creation is deferred until the production rcommander start command is available.\n');
    }
  } catch {
    process.stderr.write('RCommander could not safely create the per-user PowerShell launcher. Existing files were preserved.\n');
    process.exitCode = 1;
  }
}

export { installLauncher, renderLauncher };
