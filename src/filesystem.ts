import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { OperationContext } from './operations/context.js';

export class FilesystemToolError extends Error {
  constructor(public readonly code: string) { super(code); this.name = 'FilesystemToolError'; }
}
const MAX_READ_BYTES = 256 * 1024;
const MAX_WRITE_BYTES = 256 * 1024;
const MAX_HASH_BYTES = 64 * 1024 * 1024;
function absolute(value: string): string {
  if (!path.isAbsolute(value) || value.includes('\0')) throw new FilesystemToolError('INVALID_PATH');
  if (process.platform === 'win32') {
    if (/^(?:\\\\\\?\\|\\\\\\.\\)/.test(value) || value.indexOf(':', 2) !== -1) throw new FilesystemToolError('INVALID_PATH');
    if (value.split(/[\\/]+/).some((part) => part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\\.|$)/i.test(part))) throw new FilesystemToolError('INVALID_PATH');
  } else if (value.split(path.sep).some((part) => part === '..')) throw new FilesystemToolError('INVALID_PATH');
  return path.resolve(value);
}
async function regularFile(target: string) {
  const info = await lstat(target);
  if (info.isSymbolicLink() || !info.isFile()) throw new FilesystemToolError('NOT_A_REGULAR_FILE');
  return info;
}
export async function statPath(value: string) {
  const target = absolute(value); const info = await lstat(target);
  if (info.isSymbolicLink()) throw new FilesystemToolError('SYMLINK_NOT_SUPPORTED');
  return { path: target, type: info.isDirectory() ? 'directory' : info.isFile() ? 'file' : 'other', size: info.isFile() ? info.size : null, createdAt: info.birthtime.toISOString(), modifiedAt: info.mtime.toISOString(), accessedAt: info.atime.toISOString(), readonly: (info.mode & 0o222) === 0 };
}
export async function readFileText(value: string, maxBytes = MAX_READ_BYTES) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_READ_BYTES) throw new FilesystemToolError('INVALID_LIMIT');
  const target = absolute(value); const info = await regularFile(target);
  if (info.size > maxBytes) throw new FilesystemToolError('FILE_TOO_LARGE');
  const chunks: Buffer[] = []; let bytes = 0;
  for await (const chunk of createReadStream(target, { start: 0, end: maxBytes })) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); bytes += part.length;
    if (bytes > maxBytes) throw new FilesystemToolError('FILE_TOO_LARGE');
    chunks.push(part);
  }
  const data = Buffer.concat(chunks, bytes);
  try { return { path: target, text: new TextDecoder('utf-8', { fatal: true }).decode(data), bytes: data.length, encoding: 'utf-8' as const }; }
  catch { throw new FilesystemToolError('UNSUPPORTED_ENCODING'); }
}
export async function writeFileText(value: string, content: string, overwrite: boolean, context: OperationContext) {
  const target = absolute(value); const data = Buffer.from(content, 'utf8');
  if (data.length > MAX_WRITE_BYTES) throw new FilesystemToolError('CONTENT_TOO_LARGE');
  const parent = path.dirname(target); const parentInfo = await lstat(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink()) throw new FilesystemToolError('INVALID_PARENT');
  let exists = false;
  try { const current = await lstat(target); exists = true; if (current.isSymbolicLink() || !current.isFile()) throw new FilesystemToolError('TARGET_NOT_REGULAR_FILE'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (exists && !overwrite) throw new FilesystemToolError('ALREADY_EXISTS');
  const temp = path.join(parent, `.rcommander-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, data, { flag: 'wx' });
    context.markSideEffectStarted();
    if (overwrite) {
      const latest = await lstat(target).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return undefined; throw e; });
      if (!latest || latest.isSymbolicLink() || !latest.isFile()) throw new FilesystemToolError('TARGET_CHANGED');
    } else {
      const latest = await lstat(target).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return undefined; throw e; });
      if (latest) throw new FilesystemToolError('ALREADY_EXISTS');
    }
    await rename(temp, target); context.markSideEffectCompleted();
    return { path: target, bytesWritten: data.length, overwritten: exists };
  } finally { await rm(temp, { force: true }).catch(() => undefined); }
}
export async function movePath(sourceValue: string, destinationValue: string, context: OperationContext) {
  const source = absolute(sourceValue), destination = absolute(destinationValue);
  const sourceInfo = await lstat(source); if (sourceInfo.isSymbolicLink()) throw new FilesystemToolError('SYMLINK_NOT_SUPPORTED');
  const parentInfo = await lstat(path.dirname(destination)); if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink()) throw new FilesystemToolError('INVALID_PARENT');
  try { await lstat(destination); throw new FilesystemToolError('DESTINATION_EXISTS'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  context.markSideEffectStarted(); await rename(source, destination); context.markSideEffectCompleted();
  return { source, destination, type: sourceInfo.isDirectory() ? 'directory' : 'file' };
}
export async function deletePath(value: string, recursive: boolean, context: OperationContext) {
  const target = absolute(value); const info = await lstat(target);
  if (info.isSymbolicLink()) throw new FilesystemToolError('SYMLINK_NOT_SUPPORTED');
  if (info.isDirectory() && !recursive) {
    const { readdir } = await import('node:fs/promises');
    if ((await readdir(target)).length) throw new FilesystemToolError('DIRECTORY_NOT_EMPTY');
  }
  context.markSideEffectStarted(); if (info.isDirectory() && !recursive) await rmdir(target); else await rm(target, { recursive, force: false }); context.markSideEffectCompleted();
  return { path: target, deleted: true, type: info.isDirectory() ? 'directory' : 'file', recursive };
}
export async function hashFile(value: string, maxBytes = MAX_HASH_BYTES) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_HASH_BYTES) throw new FilesystemToolError('INVALID_LIMIT');
  const target = absolute(value); const info = await regularFile(target);
  if (info.size > maxBytes) throw new FilesystemToolError('FILE_TOO_LARGE');
  const hash = createHash('sha256'); let bytes = 0;
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(target, { highWaterMark: 64 * 1024 });
    stream.on('data', (chunk: Buffer) => { bytes += chunk.length; if (bytes > maxBytes) { stream.destroy(new FilesystemToolError('FILE_TOO_LARGE')); return; } hash.update(chunk); });
    stream.once('error', reject); stream.once('end', resolve);
  });
  return { path: target, algorithm: 'sha256' as const, hash: hash.digest('hex'), bytes };
}
