import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FilesystemToolError, listDirectory, searchNames } from '../src/filesystem-read-only.js';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'zone-mcp-fs-'));
  roots.push(root);
  await mkdir(path.join(root, 'Nested'));
  await writeFile(path.join(root, 'alpha.txt'), 'alpha');
  await writeFile(path.join(root, 'Nested', 'report.log'), 'report');
  return root;
}

describe('read-only filesystem operations', () => {
  it('refuses access when no roots are configured', async () => {
    await expect(listDirectory(os.tmpdir(), [])).rejects.toMatchObject({ code: 'FILESYSTEM_ROOTS_NOT_CONFIGURED' });
    await expect(searchNames(os.tmpdir(), [], 'alpha')).rejects.toMatchObject({ code: 'FILESYSTEM_ROOTS_NOT_CONFIGURED' });
  });

  it('lists one directory with bounded pagination and metadata only', async () => {
    const root = await fixture();
    const result = await listDirectory(root, [root], 0, 1);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ name: 'alpha.txt', type: 'file', size: 5 });
    expect(result).toMatchObject({ offset: 0, limit: 1, total: null, truncated: true });
    const complete = await listDirectory(root, [root], 0, 10);
    expect(complete).toMatchObject({ total: 2, truncated: false });
    expect(result.entries[0]).not.toHaveProperty('content');
  });

  it('searches literal names recursively and returns relative paths only', async () => {
    const root = await fixture();
    const result = await searchNames(root, [root], 'REPORT');
    expect(result.matches).toEqual([{ path: path.join('Nested', 'report.log'), type: 'file', size: 6 }]);
    expect(result.reason).toBe('complete');
  });

  it('rejects relative paths and invalid pagination', async () => {
    const root = await fixture();
    await expect(listDirectory('.', [root])).rejects.toMatchObject({ code: 'INVALID_PATH' });
    await expect(listDirectory(root, [root], 10_001)).rejects.toMatchObject({ code: 'INVALID_OFFSET' });
    await expect(listDirectory(root, [root], 0, 201)).rejects.toMatchObject({ code: 'INVALID_LIMIT' });
  });

  it('rejects paths outside configured roots', async () => {
    const root = await fixture();
    const other = await mkdtemp(path.join(os.tmpdir(), 'zone-mcp-outside-'));
    roots.push(other);
    await expect(listDirectory(other, [root])).rejects.toMatchObject({ code: 'PATH_NOT_IN_CONFIGURED_ROOTS' });
  });
});