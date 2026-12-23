import { execFile } from 'node:child_process';
import { lstat, readFile, readdir, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { MANAGED_STORAGE_DIRECTORIES, StorageError, type UserDataLocation } from './contracts.js';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from './platform.js';
import { getSecretProvider } from '../secrets/index.js';

export const RUNTIME_CREDENTIAL_TARGET = 'ZoneMCP-OpenAI-Tunnel-RuntimeKey';
const OWNED_FILES = new Set([
  'setup-journal.json', 'security-config.json',
  'security-audit.jsonl', 'security-audit.1.jsonl', 'security-audit.2.jsonl',
  'security-audit.3.jsonl', 'security-audit.4.jsonl', 'security-audit.manifest.json'
]);
const OWNED_DIRECTORIES = new Set<string>(MANAGED_STORAGE_DIRECTORIES);
const CONFIG_ROOT_FILES = new Set(['security-config.json', 'mcp.json']);
const CONFIG_ROOT_DIRECTORIES = new Set(['tunnel-client']);
const OWNED_LOCKS = new Set(['setup-journal.lock', 'security-config.lock', 'security-audit.jsonl.lock']);
const HOST_STATE_FILES = new Set(['host-rendezvous.json', 'host-stop.request']);
const TEMP_PATTERNS = [/^setup-journal\.[0-9a-f-]{36}\.tmp$/i, /^security-config\.json\.[0-9a-f-]{36}\.tmp$/i, /^security-audit\.manifest\.[0-9a-f-]{36}\.tmp$/i];

export interface UninstallItem {
  readonly name: string;
  readonly path: string;
  readonly kind: 'owned-file' | 'owned-directory' | 'owned-lock' | 'host-state' | 'known-temp' | 'launcher-profile' | 'unknown' | 'unsafe';
  readonly state: 'PRESENT' | 'BLOCKED' | 'MISSING';
  readonly requiresAclProtection?: boolean;
}
export interface UninstallInventory {
  readonly root: string;
  readonly rootExists: boolean;
  readonly tunnelClientRunning: boolean | 'NOT_CHECKED';
  readonly installationId?: string;
  readonly items: readonly UninstallItem[];
  readonly credentialTarget: typeof RUNTIME_CREDENTIAL_TARGET;
  readonly credentialPresent: 'PRESENT' | 'ABSENT' | 'NOT_CHECKED';
  readonly canDeleteProductData: boolean;
  readonly blockers: readonly string[];
}
export interface UninstallPlatform {
  verifyRoot(location: UserDataLocation): Promise<void>;
  verifyFile(filePath: string, location: UserDataLocation): Promise<void>;
  verifyDirectory(directoryPath: string, location: UserDataLocation): Promise<void>;
  verifyExternalFile(filePath: string, location: UserDataLocation): Promise<void>;
  protectExternalFile(filePath: string, location: UserDataLocation): Promise<void>;
  tunnelClientRunning(): Promise<boolean>;
  removeFile(filePath: string): Promise<void>;
  removeDirectory(directoryPath: string): Promise<void>;
  removeRoot(root: string): Promise<void>;
  credentialPresent(target: string): Promise<boolean>;
  deleteCredential(target: string): Promise<void>;
}

function launcherProfilePaths(location: UserDataLocation): readonly { name: string; path: string }[] {
  if (location.platform === 'linux') return [];
  if (location.userProfile === undefined) throw new StorageError('UNINSTALL_PROFILE_UNAVAILABLE', 'The canonical Windows user profile was not resolved.');
  const directory = path.win32.join(location.userProfile, '.config', 'tunnel-client');
  return [
    { name: 'Start-RCommander.ps1', path: path.win32.join(location.userProfile, 'RCommander', 'Start-RCommander.ps1') },
    { name: 'Start-RCommanderTunnel.ps1', path: path.win32.join(directory, 'Start-RCommanderTunnel.ps1') },
    { name: 'zone-mcp-local.yaml', path: path.win32.join(directory, 'zone-mcp-local.yaml') }
  ];
}

const run = promisify(execFile);
export async function verifyManagedLauncherContent(filePath: string): Promise<void> {
  const expected = [
    '# RCommander-Managed-Launcher: v1',
    '[CmdletBinding()]',
    'param(',
    '    [Parameter(ValueFromRemainingArguments = $true)]',
    '    [string[]]$Arguments',
    ')',
    '',
    "$ErrorActionPreference = 'Stop'",
    "$cli = Get-Command -Name 'rcommander' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1",
    'if ($null -eq $cli) {',
    "    Write-Error 'RCommander CLI was not found on PATH. Open a new PowerShell window or repair the global npm installation.'",
    '    exit 1',
    '}',
    '& $cli.Source start @Arguments',
    'exit $LASTEXITCODE',
    ''
  ].join('\r\n');
  const actual = await readFile(filePath, 'utf8');
  if (actual !== expected) {
    throw new StorageError('UNINSTALL_EXTERNAL_FILE_MODIFIED', 'The per-user RCommander launcher was modified; it is preserved during product uninstall.');
  }
}

const linuxPlatform: UninstallPlatform = {
  async verifyRoot(location) {
    if (process.platform !== 'linux' || !location.xdgPaths || path.resolve(location.root) !== path.resolve(location.xdgPaths.data)) {
      throw new StorageError('UNINSTALL_ROOT_MISMATCH', 'The Linux product root does not match its canonical XDG data location.');
    }
    await assertNoReparsePoints(location.root);
    let info;
    try { info = await lstat(location.root); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('UNINSTALL_ROOT_UNSAFE', 'The Linux product root is not a regular directory.');
    await verifyAcl(location.root, 'directory', location.userSid);
  },
  async verifyFile(filePath, location) {
    await assertNoReparsePoints(filePath);
    const info = await lstat(filePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new StorageError('UNINSTALL_FILE_UNSAFE', 'A Linux product entry is not a regular file.');
    await verifyAcl(filePath, 'file', location.userSid);
  },
  async verifyDirectory(directoryPath, location) {
    await assertNoReparsePoints(directoryPath);
    const rootInfo = await lstat(directoryPath);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new StorageError('UNINSTALL_DIRECTORY_UNSAFE', 'A Linux product entry is not a regular directory.');
    await verifyAcl(directoryPath, 'directory', location.userSid);
    const pending = [directoryPath];
    while (pending.length) {
      const current = pending.pop()!;
      for (const name of await readdir(current)) {
        if (/\.(?:lock|tmp|pid)$/i.test(name)) throw new StorageError('UNINSTALL_DIRECTORY_BUSY', 'A lock, temporary file or process marker exists in a Linux product directory.');
        const child = path.join(current, name);
        await assertNoReparsePoints(child);
        const info = await lstat(child);
        if (info.isSymbolicLink()) throw new StorageError('UNINSTALL_DIRECTORY_UNSAFE', 'A symbolic link exists inside the Linux product directory.');
        if (info.isDirectory()) {
          await verifyAcl(child, 'directory', location.userSid);
          pending.push(child);
        } else if (info.isFile()) {
          await verifyAcl(child, 'file', location.userSid);
        } else {
          throw new StorageError('UNINSTALL_DIRECTORY_UNSAFE', 'A Linux product directory contains an unsupported filesystem entry.');
        }
      }
    }
  },
  async verifyExternalFile() { throw new StorageError('UNINSTALL_EXTERNAL_PATH_INVALID', 'No external launcher/profile paths are managed by the Linux adapter yet.'); },
  async protectExternalFile() { throw new StorageError('UNINSTALL_EXTERNAL_PATH_INVALID', 'No external launcher/profile paths are managed by the Linux adapter yet.'); },
  async tunnelClientRunning() {
    if (process.platform !== 'linux') throw new StorageError('UNINSTALL_PROCESS_CHECK_UNAVAILABLE', 'The Linux process check is unavailable.');
    for (const entry of await readdir('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const name = (await readFile(path.join('/proc', entry, 'comm'), 'utf8')).trim();
        if (name === 'tunnel-client') return true;
      } catch { /* Process exited or proc entry is not readable; retry is performed by caller. */ }
    }
    return false;
  },
  removeFile: async (filePath) => { await rm(filePath, { force: false, recursive: false }); },
  removeDirectory: async (directoryPath) => { await rm(directoryPath, { force: false, recursive: true }); },
  removeRoot: async (root) => { await rmdir(root); },
  credentialPresent: async (target) => getSecretProvider().has(target, 'runtime'),
  deleteCredential: async (target) => getSecretProvider().delete(target, 'runtime')
};

const windowsPlatform: UninstallPlatform = {
  async verifyRoot(location) {
    const expected = path.win32.join(location.userProfile ?? '', '.RCommander');
    if (path.win32.normalize(location.root).toLowerCase() !== path.win32.normalize(expected).toLowerCase()) {
      throw new StorageError('UNINSTALL_ROOT_MISMATCH', 'The product data root does not match the canonical RCommander location.');
    }
    await assertNoReparsePoints(location.root);
    const info = await lstat(location.root);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('UNINSTALL_ROOT_UNSAFE', 'The product data root is not a regular directory.');
    await verifyAcl(location.root, 'directory', location.userSid);
  },
  async verifyFile(filePath, location) {
    await assertNoReparsePoints(filePath);
    const info = await lstat(filePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new StorageError('UNINSTALL_FILE_UNSAFE', 'A product data entry is not a regular file.');
    await verifyAcl(filePath, 'file', location.userSid);
  },
  async verifyDirectory(directoryPath, location) {
    await assertNoReparsePoints(directoryPath);
    const rootInfo = await lstat(directoryPath);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new StorageError('UNINSTALL_DIRECTORY_UNSAFE', 'A managed product entry is not a regular directory.');
    await verifyAcl(directoryPath, 'directory', location.userSid);
    const pending = [directoryPath];
    while (pending.length > 0) {
      const current = pending.pop()!;
      for (const name of await readdir(current)) {
        const child = path.win32.join(current, name);
        await assertNoReparsePoints(child);
        const info = await lstat(child);
        if (info.isSymbolicLink()) throw new StorageError('UNINSTALL_DIRECTORY_UNSAFE', 'A reparse point exists inside a managed product directory.');
        if (info.isDirectory()) pending.push(child);
        else if (!info.isFile()) throw new StorageError('UNINSTALL_DIRECTORY_UNSAFE', 'A managed product directory contains an unsupported filesystem entry.');
      }
    }
  },
  async verifyExternalFile(filePath, location) {
    const expected = launcherProfilePaths(location).some((item) => path.win32.normalize(item.path).toLowerCase() === path.win32.normalize(filePath).toLowerCase());
    if (!expected) throw new StorageError('UNINSTALL_EXTERNAL_PATH_INVALID', 'The external launcher/profile path is not on the exact product-owned allowlist.');
    await assertNoReparsePoints(filePath);
    const info = await lstat(filePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new StorageError('UNINSTALL_EXTERNAL_FILE_UNSAFE', 'A launcher/profile entry is not a regular file.');
    const managedLauncher = path.win32.normalize(filePath).toLowerCase() === path.win32.normalize(path.win32.join(location.userProfile!, 'RCommander', 'Start-RCommander.ps1')).toLowerCase();
    if (managedLauncher) await verifyManagedLauncherContent(filePath);
  },
  async protectExternalFile(filePath, location) {
    await this.verifyExternalFile(filePath, location);
    await applyAndVerifyAcl(filePath, 'file', location.userSid);
    await verifyAcl(filePath, 'file', location.userSid);
  },
  async tunnelClientRunning() {
    if (process.platform !== 'win32') throw new StorageError('UNINSTALL_PROCESS_CHECK_UNAVAILABLE', 'The external tunnel-client process check is available only on Windows.');
    const result = await run('tasklist.exe', ['/FI', 'IMAGENAME eq tunnel-client.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024
    });
    return result.stdout.split(/\r?\n/).some((line) => line.toLowerCase().startsWith('"tunnel-client.exe"'));
  },
  removeFile: async (filePath) => { await rm(filePath, { force: false, recursive: false }); },
  removeDirectory: async (directoryPath) => { await rm(directoryPath, { force: false, recursive: true }); },
  removeRoot: async (root) => { await rmdir(root); },
  async credentialPresent(target) {
    if (process.platform !== 'win32' || target !== RUNTIME_CREDENTIAL_TARGET) throw new StorageError('UNINSTALL_CREDENTIAL_UNAVAILABLE', 'Only the exact RCommander generic credential target can be inspected on Windows.');
    const script = String.raw`$ErrorActionPreference = 'Stop'
$definition = 'using System; using System.Runtime.InteropServices; public static class RCommanderCredentialApi { [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential); [DllImport("Advapi32.dll", EntryPoint="CredFree")] public static extern void CredFree(IntPtr credential); }'
Add-Type -TypeDefinition $definition
$target = $env:RCOMMANDER_CREDENTIAL_TARGET
if ($target -ne 'ZoneMCP-OpenAI-Tunnel-RuntimeKey') { throw 'Credential target mismatch' }
$pointer = [IntPtr]::Zero
$present = [RCommanderCredentialApi]::CredRead($target, 1, 0, [ref]$pointer)
if (-not $present) { $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error(); if ($code -ne 1168) { throw "Credential lookup failed with Win32 error $code" } }
if ($pointer -ne [IntPtr]::Zero) { [RCommanderCredentialApi]::CredFree($pointer) }
[pscustomobject]@{ present = $present } | ConvertTo-Json -Compress`;
    const result = await run('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024, env: { ...process.env, RCOMMANDER_CREDENTIAL_TARGET: target } });
    const parsed = JSON.parse(result.stdout.trim()) as { present?: unknown };
    if (typeof parsed.present !== 'boolean') throw new Error('Credential lookup result invalid');
    return parsed.present;
  },
  async deleteCredential(target) {
    if (process.platform !== 'win32' || target !== RUNTIME_CREDENTIAL_TARGET) throw new StorageError('UNINSTALL_CREDENTIAL_TARGET_INVALID', 'Only the exact RCommander generic credential target can be deleted.');
    const script = String.raw`$ErrorActionPreference = 'Stop'
$definition = 'using System; using System.Runtime.InteropServices; public static class RCommanderCredentialApi { [DllImport("Advapi32.dll", EntryPoint="CredDeleteW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredDelete(string target, uint type, uint flags); }'
Add-Type -TypeDefinition $definition
$target = $env:RCOMMANDER_CREDENTIAL_TARGET
if ($target -ne 'ZoneMCP-OpenAI-Tunnel-RuntimeKey') { throw 'Credential target mismatch' }
if (-not [RCommanderCredentialApi]::CredDelete($target, 1, 0)) { $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error(); if ($code -ne 1168) { throw "Credential deletion failed with Win32 error $code" } }`;
    await run('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024, env: { ...process.env, RCOMMANDER_CREDENTIAL_TARGET: target } });
  }
};

export async function isRuntimeCredentialPresent(): Promise<boolean> {
  return getSecretProvider().has(RUNTIME_CREDENTIAL_TARGET, 'runtime');
}

async function assertNoBlockingConfigEntries(location: UserDataLocation): Promise<void> {
  if (location.platform !== 'linux' || !location.xdgPaths) return;
  let entries: string[];
  try { entries = await readdir(location.xdgPaths.config); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  for (const name of entries) {
    if (/\.(?:lock|tmp|pid)$/i.test(name) || (!CONFIG_ROOT_FILES.has(name) && !CONFIG_ROOT_DIRECTORIES.has(name))) {
      throw new StorageError('UNINSTALL_CONFIG_ENTRY_UNKNOWN', 'An unknown, locked or transient entry exists in the Linux XDG config root.');
    }
  }
}

async function assertNoBlockingProductEntries(location: UserDataLocation): Promise<void> {
  let entries: string[];
  try { entries = await readdir(location.root); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  for (const name of entries) {
    const kind = classify(name);
    if (kind !== 'owned-file' && kind !== 'owned-directory') {
      throw new StorageError('UNINSTALL_CONCURRENT_ENTRY', 'A lock, Host marker, temporary file or unknown entry appeared during uninstall.');
    }
  }
  await assertNoBlockingConfigEntries(location);
}

function classify(name: string): UninstallItem['kind'] {
  if (OWNED_FILES.has(name)) return 'owned-file';
  if (OWNED_DIRECTORIES.has(name)) return 'owned-directory';
  if (OWNED_LOCKS.has(name)) return 'owned-lock';
  if (HOST_STATE_FILES.has(name)) return 'host-state';
  if (TEMP_PATTERNS.some((pattern) => pattern.test(name))) return 'known-temp';
  return 'unknown';
}

export async function inspectUninstallAt(
  location: UserDataLocation,
  options: { platform?: UninstallPlatform; checkCredential?: boolean; installationId?: string } = {}
): Promise<UninstallInventory> {
  const platform = options.platform ?? (location.platform === 'linux' ? linuxPlatform : windowsPlatform);
  const blockers: string[] = [];
  const items: UninstallItem[] = [];
  let rootExists = false;
  let tunnelClientRunning: UninstallInventory['tunnelClientRunning'] = 'NOT_CHECKED';
  let credentialPresent: UninstallInventory['credentialPresent'] = 'NOT_CHECKED';

  try {
    await lstat(location.root);
    rootExists = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') blockers.push('The canonical product root could not be inspected.');
  }

  if (rootExists) {
    try {
      await platform.verifyRoot(location);
      for (const name of await readdir(location.root)) {
        const target = location.platform === 'linux' ? path.posix.join(location.root, name) : path.win32.join(location.root, name);
        const kind = classify(name);
        if (kind === 'unknown') {
          items.push({ name, path: target, kind, state: 'BLOCKED' });
          blockers.push('Unrecognized entry preserved: ' + name);
          continue;
        }
        if (kind === 'owned-lock' || kind === 'host-state' || kind === 'known-temp') {
          items.push({ name, path: target, kind, state: 'BLOCKED' });
          const reason = kind === 'owned-lock' ? 'Writer lock requires manual recovery: '
            : kind === 'host-state' ? 'Host lifecycle marker exists; stop and verify the Host before cleanup: '
              : 'Temporary/orphaned file requires manual review: ';
          blockers.push(reason + name);
          continue;
        }
        try {
          if (kind === 'owned-directory') await platform.verifyDirectory(target, location);
          else await platform.verifyFile(target, location);
          items.push({ name, path: target, kind, state: 'PRESENT' });
        } catch {
          items.push({ name, path: target, kind: 'unsafe', state: 'BLOCKED' });
          blockers.push('Unsafe product entry preserved: ' + name);
        }
      }
    } catch {
      blockers.push('Canonical product root or its protected ACL could not be verified.');
    }
  }

  if (location.platform === 'linux' && location.xdgPaths?.config) {
    try {
      tunnelClientRunning = await linuxPlatform.tunnelClientRunning();
      if (tunnelClientRunning) blockers.push('The Linux tunnel-client process is running; stop it before removing XDG product data.');
    } catch {
      tunnelClientRunning = 'NOT_CHECKED';
      blockers.push('The Linux tunnel-client process state could not be verified.');
    }
    const configRoot = location.xdgPaths.config;
    try {
      await lstat(configRoot);
      try {
        await assertNoBlockingConfigEntries(location);
        await linuxPlatform.verifyDirectory(configRoot, location);
        items.push({ name: 'xdg-config', path: configRoot, kind: 'owned-directory', state: 'PRESENT' });
      } catch {
        items.push({ name: 'xdg-config', path: configRoot, kind: 'unsafe', state: 'BLOCKED' });
        blockers.push('The XDG config directory is unsafe and was preserved.');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') blockers.push('The XDG config directory could not be inspected.');
    }
  }

  let launcherPaths: readonly { name: string; path: string }[] = [];
  try { launcherPaths = launcherProfilePaths(location); }
  catch { blockers.push('The canonical user profile was not resolved; launcher/profile cleanup is blocked.'); }
  if (launcherPaths.length > 0) {
    const present: { name: string; path: string }[] = [];
    for (const item of launcherPaths) {
      try {
        await platform.verifyExternalFile(item.path, location);
        present.push(item);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        items.push({ ...item, kind: 'unsafe', state: 'BLOCKED' });
        blockers.push('Unsafe or unrecognized launcher/profile path preserved: ' + item.name);
      }
    }
    if (present.length > 0) {
      try { tunnelClientRunning = await platform.tunnelClientRunning(); }
      catch { blockers.push('The external tunnel-client process state could not be verified.'); }
      for (const item of present) {
        if (tunnelClientRunning !== false) {
          items.push({ ...item, kind: 'launcher-profile', state: 'BLOCKED', requiresAclProtection: true });
          blockers.push(tunnelClientRunning === true
            ? 'tunnel-client.exe is running; stop the external process before launcher/profile cleanup: ' + item.name
            : 'tunnel-client.exe state is unknown; launcher/profile cleanup is blocked: ' + item.name);
        } else {
          items.push({ ...item, kind: 'launcher-profile', state: 'PRESENT', requiresAclProtection: true });
        }
      }
    }
  }

  if (options.checkCredential === true) {
    try { credentialPresent = await platform.credentialPresent(RUNTIME_CREDENTIAL_TARGET) ? 'PRESENT' : 'ABSENT'; }
    catch { blockers.push('The exact RCommander credential target could not be inspected.'); }
  }

  return {
    root: location.root,
    rootExists,
    tunnelClientRunning,
    ...(options.installationId === undefined ? {} : { installationId: options.installationId }),
    items,
    credentialTarget: RUNTIME_CREDENTIAL_TARGET,
    credentialPresent,
    canDeleteProductData: blockers.length === 0,
    blockers
  };
}

export async function inspectUninstall(options: { checkCredential?: boolean } = {}): Promise<UninstallInventory> {
  const location = await resolveUserDataLocation();
  return inspectUninstallAt(location, options);
}

export async function uninstallProductDataAt(
  location: UserDataLocation,
  options: { confirmed: boolean; deleteRuntimeCredential?: boolean; platform?: UninstallPlatform }
): Promise<{ deleted: readonly string[]; credentialDeleted: boolean; remaining: readonly string[] }> {
  if (options.confirmed !== true) throw new StorageError('UNINSTALL_CONFIRMATION_REQUIRED', 'Product data deletion requires an explicit confirmation flag.');
  const platform = options.platform ?? (location.platform === 'linux' ? linuxPlatform : windowsPlatform);
  const inventory = await inspectUninstallAt(location, { platform, checkCredential: options.deleteRuntimeCredential === true });
  if (!inventory.canDeleteProductData) throw new StorageError('UNINSTALL_BLOCKED', 'Product data deletion is blocked; unknown, locked, active-Host, active-tunnel or unsafe entries were preserved.');
  const deleted: string[] = [];
  const remaining: string[] = [];
  const hasLauncherProfile = inventory.items.some((item) => item.kind === 'launcher-profile');
  if (hasLauncherProfile && await platform.tunnelClientRunning()) {
    throw new StorageError('UNINSTALL_BLOCKED', 'The external tunnel-client became active after inventory; no deletion was started.');
  }
  const orderedItems = [...inventory.items].sort((left, right) => Number(right.kind === 'launcher-profile') - Number(left.kind === 'launcher-profile'));
  for (const item of orderedItems) {
    if (item.state !== 'PRESENT') continue;
    if (location.platform === 'linux' && await platform.tunnelClientRunning()) {
      remaining.push(item.path);
      break;
    }
    try {
      if (item.kind === 'launcher-profile') {
        if (await platform.tunnelClientRunning()) throw new Error('External tunnel-client became active during uninstall.');
        await platform.verifyExternalFile(item.path, location);
        await platform.protectExternalFile(item.path, location);
        await platform.verifyFile(item.path, location);
        if (await platform.tunnelClientRunning()) throw new Error('External tunnel-client became active before launcher/profile deletion.');
      } else if (item.kind === 'owned-directory') {
        if ((hasLauncherProfile || item.name === 'xdg-config') && await platform.tunnelClientRunning()) throw new Error('External tunnel-client became active during uninstall.');
        await platform.verifyRoot(location);
        await assertNoBlockingProductEntries(location);
        await platform.verifyDirectory(item.path, location);
        await platform.removeDirectory(item.path);
        deleted.push(item.name);
        continue;
      } else {
        if (hasLauncherProfile && await platform.tunnelClientRunning()) throw new Error('External tunnel-client became active during uninstall.');
        await platform.verifyRoot(location);
        await assertNoBlockingProductEntries(location);
        await platform.verifyFile(item.path, location);
      }
      await platform.removeFile(item.path);
      deleted.push(item.name);
    } catch {
      remaining.push(item.path);
    }
  }
  if (inventory.rootExists) {
    if (remaining.length === 0 && location.platform === 'linux' && await platform.tunnelClientRunning()) {
      remaining.push(location.root);
    } else if (remaining.length === 0) {
      try { await platform.verifyRoot(location); await assertNoBlockingProductEntries(location); await platform.removeRoot(location.root); }
      catch { remaining.push(location.root); }
    } else {
      remaining.push(location.root);
    }
  }
  let credentialDeleted = false;
  if (options.deleteRuntimeCredential === true) {
    if (inventory.credentialPresent === 'PRESENT') {
      try { await platform.deleteCredential(RUNTIME_CREDENTIAL_TARGET); credentialDeleted = true; }
      catch { remaining.push('Credential Manager target: ' + RUNTIME_CREDENTIAL_TARGET); }
    } else if (inventory.credentialPresent === 'NOT_CHECKED') {
      remaining.push('Credential Manager target could not be verified: ' + RUNTIME_CREDENTIAL_TARGET);
    }
  }
  return { deleted, credentialDeleted, remaining };
}

export async function uninstallProductData(options: { confirmed: boolean; deleteRuntimeCredential?: boolean }): Promise<{ deleted: readonly string[]; credentialDeleted: boolean; remaining: readonly string[] }> {
  const location = await resolveUserDataLocation();
  return uninstallProductDataAt(location, options);
}