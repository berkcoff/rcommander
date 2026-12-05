import { open, lstat, mkdir, readdir, rename, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  JOURNAL_MAX_BYTES,
  JOURNAL_VERSION,
  SetupJournalSchema,
  StorageError,
  type JournalLoadResult,
  type SetupJournal,
  type StorageStatus,
  type UserDataLocation
} from './contracts.js';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from './windows.js';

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

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

async function getLocation(): Promise<UserDataLocation> {
  return resolveUserDataLocation();
}

async function ensureRoot(location: UserDataLocation): Promise<void> {
  await assertNoReparsePoints(location.root);
  let created = false;
  try {
    await mkdir(location.root);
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
  if (created || entries.length === 0) {
    await applyAndVerifyAcl(location.root, 'directory', location.userSid);
  } else {
    await verifyAcl(location.root, 'directory', location.userSid);
    const unexpected = entries.filter((entry) => !KNOWN_FILES.has(entry) && !KNOWN_LOCKS.has(entry));
    if (unexpected.length > 0) throw new StorageError('STORAGE_ROOT_NOT_EMPTY', 'The existing ZoneMCP directory contains unrecognized files; they were preserved and not modified.');
  }
}

async function assertStorageEntries(location: UserDataLocation): Promise<void> {
  const entries = await readdir(location.root);
  for (const entry of entries) {
    if (KNOWN_FILES.has(entry)) continue;
    if (KNOWN_LOCKS.has(entry)) throw new StorageError('STORAGE_WRITE_LOCKED', 'A protected storage writer lock exists. It was preserved; verify no writer is active before manual recovery.');
    throw new StorageError('STORAGE_ROOT_RECOVERY_REQUIRED', 'The protected data root contains an orphaned temporary file or unknown entry; it was preserved for manual recovery.');
  }
}
async function readBoundedJournal(filePath: string): Promise<{ state: 'OK'; contents: string } | { state: 'TOO_LARGE' } | { state: 'UNREADABLE' }> {
  let handle;
  try { handle = await open(filePath, 'r'); }
  catch { return { state: 'UNREADABLE' }; }
  try {
    const before = await handle.stat();
    if (!before.isFile()) return { state: 'UNREADABLE' };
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
async function loadJournalAt(location: UserDataLocation): Promise<JournalLoadResult> {
  const filePath = path.win32.join(location.root, JOURNAL_NAME);
  let info;
  try { info = await lstat(filePath); }
  catch (error) {
    if (isMissing(error)) return { state: 'MISSING' };
    return { state: 'INVALID', reason: 'UNREADABLE' };
  }
  if (!info.isFile() || info.isSymbolicLink()) return { state: 'INVALID', reason: 'UNSAFE_FILE' };
  if (info.size > JOURNAL_MAX_BYTES) return { state: 'INVALID', reason: 'TOO_LARGE' };
  try { await verifyAcl(filePath, 'file', location.userSid); }
  catch { return { state: 'INVALID', reason: 'UNSAFE_FILE' }; }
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
  const journalPath = path.win32.join(location.root, JOURNAL_NAME);
  const lockPath = path.win32.join(location.root, LOCK_NAME);
  const tempPath = path.win32.join(location.root, TEMP_PREFIX + randomUUID() + '.tmp');
  let lockCreated = false;
  let tempCreated = false;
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
    await applyAndVerifyAcl(lockPath, 'file', location.userSid);

    const tempHandle = await open(tempPath, 'wx', 0o600);
    tempCreated = true;
    try {
      await tempHandle.writeFile(JSON.stringify(journal, null, 2) + '\n', 'utf8');
      await tempHandle.sync();
    } finally { await tempHandle.close(); }
    await applyAndVerifyAcl(tempPath, 'file', location.userSid);

    await assertNoReparsePoints(journalPath);
    await rename(tempPath, journalPath);
    tempCreated = false;
    await verifyAcl(journalPath, 'file', location.userSid);
  } catch (error) {
    if (error instanceof StorageError) throw error;
    throw new StorageError('STORAGE_ATOMIC_WRITE_FAILED', 'The setup journal could not be replaced atomically. The previous journal, if present, was not intentionally removed.');
  } finally {
    if (tempCreated) await rm(tempPath, { force: true }).catch(() => undefined);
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
      if (isMissing(error)) return { state: 'NOT_CONFIGURED', root: location.root, detail: 'The per-user ZoneMCP directory has not been initialized.' };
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

export async function initializeUserStorageAt(location: UserDataLocation): Promise<{ root: string; journal: SetupJournal; created: boolean }> {
  await ensureRoot(location);
  const existing = await loadJournalAt(location);
  if (existing.state === 'VALID') return { root: location.root, journal: existing.journal, created: false };
  if (existing.state === 'INVALID') throw new StorageError('STORAGE_JOURNAL_INVALID', 'The existing setup journal is invalid; it was preserved and will not be overwritten.');

  const entries = await readdir(location.root);
  if (entries.some((entry) => !AUDIT_OWNED_FILES.has(entry))) throw new StorageError('STORAGE_ROOT_NOT_EMPTY', 'The user-data directory contains files but no valid setup journal; no files were changed.');
  const journal = createInitialJournal();
  await writeAtomic(location, journal);
  const verified = await loadJournalAt(location);
  if (verified.state !== 'VALID' || verified.journal.installationId !== journal.installationId) {
    throw new StorageError('STORAGE_POST_WRITE_VERIFY_FAILED', 'The newly written setup journal failed its read-back verification.');
  }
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
