import { spawn, type ChildProcess } from 'node:child_process';
import { access, lstat, readFile, readdir, readlink, stat } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import type { OperationContext } from './operations/context.js';

export class ProcessToolError extends Error {
  public constructor(public readonly code: string) { super(code); this.name = 'ProcessToolError'; }
}
export interface ProcessRecord {
  pid: number;
  parentPid: number;
  name: string;
  executablePath: string | null;
  creationTime: string;
}
export interface ProcessDetails extends ProcessRecord {
  workingSetBytes: number | null;
  cpuSeconds: number | null;
}
const MAX_PROCESS_OUTPUT = 256 * 1024;
const POWERSHELL_TIMEOUT_MS = 15_000;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(new ProcessToolError('CANCELLED')); return; }
  const timer = setTimeout(done, ms);
  const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(new ProcessToolError('CANCELLED')); };
  function done() { signal.removeEventListener('abort', abort); resolve(); }
  signal.addEventListener('abort', abort, { once: true });
});

function ensureWindows(): void { if (process.platform !== 'win32') throw new ProcessToolError('WINDOWS_ONLY'); }
function validatePid(pid: number): void {
  if (!Number.isSafeInteger(pid) || pid < 1 || pid > 0x7fffffff) throw new ProcessToolError('INVALID_PID');
}
function encodePs(value: string): string { return Buffer.from(value, 'utf8').toString('base64'); }

async function runPowerShell(script: string, operation: OperationContext): Promise<string> {
  ensureWindows();
  operation.throwIfAborted();
  return await new Promise<string>((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let truncated = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      operation.signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else if (truncated) reject(new ProcessToolError('PROCESS_OUTPUT_LIMIT'));
      else resolve(stdout.trim());
    };
    const append = (current: string, chunk: string) => {
      const remaining = MAX_PROCESS_OUTPUT - current.length;
      if (chunk.length > remaining) truncated = true;
      return current + chunk.slice(0, Math.max(0, remaining));
    };
    const abort = () => { child.kill(); finish(new ProcessToolError('CANCELLED')); };
    const timer = setTimeout(() => { child.kill(); finish(new ProcessToolError('PROCESS_QUERY_TIMEOUT')); },
      Math.max(1, Math.min(POWERSHELL_TIMEOUT_MS, operation.remainingMs())));
    operation.signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout = append(stdout, chunk); });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = append(stderr, chunk); });
    child.once('error', () => finish(new ProcessToolError('PROCESS_QUERY_FAILED')));
    child.once('close', (code) => {
      if (settled) return;
      if (code === 3) finish(new ProcessToolError('PROCESS_NOT_FOUND'));
      else if (code !== 0) finish(new ProcessToolError('PROCESS_QUERY_FAILED'));
      else finish();
    });
    child.stdin.once('error', () => { /* close/error event determines the outcome */ });
    child.stdin.end(script, 'utf8');
  });
}

function parseRows(raw: string): ProcessRecord[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new ProcessToolError('PROCESS_QUERY_INVALID_RESPONSE'); }
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.map((row: any) => {
    const pid = Number(row.pid), parentPid = Number(row.parentPid);
    if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(parentPid) ||
        typeof row.name !== 'string' || typeof row.creationTime !== 'string') {
      throw new ProcessToolError('PROCESS_QUERY_INVALID_RESPONSE');
    }
    return {
      pid, parentPid, name: row.name,
      executablePath: typeof row.executablePath === 'string' && row.executablePath ? row.executablePath : null,
      creationTime: row.creationTime
    };
  });
}

