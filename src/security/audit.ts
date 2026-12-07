import { createHash, randomUUID } from 'node:crypto';
import { open, lstat, readFile, readdir, rename, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod/v4';
import { ActionSchema } from './config.js';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl, verifyAcls } from '../storage/windows.js';

const zeroHash = '0'.repeat(64);
const LOCK_WAIT_MS = 5_000;
const LOCK_RETRY_MS = 25;
const LOCK_SUFFIX = '.lock';
const AUDIT_FILE_NAME = 'security-audit.jsonl';
const AUDIT_SEGMENT_SUFFIXES = ['', '.1', '.2', '.3', '.4'] as const;
const AUDIT_MANIFEST_NAME = 'security-audit.manifest.json';
const AUDIT_MANIFEST_TEMP_PREFIX = 'security-audit.manifest.';
export const AUDIT_SEGMENT_MAX_BYTES = 10 * 1024 * 1024;
export const AUDIT_MAX_SEGMENTS = 5;
export const AUDIT_RETENTION_DAYS = 30;
const AUDIT_RETENTION_MS = AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MANIFEST_MAX_BYTES = 64 * 1024;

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

const AuditSegmentFileSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}(?:\.[1-4])?\.jsonl$/);
const AuditSegmentMetaSchema = z.object({
  file: AuditSegmentFileSchema,
  sizeBytes: z.number().int().min(0).max(AUDIT_SEGMENT_MAX_BYTES),
  recordCount: z.number().int().min(0),
  firstPreviousHash: z.string().regex(/^[a-f0-9]{64}$/),
  firstHash: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  lastHash: z.string().regex(/^[a-f0-9]{64}$/),
  oldestTimestamp: AuditTimestampSchema.nullable(),
  newestTimestamp: AuditTimestampSchema.nullable()
}).strict();
const AuditManifestPayloadSchema = z.object({
  formatVersion: z.literal(1),
  generation: z.number().int().min(1),
  anchorHash: z.string().regex(/^[a-f0-9]{64}$/),
  segments: z.array(AuditSegmentMetaSchema).max(AUDIT_MAX_SEGMENTS)
}).strict();
const AuditManifestSchema = AuditManifestPayloadSchema.extend({
  manifestHash: z.string().regex(/^[a-f0-9]{64}$/)
}).strict();

type AuditSegmentMeta = z.infer<typeof AuditSegmentMetaSchema>;
type AuditManifestPayload = z.infer<typeof AuditManifestPayloadSchema>;
type AuditManifest = z.infer<typeof AuditManifestSchema>;

export type AuditEventInput = z.input<typeof AuditEventFieldsSchema>;
export type AuditRecord = z.infer<typeof AuditRecordSchema>;
export interface AuditWriter { append(event: AuditEventInput): Promise<AuditRecord>; }
export interface FileAuditWriterTestOptions {
  clock?: () => Date;
  maxSegmentBytes?: number;
}

function hashRecord(previousHash: string, payload: Omit<AuditRecord, 'hash'>): string {
  return createHash('sha256').update(previousHash).update('\n').update(JSON.stringify(payload)).digest('hex');
}
function hashManifest(payload: AuditManifestPayload): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
function makeManifest(payload: AuditManifestPayload): AuditManifest {
  return { ...payload, manifestHash: hashManifest(payload) };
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

export function auditSegmentFits(currentBytes: number, appendBytes: number, limit = AUDIT_SEGMENT_MAX_BYTES): boolean {
  return Number.isSafeInteger(currentBytes) && Number.isSafeInteger(appendBytes) &&
    Number.isSafeInteger(limit) && currentBytes >= 0 && appendBytes >= 0 && limit > 0 &&
    currentBytes + appendBytes <= limit;
}

interface AuditTarget { filePath: string; directory: string; userSid: string; productionRoot: boolean; }
function segmentFilesFor(target: AuditTarget): string[] {
  const base = path.basename(target.filePath);
  if (!base.endsWith('.jsonl')) throw new Error('Audit filename must use the .jsonl extension.');
  const stem = base.slice(0, -'.jsonl'.length);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(stem)) throw new Error('Audit filename is invalid.');
  return AUDIT_SEGMENT_SUFFIXES.map((suffix) => `${stem}${suffix}.jsonl`);
}
interface VerifiedSegment { meta: AuditSegmentMeta; records: AuditRecord[]; }
interface LoadedState { manifest: AuditManifest; lastHash: string; }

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

