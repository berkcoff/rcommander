import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { JOURNAL_VERSION, MANAGED_STORAGE_DIRECTORIES, SetupJournalSchema, StorageError, type SetupJournal, type UserDataLocation } from '../src/storage/contracts.js';
import { initializeUserStorageAt, inspectUserStorageAt, loadSetupJournalAt, persistSetupJournalAt, setLegacyRootRenameForTests } from '../src/storage/journal.js';
import { assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from '../src/storage/windows.js';

const temporaryRoots: string[] = [];
async function createLocation(): Promise<UserDataLocation> {
  const identity = await resolveUserDataLocation();
  const parent = await mkdtemp(path.join(tmpdir(), 'rcommander-storage-test-'));
  temporaryRoots.push(parent);
  return { root: path.join(parent, '.RCommander'), localAppData: parent, userSid: identity.userSid };
}
afterEach(async () => {
  setLegacyRootRenameForTests(undefined);
  for (const root of temporaryRoots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('setup journal schema', () => {
  it('accepts only a strict version 1 checkpoint record', () => {
    const timestamp = new Date().toISOString();
    const value = {
      journalVersion: JOURNAL_VERSION,
      installationId: '4d0b6d3a-6c8a-4b89-b40a-9c2c80f18d03',
      runId: 'ac8d22f1-0f7d-45d7-82f6-6b5c82d2e6a1',
      updatedAt: timestamp,
      currentStep: 'USER_DATA_READY',
      steps: { USER_DATA_READY: { state: 'COMPLETED', verifiedAt: timestamp } }
    };
    expect(SetupJournalSchema.safeParse(value).success).toBe(true);
    expect(SetupJournalSchema.safeParse({ ...value, token: 'must-not-be-persisted' }).success).toBe(false);
    expect(SetupJournalSchema.safeParse({ ...value, steps: { USER_DATA_READY: { state: 'COMPLETED' } } }).success).toBe(false);
  });
});

describe.runIf(process.platform === 'win32')('protected Windows storage integration', () => {
  it('resolves the canonical root beneath the Windows UserProfile known folder', async () => {
    const location = await resolveUserDataLocation();
    expect(location.root).toBe(path.win32.join(location.userProfile!, '.RCommander'));
  });

  it('rejects a symlink/junction anywhere in a local path', async () => {
    const parent = await mkdtemp(path.join(tmpdir(), 'rcommander-reparse-test-'));
    temporaryRoots.push(parent);
    const target = path.join(parent, 'target');
    const link = path.join(parent, 'junction');
    await mkdir(target);
    try {
      await symlink(target, link, 'junction');
    } catch (error) {
      expect(['EPERM', 'EACCES', 'UNKNOWN']).toContain((error as NodeJS.ErrnoException).code);
      return;
    }
    await expect(assertNoReparsePoints(path.join(link, 'child'))).rejects.toMatchObject({ code: 'STORAGE_REPARSE_POINT' });
  }, 20000);
  it('creates a protected data root and journal, then initializes idempotently', async () => {
    const location = await createLocation();
    const first = await initializeUserStorageAt(location);
    expect(first.created).toBe(true);
    expect(first.journal.journalVersion).toBe(1);
    expect(first.journal.currentStep).toBe('USER_DATA_READY');
    await verifyAcl(location.root, 'directory', location.userSid);
    await expect(verifyAcl(location.root, 'directory', 'S-1-5-21-1-2-3-1000')).rejects.toMatchObject({ code: 'STORAGE_ACL_VERIFY_FAILED' });
    await verifyAcl(path.join(location.root, 'setup-journal.json'), 'file', location.userSid);
    for (const name of MANAGED_STORAGE_DIRECTORIES) await verifyAcl(path.join(location.root, name), 'directory', location.userSid);
    const status = await inspectUserStorageAt(location);
    expect(status.state).toBe('READY');
    const second = await initializeUserStorageAt(location);
    expect(second.created).toBe(false);
    expect(second.journal.installationId).toBe(first.journal.installationId);
  }, 60000);

  it('atomically migrates the previous LocalAppData RCommander root and preserves its journal and user configuration', async () => {
    const location = await createLocation();
    const legacyLocation = { ...location, root: path.join(location.localAppData, 'RCommander') };
    const initial = await initializeUserStorageAt(legacyLocation);
    const config = JSON.stringify({ mcpServers: { serena: { cwd: 'C:\\Users\\evgeny\\rcommander' } } });
    await writeFile(path.join(legacyLocation.root, 'config', 'mcp.json'), config, 'utf8');

    const migrated = await initializeUserStorageAt(location);
    expect(migrated.created).toBe(false);
    expect(migrated.journal.installationId).toBe(initial.journal.installationId);
    expect(await readFile(path.join(location.root, 'config', 'mcp.json'), 'utf8')).toBe(config);
    await expect(readFile(path.join(legacyLocation.root, 'setup-journal.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30000);

  it('falls back to the previous ZoneMCP root when the active LocalAppData root is absent', async () => {
    const location = await createLocation();
    const legacyLocation = { ...location, root: path.join(location.localAppData, 'ZoneMCP') };
    await initializeUserStorageAt(legacyLocation);
    const config = JSON.stringify({ mcpServers: { playwright: { enabled: true } } });
    await writeFile(path.join(legacyLocation.root, 'config', 'mcp.json'), config, 'utf8');
    await initializeUserStorageAt(location);
    expect(await readFile(path.join(location.root, 'config', 'mcp.json'), 'utf8')).toBe(config);
  }, 30000);

  it('uses a verified copy fallback when Windows blocks the LocalAppData migration rename and retains the source backup', async () => {
    const location = await createLocation();
    const legacyLocation = { ...location, root: path.join(location.localAppData, 'RCommander') };
    const initial = await initializeUserStorageAt(legacyLocation);
    const config = JSON.stringify({ mcpServers: { serena: { cwd: 'C:\\Users\\evgeny\\rcommander' } } });
    await writeFile(path.join(legacyLocation.root, 'config', 'mcp.json'), config, 'utf8');
    setLegacyRootRenameForTests(async () => {
      const error = new Error('simulated Windows sharing violation') as NodeJS.ErrnoException;
      error.code = 'EPERM';
      throw error;
    });

    const migrated = await initializeUserStorageAt(location);
    expect(migrated.created).toBe(false);
    expect(migrated.journal.installationId).toBe(initial.journal.installationId);
    expect(await readFile(path.join(location.root, 'config', 'mcp.json'), 'utf8')).toBe(config);
    expect(await readFile(path.join(legacyLocation.root, 'config', 'mcp.json'), 'utf8')).toBe(config);
    await verifyAcl(location.root, 'directory', location.userSid);
    await verifyAcl(path.join(location.root, 'config', 'mcp.json'), 'file', location.userSid);
    expect((await inspectUserStorageAt(location)).state).toBe('READY');
    expect(await readFile(path.join(legacyLocation.root, 'setup-journal.json'), 'utf8')).toContain(initial.journal.installationId);
  }, 60000);

  it('can roll migrated data back to the previous LocalAppData root without content loss', async () => {
    const location = await createLocation();
    const legacyLocation = { ...location, root: path.join(location.localAppData, 'RCommander') };
    await initializeUserStorageAt(legacyLocation);
    const config = JSON.stringify({ mcpServers: { context7: { enabled: true } } });
    await writeFile(path.join(legacyLocation.root, 'config', 'mcp.json'), config, 'utf8');
    await initializeUserStorageAt(location);
    expect(await readFile(path.join(location.root, 'config', 'mcp.json'), 'utf8')).toBe(config);
    await rename(location.root, legacyLocation.root);
    expect(await readFile(path.join(legacyLocation.root, 'config', 'mcp.json'), 'utf8')).toBe(config);
    await expect(readFile(path.join(location.root, 'setup-journal.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30000);

  it('refuses migration while Tunnel Client state exists and preserves the source', async () => {
    const location = await createLocation();
    const legacyLocation = { ...location, root: path.join(location.localAppData, 'RCommander') };
    const initial = await initializeUserStorageAt(legacyLocation);
    const pidPath = path.join(legacyLocation.root, 'state', 'tunnel-client.pid');
    await writeFile(pidPath, '12345', 'utf8');

    await expect(initializeUserStorageAt(location)).rejects.toMatchObject({ code: 'STORAGE_LEGACY_TUNNEL_ACTIVE' });
    expect(JSON.parse(await readFile(path.join(legacyLocation.root, 'setup-journal.json'), 'utf8')).installationId).toBe(initial.journal.installationId);
    expect(await readFile(pidPath, 'utf8')).toBe('12345');
    await expect(readFile(path.join(location.root, 'setup-journal.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30000);

  it('atomically replaces a journal while preserving installation identity', async () => {
    const location = await createLocation();
    const initial = await initializeUserStorageAt(location);
    const next: SetupJournal = {
      ...initial.journal,
      runId: 'b6f9c2d2-8d0d-4c8f-aad9-3ac7f3e7d2c1',
      updatedAt: new Date(Date.now() + 1000).toISOString()
    };
    const saved = await persistSetupJournalAt(location, next);
    expect(saved.installationId).toBe(initial.journal.installationId);
    expect(saved.runId).toBe(next.runId);
    const loaded = await loadSetupJournalAt(location);
    expect(loaded.state).toBe('VALID');
    if (loaded.state === 'VALID') expect(loaded.journal.updatedAt).toBe(next.updatedAt);
  }, 20000);

  it('fails closed on a pre-existing writer lock and preserves the prior journal', async () => {
    const location = await createLocation();
    const initial = await initializeUserStorageAt(location);
    const lockPath = path.join(location.root, 'setup-journal.lock');
    await writeFile(lockPath, '', { flag: 'wx' });
    const next: SetupJournal = { ...initial.journal, runId: 'b6f9c2d2-8d0d-4c8f-aad9-3ac7f3e7d2c1', updatedAt: new Date(Date.now() + 1000).toISOString() };
    await expect(persistSetupJournalAt(location, next)).rejects.toMatchObject({ code: 'STORAGE_WRITE_LOCKED' });
    const preserved = JSON.parse(await readFile(path.join(location.root, 'setup-journal.json'), 'utf8')) as SetupJournal;
    expect(preserved.runId).toBe(initial.journal.runId);
    expect(await readFile(lockPath, 'utf8')).toBe('');
  }, 20000);

  it('preserves malformed journal bytes and refuses automatic reset', async () => {
    const location = await createLocation();
    await initializeUserStorageAt(location);
    const journalPath = path.join(location.root, 'setup-journal.json');
    const malformed = '{"journalVersion":999,"private":"do-not-delete"}';
    await writeFile(journalPath, malformed, 'utf8');
    await expect(initializeUserStorageAt(location)).rejects.toMatchObject({ code: 'STORAGE_JOURNAL_INVALID' });
    expect(await readFile(journalPath, 'utf8')).toBe(malformed);
    const status = await inspectUserStorageAt(location);
    expect(status.state).toBe('BLOCKED');
  }, 20000);

  it('rejects oversized journal content without truncating or replacing it', async () => {
    const location = await createLocation();
    await initializeUserStorageAt(location);
    const journalPath = path.join(location.root, 'setup-journal.json');
    const oversized = 'x'.repeat(64 * 1024 + 1);
    await writeFile(journalPath, oversized, 'utf8');
    const loaded = await loadSetupJournalAt(location);
    expect(loaded).toEqual({ state: 'INVALID', reason: 'TOO_LARGE' });
    expect((await readFile(journalPath, 'utf8')).length).toBe(oversized.length);
  }, 20000);
  it('blocks orphaned temporary files without deleting them', async () => {
    const location = await createLocation();
    await initializeUserStorageAt(location);
    const orphan = path.join(location.root, 'setup-journal.00000000-0000-4000-8000-000000000000.tmp');
    await writeFile(orphan, 'partial write', 'utf8');
    const status = await inspectUserStorageAt(location);
    expect(status.state).toBe('BLOCKED');
    expect(await readFile(orphan, 'utf8')).toBe('partial write');
    await expect(loadSetupJournalAt(location)).rejects.toMatchObject({ code: 'STORAGE_ROOT_RECOVERY_REQUIRED' });
  });
  it('rejects a journal update that changes installation identity', async () => {
    const location = await createLocation();
    const initial = await initializeUserStorageAt(location);
    const next = { ...initial.journal, installationId: 'b6f9c2d2-8d0d-4c8f-aad9-3ac7f3e7d2c1' };
    await expect(persistSetupJournalAt(location, next)).rejects.toMatchObject({ code: 'STORAGE_INSTALLATION_ID_MISMATCH' });
  }, 20000);
});