function processQueryScript(filter: string, pid?: number): string {
  if (pid !== undefined) {
    validatePid(pid);
    return [
      "$ErrorActionPreference='Stop'",
      "$p=Get-CimInstance -ClassName Win32_Process -Filter 'ProcessId = " + pid + "'",
      "if ($null -eq $p) { exit 3 }",
      "$created=$p.CreationDate.ToUniversalTime().ToString('o')",
      "$g=Get-Process -Id " + pid + " -ErrorAction SilentlyContinue",
      "[pscustomobject]@{pid=[int]$p.ProcessId;parentPid=[int]$p.ParentProcessId;name=[string]$p.Name;executablePath=[string]$p.ExecutablePath;creationTime=$created;workingSetBytes=$(if($g){[int64]$g.WorkingSet64}else{$null});cpuSeconds=$(if($g -and $null -ne $g.CPU){[double]$g.CPU}else{$null})} | ConvertTo-Json -Compress"
    ].join('\n');
  }
  const encoded = encodePs(filter);
  return [
    "$ErrorActionPreference='Stop'",
    "$needle=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + encoded + "'))",
    "$rows=@(Get-CimInstance -ClassName Win32_Process | Where-Object { [string]::IsNullOrEmpty($needle) -or $_.Name.IndexOf($needle,[StringComparison]::OrdinalIgnoreCase) -ge 0 } | Select-Object -First 201)",
    "$out=@($rows | ForEach-Object { [pscustomobject]@{pid=[int]$_.ProcessId;parentPid=[int]$_.ParentProcessId;name=[string]$_.Name;executablePath=[string]$_.ExecutablePath;creationTime=$_.CreationDate.ToUniversalTime().ToString('o')} })",
    "ConvertTo-Json -InputObject $out -Compress -Depth 3"
  ].join('\n');
}

