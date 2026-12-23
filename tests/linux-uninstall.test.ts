import { chmod, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectUninstallAt, uninstallProductDataAt } from '../src/storage/uninstall.js';
import type { UserDataLocation } from '../src/storage/contracts.js';

const roots: string[] = [];
async function fixture(): Promise<{ base: string; location: UserDataLocation }> {
  const base = await mkdtemp(path.join(os.tmpdir(), 'rcommander-linux-uninstall-'));
  roots.push(base);
  await chmod(base, 0o700);
  const xdgPaths = {
    config: path.join(base, 'config', 'rcommander'),
    data: path.join(base, 'data', 'rcommander'),
    state: path.join(base, 'state', 'rcommander'),
    cache: path.join(base, 'cache', 'rcommander')
  };
  await mkdir(xdgPaths.data, { recursive: true, mode: 0o700 });
  await mkdir(xdgPaths.config, { recursive: true, mode: 0o700 });
  await chmod(xdgPaths.data, 0o700);
  await chmod(xdgPaths.config, 0o700);
  const uid = process.geteuid?.() ?? -1;
  const location: UserDataLocation = {
    root: xdgPaths.data,
    localAppData: xdgPaths.config,
    userSid: `uid:${uid}`,
    userProfile: base,
    platform: 'linux',
    uid,
    ...(process.getegid === undefined ? {} : { gid: process.getegid() }),
    xdgPaths
  };
  return { base, location };
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe.runIf(process.platform === 'linux')('Linux XDG uninstall adapter', () => {
  it('inventories and removes only the protected data and config roots after explicit confirmation', async () => {
    const { location } = await fixture();
    await writeFile(path.join(location.root, 'setup-journal.json'), '{}', { mode: 0o600 });
    await writeFile(path.join(location.xdgPaths!.config, 'mcp.json'), '{}', { mode: 0o600 });
    const inventory = await inspectUninstallAt(location);
    expect(inventory.canDeleteProductData).toBe(true);
    expect(inventory.items).toContainEqual(expect.objectContaining({ name: 'setup-journal.json', state: 'PRESENT' }));
    expect(inventory.items).toContainEqual(expect.objectContaining({ name: 'xdg-config', state: 'PRESENT' }));
    const result = await uninstallProductDataAt(location, { confirmed: true });
    expect(result.remaining).toEqual([]);
    await expect(lstat(location.root)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(lstat(location.xdgPaths!.config)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('blocks unknown XDG config entries and preserves them', async () => {
    const { location } = await fixture();
    const unknown = path.join(location.xdgPaths!.config, 'unrecognized.json');
    await writeFile(unknown, '{}', { mode: 0o600 });
    const inventory = await inspectUninstallAt(location);
    expect(inventory.canDeleteProductData).toBe(false);
    await expect(uninstallProductDataAt(location, { confirmed: true })).rejects.toThrow('blocked');
    expect(await readFile(unknown, 'utf8')).toBe('{}');
  });

  it('rejects unsafe modes and symbolic links in the data root', async () => {
    const { base, location } = await fixture();
    const unsafe = path.join(location.root, 'setup-journal.json');
    await writeFile(unsafe, '{}', { mode: 0o640 });
    const inventory = await inspectUninstallAt(location);
    expect(inventory.canDeleteProductData).toBe(false);
    expect(await lstat(unsafe)).toBeTruthy();
    await rm(unsafe);
    const outside = path.join(base, 'outside');
    await writeFile(outside, '{}', { mode: 0o600 });
    await (await import('node:fs/promises')).symlink(outside, unsafe);
    const linked = await inspectUninstallAt(location);
    expect(linked.canDeleteProductData).toBe(false);
    expect(await readFile(outside, 'utf8')).toBe('{}');
  });
});
