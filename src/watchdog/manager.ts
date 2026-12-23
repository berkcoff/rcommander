import { execFile, spawn } from 'node:child_process';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WATCHDOG_CONFIG, type WatchdogConfig } from './contracts.js';

const execFileAsync = promisify(execFile);
export interface WatchdogManagerStatus {
  enabled: boolean;
  daemon: 'RUNNING' | 'STOPPED' | 'STALE' | 'UNKNOWN';
  pid?: number;
  lastState?: string;
  lastCheckedAt?: string;
}
const root = path.join(homedir(), '.RCommander');
const configPath = path.join(root, 'config', 'watchdog.json');
const lockPath = path.join(root, 'state', 'watchdog.lock');
const statusPath = path.join(root, 'state', 'watchdog-status.json');
const stopPath = path.join(root, 'state', 'watchdog.stop');
const logPath = path.join(root, 'logs', 'tunnel-watchdog.log');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
async function assertManagedDirectory(directory: string): Promise<void> {
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Watchdog storage directory is unsafe.');
}
async function assertRegularFile(filePath: string, optional = false): Promise<boolean> {
  try {
    const info = await lstat(filePath);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Watchdog managed file is unsafe.');
    return true;
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
async function verifyStorage(): Promise<void> {
  await assertManagedDirectory(root);
  await assertManagedDirectory(path.join(root, 'config'));
  await assertManagedDirectory(path.join(root, 'state'));
  await assertManagedDirectory(path.join(root, 'logs'));
}
export async function readWatchdogConfig(): Promise<WatchdogConfig> {
  await verifyStorage();
  if (!(await assertRegularFile(configPath, true))) return DEFAULT_WATCHDOG_CONFIG;
  let value: unknown;
  try { value = JSON.parse(await readFile(configPath, 'utf8')) as unknown; }
  catch { throw new Error('Watchdog configuration is malformed; it was preserved.'); }
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.enabled !== 'boolean' ||
      Object.keys(value).some((key) => key !== 'schemaVersion' && key !== 'enabled')) {
    throw new Error('Watchdog configuration failed strict schema validation; it was preserved.');
  }
  return { ...DEFAULT_WATCHDOG_CONFIG, enabled: value.enabled };
}
export async function writeWatchdogEnabled(enabled: boolean): Promise<void> {
  await verifyStorage();
  await assertRegularFile(configPath, true);
  const temporary = configPath + '.' + process.pid + '.tmp';
  await writeFile(temporary, JSON.stringify({ schemaVersion: 1, enabled }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try { await rename(temporary, configPath); }
  catch (error) { await unlink(temporary).catch(() => undefined); throw error; }
}

interface LockRecord { schemaVersion: 1; pid: number; nonce: string; startedAt: string; }
async function readLock(): Promise<LockRecord | undefined> {
  if (!(await assertRegularFile(lockPath, true))) return undefined;
  try {
    const value: unknown = JSON.parse(await readFile(lockPath, 'utf8'));
    if (!isRecord(value) || value.schemaVersion !== 1 || !Number.isSafeInteger(value.pid) ||
        typeof value.nonce !== 'string' || typeof value.startedAt !== 'string' || !Number.isFinite(Date.parse(value.startedAt))) return undefined;
    return value as unknown as LockRecord;
  } catch { return undefined; }
}
function isProcessAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}
async function verifyDaemonIdentity(lock: LockRecord): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  const command = [
    "$p=Get-CimInstance Win32_Process -Filter 'ProcessId=" + lock.pid + "' -ErrorAction SilentlyContinue",
    "if($null -eq $p -or $p.Name -ine 'node.exe' -or $p.CommandLine -notmatch 'watchdog[\\\\/]runner\\.js'){exit 3}",
    "$actual=if($p.CreationDate -is [string]){[Management.ManagementDateTimeConverter]::ToDateTime($p.CreationDate).ToUniversalTime()}else{$p.CreationDate.ToUniversalTime()}",
    "$expected=[DateTime]::Parse('" + lock.startedAt + "').ToUniversalTime()",
    "if([Math]::Abs(($actual-$expected).TotalSeconds) -gt 10){exit 4}",
    "exit 0"
  ].join(';');
  try {
    await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8', windowsHide: true, timeout: 8_000, maxBuffer: 8 * 1024
    });
    return true;
  } catch { return false; }
}

