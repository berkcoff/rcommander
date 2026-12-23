import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openFirstRunGuide } from '../src/setup/guide.js';
import type { UserDataLocation } from '../src/storage/contracts.js';

const temporaryRoots: string[] = [];
async function createLocation(withState = true): Promise<UserDataLocation> {
  const base = await mkdtemp(path.join(os.tmpdir(), 'rcommander-guide-'));
  temporaryRoots.push(base);
  const root = path.join(base, '.RCommander');
  if (withState) await mkdir(path.join(root, 'state'), { recursive: true });
  return { root, localAppData: base, userSid: 'S-1-5-21-test' };
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('first-run setup guide', () => {
  it('opens once and persists a marker in the initialized state directory', async () => {
    const location = await createLocation();
    const opener = vi.fn(async () => undefined);
    const first = await openFirstRunGuide(location, opener);
    expect(first.opened).toBe(true);
    expect(first.remembered).toBe(true);
    expect(opener).toHaveBeenCalledOnce();
    const markerPath = path.join(location.root, 'state', 'first-run-guide-shown.json');
    expect((await stat(markerPath)).isFile()).toBe(true);
    expect(await readFile(markerPath, 'utf8')).toContain('"schemaVersion":1');

    const second = await openFirstRunGuide(location, opener);
    expect(second.opened).toBe(false);
    expect(second.remembered).toBe(true);
    expect(opener).toHaveBeenCalledOnce();
  });

  it('still opens the guide before storage initialization without creating a marker', async () => {
    const location = await createLocation(false);
    const opener = vi.fn(async () => undefined);
    const result = await openFirstRunGuide(location, opener);
    expect(result.opened).toBe(true);
    expect(result.remembered).toBe(false);
    expect(opener).toHaveBeenCalledOnce();
  });

  it('does not open the guide when the marker exists but is malformed', async () => {
    const location = await createLocation();
    const markerPath = path.join(location.root, 'state', 'first-run-guide-shown.json');
    await import('node:fs/promises').then(({ writeFile }) => writeFile(markerPath, '{"schemaVersion":99}'));
    const opener = vi.fn(async () => undefined);
    await expect(openFirstRunGuide(location, opener)).rejects.toThrow('marker is invalid');
    expect(opener).not.toHaveBeenCalled();
  });
});
