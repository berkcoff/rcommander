import { mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserDataLocation } from '../src/storage/contracts.js';

vi.mock('../src/storage/platform.js', () => ({
  assertNoReparsePoints: vi.fn(async () => undefined),
  verifyAcl: vi.fn(async () => undefined),
  verifyAcls: vi.fn(async () => undefined),
  applyAndVerifyAcls: vi.fn(async (targets: readonly { path: string }[]) => {
    if (targets.some((target) => target.path.endsWith('.tmp'))) throw new Error('simulated ACL application failure');
  }),
  applyAndVerifyAcl: vi.fn(async (target: string) => {
    if (target.endsWith('.tmp')) throw new Error('simulated ACL application failure');
  }),
  resolveUserDataLocation: vi.fn(),
  ensurePlatformStorageParents: vi.fn(async () => undefined)
}));

import { initializeUserStorageAt } from '../src/storage/journal.js';
import { createProtectedJsonAt, CONFIG_FILE_NAME } from '../src/storage/secure-json.js';

const roots: string[] = [];
async function fixture(): Promise<UserDataLocation> {
  const localAppData = await mkdtemp(path.join(tmpdir(), 'rcommander-temp-preserve-'));
  roots.push(localAppData);
  return { root: path.join(localAppData, '.RCommander'), localAppData, userSid: 'S-1-5-21-1-2-3-1001' };
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe.runIf(process.platform === 'win32')('D5-D failed atomic-write evidence preservation', () => {
  it('preserves a setup journal temp after ACL failure before atomic rename', async () => {
    const location = await fixture();
    await expect(initializeUserStorageAt(location)).rejects.toMatchObject({ code: 'STORAGE_ATOMIC_WRITE_FAILED' });
    const names = await readdir(location.root);
    expect(names.some((name) => /^setup-journal\.[0-9a-f-]{36}\.tmp$/i.test(name))).toBe(true);
    expect(names).not.toContain('setup-journal.lock');
  });

  it('preserves a security config temp after ACL failure before atomic rename', async () => {
    const location = await fixture();
    const { mkdir } = await import('node:fs/promises');
    await mkdir(location.root);
    await expect(createProtectedJsonAt(location, CONFIG_FILE_NAME, { deny: true })).rejects.toMatchObject({ code: 'STORAGE_CONFIG_WRITE_FAILED' });
    const names = await readdir(location.root);
    expect(names.some((name) => /^security-config\.json\.[0-9a-f-]{36}\.tmp$/i.test(name))).toBe(true);
    expect(names).not.toContain('security-config.lock');
  });
});
