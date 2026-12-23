import { constants as fsConstants } from 'node:fs';
import { open, lstat, mkdir, readdir, readFile, rename, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  JOURNAL_MAX_BYTES,
  JOURNAL_VERSION,
  MANAGED_STORAGE_DIRECTORIES,
  SetupJournalSchema,
  StorageError,
  type JournalLoadResult,
  type SetupJournal,
  type StorageStatus,
  type UserDataLocation
} from './contracts.js';
import { applyAndVerifyAcl, applyAndVerifyAcls, assertNoReparsePoints, copyManagedDirectoryTreeWithRobocopy, ensurePlatformStorageParents, resolveUserDataLocation, verifyAcl, verifyAcls } from './platform.js';

const JOURNAL_NAME = 'setup-journal.json';
const AUDIT_FILE_NAME = 'security-audit.jsonl';
const AUDIT_OWNED_FILES = new Set([
  AUDIT_FILE_NAME, 'security-audit.1.jsonl', 'security-audit.2.jsonl',
  'security-audit.3.jsonl', 'security-audit.4.jsonl', 'security-audit.manifest.json'
]);
const LOCK_NAME = 'setup-journal.lock';
const TEMP_PREFIX = 'setup-journal.';
const KNOWN_FILES = new Set([JOURNAL_NAME, ...AUDIT_OWNED_FILES, 'security-config.json', 'host-rendezvous.json', 'host-stop.request']);
const KNOWN_LOCKS = new Set([LOCK_NAME, 'security-config.lock', `${AUDIT_FILE_NAME}.lock`]);
const KNOWN_DIRECTORIES = new Set<string>(MANAGED_STORAGE_DIRECTORIES);

let renameLegacyRoot: typeof rename = rename;

