import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteManagedText, readManagedText, writeManagedTextAtomic } from '../src/storage/managed-files.js';
import { resolveUserDataLocation } from '../src/storage/windows.js';

const created: Array<{ area: 'config' | 'prompts' | 'skills'; segments: string[] }> = [];

afterEach(async () => {
  const location = await resolveUserDataLocation();
  for (const item of created.splice(0)) {
    await rm(path.join(location.root, item.area, ...item.segments), { recursive: true, force: true });
    await rm(path.join(location.root, item.area, ...item.segments) + '.lock', { force: true });
  }
});

describe('managed files', () => {
  it('returns a missing read-only catalog without resolving or creating protected storage', async () => {
    const previous = process.env.LOCALAPPDATA;
    process.env.LOCALAPPDATA = path.join(tmpdir(), `zone-mcp-absent-${randomUUID()}`);
    try { expect(await readManagedText('config', ['mcp.json'])).toBeUndefined(); }
    finally {
      if (previous === undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA = previous;
    }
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
    const location = await resolveUserDataLocation();
    const file = path.join(location.root, 'config', name);
    const lock = file + '.lock';
    created.push({ area: 'config', segments: [name] });
    await writeFile(lock, 'held', { flag: 'wx' });
    await expect(writeManagedTextAtomic('config', [name], '{"revision":1}')).rejects.toMatchObject({ code: 'MANAGED_FILE_BUSY' });
  });
});
