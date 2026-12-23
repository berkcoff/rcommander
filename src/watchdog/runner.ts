import { randomUUID } from 'node:crypto';
import { lstat, open, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { readWatchdogConfig, watchdogStatePaths } from './manager.js';
import { WindowsWatchdogAdapter } from './windows-adapter.js';
import { TunnelWatchdog } from './watchdog.js';

interface LockRecord { schemaVersion: 1; pid: number; nonce: string; startedAt: string; }
function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}
async function acquireLock(lockPath: string): Promise<LockRecord | undefined> {
  const record: LockRecord = { schemaVersion: 1, pid: process.pid, nonce: randomUUID(), startedAt: new Date().toISOString() };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(lockPath, 'wx', 0o600);
      try { await handle.writeFile(JSON.stringify(record)); }
      finally { await handle.close(); }
      return record;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const info = await lstat(lockPath);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error('Watchdog lock path is not a regular file.');
      let existing: unknown;
      try { existing = JSON.parse(await readFile(lockPath, 'utf8')) as unknown; }
      catch { throw new Error('Watchdog lock is malformed; automatic lock removal is refused.'); }
      if (typeof existing !== 'object' || existing === null || !('pid' in existing) ||
          !Number.isSafeInteger((existing as { pid: unknown }).pid)) throw new Error('Watchdog lock failed strict validation.');
      if (processAlive((existing as { pid: number }).pid)) return undefined;
      await unlink(lockPath);
    }
  }
  throw new Error('Watchdog singleton lock could not be acquired.');
}
async function writeStatus(statusPath: string, value: unknown): Promise<void> {
  const temporary = statusPath + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try { await rename(temporary, statusPath); }
  catch (error) { await unlink(temporary).catch(() => undefined); throw error; }
}
async function stopRequested(stopPath: string, nonce: string): Promise<boolean> {
  try {
    const info = await lstat(stopPath);
    if (!info.isFile() || info.isSymbolicLink()) return false;
    const value: unknown = JSON.parse(await readFile(stopPath, 'utf8'));
    return typeof value === 'object' && value !== null && 'schemaVersion' in value && 'nonce' in value &&
      (value as { schemaVersion: unknown }).schemaVersion === 1 && (value as { nonce: unknown }).nonce === nonce;
  } catch { return false; }
}

async function main(): Promise<void> {
  if (process.platform !== 'win32') throw new Error('Windows Watchdog runner cannot run on this platform.');
  const config = await readWatchdogConfig();
  if (!config.enabled) return;
  const paths = await watchdogStatePaths();
  const lock = await acquireLock(paths.lockPath);
  if (lock === undefined) return;

  const abort = new AbortController();
  const stop = (): void => abort.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const adapter = new WindowsWatchdogAdapter();
  const watchdog = new TunnelWatchdog(adapter, config);
  try {
    while (!abort.signal.aborted && !(await stopRequested(paths.stopPath, lock.nonce))) {
      try {
        const observation = await watchdog.tick();
        await writeStatus(paths.statusPath, {
          schemaVersion: 1,
          checkedAt: new Date(observation.observedAt).toISOString(),
          state: observation.state,
          reason: observation.reason,
          consecutiveFailures: observation.consecutiveFailures,
          restartCountInWindow: observation.restartCountInWindow,
          ...(observation.runtimeVersion === undefined ? {} : { runtimeVersion: observation.runtimeVersion })
        });
      } catch {
        await writeStatus(paths.statusPath, {
          schemaVersion: 1, checkedAt: new Date().toISOString(), state: 'DEGRADED',
          reason: 'Watchdog check failed; details were suppressed.'
        }).catch(() => undefined);
      }

      const sleepUntil = Date.now() + config.checkIntervalMs;
      while (!abort.signal.aborted && Date.now() < sleepUntil && !(await stopRequested(paths.stopPath, lock.nonce))) {
        await adapter.sleep(Math.min(1_000, Math.max(1, sleepUntil - Date.now())), abort.signal);
      }
    }
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    try {
      const current: unknown = JSON.parse(await readFile(paths.lockPath, 'utf8'));
      if (typeof current === 'object' && current !== null && 'nonce' in current &&
          (current as { nonce: unknown }).nonce === lock.nonce) await unlink(paths.lockPath);
    } catch { /* preserve unexpected lock state */ }
    if (await stopRequested(paths.stopPath, lock.nonce)) await unlink(paths.stopPath).catch(() => undefined);
  }
}
void main().catch(() => { process.exitCode = 1; });
