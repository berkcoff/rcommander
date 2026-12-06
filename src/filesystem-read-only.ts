import { lstat, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';

export interface FileEntry {
  name: string;
  type: 'file' | 'directory';
  size: number | null;
  modifiedAt: string;
}

export interface ListResult {
  entries: FileEntry[];
  offset: number;
  limit: number;
  total: number | null;
  truncated: boolean;
}

export interface SearchResult {
  matches: Array<{ path: string; type: 'file' | 'directory'; size: number | null }>;
  visited: number;
  truncated: boolean;
  reason: 'complete' | 'depth' | 'entry_limit' | 'result_limit' | 'time_limit';
}

export class FilesystemToolError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'FilesystemToolError';
  }
}

function compareNames(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  return a < b ? -1 : a > b ? 1 : left < right ? -1 : left > right ? 1 : 0;
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function validateAbsolutePath(value: string): void {
  if (!path.isAbsolute(value) || value.includes('\0')) throw new FilesystemToolError('INVALID_PATH');
  if (process.platform === 'win32') {
    if (/^(?:\\\\|\\\\\?\\|\\\\\.\\)/.test(value) || value.indexOf(':', 2) !== -1) throw new FilesystemToolError('INVALID_PATH');
    if (value.split(/[\\/]+/).some((part) => part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
      throw new FilesystemToolError('INVALID_PATH');
    }
  } else if (value.split(path.sep).some((part) => part === '..')) {
    throw new FilesystemToolError('INVALID_PATH');
  }
}

async function resolveInsideRoot(requestedPath: string, configuredRoots: readonly string[]): Promise<{ target: string; root: string }> {
  validateAbsolutePath(requestedPath);
  if (configuredRoots.length === 0) throw new FilesystemToolError('FILESYSTEM_ROOTS_NOT_CONFIGURED');
  for (const configuredRoot of configuredRoots) {
    try {
      const [rootStat, targetStat] = await Promise.all([lstat(configuredRoot), lstat(requestedPath)]);
      if (rootStat.isSymbolicLink() || targetStat.isSymbolicLink()) continue;
      const [root, target] = await Promise.all([realpath(configuredRoot), realpath(requestedPath)]);
      if (isWithin(root, target)) return { target, root };
    } catch {
      // A missing, inaccessible, or changing candidate is not eligible for another root.
    }
  }
  throw new FilesystemToolError('PATH_NOT_IN_CONFIGURED_ROOTS');
}

async function readNamesBounded(directoryPath: string, maximum: number): Promise<{ names: string[]; overflow: boolean }> {
  const names: string[] = [];
  let overflow = false;
  const directory = await opendir(directoryPath);
  try {
    for await (const entry of directory) {
      names.push(entry.name);
      if (names.length > maximum) {
        overflow = true;
        break;
      }
    }
  } finally {
    try { await directory.close(); } catch { /* The async iterator may already have closed it. */ }
  }
  if (overflow) names.pop();
  names.sort(compareNames);
  return { names, overflow };
}

export async function listDirectory(
  requestedPath: string,
  configuredRoots: readonly string[],
  offset = 0,
  limit = 100
): Promise<ListResult> {
  if (!Number.isInteger(offset) || offset < 0 || offset > 10_000) throw new FilesystemToolError('INVALID_OFFSET');
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new FilesystemToolError('INVALID_LIMIT');
  const { target } = await resolveInsideRoot(requestedPath, configuredRoots);
  const info = await lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new FilesystemToolError('NOT_A_DIRECTORY');
  const { names, overflow } = await readNamesBounded(target, offset + limit);
  const entries: FileEntry[] = [];
  for (const name of names.slice(offset, offset + limit)) {
    const fullPath = path.join(target, name);
    try {
      const item = await lstat(fullPath);
      if (item.isSymbolicLink() || (!item.isFile() && !item.isDirectory())) continue;
      entries.push({ name, type: item.isDirectory() ? 'directory' : 'file', size: item.isFile() ? item.size : null, modifiedAt: item.mtime.toISOString() });
    } catch {
      // Entries that disappear or become inaccessible during enumeration are omitted.
    }
  }
  return {
    entries,
    offset,
    limit,
    total: overflow ? null : names.length,
    truncated: overflow || offset + limit < names.length
  };
}

export async function searchNames(
  requestedRoot: string,
  configuredRoots: readonly string[],
  query: string
): Promise<SearchResult> {
  if (query.length < 1 || query.length > 128 || query.includes('\0')) throw new FilesystemToolError('INVALID_QUERY');
  const { target: root } = await resolveInsideRoot(requestedRoot, configuredRoots);
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new FilesystemToolError('NOT_A_DIRECTORY');
  const matches: SearchResult['matches'] = [];
  const stack: Array<{ directory: string; relative: string; depth: number }> = [{ directory: root, relative: '', depth: 0 }];
  const deadline = Date.now() + 10_000;
  let visited = 0;
  let reason: SearchResult['reason'] = 'complete';
  while (stack.length > 0) {
    if (Date.now() >= deadline) { reason = 'time_limit'; break; }
    const current = stack.pop()!;
    const remaining = 1_000 - visited;
    if (remaining <= 0) { reason = 'entry_limit'; break; }
    let batch: { names: string[]; overflow: boolean };
    try { batch = await readNamesBounded(current.directory, remaining); }
    catch { continue; }
    if (batch.overflow) reason = 'entry_limit';
    for (const name of batch.names) {
      if (Date.now() >= deadline) { reason = 'time_limit'; break; }
      if (visited >= 1_000) { reason = 'entry_limit'; break; }
      visited += 1;
      const fullPath = path.join(current.directory, name);
      const relative = current.relative ? path.join(current.relative, name) : name;
      let item;
      try { item = await lstat(fullPath); } catch { continue; }
      if (item.isSymbolicLink() || (!item.isFile() && !item.isDirectory())) continue;
      if (name.toLowerCase().includes(query.toLowerCase())) {
        matches.push({ path: relative, type: item.isDirectory() ? 'directory' : 'file', size: item.isFile() ? item.size : null });
        if (matches.length >= 100) { reason = 'result_limit'; break; }
      }
      if (item.isDirectory()) {
        if (current.depth < 8) stack.push({ directory: fullPath, relative, depth: current.depth + 1 });
        else reason = reason === 'complete' ? 'depth' : reason;
      }
    }
    if (reason !== 'complete') break;
  }
  return { matches, visited, truncated: reason !== 'complete' || stack.length > 0, reason };
}

// No roots are configured by default. A separate owner-directed setup step is required.
export const CONFIGURED_FILESYSTEM_ROOTS: readonly string[] = Object.freeze([]);