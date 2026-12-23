import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { deleteManagedText, readManagedText, setManagedUserDataLocationForTests, writeManagedTextAtomic } from '../src/storage/managed-files.js';
import { resolveUserDataLocation } from '../src/storage/platform.js';

const created: Array<{ area: 'config' | 'prompts' | 'skills'; segments: string[] }> = [];
let isolatedLocalAppData: string | undefined;
let testLocation: Awaited<ReturnType<typeof resolveUserDataLocation>> | undefined;

beforeAll(async () => {
  const actual = await resolveUserDataLocation();
  isolatedLocalAppData = await mkdtemp(path.join(tmpdir(), 'rcommander-managed-'));
  const testRoot = path.join(isolatedLocalAppData, '.RCommander');
  testLocation = {
    ...actual,
    localAppData: isolatedLocalAppData,
    root: testRoot,
    ...(actual.xdgPaths ? {
      xdgPaths: {
        ...actual.xdgPaths,
        config: path.join(isolatedLocalAppData, 'xdg-config'),
        data: testRoot,
        state: path.join(isolatedLocalAppData, 'xdg-state'),
        cache: path.join(isolatedLocalAppData, 'xdg-cache')
      }
    } : {})
  };
  setManagedUserDataLocationForTests(testLocation);
});

afterAll(async () => {
  setManagedUserDataLocationForTests(undefined);
  if (isolatedLocalAppData) await rm(isolatedLocalAppData, { recursive: true, force: true });
});

afterEach(async () => {
  if (!testLocation) return;
  for (const item of created.splice(0)) {
    const areaRoot = item.area === 'config' ? (testLocation.xdgPaths?.config ?? testLocation.root) : path.join(testLocation.root, item.area);
    await rm(path.join(areaRoot, ...item.segments), { recursive: true, force: true });
    await rm(path.join(areaRoot, ...item.segments) + '.lock', { force: true });
  }
});

describe('managed files', () => {
  it('returns a missing read-only catalog without creating protected storage', async () => {
    expect(await readManagedText('config', ['mcp.json'])).toBeUndefined();
  });

  it('writes and reads a bounded file atomically, including replacement', async () => {
    const name = `test-${randomUUID()}.json`;
    created.push({ area: 'config', segments: [name] });
    expect(await readManagedText('config', [name])).toBeUndefined();
    await writeManagedTextAtomic('config', [name], '{"revision":1}');
    expect(await readManagedText('config', [name])).toBe('{"revision":1}');
    await writeManagedTextAtomic('config', [name], '{"revision":2}');
    expect(await readManagedText('config', [name])).toBe('{"revision":2}');
  });

  it('creates protected nested directories for skill files', async () => {
    const id = `test-${randomUUID()}`;
    created.push({ area: 'skills', segments: [id] });
    await writeManagedTextAtomic('skills', [id, 'SKILL.md'], '---\nname: test\ndescription: test skill\n---\nBody');
    expect(await readManagedText('skills', [id, 'SKILL.md'])).toContain('name: test');
  });

  it('deletes only an exact managed regular file and treats missing parents as absent', async () => {
    const name = `test-${randomUUID()}.txt`;
    created.push({ area: 'prompts', segments: [name] });
    await writeManagedTextAtomic('prompts', [name], 'temporary');
    await expect(deleteManagedText('prompts', [name])).resolves.toBe(true);
    await expect(readManagedText('prompts', [name])).resolves.toBeUndefined();
    await expect(deleteManagedText('prompts', ['missing-parent', 'item.txt'])).resolves.toBe(false);
  });

  it('rejects traversal, reserved Windows names and oversized content', async () => {
    await expect(readManagedText('config', ['..', 'escape.json'])).rejects.toMatchObject({ code: 'MANAGED_PATH_INVALID' });
    await expect(writeManagedTextAtomic('config', ['CON.txt'], 'x')).rejects.toMatchObject({ code: 'MANAGED_PATH_INVALID' });
    await expect(writeManagedTextAtomic('config', [`test-${randomUUID()}.txt`], 'oversized', 2)).rejects.toMatchObject({ code: 'MANAGED_FILE_TOO_LARGE' });
  });

  it('fails closed when another writer owns the exact file lock', async () => {
    const name = `test-${randomUUID()}.json`;
    if (!testLocation) throw new Error('test location not initialized');
    const file = path.join(testLocation.xdgPaths?.config ?? testLocation.root, name);
    const lock = file + '.lock';
    created.push({ area: 'config', segments: [name] });
    await writeFile(lock, 'held', { flag: 'wx' });
    await expect(writeManagedTextAtomic('config', [name], '{"revision":1}')).rejects.toMatchObject({ code: 'MANAGED_FILE_BUSY' });
  });
});