/** @internal Test-only seam for exercising the Windows copy fallback. */
export function setLegacyRootRenameForTests(implementation?: typeof rename): void {
  renameLegacyRoot = implementation ?? rename;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function getLocation(): Promise<UserDataLocation> {
  return resolveUserDataLocation();
}

async function ensureRoot(location: UserDataLocation): Promise<void> {
  await ensurePlatformStorageParents(location);
  await assertNoReparsePoints(location.root);
  let created = false;
  try {
    await mkdir(location.root, { mode: 0o700 });
    created = true;
  } catch (error) {
    if (!isMissing(error) && (error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw new StorageError('STORAGE_ROOT_CREATE_FAILED', 'The protected user-data directory could not be created.');
    }
    if (isMissing(error)) throw new StorageError('STORAGE_PARENT_MISSING', 'The Windows Local AppData directory is unavailable.');
  }
  await assertNoReparsePoints(location.root);
  let info;
  try { info = await lstat(location.root); }
  catch { throw new StorageError('STORAGE_ROOT_UNAVAILABLE', 'The user-data directory could not be inspected.'); }
  if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('STORAGE_ROOT_UNSAFE', 'The user-data path is not a regular directory.');

  const entries = await readdir(location.root);
  if (!created && entries.length > 0) {
    await verifyAcl(location.root, 'directory', location.userSid);
    const unexpected = entries.filter((entry) => !KNOWN_FILES.has(entry) && !KNOWN_LOCKS.has(entry) && !KNOWN_DIRECTORIES.has(entry));
    if (unexpected.length > 0) throw new StorageError('STORAGE_ROOT_NOT_EMPTY', 'The existing RCommander directory contains unrecognized entries; they were preserved and not modified.');
  }
}

async function assertInitializationEntries(location: UserDataLocation): Promise<void> {
  for (const entry of await readdir(location.root)) {
    if (KNOWN_FILES.has(entry)) continue;
    if (KNOWN_LOCKS.has(entry)) throw new StorageError('STORAGE_WRITE_LOCKED', 'A protected storage writer lock exists. It was preserved; verify no writer is active before initialization.');
    if (!KNOWN_DIRECTORIES.has(entry)) throw new StorageError('STORAGE_ROOT_NOT_EMPTY', 'The user-data directory contains an unrecognized entry; no files were changed.');
    const directory = path.join(location.root, entry);
    await assertNoReparsePoints(directory);
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('STORAGE_DIRECTORY_UNSAFE', 'A managed storage directory is not a regular directory.');
  }
}

async function verifyManagedDirectoryContents(directory: string): Promise<void> {
  await assertNoReparsePoints(directory);
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('STORAGE_DIRECTORY_UNSAFE', 'A managed RCommander path is not a regular directory.');
  for (const name of await readdir(directory)) {
    const child = path.join(directory, name);
    await assertNoReparsePoints(child);
    const childInfo = await lstat(child);
    if (childInfo.isSymbolicLink()) throw new StorageError('STORAGE_REPARSE_POINT', 'A reparse point exists inside a managed RCommander directory.');
    if (childInfo.isDirectory()) await verifyManagedDirectoryContents(child);
    else if (!childInfo.isFile()) throw new StorageError('STORAGE_DIRECTORY_ENTRY_UNSAFE', 'A managed RCommander directory contains an unsupported filesystem entry.');
  }
}

async function ensureManagedDirectories(location: UserDataLocation): Promise<void> {
  const targets: { path: string; kind: 'directory' }[] = [{ path: location.root, kind: 'directory' }];
  for (const name of MANAGED_STORAGE_DIRECTORIES) {
    const directory = path.join(location.root, name);
    try { await mkdir(directory, { mode: 0o700 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new StorageError('STORAGE_DIRECTORY_CREATE_FAILED', 'A managed RCommander directory could not be created.');
    }
    await assertNoReparsePoints(directory);
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new StorageError('STORAGE_DIRECTORY_UNSAFE', 'A managed RCommander path is not a regular directory.');
    targets.push({ path: directory, kind: 'directory' });
  }
  await applyAndVerifyAcls(targets, location.userSid);
}

async function assertStorageEntries(location: UserDataLocation, aclAlreadyVerified = false): Promise<void> {
  const entries = await readdir(location.root);
  const directories: { path: string; kind: 'directory' }[] = [];
  for (const entry of entries) {
    if (KNOWN_FILES.has(entry)) continue;
    if (KNOWN_LOCKS.has(entry)) throw new StorageError('STORAGE_WRITE_LOCKED', 'A protected storage writer lock exists. It was preserved; verify no writer is active before manual recovery.');
    if (KNOWN_DIRECTORIES.has(entry)) {
      const directory = path.join(location.root, entry);
      await verifyManagedDirectoryContents(directory);
      directories.push({ path: directory, kind: 'directory' });
      continue;
    }
    throw new StorageError('STORAGE_ROOT_RECOVERY_REQUIRED', 'The protected data root contains an orphaned temporary file or unknown entry; it was preserved for manual recovery.');
  }
  if (!aclAlreadyVerified) await verifyAcls(directories, location.userSid);
}
async function readBoundedJournal(filePath: string): Promise<{ state: 'OK'; contents: string } | { state: 'TOO_LARGE' } | { state: 'UNREADABLE' }> {
  let handle;
  try { handle = await open(filePath, process.platform === 'linux' ? fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW : 'r'); }
  catch { return { state: 'UNREADABLE' }; }
  try {
    const before = await handle.stat();
    if (!before.isFile()) return { state: 'UNREADABLE' };
    if (process.platform === 'linux' && (before.uid !== process.geteuid?.() || (before.mode & 0o777) !== 0o600)) return { state: 'UNREADABLE' };
    if (before.size > JOURNAL_MAX_BYTES) return { state: 'TOO_LARGE' };
    const buffer = Buffer.alloc(JOURNAL_MAX_BYTES + 1);
    let total = 0;
    while (total < buffer.length) {
      const result = await handle.read(buffer, total, buffer.length - total, total);
      if (result.bytesRead === 0) break;
      total += result.bytesRead;
    }
    const after = await handle.stat();
    if (after.size > JOURNAL_MAX_BYTES || after.size > before.size || total > JOURNAL_MAX_BYTES) return { state: 'TOO_LARGE' };
    return { state: 'OK', contents: buffer.subarray(0, total).toString('utf8') };
  } catch {
    return { state: 'UNREADABLE' };
  } finally {
    await handle.close().catch(() => undefined);
  }
}
async function loadJournalAt(location: UserDataLocation, aclAlreadyVerified = false): Promise<JournalLoadResult> {
  const filePath = path.join(location.root, JOURNAL_NAME);
  let info;
  try { info = await lstat(filePath); }
  catch (error) {
    if (isMissing(error)) return { state: 'MISSING' };
    return { state: 'INVALID', reason: 'UNREADABLE' };
  }
  if (!info.isFile() || info.isSymbolicLink()) return { state: 'INVALID', reason: 'UNSAFE_FILE' };
  if (info.size > JOURNAL_MAX_BYTES) return { state: 'INVALID', reason: 'TOO_LARGE' };
  if (!aclAlreadyVerified) {
    try { await verifyAcl(filePath, 'file', location.userSid); }
    catch { return { state: 'INVALID', reason: 'UNSAFE_FILE' }; }
  }
  const readResult = await readBoundedJournal(filePath);
  if (readResult.state === 'TOO_LARGE') return { state: 'INVALID', reason: 'TOO_LARGE' };
  if (readResult.state === 'UNREADABLE') return { state: 'INVALID', reason: 'UNREADABLE' };
  const contents = readResult.contents;
  let value: unknown;
  try { value = JSON.parse(contents) as unknown; }
  catch { return { state: 'INVALID', reason: 'JSON' }; }
  const parsed = SetupJournalSchema.safeParse(value);
  if (!parsed.success) return { state: 'INVALID', reason: 'SCHEMA' };
  return { state: 'VALID', journal: parsed.data };
}

async function writeAtomic(location: UserDataLocation, journal: SetupJournal): Promise<void> {
  const journalPath = path.join(location.root, JOURNAL_NAME);
  const lockPath = path.join(location.root, LOCK_NAME);
  const tempPath = path.join(location.root, TEMP_PREFIX + randomUUID() + '.tmp');
  let lockCreated = false;
  try {
    let lockHandle: FileHandle;
    try {
      lockHandle = await open(lockPath, 'wx', 0o600);
      lockCreated = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new StorageError('STORAGE_WRITE_LOCKED', 'A setup journal writer lock already exists. It was preserved; no automatic stale-lock removal is attempted.');
      }
      throw new StorageError('STORAGE_LOCK_CREATE_FAILED', 'The setup journal writer lock could not be created.');
    }
    try { await lockHandle.sync(); }
    finally { await lockHandle.close(); }
    const tempHandle = await open(tempPath, 'wx', 0o600);
    try {
      await tempHandle.writeFile(JSON.stringify(journal, null, 2) + '\n', 'utf8');
      await tempHandle.sync();
    } finally { await tempHandle.close(); }
    await applyAndVerifyAcls([
      { path: lockPath, kind: 'file' },
      { path: tempPath, kind: 'file' }
    ], location.userSid);

    await assertNoReparsePoints(journalPath);
    await rename(tempPath, journalPath);
    await verifyAcl(journalPath, 'file', location.userSid);
    if (process.platform === 'linux') {
      const directoryHandle = await open(location.root, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY);
      try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
    }
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError('STORAGE_ATOMIC_WRITE_FAILED', 'The setup journal could not be replaced atomically. The previous journal, if present, was not intentionally removed.');
  } finally {
    if (lockCreated) await rm(lockPath, { force: true }).catch(() => undefined);
  }
}
function createInitialJournal(now = new Date()): SetupJournal {
  const timestamp = now.toISOString();
  return {
    journalVersion: JOURNAL_VERSION,
    installationId: randomUUID(),
    runId: randomUUID(),
    updatedAt: timestamp,
    currentStep: 'USER_DATA_READY',
    steps: { USER_DATA_READY: { state: 'COMPLETED', verifiedAt: timestamp } }
  };
}

export async function inspectUserStorage(): Promise<StorageStatus> {
  let location: UserDataLocation | undefined;
  try { location = await getLocation(); }
  catch (error) {
    return { state: 'BLOCKED', detail: error instanceof StorageError ? error.message : 'Windows user-data location could not be verified.' };
  }
  return inspectUserStorageAt(location);
}

export async function inspectUserStorageAt(location: UserDataLocation): Promise<StorageStatus> {
  try {
    await assertNoReparsePoints(location.root);
    let rootInfo;
    try { rootInfo = await lstat(location.root); }
    catch (error) {
      if (isMissing(error)) {
        if (process.platform !== 'win32') {
          return { state: 'NOT_CONFIGURED', root: location.root, detail: 'Linux XDG protected storage has not been initialized.' };
        }
        const legacyRoots = [
          path.join(location.localAppData, 'RCommander'),
          path.join(location.localAppData, 'ZoneMCP')
        ];
        for (const legacyRoot of legacyRoots) {
          try {
            const legacyInfo = await lstat(legacyRoot);
            if (legacyInfo.isDirectory() && !legacyInfo.isSymbolicLink()) {
              return { state: 'NOT_CONFIGURED', root: location.root, detail: 'Legacy RCommander data was found. Stop the Tunnel Client, then run rcommander storage init to migrate it.' };
            }
          } catch (legacyError) {
            if (!isMissing(legacyError)) throw legacyError;
          }
        }
        return { state: 'NOT_CONFIGURED', root: location.root, detail: 'The per-user RCommander directory has not been initialized.' };
      }
      throw new StorageError('STORAGE_ROOT_UNAVAILABLE', 'The user-data directory could not be inspected.');
    }
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new StorageError('STORAGE_ROOT_UNSAFE', 'The user-data path is not a regular directory.');
    await verifyAcl(location.root, 'directory', location.userSid);
    await assertStorageEntries(location);
    const result = await loadJournalAt(location);
    if (result.state === 'MISSING') return { state: 'NOT_CONFIGURED', root: location.root, detail: 'The protected directory exists but no setup journal has been initialized.' };
    if (result.state === 'INVALID') throw new StorageError('STORAGE_JOURNAL_INVALID', 'The setup journal is invalid or does not have the required protected ACL; the original file was preserved.');
    return { state: 'READY', root: location.root, installationId: result.journal.installationId, updatedAt: result.journal.updatedAt };
  } catch (error) {
    return { state: 'BLOCKED', root: location.root, detail: error instanceof StorageError ? error.message : 'Protected user storage could not be verified; no state was changed.' };
  }
}

export async function initializeUserStorage(): Promise<{ root: string; journal: SetupJournal; created: boolean }> {
  return initializeUserStorageAt(await getLocation());
}

type LegacyTreeEntry =
  | { kind: 'directory'; relativePath: string }
  | { kind: 'file'; relativePath: string; size: number; sha256: string };

async function collectLegacyTree(root: string): Promise<{
  manifest: LegacyTreeEntry[];
  aclTargets: { path: string; kind: 'directory' | 'file' }[];
}> {
  const manifest: LegacyTreeEntry[] = [];
  const aclTargets: { path: string; kind: 'directory' | 'file' }[] = [{ path: root, kind: 'directory' }];
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory)) {
      const fullPath = path.join(directory, entry);
      const info = await lstat(fullPath);
      if (info.isSymbolicLink()) throw new StorageError('STORAGE_REPARSE_POINT', 'A reparse point was found in the legacy data tree; the source was preserved.');
      const relativePath = path.relative(root, fullPath);
      if (info.isDirectory()) {
        manifest.push({ kind: 'directory', relativePath });
        aclTargets.push({ path: fullPath, kind: 'directory' });
        await visit(fullPath);
      } else if (info.isFile()) {
        const contents = await readFile(fullPath);
        manifest.push({
          kind: 'file',
          relativePath,
          size: info.size,
          sha256: createHash('sha256').update(contents).digest('hex')
        });
        aclTargets.push({ path: fullPath, kind: 'file' });
      } else {
        throw new StorageError('STORAGE_DIRECTORY_ENTRY_UNSAFE', 'The legacy data tree contains an unsupported filesystem entry; the source was preserved.');
      }
    }
  };
  await visit(root);
  manifest.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return { manifest, aclTargets };
}

