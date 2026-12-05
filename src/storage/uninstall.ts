import { execFile } from 'node:child_process';
import { lstat, readdir, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { StorageError, type UserDataLocation } from './contracts.js';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from './windows.js';

export const RUNTIME_CREDENTIAL_TARGET = 'ZoneMCP-OpenAI-Tunnel-RuntimeKey';
const OWNED_FILES = new Set([
  'setup-journal.json', 'security-config.json',
  'security-audit.jsonl', 'security-audit.1.jsonl', 'security-audit.2.jsonl',
  'security-audit.3.jsonl', 'security-audit.4.jsonl', 'security-audit.manifest.json'
]);
const OWNED_LOCKS = new Set(['setup-journal.lock', 'security-config.lock', 'security-audit.jsonl.lock']);
const HOST_STATE_FILES = new Set(['host-rendezvous.json', 'host-stop.request']);
const TEMP_PATTERNS = [/^setup-journal\.[0-9a-f-]{36}\.tmp$/i, /^security-config\.json\.[0-9a-f-]{36}\.tmp$/i, /^security-audit\.manifest\.[0-9a-f-]{36}\.tmp$/i];

export interface UninstallItem {
  readonly name: string;
  readonly path: string;
  readonly kind: 'owned-file' | 'owned-lock' | 'host-state' | 'known-temp' | 'launcher-profile' | 'unknown' | 'unsafe';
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
  verifyExternalFile(filePath: string, location: UserDataLocation): Promise<void>;
  protectExternalFile(filePath: string, location: UserDataLocation): Promise<void>;
  tunnelClientRunning(): Promise<boolean>;
  removeFile(filePath: string): Promise<void>;
  removeRoot(root: string): Promise<void>;
  credentialPresent(target: string): Promise<boolean>;
  deleteCredential(target: string): Promise<void>;
}

function launcherProfilePaths(location: UserDataLocation): readonly { name: string; path: string }[] {
  if (location.userProfile === undefined) throw new StorageError('UNINSTALL_PROFILE_UNAVAILABLE', 'The canonical Windows user profile was not resolved.');
  const directory = path.win32.join(location.userProfile, '.config', 'tunnel-client');
  return [
    { name: 'Start-ZoneMcpTunnel.ps1', path: path.win32.join(directory, 'Start-ZoneMcpTunnel.ps1') },
    { name: 'zone-mcp-local.yaml', path: path.win32.join(directory, 'zone-mcp-local.yaml') }
  ];
}

const run = promisify(execFile);
const windowsPlatform: UninstallPlatform = {
  async verifyRoot(location) {
    const expected = path.win32.join(location.localAppData, 'ZoneMCP');
    if (path.win32.normalize(location.root).toLowerCase() !== path.win32.normalize(expected).toLowerCase()) {
      throw new StorageError('UNINSTALL_ROOT_MISMATCH', 'The product data root does not match the canonical ZoneMCP location.');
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
  async verifyExternalFile(filePath, location) {
    const expected = launcherProfilePaths(location).some((item) => path.win32.normalize(item.path).toLowerCase() === path.win32.normalize(filePath).toLowerCase());
    if (!expected) throw new StorageError('UNINSTALL_EXTERNAL_PATH_INVALID', 'The external launcher/profile path is not on the exact product-owned allowlist.');
    await assertNoReparsePoints(filePath);
    const info = await lstat(filePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new StorageError('UNINSTALL_EXTERNAL_FILE_UNSAFE', 'A launcher/profile entry is not a regular file.');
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
  removeRoot: async (root) => { await rmdir(root); },
  async credentialPresent(target) {
    if (process.platform !== 'win32' || target !== RUNTIME_CREDENTIAL_TARGET) throw new StorageError('UNINSTALL_CREDENTIAL_UNAVAILABLE', 'Only the exact ZoneMCP generic credential target can be inspected on Windows.');
    const script = String.raw`$ErrorActionPreference = 'Stop'
$definition = 'using System; using System.Runtime.InteropServices; public static class ZoneMcpCredentialApi { [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential); [DllImport("Advapi32.dll", EntryPoint="CredFree")] public static extern void CredFree(IntPtr credential); }'
Add-Type -TypeDefinition $definition
$target = $env:ZONE_MCP_CREDENTIAL_TARGET
if ($target -ne 'ZoneMCP-OpenAI-Tunnel-RuntimeKey') { throw 'Credential target mismatch' }
$pointer = [IntPtr]::Zero
$present = [ZoneMcpCredentialApi]::CredRead($target, 1, 0, [ref]$pointer)
if (-not $present) { $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error(); if ($code -ne 1168) { throw "Credential lookup failed with Win32 error $code" } }
if ($pointer -ne [IntPtr]::Zero) { [ZoneMcpCredentialApi]::CredFree($pointer) }
[pscustomobject]@{ present = $present } | ConvertTo-Json -Compress`;
    const result = await run('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024, env: { ...process.env, ZONE_MCP_CREDENTIAL_TARGET: target } });
    const parsed = JSON.parse(result.stdout.trim()) as { present?: unknown };
    if (typeof parsed.present !== 'boolean') throw new Error('Credential lookup result invalid');
    return parsed.present;
  },
  async deleteCredential(target) {
    if (process.platform !== 'win32' || target !== RUNTIME_CREDENTIAL_TARGET) throw new StorageError('UNINSTALL_CREDENTIAL_TARGET_INVALID', 'Only the exact ZoneMCP generic credential target can be deleted.');
    const script = String.raw`$ErrorActionPreference = 'Stop'
$definition = 'using System; using System.Runtime.InteropServices; public static class ZoneMcpCredentialApi { [DllImport("Advapi32.dll", EntryPoint="CredDeleteW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredDelete(string target, uint type, uint flags); }'
Add-Type -TypeDefinition $definition
$target = $env:ZONE_MCP_CREDENTIAL_TARGET
if ($target -ne 'ZoneMCP-OpenAI-Tunnel-RuntimeKey') { throw 'Credential target mismatch' }
if (-not [ZoneMcpCredentialApi]::CredDelete($target, 1, 0)) { $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error(); if ($code -ne 1168) { throw "Credential deletion failed with Win32 error $code" } }`;
    await run('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024, env: { ...process.env, ZONE_MCP_CREDENTIAL_TARGET: target } });
  }
};

async function assertNoBlockingProductEntries(location: UserDataLocation): Promise<void> {
  for (const name of await readdir(location.root)) {
    if (classify(name) !== 'owned-file') {
      throw new StorageError('UNINSTALL_CONCURRENT_ENTRY', 'A lock, Host marker, temporary file or unknown entry appeared during uninstall.');
    }
  }
}

function classify(name: string): UninstallItem['kind'] {
  if (OWNED_FILES.has(name)) return 'owned-file';
  if (OWNED_LOCKS.has(name)) return 'owned-lock';
  if (HOST_STATE_FILES.has(name)) return 'host-state';
  if (TEMP_PATTERNS.some((pattern) => pattern.test(name))) return 'known-temp';
  return 'unknown';
}

export async function inspectUninstallAt(
  location: UserDataLocation,
  options: { platform?: UninstallPlatform; checkCredential?: boolean; installationId?: string } = {}
): Promise<UninstallInventory> {
  const platform = options.platform ?? windowsPlatform;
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
        const target = path.win32.join(location.root, name);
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
          await platform.verifyFile(target, location);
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
    catch { blockers.push('The exact ZoneMCP credential target could not be inspected.'); }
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
  const platform = options.platform ?? windowsPlatform;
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
    try {
      if (item.kind === 'launcher-profile') {
        if (await platform.tunnelClientRunning()) throw new Error('External tunnel-client became active during uninstall.');
        await platform.verifyExternalFile(item.path, location);
        await platform.protectExternalFile(item.path, location);
        await platform.verifyFile(item.path, location);
        if (await platform.tunnelClientRunning()) throw new Error('External tunnel-client became active before launcher/profile deletion.');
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
    if (remaining.length === 0) {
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