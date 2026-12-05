import { createHash, randomUUID } from 'node:crypto';
import { open, lstat, readFile, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod/v4';
import { ActionSchema } from './config.js';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from '../storage/windows.js';

const zeroHash = '0'.repeat(64);
const LOCK_WAIT_MS = 5_000;
const LOCK_RETRY_MS = 25;
const LOCK_SUFFIX = '.lock';
const AUDIT_FILE_NAME = 'security-audit.jsonl';

const AuditToolSchema = z.enum(['security-engine', 'approval-broker']);
const AuditDecisionSchema = z.enum(['allow', 'deny', 'require_approval']);
const AuditOutcomeSchema = z.enum([
  'success', 'denied', 'approval_required', 'approval_granted', 'approval_denied'
]);
const AuditErrorCodeSchema = z.enum([
  'CONFIG_INVALID', 'INVALID_REQUEST', 'NO_MATCHING_PROFILE', 'PROFILE_DISABLED',
  'ACTION_NOT_ALLOWED', 'RESOURCE_NOT_ALLOWLISTED', 'COMMAND_NOT_ALLOWLISTED',
  'COMMAND_INVALID', 'SECRET_ACCESS_DISABLED', 'AUDIT_UNAVAILABLE',
  'APPROVAL_REQUIRED', 'OWNER_DENIED', 'INVALID_CONFIRMATION', 'NO_TRUSTED_CHANNEL'
]);
const AuditTimestampSchema = z.string().refine((value) => {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}, 'Timestamp must be a canonical UTC ISO-8601 value');

const AuditEventFieldsSchema = z.object({
  timestamp: AuditTimestampSchema.optional(),
  toolName: AuditToolSchema,
  action: ActionSchema,
  decision: AuditDecisionSchema,
  outcome: AuditOutcomeSchema,
  errorCode: AuditErrorCodeSchema.optional(),
  durationMs: z.number().int().min(0).max(90_000).optional()
}).strict().superRefine((event, context) => {
  const validPair =
    (event.decision === 'allow' && (event.outcome === 'success' || event.outcome === 'approval_granted')) ||
    (event.decision === 'deny' && (event.outcome === 'denied' || event.outcome === 'approval_denied')) ||
    (event.decision === 'require_approval' && event.outcome === 'approval_required');
  if (!validPair) context.addIssue({ code: 'custom', message: 'Audit decision and outcome are inconsistent' });
  const requiresErrorCode = event.outcome === 'denied' || event.outcome === 'approval_required' || event.outcome === 'approval_denied';
  if (requiresErrorCode !== (event.errorCode !== undefined)) {
    context.addIssue({ code: 'custom', message: 'Audit errorCode is required only for non-success outcomes' });
  }
});

const AuditRecordSchema = z.object({
  schemaVersion: z.literal(2), eventId: z.uuid(), timestamp: AuditTimestampSchema,
  toolName: AuditToolSchema, action: ActionSchema, decision: AuditDecisionSchema,
  outcome: AuditOutcomeSchema, errorCode: AuditErrorCodeSchema.optional(),
  durationMs: z.number().int().min(0).max(90_000).optional(),
  previousHash: z.string().regex(/^[a-f0-9]{64}$/), hash: z.string().regex(/^[a-f0-9]{64}$/)
}).strict().superRefine((record, context) => {
  const validPair =
    (record.decision === 'allow' && (record.outcome === 'success' || record.outcome === 'approval_granted')) ||
    (record.decision === 'deny' && (record.outcome === 'denied' || record.outcome === 'approval_denied')) ||
    (record.decision === 'require_approval' && record.outcome === 'approval_required');
  if (!validPair) context.addIssue({ code: 'custom', message: 'Audit decision and outcome are inconsistent' });
  const requiresErrorCode = record.outcome === 'denied' || record.outcome === 'approval_required' || record.outcome === 'approval_denied';
  if (requiresErrorCode !== (record.errorCode !== undefined)) {
    context.addIssue({ code: 'custom', message: 'Audit errorCode is required only for non-success outcomes' });
  }
});

export type AuditEventInput = z.input<typeof AuditEventFieldsSchema>;
export type AuditRecord = z.infer<typeof AuditRecordSchema>;

export interface AuditWriter { append(event: AuditEventInput): Promise<AuditRecord>; }

function hashRecord(previousHash: string, payload: Omit<AuditRecord, 'hash'>): string {
  return createHash('sha256').update(previousHash).update('\n').update(JSON.stringify(payload)).digest('hex');
}

function sanitizeEvent(input: AuditEventInput): Omit<AuditRecord, 'hash' | 'previousHash' | 'schemaVersion' | 'eventId'> {
  const parsed = AuditEventFieldsSchema.safeParse(input);
  if (!parsed.success) throw new Error('Invalid audit event; refusing to persist.');
  const safe = parsed.data;
  return {
    timestamp: safe.timestamp ?? new Date().toISOString(), toolName: safe.toolName,
    action: safe.action, decision: safe.decision, outcome: safe.outcome,
    ...(safe.errorCode !== undefined ? { errorCode: safe.errorCode } : {}),
    ...(safe.durationMs !== undefined ? { durationMs: safe.durationMs } : {})
  };
}

interface AuditTarget { filePath: string; directory: string; userSid: string; productionRoot: boolean; }

async function resolveTarget(testFilePath?: string): Promise<AuditTarget> {
  const location = await resolveUserDataLocation();
  if (testFilePath !== undefined) {
    const filePath = path.resolve(testFilePath);
    return { filePath, directory: path.dirname(filePath), userSid: location.userSid, productionRoot: false };
  }
  return {
    filePath: path.win32.join(location.root, AUDIT_FILE_NAME),
    directory: location.root,
    userSid: location.userSid,
    productionRoot: true
  };
}

async function ensureProtectedDirectory(target: AuditTarget, prepareTestDirectory: boolean): Promise<void> {
  await assertNoReparsePoints(target.directory);
  let info;
  try { info = await lstat(target.directory); }
  catch { throw new Error('Audit directory is unavailable; refusing to write.'); }
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Audit directory is unsafe; refusing to write.');
  if (target.productionRoot || !prepareTestDirectory) await verifyAcl(target.directory, 'directory', target.userSid);
  else await applyAndVerifyAcl(target.directory, 'directory', target.userSid);
}

async function ensureProtectedFile(filePath: string, userSid: string, verifyExisting: boolean): Promise<void> {
  await assertNoReparsePoints(filePath);
  let info;
  let created = false;
  try { info = await lstat(filePath); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Audit file cannot be inspected; refusing to write.');
    let handle: FileHandle | undefined;
    try {
      handle = await open(filePath, 'wx', 0o600);
      await handle.sync();
      created = true;
    } catch (createError) {
      if ((createError as NodeJS.ErrnoException).code !== 'EEXIST') throw new Error('Audit file cannot be created safely.');
    } finally { await handle?.close(); }
    await assertNoReparsePoints(filePath);
    try { info = await lstat(filePath); }
    catch { throw new Error('New audit file cannot be verified; refusing to write.'); }
    if (created) await applyAndVerifyAcl(filePath, 'file', userSid);
  }
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Audit file is not a regular file; refusing to write.');
  if (!created && verifyExisting) await verifyAcl(filePath, 'file', userSid);
}

async function acquireLock(lockPath: string, userSid: string): Promise<FileHandle> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (true) {
    try {
      const handle = await open(lockPath, 'wx', 0o600);
      try {
        await handle.sync();
        await applyAndVerifyAcl(lockPath, 'file', userSid);
        return handle;
      } catch (error) {
        await handle.close().catch(() => undefined);
        // Preserve an incompletely initialized lock for manual review; never erase ambiguous evidence.
        throw error;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new Error('Audit writer lock could not be acquired safely.');
      if (Date.now() >= deadline) throw new Error('Audit writer lock is busy or stale; refusing to write.');
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
  }
}

async function verifyChain(filePath: string): Promise<string> {
  let contents: string;
  try { contents = await readFile(filePath, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return zeroHash;
    throw new Error('Audit file cannot be read; refusing to append.');
  }
  if (contents.length === 0) return zeroHash;
  if (!contents.endsWith('\n')) throw new Error('Audit file has an incomplete final record; evidence preserved and append blocked.');
  const lines = contents.slice(0, -1).split('\n');
  let expectedPrevious = zeroHash;
  for (const line of lines) {
    let raw: unknown;
    try { raw = JSON.parse(line) as unknown; }
    catch { throw new Error('Audit file contains an incomplete or malformed record; evidence preserved.'); }
    const parsed = AuditRecordSchema.safeParse(raw);
    if (!parsed.success) throw new Error('Audit record schema verification failed; refusing to append.');
    const record = parsed.data;
    const { hash, ...payload } = record;
    if (payload.previousHash !== expectedPrevious || hashRecord(payload.previousHash, payload) !== hash) {
      throw new Error('Audit hash-chain verification failed; refusing to append.');
    }
    expectedPrevious = hash;
  }
  return expectedPrevious;
}

async function appendAndFlush(filePath: string, line: string): Promise<void> {
  const handle = await open(filePath, 'a');
  try {
    const buffer = Buffer.from(line, 'utf8');
    let offset = 0;
    while (offset < buffer.length) {
      const result = await handle.write(buffer, offset, buffer.length - offset, null);
      if (result.bytesWritten <= 0) throw new Error('Audit append made no forward progress.');
      offset += result.bytesWritten;
    }
    await handle.sync();
  } finally { await handle.close(); }
}

export class FileAuditWriter implements AuditWriter {
  private tail: Promise<void> = Promise.resolve();
  private poisoned = false;
  private targetPromise: Promise<AuditTarget> | undefined;
  private testDirectoryPrepared = false;
  private testFilePrepared = false;

  // An explicit path is a test seam. Production callers omit it and use the protected LocalAppData root.
  constructor(private readonly testFilePath?: string) {}

  async append(event: AuditEventInput): Promise<AuditRecord> {
    const safeEvent = sanitizeEvent(event);
    let output!: AuditRecord;
    const task = this.tail.then(async () => {
      if (this.poisoned) throw new Error('Audit writer is in a failed state; refusing further writes.');
      this.targetPromise ??= resolveTarget(this.testFilePath);
      const target = await this.targetPromise;
      await ensureProtectedDirectory(target, !this.testDirectoryPrepared);
      if (!target.productionRoot) this.testDirectoryPrepared = true;
      const lockPath = target.filePath + LOCK_SUFFIX;
      await assertNoReparsePoints(lockPath);
      const lockHandle = await acquireLock(lockPath, target.userSid);
      let released = false;
      try {
        await ensureProtectedFile(target.filePath, target.userSid, target.productionRoot || !this.testFilePrepared);
        this.testFilePrepared = true;
        const previousHash = await verifyChain(target.filePath);
        const payload = {
          schemaVersion: 2 as const, eventId: randomUUID(), ...safeEvent, previousHash
        };
        const record: AuditRecord = { ...payload, hash: hashRecord(payload.previousHash, payload) };
        try {
          await appendAndFlush(target.filePath, `${JSON.stringify(record)}\n`);
        } catch {
          this.poisoned = true;
          throw new Error('Audit append or flush failed; the file was preserved and this writer is blocked.');
        }
        output = record;
      } catch (error) {
        if (error instanceof Error && /incomplete|malformed|schema verification|hash-chain/.test(error.message)) this.poisoned = true;
        throw error;
      } finally {
        await lockHandle.close();
        try {
          await rm(lockPath);
          released = true;
        } catch {
          this.poisoned = true;
          throw new Error('Audit writer lock could not be released; future writes are blocked.');
        }
        if (!released) this.poisoned = true;
      }
    });
    this.tail = task.then(() => undefined, () => undefined);
    await task;
    return output;
  }
}