async function ensureProtectedFile(filePath: string, userSid: string): Promise<void> {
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
  if (!created) await verifyAcl(filePath, 'file', userSid);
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
        throw error;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new Error('Audit writer lock could not be acquired safely.');
      if (Date.now() >= deadline) throw new Error('Audit writer lock is busy or stale; refusing to write.');
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
  }
}

async function readVerifiedSegment(
  filePath: string,
  file: string,
  expectedPreviousHash: string,
  maxSegmentBytes: number
): Promise<VerifiedSegment> {
  await assertNoReparsePoints(filePath);
  const info = await lstat(filePath);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Audit segment is not a regular file.');
  if (info.size > maxSegmentBytes || info.size > AUDIT_SEGMENT_MAX_BYTES) {
    throw new Error('Audit segment exceeds the 10 MiB limit; evidence preserved and append blocked.');
  }
  const contents = await readFile(filePath);
  if (contents.byteLength !== info.size) throw new Error('Audit segment changed while being verified; refusing to continue.');
  const records: AuditRecord[] = [];
  let expectedHash = expectedPreviousHash;
  let oldest: string | null = null;
  let newest: string | null = null;
  if (contents.byteLength > 0) {
    if (contents[contents.byteLength - 1] !== 0x0a) throw new Error('Audit segment has an incomplete final record; evidence preserved and append blocked.');
    const lines = contents.toString('utf8').slice(0, -1).split('\n');
    for (const line of lines) {
      let raw: unknown;
      try { raw = JSON.parse(line) as unknown; }
      catch { throw new Error('Audit segment contains a malformed record; evidence preserved.'); }
      const parsed = AuditRecordSchema.safeParse(raw);
      if (!parsed.success) throw new Error('Audit record schema verification failed; refusing to append.');
      const record = parsed.data;
      const { hash, ...payload } = record;
      if (payload.previousHash !== expectedHash || hashRecord(payload.previousHash, payload) !== hash) {
        throw new Error('Audit hash-chain verification failed; refusing to append.');
      }
      expectedHash = hash;
      records.push(record);
      if (oldest === null || record.timestamp < oldest) oldest = record.timestamp;
      if (newest === null || record.timestamp > newest) newest = record.timestamp;
    }
  }
  const meta: AuditSegmentMeta = {
    file,
    sizeBytes: contents.byteLength,
    recordCount: records.length,
    firstPreviousHash: records[0]?.previousHash ?? expectedPreviousHash,
    firstHash: records[0]?.hash ?? null,
    lastHash: expectedHash,
    oldestTimestamp: oldest,
    newestTimestamp: newest
  };
  return { meta, records };
}

async function readManifestFile(manifestPath: string, userSid: string): Promise<AuditManifest | null> {
  let info;
  try { info = await lstat(manifestPath); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('Audit manifest cannot be inspected; refusing to continue.');
  }
  if (!info.isFile() || info.isSymbolicLink() || info.size > MANIFEST_MAX_BYTES) {
    throw new Error('Audit manifest is unsafe or oversized; evidence preserved.');
  }
  await verifyAcl(manifestPath, 'file', userSid);
  let raw: unknown;
  try { raw = JSON.parse(await readFile(manifestPath, 'utf8')) as unknown; }
  catch { throw new Error('Audit manifest is malformed; evidence preserved and append blocked.'); }
  const parsed = AuditManifestSchema.safeParse(raw);
  if (!parsed.success) throw new Error('Audit manifest schema is invalid; evidence preserved and append blocked.');
  const { manifestHash, ...payload } = parsed.data;
  if (hashManifest(payload) !== manifestHash) throw new Error('Audit manifest integrity check failed; evidence preserved.');
  if (new Set(parsed.data.segments.map((segment) => segment.file)).size !== parsed.data.segments.length) {
    throw new Error('Audit manifest contains duplicate segment references.');
  }
  return parsed.data;
}

