import { constants as fsConstants } from 'node:fs';
import { open, lstat, link, mkdir, rename, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { StorageError, type UserDataLocation } from './contracts.js';
import { applyAndVerifyAcl, assertNoReparsePoints, ensurePlatformStorageParents, verifyAcl } from './platform.js';

export const CONFIG_FILE_NAME = 'security-config.json';
export const CONFIG_MAX_BYTES = 64 * 1024;

export type ProtectedJsonRead =
  | { state: 'MISSING' }
  | { state: 'VALID_JSON'; value: unknown }
  | { state: 'INVALID'; reason: 'TOO_LARGE' | 'UNSAFE_FILE' | 'UNREADABLE' | 'JSON' };

function configRoot(location: UserDataLocation): string {
  return location.xdgPaths?.config ?? location.root;
}

export async function readProtectedJsonAt(
  location: UserDataLocation,
  fileName: typeof CONFIG_FILE_NAME
): Promise<ProtectedJsonRead> {
  const root = configRoot(location);
  const filePath = path.join(root, fileName);
  await assertNoReparsePoints(root);
  let rootInfo;
  try { rootInfo = await lstat(root); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'MISSING' };
    return { state: 'INVALID', reason: 'UNREADABLE' };
  }
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) return { state: 'INVALID', reason: 'UNSAFE_FILE' };
  try { await verifyAcl(root, 'directory', location.userSid); }
  catch { return { state: 'INVALID', reason: 'UNSAFE_FILE' }; }
  await assertNoReparsePoints(filePath);
  let info;
  try { info = await lstat(filePath); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'MISSING' };
    return { state: 'INVALID', reason: 'UNREADABLE' };
  }
  if (!info.isFile() || info.isSymbolicLink()) return { state: 'INVALID', reason: 'UNSAFE_FILE' };
  if (info.size > CONFIG_MAX_BYTES) return { state: 'INVALID', reason: 'TOO_LARGE' };
  try { await verifyAcl(filePath, 'file', location.userSid); }
  catch { return { state: 'INVALID', reason: 'UNSAFE_FILE' }; }
  let handle: FileHandle;
  try { handle = await open(filePath, process.platform === 'linux' ? fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW : 'r'); }
  catch { return { state: 'INVALID', reason: 'UNREADABLE' }; }
  let contents: string;
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > CONFIG_MAX_BYTES) return { state: 'INVALID', reason: 'TOO_LARGE' };
    if (process.platform === 'linux' && (before.uid !== location.uid || (before.mode & 0o777) !== 0o600)) return { state: 'INVALID', reason: 'UNSAFE_FILE' };
    const buffer = Buffer.alloc(CONFIG_MAX_BYTES + 1);
    let total = 0;
    while (total < buffer.length) {
      const read = await handle.read(buffer, total, buffer.length - total, total);
      if (read.bytesRead === 0) break;
      total += read.bytesRead;
    }
    const after = await handle.stat();
    if (after.size > CONFIG_MAX_BYTES || after.size > before.size || total > CONFIG_MAX_BYTES) return { state: 'INVALID', reason: 'TOO_LARGE' };
    contents = buffer.subarray(0, total).toString('utf8');
  } catch { return { state: 'INVALID', reason: 'UNREADABLE' }; }
  finally { await handle.close().catch(() => undefined); }
  try { return { state: 'VALID_JSON', value: JSON.parse(contents) as unknown }; }
  catch { return { state: 'INVALID', reason: 'JSON' }; }
}

/** Creates a new protected JSON file only; it never replaces an existing file. */
export async function createProtectedJsonAt(
  location: UserDataLocation,
  fileName: typeof CONFIG_FILE_NAME,
  value: unknown
): Promise<void> {
  const contents = JSON.stringify(value, null, 2) + '\n';
  if (Buffer.byteLength(contents, 'utf8') > CONFIG_MAX_BYTES) {
    throw new StorageError('STORAGE_CONFIG_TOO_LARGE', 'The protected configuration exceeds the 64 KiB limit.');
  }
  const root = configRoot(location);
  const targetPath = path.join(root, fileName);
  const lockPath = path.join(root, 'security-config.lock');
  const tempPath = path.join(root, fileName + '.' + randomUUID() + '.tmp');
  let lockCreated = false;
  try {
    await ensurePlatformStorageParents(location);
    try { await mkdir(root, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    await assertNoReparsePoints(root);
    const rootInfo = await lstat(root);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new StorageError('STORAGE_ROOT_UNSAFE', 'The protected user-data root is not a regular directory.');
    await verifyAcl(root, 'directory', location.userSid);
    let lock: FileHandle;
    try { lock = await open(lockPath, 'wx', 0o600); lockCreated = true; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new StorageError('STORAGE_WRITE_LOCKED', 'A protected configuration writer lock already exists; it was preserved.');
      throw new StorageError('STORAGE_LOCK_CREATE_FAILED', 'A protected configuration writer lock could not be created.');
    }
    try { await lock.sync(); } finally { await lock.close(); }
    await applyAndVerifyAcl(lockPath, 'file', location.userSid);
    try { await lstat(targetPath); throw new StorageError('STORAGE_FILE_ALREADY_EXISTS', 'The protected configuration already exists and will not be overwritten.'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const temp = await open(tempPath, 'wx', 0o600);
    try { await temp.writeFile(contents, 'utf8'); await temp.sync(); }
    finally { await temp.close(); }
    await applyAndVerifyAcl(tempPath, 'file', location.userSid);
    await assertNoReparsePoints(targetPath);
    if (process.platform === 'linux') {
      try { await link(tempPath, targetPath); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new StorageError('STORAGE_FILE_ALREADY_EXISTS', 'The protected configuration appeared during creation and was not overwritten.');
        throw error;
      }
      await rm(tempPath);
    } else {
      await rename(tempPath, targetPath);
    }
    await verifyAcl(targetPath, 'file', location.userSid);
    if (process.platform === 'linux') {
      const directoryHandle = await open(root, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY);
      try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
    }
    const verified = await readProtectedJsonAt(location, fileName);
    if (verified.state !== 'VALID_JSON' || JSON.stringify(verified.value) !== JSON.stringify(value)) {
      throw new StorageError('STORAGE_POST_WRITE_VERIFY_FAILED', 'The protected configuration failed read-back verification.');
    }
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError('STORAGE_CONFIG_WRITE_FAILED', 'The protected configuration could not be created atomically; existing data was not intentionally replaced.');
  } finally {
    if (lockCreated) await rm(lockPath, { force: true }).catch(() => undefined);
  }
}