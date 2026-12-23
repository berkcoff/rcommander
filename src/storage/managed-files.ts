import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initializeUserStorageAt } from './journal.js';
import { StorageError } from './contracts.js';
import { applyAndVerifyAcl, applyAndVerifyAcls, assertNoReparsePoints, resolveUserDataLocation, verifyAcl, verifyAcls } from './platform.js';
import { resolveXdgPaths } from '../platform/xdg-paths.js';

export type ManagedArea = 'config' | 'prompts' | 'skills';

let locationPromise: Promise<Awaited<ReturnType<typeof resolveUserDataLocation>>> | undefined;
let initializationPromise: Promise<void> | undefined;
type ManagedLocation = Awaited<ReturnType<typeof resolveUserDataLocation>>;
let testLocationOverride: ManagedLocation | undefined;

export function setManagedUserDataLocationForTests(location: ManagedLocation | undefined): void {
  testLocationOverride = location;
  locationPromise = location ? Promise.resolve(location) : undefined;
  initializationPromise = undefined;
}



async function managedLocation(): Promise<Awaited<ReturnType<typeof resolveUserDataLocation>>> {
  if (testLocationOverride) return testLocationOverride;
  if (!locationPromise) {
    locationPromise = resolveUserDataLocation();
  }
  try { return await locationPromise; }
  catch (error) { locationPromise = undefined; throw error; }
}

async function managedRootIsAbsent(): Promise<boolean> {
  if (testLocationOverride) {
    try { await lstat(testLocationOverride.root); return false; }
    catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT'; }
  }
  if (process.platform === 'linux') {
    const root = resolveXdgPaths(os.homedir(), process.env).data;
    try { await lstat(root); return false; }
    catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT'; }
  }
  const userProfile = process.env.USERPROFILE;
  if (!userProfile || !path.win32.isAbsolute(userProfile) || /^\\\\/.test(userProfile) || /^\\\\\?\\/.test(userProfile)) return false;
  try { await lstat(path.win32.join(userProfile, '.RCommander')); return false; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT'; }
}

function validateSegment(segment: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,127}$/.test(segment) || segment === '.' || segment === '..' || /[. ]$/.test(segment)) {
    throw new StorageError('MANAGED_PATH_INVALID', 'Managed storage path segment is invalid.');
  }
  const stem = segment.split('.')[0]!.toUpperCase();
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(stem)) {
    throw new StorageError('MANAGED_PATH_INVALID', 'Managed storage path segment uses a reserved Windows name.');
  }
}

