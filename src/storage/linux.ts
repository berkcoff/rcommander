import { constants as fsConstants } from 'node:fs';
import { lstat, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StorageError, type UserDataLocation } from './contracts.js';
import { resolveXdgPaths, type XdgPaths } from '../platform/xdg-paths.js';

const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;
const PRIVATE_MASK = 0o077;

function fail(code: string, message: string): never {
  throw new StorageError(code, message);
}

function uidToken(uid: number): string {
  return `uid:${uid}`;
}

function parseUid(userSid: string): number {
  const match = /^uid:(\d+)$/.exec(userSid);
  if (!match) return fail('STORAGE_OWNER_INVALID', 'The Linux storage owner identity is invalid.');
  const uid = Number(match[1]);
  if (!Number.isSafeInteger(uid) || uid < 0) return fail('STORAGE_OWNER_INVALID', 'The Linux storage owner identity is invalid.');
  return uid;
}

async function inspectPathComponents(targetPath: string): Promise<void> {
  if (!path.posix.isAbsolute(targetPath)) fail('STORAGE_PATH_INVALID', 'A protected Linux path must be absolute.');
  const normalized = path.posix.normalize(targetPath);
  const segments = normalized.split('/').filter(Boolean);
  let current = '/';
  for (const segment of segments) {
    current = path.posix.join(current, segment);
    let info;
    try { info = await lstat(current); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      fail('STORAGE_PATH_UNSAFE', 'A Linux storage path component could not be inspected.');
    }
    if (info.isSymbolicLink()) fail('STORAGE_REPARSE_POINT', 'A symbolic link exists in a protected Linux storage path.');
    if (current !== normalized && !info.isDirectory()) {
      fail('STORAGE_PATH_UNSAFE', 'A non-directory object exists in a protected Linux path component.');
    }
    if (current !== normalized && (info.mode & 0o022) !== 0 && (info.mode & 0o1000) === 0) {
      fail('STORAGE_PATH_PARENT_WRITABLE', 'A parent directory in the protected Linux path is writable by group or other users.');
    }
  }
}

async function verifyPrivate(targetPath: string, kind: 'directory' | 'file', expectedUid: number): Promise<void> {
  await inspectPathComponents(targetPath);
  let info;
  try { info = await lstat(targetPath); }
  catch { fail('STORAGE_PATH_UNAVAILABLE', 'A protected Linux storage object could not be inspected.'); }
  const validType = kind === 'directory' ? info.isDirectory() : info.isFile();
  if (!validType || info.isSymbolicLink()) fail('STORAGE_OBJECT_UNSAFE', 'A protected Linux storage object has an unsupported filesystem type.');
  if (info.uid !== expectedUid) fail('STORAGE_OWNER_MISMATCH', 'A protected Linux storage object is not owned by the current effective user.');
  const expectedGid = process.getegid?.();
  if (expectedGid !== undefined && info.gid !== expectedGid) fail('STORAGE_GROUP_MISMATCH', 'A protected Linux storage object is not owned by the current effective group.');
  if ((info.mode & PRIVATE_MASK) !== 0) fail('STORAGE_MODE_UNSAFE', 'A protected Linux storage object grants group or other permissions.');
  const expectedMode = kind === 'directory' ? DIRECTORY_MODE : FILE_MODE;
  if ((info.mode & 0o777) !== expectedMode) fail('STORAGE_MODE_UNSAFE', 'A protected Linux storage object does not have the exact required private mode.');
}

async function verifySafeParent(targetPath: string, expectedUid: number): Promise<void> {
  const parent = path.posix.dirname(targetPath);
  await inspectPathComponents(parent);
  const info = await lstat(parent).catch(() => undefined);
  if (!info || !info.isDirectory() || info.isSymbolicLink()) {
    fail('STORAGE_PARENT_UNSAFE', 'The parent of a protected Linux storage directory is unavailable or unsafe.');
  }
  if (info.uid !== expectedUid) fail('STORAGE_PARENT_OWNER_MISMATCH', 'The parent of a protected Linux storage directory is not owned by the current effective user.');
  if ((info.mode & 0o022) !== 0 && (info.mode & 0o1000) === 0) {
    fail('STORAGE_PARENT_MODE_UNSAFE', 'The parent of a protected Linux storage directory is writable by other users.');
  }
}

export async function resolveUserDataLocation(): Promise<UserDataLocation> {
  if (process.platform !== 'linux') fail('STORAGE_UNAVAILABLE', 'The Linux protected storage adapter is available only on Linux.');
  const home = path.posix.resolve(os.homedir());
  const uid = process.geteuid?.();
  if (uid === undefined || !Number.isSafeInteger(uid) || uid < 0) fail('STORAGE_IDENTITY_UNAVAILABLE', 'The effective Linux user identity could not be verified.');
  await inspectPathComponents(home);
  const homeInfo = await lstat(home).catch(() => undefined);
  if (!homeInfo?.isDirectory() || homeInfo.isSymbolicLink() || homeInfo.uid !== uid ||
      (process.getegid?.() !== undefined && homeInfo.gid !== process.getegid()) || (homeInfo.mode & 0o022) !== 0) {
    fail('STORAGE_HOME_UNSAFE', 'The Linux home directory is not a regular directory owned by the effective user/group with safe permissions.');
  }
  const xdg = resolveXdgPaths(home, process.env);
  const configBase = path.posix.dirname(xdg.config);
  const dataBase = path.posix.dirname(xdg.data);
  const stateBase = path.posix.dirname(xdg.state);
  const cacheBase = path.posix.dirname(xdg.cache);
  for (const base of new Set([configBase, dataBase, stateBase, cacheBase])) {
    await inspectPathComponents(base);
    const baseInfo = await lstat(base).catch(() => undefined);
    if (baseInfo) {
      if (!baseInfo.isDirectory() || baseInfo.isSymbolicLink() || baseInfo.uid !== uid) {
        fail('STORAGE_XDG_BASE_UNSAFE', 'An XDG base directory is not a regular directory owned by the effective user.');
      }
      if ((baseInfo.mode & 0o022) !== 0 && (baseInfo.mode & 0o1000) === 0) {
        fail('STORAGE_XDG_BASE_UNSAFE', 'An XDG base directory is writable by other users.');
      }
    }
  }
  if (xdg.runtime) {
    await inspectPathComponents(xdg.runtime);
    const runtimeBase = path.posix.dirname(xdg.runtime);
    const runtimeInfo = await lstat(runtimeBase).catch(() => undefined);
    if (!runtimeInfo?.isDirectory() || runtimeInfo.isSymbolicLink() || runtimeInfo.uid !== uid || (runtimeInfo.mode & 0o077) !== 0) {
      fail('STORAGE_RUNTIME_DIR_UNSAFE', 'XDG_RUNTIME_DIR is not owned by the effective user with private permissions.');
    }
  }
  return {
    root: xdg.data,
    localAppData: xdg.config,
    userSid: uidToken(uid),
    userProfile: home,
    platform: 'linux',
    uid,
    gid: process.getegid?.(),
    xdgPaths: xdg
  } as UserDataLocation;
}

