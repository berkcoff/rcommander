import { execFile } from 'node:child_process';
import { appendFile, lstat, rename } from 'node:fs/promises';
import { promisify } from 'node:util';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NetworkReachability, TunnelProcessState, WatchdogAdapter, WatchdogEvent, TunnelHealthSnapshot } from './contracts.js';
import { parseTunnelHealth } from './health.js';

const execFileAsync = promisify(execFile);
const HEALTH_URL = 'http://127.0.0.1:8080/health?details=true';
const NETWORK_HOST = 'api.openai.com';
const NETWORK_PORT = 443;
interface CommandResult { stdout: string; stderr: string; exitCode: number; }

async function runPowerShell(scriptPath: string, mode: 'status' | 'restart'): Promise<CommandResult> {
  try {
    const result = await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-Mode', mode], {
      encoding: 'utf8', windowsHide: true, timeout: mode === 'restart' ? 90_000 : 15_000, maxBuffer: 32 * 1024
    });
    return { stdout: result.stdout, stderr: result.stderr, exitCode: 0 };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; code?: unknown; killed?: boolean };
    return {
      stdout: typeof failure.stdout === 'string' ? failure.stdout : '',
      stderr: typeof failure.stderr === 'string' ? failure.stderr : '',
      exitCode: typeof failure.code === 'number' ? failure.code : failure.killed === true ? 1 : 2
    };
  }
}
function tcpProbe(timeoutMs: number): Promise<NetworkReachability> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = connect({ host: NETWORK_HOST, port: NETWORK_PORT });
    const finish = (state: NetworkReachability): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(timeoutMs, () => finish('UNREACHABLE'));
    socket.once('connect', () => finish('REACHABLE'));
    socket.once('error', () => finish('UNREACHABLE'));
  });
}

export class WindowsWatchdogAdapter implements WatchdogAdapter {
  readonly #scriptPath = fileURLToPath(new URL('../../scripts/rcommander-tunnel.ps1', import.meta.url));
  readonly #logPath = path.join(homedir(), '.RCommander', 'logs', 'tunnel-watchdog.log');
  #managedPid: number | undefined;

  async probeNetwork(timeoutMs: number): Promise<NetworkReachability> {
    return tcpProbe(timeoutMs);
  }

  async inspectProcess(): Promise<TunnelProcessState> {
    const result = await runPowerShell(this.#scriptPath, 'status');
    if (/Tunnel Client:\s+RUNNING\./i.test(result.stdout)) {
      const pid = Number(/PID:\s+(\d+)\./i.exec(result.stdout)?.[1]);
      if (!Number.isSafeInteger(pid) || pid <= 0) return 'UNKNOWN';
      this.#managedPid = pid;
      return 'RUNNING';
    }
    if (/Tunnel Client:\s+STOPPED\./i.test(result.stdout)) { this.#managedPid = undefined; return 'STOPPED'; }
    if (/Tunnel Client:\s+UNMANAGED\./i.test(result.stdout)) return 'UNMANAGED';
    return 'UNKNOWN';
  }

  async readHealth(timeoutMs: number): Promise<TunnelHealthSnapshot | undefined> {
    if (this.#managedPid === undefined || !(await this.#verifyHealthListenerOwner(this.#managedPid))) return undefined;
    try {
      const response = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
      if (!response.ok) return undefined;
      const body: unknown = await response.json();
      return parseTunnelHealth(body);
    } catch { return undefined; }
  }

  async restartTunnel(): Promise<void> {
    const result = await runPowerShell(this.#scriptPath, 'restart');
    if (result.exitCode !== 0 || !/Tunnel Client:\s+RUNNING\./i.test(result.stdout)) {
      throw new Error('Managed Tunnel Client restart did not complete successfully.');
    }
  }

  now(): number { return Date.now(); }

  sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      const onAbort = (): void => { clearTimeout(timer); cleanup(); resolve(); };
      function cleanup(): void { signal?.removeEventListener('abort', onAbort); }
      function done(): void { cleanup(); resolve(); }
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  emit(event: WatchdogEvent): void {
    const safe = JSON.stringify({ at: new Date(event.at).toISOString(), type: event.type, reason: event.reason });
    void this.#appendLog(safe);
  }

  async #verifyHealthListenerOwner(pid: number): Promise<boolean> {
    const command = "$c=@(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 8080 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique); if($c.Count -eq 1 -and [int]$c[0] -eq " + String(pid) + "){exit 0}else{exit 3}";
    try {
      await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
        encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 8 * 1024
      });
      return true;
    } catch { return false; }
  }

  async #appendLog(line: string): Promise<void> {
    try {
      const directory = path.dirname(this.#logPath);
      const directoryInfo = await lstat(directory);
      if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) return;
      try {
        const info = await lstat(this.#logPath);
        if (!info.isFile() || info.isSymbolicLink()) return;
        if (info.size > 1024 * 1024) await rename(this.#logPath, this.#logPath + '.1').catch(() => undefined);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return;
      }
      await appendFile(this.#logPath, line + '\n', { encoding: 'utf8', mode: 0o600 });
    } catch { /* diagnostics must never crash the watchdog */ }
  }
}
