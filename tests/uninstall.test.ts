import { mkdtemp, mkdir, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectUninstallAt, uninstallProductDataAt, RUNTIME_CREDENTIAL_TARGET, type UninstallPlatform } from '../src/storage/uninstall.js';
import type { UserDataLocation } from '../src/storage/contracts.js';

const roots: string[] = [];
async function fixture(): Promise<{ location: UserDataLocation; platform: UninstallPlatform }> {
  const localAppData = await mkdtemp(path.join(os.tmpdir(), 'rcommander-uninstall-'));
  roots.push(localAppData);
  const root = path.join(localAppData, '.RCommander');
  await mkdir(root);
  const location: UserDataLocation = { root, localAppData, userSid: 'S-1-5-21-1-2-3-1001', userProfile: localAppData };
  let credential = true;
  const platform: UninstallPlatform = {
    verifyRoot: async (candidate) => { if (candidate.root !== root) throw new Error('root mismatch'); },
    verifyFile: async (file) => { const stat = await import('node:fs/promises').then((fs) => fs.lstat(file)); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('unsafe'); },
    verifyDirectory: async (directory) => { const stat = await import('node:fs/promises').then((fs) => fs.lstat(directory)); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('unsafe directory'); },
    verifyExternalFile: async (file) => { const stat = await import('node:fs/promises').then((fs) => fs.lstat(file)); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('unsafe external file'); },
    protectExternalFile: async () => undefined,
    tunnelClientRunning: async () => false,
    removeFile: async (file) => { await rm(file); },
    removeDirectory: async (directory) => { await rm(directory, { recursive: true }); },
    removeRoot: async (directory) => { await rmdir(directory); },
    credentialPresent: async (target) => { expect(target).toBe(RUNTIME_CREDENTIAL_TARGET); return credential; },
    deleteCredential: async (target) => { expect(target).toBe(RUNTIME_CREDENTIAL_TARGET); credential = false; }
  };
  return { location, platform };
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe.skipIf(process.platform !== 'win32')('D5-D Windows uninstall inventory and deletion', () => {
  it('lists only recognized product files and dry-run inspection does not mutate them', async () => {
    const { location, platform } = await fixture();
    await writeFile(path.join(location.root, 'setup-journal.json'), '{"test":true}');
    const before = await readdir(location.root);
    const inventory = await inspectUninstallAt(location, { platform, checkCredential: true });
    expect(inventory.canDeleteProductData).toBe(true);
    expect(inventory.items.map((item) => item.name)).toEqual(['setup-journal.json']);
    expect(inventory.credentialPresent).toBe('PRESENT');
    expect(await readdir(location.root)).toEqual(before);
  });

  it('recognizes and deletes only known managed directories after explicit confirmation', async () => {
    const { location, platform } = await fixture();
    const directory = path.join(location.root, 'components');
    await mkdir(path.join(directory, 'tunnel-client'), { recursive: true });
    await writeFile(path.join(directory, 'tunnel-client', 'runtime.exe'), 'fixture');
    const inventory = await inspectUninstallAt(location, { platform });
    expect(inventory.canDeleteProductData).toBe(true);
    expect(inventory.items).toContainEqual(expect.objectContaining({ name: 'components', kind: 'owned-directory', state: 'PRESENT' }));
    const result = await uninstallProductDataAt(location, { confirmed: true, platform });
    expect(result.deleted).toContain('components');
    expect(result.remaining).toEqual([]);
    await expect(readdir(directory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('blocks deletion on unknown entries, writer locks and orphaned temporary files', async () => {
    for (const name of ['unrelated.txt', 'security-audit.jsonl.lock', 'host-rendezvous.json', 'host-stop.request', 'security-audit.manifest.123e4567-e89b-12d3-a456-426614174000.tmp']) {
      const { location, platform } = await fixture();
      await writeFile(path.join(location.root, name), 'preserve');
      const inventory = await inspectUninstallAt(location, { platform });
      expect(inventory.canDeleteProductData).toBe(false);
      await expect(uninstallProductDataAt(location, { confirmed: true, platform })).rejects.toThrow('blocked');
      expect(await readFile(path.join(location.root, name), 'utf8')).toBe('preserve');
    }
  });

  it('requires explicit confirmation and never removes the credential by default', async () => {
    const { location, platform } = await fixture();
    await writeFile(path.join(location.root, 'security-config.json'), '{}');
    await expect(uninstallProductDataAt(location, { confirmed: false, platform })).rejects.toThrow('confirmation');
    const result = await uninstallProductDataAt(location, { confirmed: true, platform });
    expect(result.deleted).toEqual(['security-config.json']);
    expect(result.credentialDeleted).toBe(false);
    expect(result.remaining).toEqual([]);
  });

  it('deletes only the exact runtime credential target after the separate explicit option', async () => {
    const { location, platform } = await fixture();
    await writeFile(path.join(location.root, 'setup-journal.json'), '{}');
    const result = await uninstallProductDataAt(location, { confirmed: true, deleteRuntimeCredential: true, platform });
    expect(result.credentialDeleted).toBe(true);
    expect(result.remaining).toEqual([]);
  });

  it('includes only the exact RCommander launcher/profile files and removes them after tunnel-client is stopped', async () => {
    const { location, platform } = await fixture();
    const directory = path.join(location.userProfile!, '.config', 'tunnel-client');
    await mkdir(directory, { recursive: true });
    const launcher = path.join(directory, 'Start-RCommanderTunnel.ps1');
    const profile = path.join(directory, 'zone-mcp-local.yaml');
    const unrelated = path.join(directory, 'other-profile.yaml');
    await writeFile(launcher, 'launcher fixture');
    await writeFile(profile, 'profile fixture');
    await writeFile(unrelated, 'unrelated fixture');
    const inventory = await inspectUninstallAt(location, { platform });
    expect(inventory.items.filter((item) => item.kind === 'launcher-profile').map((item) => item.name).sort())
      .toEqual(['Start-RCommanderTunnel.ps1', 'zone-mcp-local.yaml']);
    const result = await uninstallProductDataAt(location, { confirmed: true, platform });
    expect(result.deleted).toContain('Start-RCommanderTunnel.ps1');
    expect(result.deleted).toContain('zone-mcp-local.yaml');
    expect(await readFile(unrelated, 'utf8')).toBe('unrelated fixture');
  });

  it('rechecks tunnel-client state after inventory before deleting any product data', async () => {
    const { location, platform } = await fixture();
    const directory = path.join(location.userProfile!, '.config', 'tunnel-client');
    await mkdir(directory, { recursive: true });
    const launcher = path.join(directory, 'Start-RCommanderTunnel.ps1');
    const productFile = path.join(location.root, 'setup-journal.json');
    await writeFile(launcher, 'launcher');
    await writeFile(productFile, '{}');
    let checks = 0;
    const racing: UninstallPlatform = { ...platform, tunnelClientRunning: async () => { checks += 1; return checks > 1; } };
    await expect(uninstallProductDataAt(location, { confirmed: true, platform: racing })).rejects.toThrow('became active');
    expect(await readFile(launcher, 'utf8')).toBe('launcher');
    expect(await readFile(productFile, 'utf8')).toBe('{}');
  });

  it('blocks launcher/profile deletion while tunnel-client.exe is running', async () => {
    const { location, platform } = await fixture();
    const directory = path.join(location.userProfile!, '.config', 'tunnel-client');
    await mkdir(directory, { recursive: true });
    const launcher = path.join(directory, 'Start-RCommanderTunnel.ps1');
    await writeFile(launcher, 'preserve while running');
    const running: UninstallPlatform = { ...platform, tunnelClientRunning: async () => true };
    const inventory = await inspectUninstallAt(location, { platform: running });
    expect(inventory.canDeleteProductData).toBe(false);
    expect(inventory.tunnelClientRunning).toBe(true);
    await expect(uninstallProductDataAt(location, { confirmed: true, platform: running })).rejects.toThrow('blocked');
    expect(await readFile(launcher, 'utf8')).toBe('preserve while running');
  });

  it('preserves unrelated siblings outside the canonical product root', async () => {
    const { location, platform } = await fixture();
    const sibling = path.join(location.localAppData, 'unrelated-user-data.txt');
    await writeFile(sibling, 'untouched');
    await writeFile(path.join(location.root, 'setup-journal.json'), '{}');
    await uninstallProductDataAt(location, { confirmed: true, platform });
    expect(await readFile(sibling, 'utf8')).toBe('untouched');
  });

  it('rechecks the product root and preserves files if a writer lock appears after inventory', async () => {
    const { location, platform } = await fixture();
    const productFile = path.join(location.root, 'setup-journal.json');
    const lockFile = path.join(location.root, 'security-audit.jsonl.lock');
    await writeFile(productFile, '{}');
    let rootChecks = 0;
    const racing: UninstallPlatform = {
      ...platform,
      verifyRoot: async () => {
        rootChecks += 1;
        if (rootChecks === 2) await writeFile(lockFile, 'concurrent writer');
      }
    };
    const result = await uninstallProductDataAt(location, { confirmed: true, platform: racing });
    expect(result.deleted).toEqual([]);
    expect(result.remaining).toContain(path.win32.join(location.root, 'setup-journal.json'));
    expect(await readFile(productFile, 'utf8')).toBe('{}');
    expect(await readFile(lockFile, 'utf8')).toBe('concurrent writer');
  });

  it('reports partial deletion and remaining paths without claiming success', async () => {
    const { location, platform } = await fixture();
    await writeFile(path.join(location.root, 'setup-journal.json'), '{}');
    const failing: UninstallPlatform = { ...platform, removeFile: async () => { throw new Error('locked'); } };
    const result = await uninstallProductDataAt(location, { confirmed: true, platform: failing });
    expect(result.deleted).toEqual([]);
    expect(result.remaining).toContain(path.win32.join(location.root, 'setup-journal.json'));
    expect(result.remaining).toContain(location.root);
    expect(await readdir(location.root)).toEqual(['setup-journal.json']);
  });
});
