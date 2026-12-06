import { spawn } from 'node:child_process';
import type { OperationContext } from './operations/context.js';

export interface PowerShellResult { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; truncated: boolean; }
const MAX_OUTPUT_CHARS = 64 * 1024;
export async function executePowerShell(script: string, context: OperationContext): Promise<PowerShellResult> {
  if (script.length < 1 || script.length > 32_000 || script.includes('\0')) throw new Error('INVALID_SCRIPT');
  if (process.platform !== 'win32') throw new Error('WINDOWS_ONLY');
  context.throwIfAborted();
  context.markSideEffectStarted();
  return await new Promise<PowerShellResult>((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = ''; let truncated = false; let settled = false;
    const append = (current: string, chunk: string): string => { const remaining = MAX_OUTPUT_CHARS - current.length; if (chunk.length > remaining) truncated = true; return current + chunk.slice(0, Math.max(0, remaining)); };
    const finish = (result: PowerShellResult) => { if (settled) return; settled = true; context.signal.removeEventListener('abort', abort); resolve(result); };
    const abort = () => { child.kill(); if (!settled) { settled = true; reject(new Error('OUTCOME_UNKNOWN')); } };
    context.signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout = append(stdout, chunk); });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = append(stderr, chunk); });
    child.once('error', (error) => { if (!settled) { settled = true; context.signal.removeEventListener('abort', abort); reject(error); } });
    child.once('close', (code) => { context.markSideEffectCompleted(); finish({ exitCode: code, stdout, stderr, timedOut: false, truncated }); });
    child.stdin.once('error', () => { /* process close reports the final outcome */ });
    child.stdin.end(script, 'utf8');
  });
}