export async function getWatchdogManagerStatus(): Promise<WatchdogManagerStatus> {
  const config = await readWatchdogConfig();
  const lockFileExists = await assertRegularFile(lockPath, true);
  if (!lockFileExists) return { enabled: config.enabled, daemon: 'STOPPED' };
  const lock = await readLock();
  if (lock === undefined) return { enabled: config.enabled, daemon: 'UNKNOWN' };
  if (!isProcessAlive(lock.pid)) return { enabled: config.enabled, daemon: 'STALE', pid: lock.pid };
  if (!(await verifyDaemonIdentity(lock))) return { enabled: config.enabled, daemon: 'UNKNOWN', pid: lock.pid };
  let lastState: string | undefined;
  let lastCheckedAt: string | undefined;
  if (await assertRegularFile(statusPath, true)) {
    try {
      const status: unknown = JSON.parse(await readFile(statusPath, 'utf8'));
      if (isRecord(status)) {
        if (typeof status.state === 'string') lastState = status.state;
        if (typeof status.checkedAt === 'string') lastCheckedAt = status.checkedAt;
      }
    } catch { /* no valid observation yet */ }
  }
  return {
    enabled: config.enabled, daemon: 'RUNNING', pid: lock.pid,
    ...(lastState === undefined ? {} : { lastState }),
    ...(lastCheckedAt === undefined ? {} : { lastCheckedAt })
  };
}

export async function startWatchdogDaemon(): Promise<void> {
  if (process.platform !== 'win32') throw new Error('Watchdog platform adapter is not available on this operating system yet.');
  await verifyStorage();
  if (!(await readWatchdogConfig()).enabled) return;
  const lockFileExists = await assertRegularFile(lockPath, true);
  if (lockFileExists) {
    const existing = await readLock();
    if (existing === undefined) throw new Error('Watchdog lock is malformed; automatic takeover is refused.');
    if (isProcessAlive(existing.pid)) {
      if (await verifyDaemonIdentity(existing)) return;
      throw new Error('Watchdog lock PID identity does not match the managed daemon; automatic takeover is refused.');
    }
  }

  const runnerPath = fileURLToPath(new URL('./runner.js', import.meta.url));
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP', 'HOME', 'ProgramFiles']) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  const child = spawn(process.execPath, [runnerPath], { detached: true, windowsHide: true, stdio: 'ignore', shell: false, env });
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', () => reject(new Error('Watchdog daemon could not be launched.')));
  });
  child.unref();
  await new Promise((resolve) => setTimeout(resolve, 350));
  const status = await getWatchdogManagerStatus();
  if (status.daemon !== 'RUNNING') throw new Error('Watchdog daemon did not reach a verifiable running state.');
}

export async function stopWatchdogDaemon(): Promise<void> {
  await verifyStorage();
  const lockFileExists = await assertRegularFile(lockPath, true);
  if (!lockFileExists) {
    await assertRegularFile(stopPath, true);
    await unlink(stopPath).catch(() => undefined);
    return;
  }
  const lock = await readLock();
  if (lock === undefined) throw new Error('Watchdog lock is malformed; refusing to stop an unverified process.');
  if (!isProcessAlive(lock.pid)) {
    await unlink(lockPath).catch(() => undefined);
    await unlink(stopPath).catch(() => undefined);
    return;
  }
  if (!(await verifyDaemonIdentity(lock))) throw new Error('Watchdog process identity could not be verified; refusing to stop it.');

  const temporary = stopPath + '.' + process.pid + '.tmp';
  await writeFile(temporary, JSON.stringify({ schemaVersion: 1, nonce: lock.nonce, requestedAt: new Date().toISOString() }), {
    encoding: 'utf8', flag: 'wx', mode: 0o600
  });
  try { await rename(temporary, stopPath); }
  catch (error) { await unlink(temporary).catch(() => undefined); throw error; }

  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const current = await readLock();
    if (!isProcessAlive(lock.pid)) {
      if (current?.nonce === lock.nonce) await unlink(lockPath).catch(() => undefined);
      await unlink(stopPath).catch(() => undefined);
      return;
    }
    if (current === undefined || current.nonce !== lock.nonce) {
      if (!(await verifyDaemonIdentity(lock))) return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Watchdog daemon did not stop within the graceful shutdown deadline.');
}
export async function readWatchdogLogs(maxLines = 100): Promise<string> {
  await verifyStorage();
  if (!(await assertRegularFile(logPath, true))) return 'No Watchdog log entries yet.';
  try {
    return (await readFile(logPath, 'utf8')).split(/\r?\n/).filter(Boolean).slice(-Math.max(1, Math.min(maxLines, 500))).join('\n');
  } catch { throw new Error('Watchdog log could not be read.'); }
}
export async function ensureWatchdogDaemonIfEnabled(): Promise<void> {
  if ((await readWatchdogConfig()).enabled) await startWatchdogDaemon();
}
export async function watchdogStatePaths(): Promise<{ lockPath: string; statusPath: string; stopPath: string; logPath: string }> {
  await verifyStorage();
  return { lockPath, statusPath, stopPath, logPath };
}
