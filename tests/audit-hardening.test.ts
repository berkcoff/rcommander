import { chmod, lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileAuditWriter } from '../src/security/audit.js';
import { applyAndVerifyAcl, resolveUserDataLocation, verifyAcl } from '../src/storage/platform.js';

const roots: string[] = [];
const execFileAsync = promisify(execFile);
async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rcommander-audit-d5b-'));
  roots.push(root);
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const event = { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success' } as const;

describe('D5-B audit writer hardening', () => {
  it('serializes independent writer instances into one verifiable chain', async () => {
    const root = await fixture();
    const file = path.join(root, 'audit.jsonl');
    const first = new FileAuditWriter(file);
    await first.append(event);
    const second = new FileAuditWriter(file);
    await Promise.all([
      first.append({ ...event, action: 'search' }),
      second.append({ ...event, action: 'list' })
    ]);
    const records = (await readFile(file, 'utf8')).trim().split(/\r?\n/).map((line) => JSON.parse(line) as { hash: string; previousHash: string });
    expect(records).toHaveLength(3);
    expect(records[0]!.previousHash).toBe('0'.repeat(64));
    expect(records[1]!.previousHash).toBe(records[0]!.hash);
    expect(records[2]!.previousHash).toBe(records[1]!.hash);
    const identity = await resolveUserDataLocation();
    await verifyAcl(root, 'directory', identity.userSid);
    await verifyAcl(file, 'file', identity.userSid);
    const lockFixture = file + '.acl-test.lock';
    await writeFile(lockFixture, '', { encoding: 'utf8', mode: 0o600 });
    await applyAndVerifyAcl(lockFixture, 'file', identity.userSid);
    await verifyAcl(lockFixture, 'file', identity.userSid);
    await rm(lockFixture);
  }, 30000);

  it('serializes two independent child processes into one hash chain', async () => {
    const root = await fixture();
    const file = path.join(root, 'child-process.jsonl');
    await new FileAuditWriter(file).append(event);
    const runner = path.join(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs');
    const runChild = () => execFileAsync(process.execPath, [
      runner, 'run', 'tests/fixtures/audit-writer-child.test.ts', '--reporter=dot', '--testTimeout=30000'
    ], {
      cwd: process.cwd(), timeout: 30000, maxBuffer: 64 * 1024,
      env: { ...process.env, RCOMMANDER_AUDIT_CHILD_FILE: file }
    });
    const results = await Promise.all([runChild(), runChild()]);
    expect(results).toHaveLength(2);
    const records = (await readFile(file, 'utf8')).trim().split(/\r?\n/).map((line) => JSON.parse(line) as { hash: string; previousHash: string });
    expect(records).toHaveLength(3);
    expect(records[1]!.previousHash).toBe(records[0]!.hash);
    expect(records[2]!.previousHash).toBe(records[1]!.hash);
  }, 60000);
  it('leaves a recoverable stale lock after the writer process is terminated', async () => {
    const root = await fixture();
    const file = path.join(root, 'crashed-writer.jsonl');
    await new FileAuditWriter(file).append(event);
    const lockPath = file + '.lock';
    const runner = path.join(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs');
    const child = spawn(process.execPath, [
      runner, 'run', 'tests/fixtures/audit-lock-holder.test.ts', '--reporter=dot', '--pool=threads', '--maxWorkers=1'
    ], {
      cwd: process.cwd(), windowsHide: true, stdio: 'ignore',
      env: { ...process.env, RCOMMANDER_AUDIT_LOCK_HOLDER_PATH: lockPath }
    });
    let ready = false;
    try {
      for (let attempt = 0; attempt < 200; attempt += 1) {
        try {
          const info = await lstat(lockPath);
          if (info.isFile()) { ready = true; break; }
        } catch { /* child has not acquired the lock yet */ }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(ready).toBe(true);
      child.kill();
      await new Promise<void>((resolve) => child.once('close', () => resolve()));
      expect(await readFile(lockPath, 'utf8')).toBe('CRASHED_WRITER_LOCK');
      await expect(new FileAuditWriter(file).append({ ...event, action: 'search' })).rejects.toThrow('busy or stale');
      expect(await readFile(lockPath, 'utf8')).toBe('CRASHED_WRITER_LOCK');
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await rm(lockPath, { force: true }).catch(() => undefined);
    }
  }, 30000);
  it('preserves a stale lock and fails closed instead of stealing it', async () => {
    const root = await fixture();
    const file = path.join(root, 'stale.jsonl');
    const lock = file + '.lock';
    const marker = 'STALE_LOCK_EVIDENCE';
    await writeFile(lock, marker, 'utf8');
    await expect(new FileAuditWriter(file).append(event)).rejects.toThrow('Audit writer lock is busy or stale');
    expect(await readFile(lock, 'utf8')).toBe(marker);
    await expect(readFile(file, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  }, 15000);

  it('rejects a reparse-point lock path without following it', async () => {
    const root = await fixture();
    const file = path.join(root, 'reparse.jsonl');
    const target = path.join(root, 'unrelated-target');
    await writeFile(target, 'preserve-me', 'utf8');
    try { await symlink(target, file + '.lock', 'file'); }
    catch { return; }
    await expect(new FileAuditWriter(file).append(event)).rejects.toThrow(/reparse point|symbolic link/i);
    expect(await readFile(target, 'utf8')).toBe('preserve-me');
  }, 15000);

  it.skipIf(process.platform === 'linux')('blocks the writer after an operating-system append failure', async () => {
    const root = await fixture();
    const file = path.join(root, 'readonly.jsonl');
    const writer = new FileAuditWriter(file);
    await writer.append(event);
    const before = await readFile(file, 'utf8');
    await chmod(file, 0o444);
    const failingWriter = new FileAuditWriter(file);
    await expect(failingWriter.append({ ...event, action: 'search' })).rejects.toThrow('Audit append or flush failed');
    await chmod(file, 0o600);
    expect(await readFile(file, 'utf8')).toBe(before);
    await expect(failingWriter.append(event)).rejects.toThrow('failed state');
  }, 30000);
  it('preserves a partial final record and poisons the writer', async () => {
    const root = await fixture();
    const file = path.join(root, 'partial.jsonl');
    const partial = '{"schemaVersion":2';
    await writeFile(file, partial, { encoding: 'utf8', mode: 0o600 });
    const identity = await resolveUserDataLocation();
    await applyAndVerifyAcl(file, 'file', identity.userSid);
    const writer = new FileAuditWriter(file);
    await expect(writer.append(event)).rejects.toThrow('incomplete final record');
    await expect(writer.append(event)).rejects.toThrow('failed state');
    expect(await readFile(file, 'utf8')).toBe(partial);
  }, 15000);
});
