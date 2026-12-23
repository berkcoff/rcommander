import { mkdtemp, mkdir, writeFile, symlink, chmod, lstat, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertNoReparsePoints,
  applyAndVerifyAcl,
  resolveUserDataLocation as resolveLinuxUserDataLocation,
  verifyAcl
} from '../src/storage/linux.js';
import { initializeUserStorageAt, loadSetupJournalAt, persistSetupJournalAt } from '../src/storage/journal.js';
import { createProtectedJsonAt, readProtectedJsonAt } from '../src/storage/secure-json.js';
import type { UserDataLocation } from '../src/storage/contracts.js';

const uid = process.geteuid?.() ?? -1;
const owned: string[] = [];

async function tempDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rcommander-linux-storage-'));
  await chmod(directory, 0o700);
  owned.push(directory);
  return directory;
}

function locationAt(base: string): UserDataLocation {
  const xdgPaths = {
    config: path.join(base, 'config', 'rcommander'),
    data: path.join(base, 'data', 'rcommander'),
    state: path.join(base, 'state', 'rcommander'),
    cache: path.join(base, 'cache', 'rcommander')
  };
  return {
    root: xdgPaths.data,
    localAppData: xdgPaths.config,
    userSid: `uid:${uid}`,
    userProfile: base,
    platform: 'linux',
    uid,
    ...(process.getegid === undefined ? {} : { gid: process.getegid() }),
    xdgPaths
  };
}

afterEach(async () => {
  await Promise.all(owned.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe.runIf(process.platform === 'linux')('Linux ProtectedStorage adapter', () => {
  it('resolves the active XDG location using the effective UID', async () => {
    const location = await resolveLinuxUserDataLocation();
    expect(location.platform).toBe('linux');
    expect(location.uid).toBe(uid);
    expect(location.userSid).toBe(`uid:${uid}`);
    expect(location.xdgPaths?.config).toMatch(/rcommander$/);
    expect(location.root).toBe(location.xdgPaths?.data);
  });

  it('accepts only owned directories and files with exact private modes', async () => {
    const base = await tempDirectory();
    const directory = path.join(base, 'private');
    await mkdir(directory, { mode: 0o700 });
    const file = path.join(directory, 'secret.json');
    await writeFile(file, '{}', { mode: 0o600 });
    await verifyAcl(directory, 'directory', `uid:${uid}`);
    await verifyAcl(file, 'file', `uid:${uid}`);
    await expect(applyAndVerifyAcl(file, 'file', `uid:${uid}`)).resolves.toBeUndefined();
  });

  it('rejects group/world-readable objects without silently chmodding them', async () => {
    const base = await tempDirectory();
    const file = path.join(base, 'too-open.txt');
    await writeFile(file, 'data', { mode: 0o640 });
    await expect(verifyAcl(file, 'file', `uid:${uid}`)).rejects.toMatchObject({ code: 'STORAGE_MODE_UNSAFE' });
    expect((await lstat(file)).mode & 0o777).toBe(0o640);
  });

  it('rejects symbolic links in protected paths', async () => {
    const base = await tempDirectory();
    const real = path.join(base, 'real');
    const link = path.join(base, 'linked');
    await mkdir(real, { mode: 0o700 });
    await symlink(real, link);
    await expect(assertNoReparsePoints(link)).rejects.toMatchObject({ code: 'STORAGE_REPARSE_POINT' });
  });

  it('initializes XDG base paths and writes/loads the setup journal atomically', async () => {
    const base = await tempDirectory();
    const location = locationAt(base);
    const initialized = await initializeUserStorageAt(location);
    expect((await lstat(location.root)).mode & 0o777).toBe(0o700);
    expect(initialized.root).toBe(location.root);
    const loaded = await loadSetupJournalAt(location);
    expect(loaded.state).toBe('VALID');
    if (loaded.state !== 'VALID') throw new Error('Expected valid setup journal.');
    const updated = { ...loaded.journal, runId: crypto.randomUUID(), updatedAt: new Date().toISOString() };
    await persistSetupJournalAt(location, updated);
    const reread = await loadSetupJournalAt(location);
    expect(reread).toMatchObject({ state: 'VALID', journal: { runId: updated.runId } });
  });

  it('stores protected JSON under the XDG config root, separate from the data root', async () => {
    const base = await tempDirectory();
    const location = locationAt(base);
    await initializeUserStorageAt(location);
    const value = { schema: 1, enabled: true };
    await createProtectedJsonAt(location, 'security-config.json', value);
    const configFile = path.join(location.xdgPaths!.config, 'security-config.json');
    expect((await lstat(configFile)).mode & 0o777).toBe(0o600);
    expect(await readProtectedJsonAt(location, 'security-config.json')).toEqual({ state: 'VALID_JSON', value });
  });
});