async function verifyManifestAndSegments(
  target: AuditTarget,
  manifest: AuditManifest,
  maxSegmentBytes: number
): Promise<LoadedState> {
  const directoryEntries = new Set(await readdir(target.directory));
  const referenced = new Set(manifest.segments.map((segment) => segment.file));
  const allowedFiles = segmentFilesFor(target);
  const auditStem = path.basename(target.filePath).slice(0, -'.jsonl'.length);
  if ([...directoryEntries].some((entry) => entry.startsWith(`${auditStem}.`) && entry.endsWith('.jsonl') && !allowedFiles.includes(entry))) {
    throw new Error('An unknown audit segment file exists; evidence preserved for manual recovery.');
  }
  if (manifest.segments.some((segment) => !allowedFiles.includes(segment.file))) {
    throw new Error('Audit manifest references a segment outside its fixed allowlist.');
  }
  for (const file of allowedFiles) {
    const filePath = path.join(target.directory, file);
    await assertNoReparsePoints(filePath);
    if (directoryEntries.has(file) && !referenced.has(file)) {
      throw new Error('An unreferenced audit segment exists; evidence preserved for manual recovery.');
    }
    if (referenced.has(file) && !directoryEntries.has(file)) {
      throw new Error('An audit segment referenced by the manifest is missing; append blocked.');
    }
  }
  for (const entry of directoryEntries) {
    if (entry !== AUDIT_MANIFEST_NAME && entry.startsWith(AUDIT_MANIFEST_TEMP_PREFIX)) {
      throw new Error('An orphaned audit manifest temporary file exists; evidence preserved for manual recovery.');
    }
  }
  await verifyAcls(manifest.segments.map((segment) => ({
    path: path.join(target.directory, segment.file), kind: 'file' as const
  })), target.userSid);
  let expectedPreviousHash = manifest.anchorHash;
  for (const expectedMeta of manifest.segments) {
    const verified = await readVerifiedSegment(
      path.join(target.directory, expectedMeta.file), expectedMeta.file,
      expectedPreviousHash, maxSegmentBytes
    );
    if (JSON.stringify(verified.meta) !== JSON.stringify(expectedMeta)) {
      throw new Error('Audit segment metadata does not match its verified contents; append blocked.');
    }
    expectedPreviousHash = verified.meta.lastHash;
  }
  return { manifest, lastHash: expectedPreviousHash };
}