async function getLinuxProcessDetails(pid: number): Promise<ProcessDetails> {
  const procRoot = path.join('/proc', String(pid));
  let rawStat: string;
  try { rawStat = await readFile(path.join(procRoot, 'stat'), 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ESRCH') throw new ProcessToolError('PROCESS_NOT_FOUND');
    throw new ProcessToolError('PROCESS_QUERY_FAILED');
  }
  const close = rawStat.lastIndexOf(')');
  if (close < 0) throw new ProcessToolError('PROCESS_QUERY_INVALID_RESPONSE');
  const fields = rawStat.slice(close + 1).trim().split(/\s+/);
  const parentPid = Number(fields[1]);
  const userTicks = Number(fields[11]);
  const systemTicks = Number(fields[12]);
  const startTicks = fields[19];
  if (!Number.isSafeInteger(parentPid) || typeof startTicks !== 'string' || !/^\d+$/.test(startTicks)) {
    throw new ProcessToolError('PROCESS_QUERY_INVALID_RESPONSE');
  }
  let name = String(pid);
  let executablePath: string | null = null;
  let workingSetBytes: number | null = null;
  try { name = (await readFile(path.join(procRoot, 'comm'), 'utf8')).trim() || name; } catch { }
  try { executablePath = await readlink(path.join(procRoot, 'exe')); } catch { }
  try {
    const status = await readFile(path.join(procRoot, 'status'), 'utf8');
    const rss = /^VmRSS:\s+(\d+)\s+kB$/m.exec(status);
    if (rss) workingSetBytes = Number(rss[1]) * 1024;
  } catch { }
  let bootId = 'unknown-boot';
  try { bootId = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim(); } catch { }
  const cpuSeconds = null;
  return {
    pid,
    parentPid,
    name,
    executablePath,
    creationTime: bootId + ':' + startTicks,
    workingSetBytes,
    cpuSeconds
  };
}

export async function listProcesses(nameContains: string, limit: number, operation: OperationContext) {
  if (nameContains.length > 128 || !Number.isInteger(limit) || limit < 1 || limit > 200) throw new ProcessToolError('INVALID_ARGUMENT');
  if (process.platform === 'linux') {
    operation.throwIfAborted();
    const pids = (await readdir('/proc')).filter((entry) => /^\d+$/.test(entry));
    const rows: ProcessRecord[] = [];
    let truncated = false;
    for (const entry of pids) {
      operation.throwIfAborted();
      try {
        const details = await getLinuxProcessDetails(Number(entry));
        if (!nameContains || details.name.toLowerCase().includes(nameContains.toLowerCase())) {
          if (rows.length < limit) rows.push(details);
          else { truncated = true; break; }
        }
      } catch (error) {
        if (!(error instanceof ProcessToolError) || !['PROCESS_NOT_FOUND', 'PROCESS_QUERY_FAILED'].includes(error.code)) throw error;
      }
    }
    return { processes: rows, truncated };
  }
  const rows = parseRows(await runPowerShell(processQueryScript(nameContains), operation));
  return { processes: rows.slice(0, limit), truncated: rows.length > limit || rows.length > 200 };
}

export async function getProcessDetails(pid: number, operation: OperationContext): Promise<ProcessDetails> {
  validatePid(pid);
  if (process.platform === 'linux') {
    operation.throwIfAborted();
    return getLinuxProcessDetails(pid);
  }
  const raw = await runPowerShell(processQueryScript('', pid), operation);
  const parsed = parseRows(raw)[0];
  if (!parsed) throw new ProcessToolError('PROCESS_NOT_FOUND');
  let extra: any;
  try { extra = JSON.parse(raw); } catch { throw new ProcessToolError('PROCESS_QUERY_INVALID_RESPONSE'); }
  return { ...parsed,
    workingSetBytes: extra.workingSetBytes !== null && extra.workingSetBytes !== undefined && Number.isFinite(Number(extra.workingSetBytes)) ? Number(extra.workingSetBytes) : null,
    cpuSeconds: extra.cpuSeconds !== null && extra.cpuSeconds !== undefined && Number.isFinite(Number(extra.cpuSeconds)) ? Number(extra.cpuSeconds) : null
  };
}

export async function launchProcess(executablePath: string, args: string[], cwd: string | undefined, operation: OperationContext) {
  if (process.platform !== 'linux' && process.platform !== 'win32') throw new ProcessToolError('UNSUPPORTED_PLATFORM');
  if (!path.isAbsolute(executablePath) || executablePath.includes('\0') || (process.platform === 'win32' && path.extname(executablePath).toLowerCase() !== '.exe')) throw new ProcessToolError('INVALID_EXECUTABLE_PATH');
  if (args.length > 64 || args.some(x => typeof x !== 'string' || x.includes('\0') || x.length > 4096) ||
      args.reduce((n, x) => n + x.length, 0) > 16_384) throw new ProcessToolError('INVALID_ARGUMENTS');
  const executable = await lstat(executablePath).catch(() => null);
  if (!executable?.isFile() || executable.isSymbolicLink()) throw new ProcessToolError('EXECUTABLE_NOT_FOUND');
  if (process.platform === 'linux') {
    if ((executable.mode & 0o111) === 0 || (executable.mode & 0o022) !== 0) throw new ProcessToolError('EXECUTABLE_NOT_ALLOWED');
    await access(executablePath, fsConstants.X_OK).catch(() => { throw new ProcessToolError('EXECUTABLE_NOT_FOUND'); });
  }
  if (cwd !== undefined) {
    if (!path.isAbsolute(cwd) || cwd.includes('\0')) throw new ProcessToolError('INVALID_WORKING_DIRECTORY');
    const working = await stat(cwd).catch(() => null);
    if (!working?.isDirectory()) throw new ProcessToolError('WORKING_DIRECTORY_NOT_FOUND');
  }
  operation.throwIfAborted();
  operation.markSideEffectStarted();
  const child: ChildProcess = spawn(executablePath, args, { ...(cwd === undefined ? {} : { cwd }), ...(process.platform === 'win32' ? { windowsHide: true } : {}), stdio: 'ignore', shell: false, detached: false });
  const pid = await new Promise<number>((resolve, reject) => {
    child.once('spawn', () => child.pid ? resolve(child.pid) : reject(new ProcessToolError('PROCESS_LAUNCH_FAILED')));
    child.once('error', () => reject(new ProcessToolError('PROCESS_LAUNCH_FAILED')));
  }).catch((error) => { operation.markSideEffectCompleted(); throw error; });
  child.unref();
  operation.markSideEffectCompleted();
  let details: ProcessDetails | null = null;
  let alreadyExited = false;
  try { details = await getProcessDetails(pid, operation); }
  catch (error) {
    if (error instanceof ProcessToolError && error.code === 'PROCESS_NOT_FOUND') alreadyExited = true;
    else if (operation.signal.aborted) throw new ProcessToolError('OUTCOME_UNKNOWN');
    // The process was spawned, but identity inspection can be unavailable under Windows permissions.
  }
  return { pid, creationTime: details?.creationTime ?? null, name: details?.name ?? path.basename(executablePath), started: true, alreadyExited, identityAvailable: details !== null };
}

export async function waitForProcess(pid: number, creationTime: string, timeoutMs: number, operation: OperationContext) {
  validatePid(pid);
  if (!creationTime || creationTime.length > 64 || !Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 25_000) throw new ProcessToolError('INVALID_ARGUMENT');
  const deadline = Date.now() + timeoutMs;
  while (true) {
    operation.throwIfAborted();
    let details: ProcessDetails;
    try { details = await getProcessDetails(pid, operation); }
    catch (error) {
      if (error instanceof ProcessToolError && error.code === 'PROCESS_NOT_FOUND') return { pid, status: 'exited' as const };
      throw error;
    }
    if (details.creationTime !== creationTime) throw new ProcessToolError('PID_REUSED');
    if (Date.now() >= deadline) return { pid, status: 'running' as const, creationTime };
    await sleep(Math.min(300, Math.max(1, deadline - Date.now())), operation.signal);
  }
}

export async function terminateProcess(pid: number, creationTime: string, force: boolean, operation: OperationContext) {
  if (process.platform !== 'linux' && process.platform !== 'win32') throw new ProcessToolError('UNSUPPORTED_PLATFORM');
  validatePid(pid);
  if (!creationTime || creationTime.length > 64) throw new ProcessToolError('INVALID_ARGUMENT');
  if (pid <= 4 || pid === process.pid || pid === process.ppid) throw new ProcessToolError('PROTECTED_PROCESS');
  const details = await getProcessDetails(pid, operation);
  if (details.creationTime !== creationTime) throw new ProcessToolError('PID_REUSED');
  if (['tunnel-client.exe', 'tunnel-client'].includes(details.name.toLowerCase())) throw new ProcessToolError('PROTECTED_PROCESS');
  operation.throwIfAborted();
  operation.markSideEffectStarted();
  if (process.platform === 'linux') {
    const latest = await getProcessDetails(pid, operation);
    if (latest.creationTime !== creationTime) throw new ProcessToolError('PID_REUSED');
    try { process.kill(pid, force ? 'SIGKILL' : 'SIGTERM'); }
    catch (error) { operation.markSideEffectCompleted(); throw new ProcessToolError((error as NodeJS.ErrnoException).code === 'ESRCH' ? 'PROCESS_NOT_FOUND' : 'TERMINATION_FAILED'); }
    operation.markSideEffectCompleted();
    const finalState = await waitForProcess(pid, creationTime, 3_000, operation);
    return { pid, terminationRequested: true, force, status: finalState.status };
  }
  const child = spawn('taskkill.exe', ['/PID', String(pid), ...(force ? ['/F'] : [])], { windowsHide: true, stdio: 'ignore', shell: false });
  const exitCode = await new Promise<number>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error, code = 1) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      operation.signal.removeEventListener('abort', onAbort);
      if (error) reject(error); else resolve(code);
    };
    const onAbort = () => { child.kill(); finish(new ProcessToolError('OUTCOME_UNKNOWN')); };
    const timer = setTimeout(() => { child.kill(); finish(new ProcessToolError('TERMINATION_TIMEOUT')); }, Math.max(1, operation.remainingMs()));
    operation.signal.addEventListener('abort', onAbort, { once: true });
    child.once('error', () => finish(new ProcessToolError('TERMINATION_FAILED')));
    child.once('close', (code) => finish(undefined, code ?? 1));
  });
  operation.markSideEffectCompleted();
  if (exitCode !== 0) throw new ProcessToolError('TERMINATION_FAILED');
  const finalState = await waitForProcess(pid, creationTime, 3_000, operation);
  return { pid, terminationRequested: true, force, status: finalState.status };
}