export async function assertNoReparsePoints(targetPath: string): Promise<void> {
  await inspectPathComponents(targetPath);
}

export async function verifyParentAcl(targetPath: string, userSid: string): Promise<void> {
  const uid = parseUid(userSid);
  await verifySafeParent(targetPath, uid);
}

export async function verifyAcl(targetPath: string, kind: 'directory' | 'file', userSid: string): Promise<void> {
  await verifyPrivate(targetPath, kind, parseUid(userSid));
}

/** Existing objects are never chmod'ed automatically: only exact private modes are accepted. */
export async function applyAndVerifyAcl(targetPath: string, kind: 'directory' | 'file', userSid: string): Promise<void> {
  await verifyAcl(targetPath, kind, userSid);
}

export async function applyAndVerifyAcls(
  targets: readonly { path: string; kind: 'directory' | 'file' }[],
  userSid: string
): Promise<void> {
  for (const target of targets) await verifyAcl(target.path, target.kind, userSid);
}

export async function verifyAcls(
  targets: readonly { path: string; kind: 'directory' | 'file' }[],
  userSid: string
): Promise<void> {
  for (const target of targets) await verifyAcl(target.path, target.kind, userSid);
}

export async function copyManagedDirectoryTreeWithRobocopy(_source: string, _destination: string): Promise<void> {
  fail('STORAGE_LEGACY_COPY_UNSUPPORTED', 'The Windows legacy data-copy operation is not available on Linux; migration requires a separate verified Linux workflow.');
}

export const LINUX_STORAGE_MODES = Object.freeze({ directory: DIRECTORY_MODE, file: FILE_MODE });
export const LINUX_NOFOLLOW_FLAG = fsConstants.O_NOFOLLOW;
export type LinuxXdgPaths = XdgPaths;

/** Creates missing XDG base directories with private modes; existing bases are verified, never chmod'ed. */
export async function ensureXdgBaseDirectories(location: UserDataLocation): Promise<void> {
  if (location.platform !== 'linux' || !location.xdgPaths || location.uid === undefined) {
    fail('STORAGE_LOCATION_INVALID', 'The Linux XDG storage location is incomplete.');
  }
  const uid = location.uid;
  const bases = [
    path.posix.dirname(location.xdgPaths.config),
    path.posix.dirname(location.xdgPaths.data),
    path.posix.dirname(location.xdgPaths.state),
    path.posix.dirname(location.xdgPaths.cache)
  ];
  for (const base of new Set(bases)) {
    await inspectPathComponents(base);
    const missing: string[] = [];
    let cursor = base;
    while (true) {
      const info = await lstat(cursor).catch(() => undefined);
      if (info) {
        if (!info.isDirectory() || info.isSymbolicLink()) fail('STORAGE_XDG_BASE_UNSAFE', 'An XDG base path component is not a regular directory.');
        if (info.uid !== uid) fail('STORAGE_XDG_BASE_UNSAFE', 'An existing XDG base directory is not owned by the effective user.');
        if ((info.mode & 0o022) !== 0 && (info.mode & 0o1000) === 0) fail('STORAGE_XDG_BASE_UNSAFE', 'An existing XDG base directory is writable by group or other users.');
        break;
      }
      missing.push(cursor);
      const parent = path.posix.dirname(cursor);
      if (parent === cursor) fail('STORAGE_XDG_BASE_UNSAFE', 'No existing safe ancestor was found for an XDG base directory.');
      cursor = parent;
    }
    for (const directory of missing.reverse()) {
      const parentInfo = await lstat(path.posix.dirname(directory));
      if ((parentInfo.mode & 0o022) !== 0 && (parentInfo.mode & 0o1000) === 0) {
        fail('STORAGE_XDG_BASE_UNSAFE', 'The parent of a new XDG base directory is not safe for creation.');
      }
      try { await mkdir(directory, { mode: DIRECTORY_MODE }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') fail('STORAGE_XDG_BASE_CREATE_FAILED', 'An XDG base directory could not be created safely.');
      }
      const created = await lstat(directory);
      if (!created.isDirectory() || created.isSymbolicLink() || created.uid !== uid || (process.getegid?.() !== undefined && created.gid !== process.getegid()) || (created.mode & 0o777) !== DIRECTORY_MODE) {
        fail('STORAGE_XDG_BASE_UNSAFE', 'A newly created XDG base directory failed ownership or mode verification.');
      }
    }
  }
}