async function getManagedParent(area: ManagedArea, segments: readonly string[], createParents: boolean): Promise<{ location: Awaited<ReturnType<typeof resolveUserDataLocation>>; parent: string; target: string } | undefined> {
  if (segments.length === 0) throw new StorageError('MANAGED_PATH_INVALID', 'A managed file path is required.');
  for (const segment of segments) validateSegment(segment);
  if (!createParents && await managedRootIsAbsent()) return undefined;
  const location = await managedLocation();
  const storageRoot = area === 'config' ? (location.xdgPaths?.config ?? location.root) : location.root;
  let parentAclAlreadyVerified = false;
  if (createParents) {
    if (!initializationPromise) {
      initializationPromise = initializeUserStorageAt(location).then(() => { parentAclAlreadyVerified = true; });
    }
    try { await initializationPromise; }
    catch (error) { initializationPromise = undefined; throw error; }
  }

  const targets: { path: string; kind: 'directory' }[] = [];
  const ensureDirectory = async (directory: string, create: boolean): Promise<boolean> => {
    let info;
    try { info = await lstat(directory); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (!create) return false;
      await mkdir(directory, { mode: 0o700 });
      await applyAndVerifyAcl(directory, 'directory', location.userSid);
      info = await lstat(directory);
    }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('MANAGED_DIRECTORY_INVALID', 'A managed path component is not a regular directory.');
    await assertNoReparsePoints(directory);
    targets.push({ path: directory, kind: 'directory' });
    return true;
  };

  if (area !== 'config' && !await ensureDirectory(location.root, createParents)) return undefined;
  let parent = area === 'config' ? storageRoot : path.join(location.root, area);
  if (!await ensureDirectory(parent, createParents)) return undefined;

  for (const segment of segments.slice(0, -1)) {
    parent = path.join(parent, segment);
    if (!await ensureDirectory(parent, createParents)) return undefined;
  }

  if (!parentAclAlreadyVerified) await verifyAcls(targets, location.userSid);
  const target = path.resolve(parent, segments.at(-1)!);
  const relative = path.relative(area === 'config' ? storageRoot : path.join(location.root, area), target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new StorageError('MANAGED_PATH_INVALID', 'Managed storage path escapes its approved directory.');
  return { location, parent, target };
}

export async function readManagedText(area: ManagedArea, segments: readonly string[], maxBytes = 262_144): Promise<string | undefined> {
  let resolved;
  try { resolved = await getManagedParent(area, segments, false); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (!resolved) return undefined;
  const { location, target } = resolved;
  let info;
  try { info = await lstat(target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink() || info.size > maxBytes) {
    throw new StorageError('MANAGED_FILE_INVALID', 'Managed file is not a bounded regular file.');
  }
  await assertNoReparsePoints(target);
  await verifyAcl(target, 'file', location.userSid);
  const handle = await open(target, process.platform === 'linux' ? fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW : 'r');
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || (process.platform === 'linux' && (opened.uid !== location.uid || (opened.mode & 0o777) !== 0o600))) {
      throw new StorageError('MANAGED_FILE_INVALID', 'Managed file identity or permissions changed while opening it.');
    }
    if (opened.size > maxBytes) throw new StorageError('MANAGED_FILE_TOO_LARGE', 'Managed file exceeds its size limit.');
    const content = await handle.readFile();
    if (content.byteLength > maxBytes) throw new StorageError('MANAGED_FILE_TOO_LARGE', 'Managed file exceeds its size limit.');
    return content.toString('utf8');
  } finally { await handle.close(); }
}

export async function writeManagedTextAtomic(area: ManagedArea, segments: readonly string[], content: string, maxBytes = 262_144): Promise<void> {
  const bytes = Buffer.from(content, 'utf8');
  if (bytes.byteLength > maxBytes) throw new StorageError('MANAGED_FILE_TOO_LARGE', 'Managed file exceeds its size limit.');
  const resolved = await getManagedParent(area, segments, true);
  if (!resolved) throw new StorageError('MANAGED_DIRECTORY_MISSING', 'The managed storage directory could not be initialized.');
  const { location, parent, target } = resolved;
  const lockPath = target + '.lock';
  let lock;
  let temporary: string | undefined;
  try {
    lock = await open(lockPath, 'wx', 0o600);
    await applyAndVerifyAcl(lockPath, 'file', location.userSid);
    try {
      const existing = await lstat(target);
      if (!existing.isFile() || existing.isSymbolicLink()) throw new StorageError('MANAGED_FILE_INVALID', 'Managed target is not a regular file.');
      await assertNoReparsePoints(target);
      await verifyAcl(target, 'file', location.userSid);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    temporary = path.join(parent, path.basename(target) + '.' + randomUUID() + '.tmp');
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
    await applyAndVerifyAcls([
      { path: lockPath, kind: 'file' },
      { path: temporary, kind: 'file' }
    ], location.userSid);
    await rename(temporary, target);
    temporary = undefined;
    if (process.platform === 'linux') {
      const directoryHandle = await open(parent, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY);
      try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
    }
    await assertNoReparsePoints(target);
    await verifyAcl(target, 'file', location.userSid);
  } catch (error) {
    if (error instanceof StorageError) throw error;
    if (!lock && (error as NodeJS.ErrnoException).code === 'EEXIST') throw new StorageError('MANAGED_FILE_BUSY', 'Another operation is writing this managed file.');
    throw new StorageError('MANAGED_FILE_WRITE_FAILED', 'Managed file write failed.');
  } finally {
    if (temporary) await rm(temporary, { force: true }).catch(() => undefined);
    await lock?.close().catch(() => undefined);
    if (lock) await rm(lockPath, { force: true }).catch(() => undefined);
  }
}


export async function deleteManagedText(area: ManagedArea, segments: readonly string[]): Promise<boolean> {
  let resolved;
  try { resolved = await getManagedParent(area, segments, false); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  if (!resolved) return false;
  const { location, target } = resolved;
  let info;
  try { info = await lstat(target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink()) throw new StorageError('MANAGED_FILE_INVALID', 'Managed target is not a regular file.');
  await assertNoReparsePoints(target);
  await verifyAcl(target, 'file', location.userSid);
  const lockPath = target + '.lock';
  let lock;
  try {
    lock = await open(lockPath, 'wx', 0o600);
    await applyAndVerifyAcl(lockPath, 'file', location.userSid);
    const current = await lstat(target);
    if (!current.isFile() || current.isSymbolicLink()) throw new StorageError('MANAGED_FILE_INVALID', 'Managed target changed during deletion.');
    await assertNoReparsePoints(target);
    await verifyAcl(target, 'file', location.userSid);
    await rm(target);
    return true;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    if (!lock && (error as NodeJS.ErrnoException).code === 'EEXIST') throw new StorageError('MANAGED_FILE_BUSY', 'Another operation owns this managed file.');
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw new StorageError('MANAGED_FILE_DELETE_FAILED', 'Managed file deletion failed.');
  } finally {
    await lock?.close().catch(() => undefined);
    if (lock) await rm(lockPath, { force: true }).catch(() => undefined);
  }
}