async function copyLegacyUserDataRoot(legacyRoot: string, location: UserDataLocation): Promise<void> {
  let destinationCreated = false;
  try {
    await mkdir(location.root, { mode: 0o700 });
    destinationCreated = true;
    await applyAndVerifyAcl(location.root, 'directory', location.userSid);
    await copyManagedDirectoryTreeWithRobocopy(legacyRoot, location.root);
    await assertNoReparsePoints(location.root);
    await verifyManagedDirectoryContents(location.root);

    const [sourceTree, destinationTree] = await Promise.all([
      collectLegacyTree(legacyRoot),
      collectLegacyTree(location.root)
    ]);
    if (JSON.stringify(sourceTree.manifest) !== JSON.stringify(destinationTree.manifest)) {
      throw new StorageError('STORAGE_LEGACY_COPY_VERIFY_FAILED', 'The copied RCommander data tree does not match the legacy source; the source was preserved.');
    }

    for (let index = 0; index < destinationTree.aclTargets.length; index += 64) {
      await applyAndVerifyAcls(destinationTree.aclTargets.slice(index, index + 64), location.userSid);
    }
    for (let index = 0; index < destinationTree.aclTargets.length; index += 64) {
      await verifyAcls(destinationTree.aclTargets.slice(index, index + 64), location.userSid);
    }
  } catch (error) {
    if (destinationCreated) await rm(location.root, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function migrateLegacyUserDataRoot(location: UserDataLocation): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  const activeLegacyRoot = path.join(location.localAppData, 'RCommander');
  const previousLegacyRoot = path.join(location.localAppData, 'ZoneMCP');
  let legacyRoot = activeLegacyRoot;
  try { await lstat(legacyRoot); } catch (error) { if (!isMissing(error)) throw error; legacyRoot = previousLegacyRoot; }
  if (path.win32.normalize(legacyRoot).toLowerCase() === path.win32.normalize(location.root).toLowerCase()) return false;
  try {
    const current = await lstat(location.root);
    if (current.isSymbolicLink() || !current.isDirectory()) throw new StorageError('STORAGE_ROOT_UNSAFE', 'The new RCommander data root exists but is not a regular directory.');
    return false;
  } catch (error) { if (!isMissing(error)) throw error; }
  let legacyInfo;
  try { legacyInfo = await lstat(legacyRoot); }
  catch (error) { if (isMissing(error)) return false; throw new StorageError('STORAGE_LEGACY_ROOT_UNAVAILABLE', 'The previous RCommander data root could not be inspected.'); }
  if (!legacyInfo.isDirectory() || legacyInfo.isSymbolicLink()) throw new StorageError('STORAGE_LEGACY_ROOT_UNSAFE', 'The previous RCommander data root is not a regular directory; it was preserved.');
  await assertNoReparsePoints(legacyRoot);
  await verifyAcl(legacyRoot, 'directory', location.userSid);
  const entries = await readdir(legacyRoot);
  const blocked = entries.filter((entry) => KNOWN_LOCKS.has(entry) || entry === 'host-rendezvous.json' || entry === 'host-stop.request');
  if (blocked.length > 0) throw new StorageError('STORAGE_LEGACY_ROOT_BUSY', 'The previous RCommander data root contains active Host or writer state. Stop RCommander and retry migration; no files were moved.');
  const unknown = entries.filter((entry) => !KNOWN_FILES.has(entry) && !KNOWN_DIRECTORIES.has(entry));
  if (unknown.length > 0) throw new StorageError('STORAGE_LEGACY_ROOT_UNRECOGNIZED', 'The previous RCommander data root contains unrecognized entries; it was preserved for manual review.');
  for (const fileName of ['tunnel-client.json', 'tunnel-client.pid']) {
    try {
      await lstat(path.join(legacyRoot, 'state', fileName));
      throw new StorageError('STORAGE_LEGACY_TUNNEL_ACTIVE', 'The previous Tunnel Client has runtime state. Run rcommander stop before migrating user data.');
    } catch (error) {
      if (error instanceof StorageError) throw error;
      if (!isMissing(error)) throw error;
    }
  }
  const directories: { path: string; kind: 'directory' }[] = [];
  for (const entry of entries) {
    if (!KNOWN_DIRECTORIES.has(entry)) continue;
    const directory = path.join(legacyRoot, entry);
    await verifyManagedDirectoryContents(directory);
    directories.push({ path: directory, kind: 'directory' });
  }
  await verifyAcls(directories, location.userSid);
  const sourceTree = await collectLegacyTree(legacyRoot);
  try {
    await renameLegacyRoot(legacyRoot, location.root);
    try {
      const destinationTree = await collectLegacyTree(location.root);
      if (JSON.stringify(sourceTree.manifest) !== JSON.stringify(destinationTree.manifest)) {
        throw new StorageError('STORAGE_LEGACY_COPY_VERIFY_FAILED', 'The atomically moved RCommander data tree does not match its pre-move SHA-256 manifest.');
      }
    } catch (verificationError) {
      try { await renameLegacyRoot(location.root, legacyRoot); }
      catch {
        throw new StorageError('STORAGE_LEGACY_ROLLBACK_FAILED', 'The post-rename content verification failed and automatic rollback was blocked. Both paths must be inspected manually; no data was intentionally deleted.');
      }
      throw verificationError;
    }
    return true;
  } catch (error) {
    if (error instanceof StorageError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') {
      throw new StorageError('STORAGE_LEGACY_MIGRATION_FAILED', 'The previous RCommander data root could not be moved atomically; all original data was preserved.');
    }
    try {
      await copyLegacyUserDataRoot(legacyRoot, location);
      return true;
    } catch (copyError) {
      const detail = copyError instanceof Error ? copyError.message : 'Unknown copy verification failure.';
      throw new StorageError('STORAGE_LEGACY_MIGRATION_FAILED', `Atomic rename was blocked and the verified copy fallback failed: ${detail} The original RCommander data remains intact at ${legacyRoot}.`);
    }
  }
}

export async function initializeUserStorageAt(location: UserDataLocation): Promise<{ root: string; journal: SetupJournal; created: boolean }> {
  await migrateLegacyUserDataRoot(location);
  await ensureRoot(location);
  const existing = await loadJournalAt(location);
  if (existing.state === 'INVALID') throw new StorageError('STORAGE_JOURNAL_INVALID', 'The existing setup journal is invalid; it was preserved and will not be overwritten.');
  await assertInitializationEntries(location);
  await ensureManagedDirectories(location);
  if (existing.state === 'VALID') {
    await assertStorageEntries(location, true);
    return { root: location.root, journal: existing.journal, created: false };
  }

  const journal = createInitialJournal();
  await writeAtomic(location, journal);
  const verified = await loadJournalAt(location, true);
  if (verified.state !== 'VALID' || verified.journal.installationId !== journal.installationId) {
    throw new StorageError('STORAGE_POST_WRITE_VERIFY_FAILED', 'The newly written setup journal failed its read-back verification.');
  }
  await assertStorageEntries(location, true);
  return { root: location.root, journal: verified.journal, created: true };
}

export async function loadSetupJournal(): Promise<JournalLoadResult> {
  return loadSetupJournalAt(await getLocation());
}

export async function loadSetupJournalAt(location: UserDataLocation): Promise<JournalLoadResult> {
  await assertNoReparsePoints(location.root);
  let rootInfo;
  try { rootInfo = await lstat(location.root); }
  catch (error) {
    if (isMissing(error)) return { state: 'MISSING' };
    throw new StorageError('STORAGE_ROOT_UNAVAILABLE', 'The user-data directory could not be inspected.');
  }
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) return { state: 'INVALID', reason: 'UNSAFE_FILE' };
  await verifyAcl(location.root, 'directory', location.userSid);
  await assertStorageEntries(location);
  return loadJournalAt(location);
}

export async function persistSetupJournal(journalInput: unknown): Promise<SetupJournal> {
  return persistSetupJournalAt(await getLocation(), journalInput);
}

export async function persistSetupJournalAt(location: UserDataLocation, journalInput: unknown): Promise<SetupJournal> {
  const parsed = SetupJournalSchema.safeParse(journalInput);
  if (!parsed.success) throw new StorageError('STORAGE_JOURNAL_SCHEMA_INVALID', 'The proposed setup journal does not match the strict version 1 schema.');
  await verifyAcl(location.root, 'directory', location.userSid);
  await assertStorageEntries(location);
  const existing = await loadJournalAt(location);
  if (existing.state !== 'VALID') throw new StorageError('STORAGE_JOURNAL_NOT_READY', 'A valid existing setup journal is required before it can be updated.');
  if (existing.journal.installationId !== parsed.data.installationId) throw new StorageError('STORAGE_INSTALLATION_ID_MISMATCH', 'The setup journal installation identity cannot be replaced.');
  await writeAtomic(location, parsed.data);
  const verified = await loadJournalAt(location);
  if (verified.state !== 'VALID' || verified.journal.runId !== parsed.data.runId || verified.journal.updatedAt !== parsed.data.updatedAt) {
    throw new StorageError('STORAGE_POST_WRITE_VERIFY_FAILED', 'The updated setup journal failed its read-back verification.');
  }
  return verified.journal;
}