async function writeManifestAtomic(target: AuditTarget, payload: AuditManifestPayload): Promise<AuditManifest> {
  const manifestPath = path.join(target.directory, AUDIT_MANIFEST_NAME);
  const tempPath = path.join(target.directory, `${AUDIT_MANIFEST_TEMP_PREFIX}${randomUUID()}.tmp`);
  const manifest = makeManifest(payload);
  let handle: FileHandle | undefined;
  try {
    await assertNoReparsePoints(tempPath);
    handle = await open(tempPath, 'wx', 0o600);
    await handle.writeFile(`${JSON.stringify(manifest)}\n`, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await applyAndVerifyAcl(tempPath, 'file', target.userSid);
    await assertNoReparsePoints(manifestPath);
    let existing;
    try { existing = await lstat(manifestPath); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (existing && (!existing.isFile() || existing.isSymbolicLink())) throw new Error('Existing audit manifest is not a regular file.');
    if (existing) await verifyAcl(manifestPath, 'file', target.userSid);
    await rename(tempPath, manifestPath);
    await verifyAcl(manifestPath, 'file', target.userSid);
    return manifest;
  } catch {
    await handle?.close().catch(() => undefined);
    // Preserve temporary metadata after an ambiguous failure for manual recovery.
    throw new Error('Audit manifest could not be committed atomically; evidence preserved and writer blocked.');
  }
}

async function loadOrInitializeManifest(target: AuditTarget, maxSegmentBytes: number): Promise<LoadedState> {
  const manifestPath = path.join(target.directory, AUDIT_MANIFEST_NAME);
  const existing = await readManifestFile(manifestPath, target.userSid);
  if (existing) return verifyManifestAndSegments(target, existing, maxSegmentBytes);

  const entries = new Set(await readdir(target.directory));
  if ([...entries].some((entry) => entry.startsWith(AUDIT_MANIFEST_TEMP_PREFIX))) {
    throw new Error('An orphaned audit manifest temporary file exists; evidence preserved for manual recovery.');
  }
  for (const file of segmentFilesFor(target).slice(1)) {
    if (entries.has(file)) throw new Error('Audit segments exist without a manifest; evidence preserved for manual recovery.');
  }
  await ensureProtectedFile(target.filePath, target.userSid);
  const initial = await readVerifiedSegment(target.filePath, path.basename(target.filePath), zeroHash, maxSegmentBytes);
  const payload: AuditManifestPayload = {
    formatVersion: 1,
    generation: 1,
    anchorHash: zeroHash,
    segments: [initial.meta]
  };
  const manifest = await writeManifestAtomic(target, payload);
  return { manifest, lastHash: initial.meta.lastHash };
}

function manifestPayload(manifest: AuditManifest, changes: Partial<Pick<AuditManifestPayload, 'anchorHash' | 'segments'>>): AuditManifestPayload {
  return {
    formatVersion: 1,
    generation: manifest.generation + 1,
    anchorHash: changes.anchorHash ?? manifest.anchorHash,
    segments: changes.segments ?? manifest.segments
  };
}

function isExpiredSegment(meta: AuditSegmentMeta, cutoffMs: number, nowMs: number): boolean {
  if (meta.recordCount === 0) return true;
  if (meta.newestTimestamp === null) return false;
  const newestMs = Date.parse(meta.newestTimestamp);
  return Number.isFinite(newestMs) && newestMs < cutoffMs && newestMs <= nowMs;
}

async function pruneExpiredSegments(
  target: AuditTarget,
  state: LoadedState,
  now: Date,
  maxSegmentBytes: number
): Promise<LoadedState> {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) throw new Error('Audit retention clock is invalid; no data was deleted.');
  const cutoffMs = nowMs - AUDIT_RETENTION_MS;
  let removeCount = 0;
  for (let index = 0; index < state.manifest.segments.length; index += 1) {
    const segment = state.manifest.segments[index]!;
    if (segment.recordCount === 0 && index === state.manifest.segments.length - 1) break;
    if (!isExpiredSegment(segment, cutoffMs, nowMs)) break;
    removeCount += 1;
  }
  if (removeCount === 0) return state;

  const removed = state.manifest.segments.slice(0, removeCount);
  const remaining = state.manifest.segments.slice(removeCount);
  const newAnchor = removed[removed.length - 1]!.lastHash;
  const payload = manifestPayload(state.manifest, { anchorHash: newAnchor, segments: remaining });
  const committed = await writeManifestAtomic(target, payload);

  for (const segment of removed) {
    const filePath = path.join(target.directory, segment.file);
    await assertNoReparsePoints(filePath);
    await rm(filePath);
  }
  return verifyManifestAndSegments(target, committed, maxSegmentBytes);
}

async function createSegment(target: AuditTarget, state: LoadedState): Promise<LoadedState> {
  if (state.manifest.segments.length >= AUDIT_MAX_SEGMENTS) {
    throw new Error('Audit segment limit reached and no expired segment can be safely deleted; append blocked.');
  }
  const used = new Set(state.manifest.segments.map((segment) => segment.file));
  const file = segmentFilesFor(target).find((candidate) => !used.has(candidate));
  if (!file) throw new Error('No safe audit segment slot is available; append blocked.');
  const filePath = path.join(target.directory, file);
  await assertNoReparsePoints(filePath);
  let handle: FileHandle | undefined;
  try {
    handle = await open(filePath, 'wx', 0o600);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await applyAndVerifyAcl(filePath, 'file', target.userSid);
  } catch {
    await handle?.close().catch(() => undefined);
    // An orphaned segment is evidence of an interrupted rotation; never erase it automatically.
    throw new Error('New audit segment could not be initialized safely; evidence preserved.');
  }
  const empty: AuditSegmentMeta = {
    file, sizeBytes: 0, recordCount: 0,
    firstPreviousHash: state.lastHash, firstHash: null, lastHash: state.lastHash,
    oldestTimestamp: null, newestTimestamp: null
  };
  const payload = manifestPayload(state.manifest, { segments: [...state.manifest.segments, empty] });
  const manifest = await writeManifestAtomic(target, payload);
  return { manifest, lastHash: state.lastHash };
}

async function appendAndFlush(filePath: string, line: Buffer): Promise<void> {
  const handle = await open(filePath, 'a');
  try {
    let offset = 0;
    while (offset < line.length) {
      const result = await handle.write(line, offset, line.length - offset, null);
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
  private readonly clock: () => Date;
  private readonly maxSegmentBytes: number;

  // An explicit path and test options are test seams. Production uses the protected per-user RCommander root and fixed limits.
  constructor(private readonly testFilePath?: string, options: FileAuditWriterTestOptions = {}) {
    this.clock = options.clock ?? (() => new Date());
    this.maxSegmentBytes = options.maxSegmentBytes ?? AUDIT_SEGMENT_MAX_BYTES;
    if (!Number.isSafeInteger(this.maxSegmentBytes) || this.maxSegmentBytes < 1 || this.maxSegmentBytes > AUDIT_SEGMENT_MAX_BYTES) {
      throw new Error('Invalid audit segment test limit.');
    }
  }

  async append(event: AuditEventInput): Promise<AuditRecord> {
    const safeEvent = sanitizeEvent(event);
    const timestampMs = Date.parse(safeEvent.timestamp);
    if (!Number.isFinite(timestampMs)) throw new Error('Invalid audit timestamp; refusing to persist.');
    let output!: AuditRecord;
    const task = this.tail.then(async () => {
      if (this.poisoned) throw new Error('Audit writer is in a failed state; refusing further writes.');
      const lineLengthEstimate = Buffer.byteLength(JSON.stringify({
        schemaVersion: 2, eventId: '00000000-0000-4000-8000-000000000000', ...safeEvent,
        previousHash: zeroHash, hash: zeroHash
      }) + '\n', 'utf8');
      if (lineLengthEstimate > this.maxSegmentBytes) throw new Error('Audit record exceeds the 10 MiB segment limit; refusing to write.');

      this.targetPromise ??= resolveTarget(this.testFilePath);
      const target = await this.targetPromise;
      await ensureProtectedDirectory(target, !this.testDirectoryPrepared);
      if (!target.productionRoot) this.testDirectoryPrepared = true;
      const lockPath = target.filePath + LOCK_SUFFIX;
      await assertNoReparsePoints(lockPath);
      const lockHandle = await acquireLock(lockPath, target.userSid);
      try {
        let state = await loadOrInitializeManifest(target, this.maxSegmentBytes);
        state = await pruneExpiredSegments(target, state, this.clock(), this.maxSegmentBytes);

        let current = state.manifest.segments[state.manifest.segments.length - 1];
        if (!current || !auditSegmentFits(current.sizeBytes, lineLengthEstimate, this.maxSegmentBytes)) {
          state = await createSegment(target, state);
          current = state.manifest.segments[state.manifest.segments.length - 1];
        }
        if (!current) throw new Error('Audit manifest has no writable segment; append blocked.');

        const payload = {
          schemaVersion: 2 as const, eventId: randomUUID(), ...safeEvent, previousHash: state.lastHash
        };
        const record: AuditRecord = { ...payload, hash: hashRecord(payload.previousHash, payload) };
        const line = Buffer.from(`${JSON.stringify(record)}\n`, 'utf8');
        if (line.length > this.maxSegmentBytes || !auditSegmentFits(current.sizeBytes, line.length, this.maxSegmentBytes)) {
          throw new Error('Audit record does not fit the selected segment; no partial record was written.');
        }
        try {
          await appendAndFlush(path.join(target.directory, current.file), line);
        } catch {
          this.poisoned = true;
          throw new Error('Audit append or flush failed; the segment was preserved and this writer is blocked.');
        }

        try {
          const previousSegment = state.manifest.segments[state.manifest.segments.length - 2];
          const expectedPrevious = previousSegment?.lastHash ?? state.manifest.anchorHash;
          let verified: VerifiedSegment;
          try {
            verified = await readVerifiedSegment(
              path.join(target.directory, current.file), current.file,
              expectedPrevious, this.maxSegmentBytes
            );
          } catch (error) { throw new Error('segment verification: ' + (error instanceof Error ? error.message : 'unknown')); }
          const segments = [...state.manifest.segments.slice(0, -1), verified.meta];
          let committed: AuditManifest;
          try { committed = await writeManifestAtomic(target, manifestPayload(state.manifest, { segments })); }
          catch (error) { throw new Error('manifest replacement: ' + (error instanceof Error ? error.message : 'unknown')); }
          output = record;
          state = { manifest: committed, lastHash: verified.meta.lastHash };
        } catch (error) {
          this.poisoned = true;
          throw new Error('D5C manifest sync failed: ' + (error instanceof Error ? error.message : 'unknown'));
        }
      } catch (error) {
        if (error instanceof Error && /incomplete|malformed|schema verification|hash-chain|manifest|segment metadata|unreferenced|missing|segment verification/.test(error.message)) {
          this.poisoned = true;
        }
        throw error;
      } finally {
        await lockHandle.close();
        try { await rm(lockPath); }
        catch {
          this.poisoned = true;
          throw new Error('Audit writer lock could not be released; future writes are blocked.');
        }
      }
    });
    this.tail = task.then(() => undefined, () => undefined);
    await task;
    return output;
  }
}
