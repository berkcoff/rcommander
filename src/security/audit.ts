import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod/v4';
import { ActionSchema } from './config.js';

const zeroHash = '0'.repeat(64);

const AuditToolSchema = z.enum(['security-engine', 'approval-broker']);
const AuditDecisionSchema = z.enum(['allow', 'deny', 'require_approval']);
const AuditOutcomeSchema = z.enum([
  'success',
  'denied',
  'approval_required',
  'approval_granted',
  'approval_denied'
]);
const AuditErrorCodeSchema = z.enum([
  'CONFIG_INVALID',
  'INVALID_REQUEST',
  'NO_MATCHING_PROFILE',
  'PROFILE_DISABLED',
  'ACTION_NOT_ALLOWED',
  'RESOURCE_NOT_ALLOWLISTED',
  'COMMAND_NOT_ALLOWLISTED',
  'COMMAND_INVALID',
  'SECRET_ACCESS_DISABLED',
  'AUDIT_UNAVAILABLE',
  'APPROVAL_REQUIRED',
  'OWNER_DENIED',
  'INVALID_CONFIRMATION',
  'NO_TRUSTED_CHANNEL'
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
  if (!validPair) {
    context.addIssue({ code: 'custom', message: 'Audit decision and outcome are inconsistent' });
  }

  const requiresErrorCode = event.outcome === 'denied' || event.outcome === 'approval_required' || event.outcome === 'approval_denied';
  if (requiresErrorCode !== (event.errorCode !== undefined)) {
    context.addIssue({ code: 'custom', message: 'Audit errorCode is required only for non-success outcomes' });
  }
});

const AuditRecordSchema = z.object({
  schemaVersion: z.literal(2),
  eventId: z.uuid(),
  timestamp: AuditTimestampSchema,
  toolName: AuditToolSchema,
  action: ActionSchema,
  decision: AuditDecisionSchema,
  outcome: AuditOutcomeSchema,
  errorCode: AuditErrorCodeSchema.optional(),
  durationMs: z.number().int().min(0).max(90_000).optional(),
  previousHash: z.string().regex(/^[a-f0-9]{64}$/),
  hash: z.string().regex(/^[a-f0-9]{64}$/)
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

export interface AuditWriter {
  append(event: AuditEventInput): Promise<AuditRecord>;
}

function hashRecord(previousHash: string, payload: Omit<AuditRecord, 'hash'>): string {
  return createHash('sha256').update(previousHash).update('\n').update(JSON.stringify(payload)).digest('hex');
}

function sanitizeEvent(input: AuditEventInput): Omit<AuditRecord, 'hash' | 'previousHash' | 'schemaVersion' | 'eventId'> {
  const parsed = AuditEventFieldsSchema.safeParse(input);
  if (!parsed.success) {
    // Never include rejected values or validator diagnostics in an error or log.
    throw new Error('Invalid audit event; refusing to persist.');
  }
  const safe = parsed.data;
  return {
    timestamp: safe.timestamp ?? new Date().toISOString(),
    toolName: safe.toolName,
    action: safe.action,
    decision: safe.decision,
    outcome: safe.outcome,
    ...(safe.errorCode !== undefined ? { errorCode: safe.errorCode } : {}),
    ...(safe.durationMs !== undefined ? { durationMs: safe.durationMs } : {})
  };
}

export class FileAuditWriter implements AuditWriter {
  private tail: Promise<void> = Promise.resolve();
  private previousHash = zeroHash;
  private initialized = false;

  constructor(private readonly filePath: string) {}

  async append(event: AuditEventInput): Promise<AuditRecord> {
    // Validate and copy the strict allowlist before any filesystem access.
    const safeEvent = sanitizeEvent(event);
    let output!: AuditRecord;
    const task = this.tail.then(async () => {
      await this.initialize();
      const payload = {
        schemaVersion: 2 as const,
        eventId: randomUUID(),
        ...safeEvent,
        previousHash: this.previousHash
      };
      const record: AuditRecord = {
        ...payload,
        hash: hashRecord(payload.previousHash, payload)
      };
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
      this.previousHash = record.hash;
      output = record;
    });
    this.tail = task.catch(() => undefined);
    await task;
    return output;
  }

  private async initialize(): Promise<void> {
    if (this.initialized) return;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const contents = await readFile(this.filePath, 'utf8');
      const lines = contents.split(/\r?\n/).filter(Boolean);
      let expectedPrevious = zeroHash;
      for (const line of lines) {
        const raw: unknown = JSON.parse(line);
        const parsed = AuditRecordSchema.safeParse(raw);
        if (!parsed.success) {
          throw new Error('Audit record schema verification failed; refusing to append.');
        }
        const record = raw as AuditRecord;
        const { hash, ...payload } = record;
        if (payload.previousHash !== expectedPrevious || hashRecord(payload.previousHash, payload) !== hash) {
          throw new Error('Audit hash-chain verification failed; refusing to append.');
        }
        expectedPrevious = hash;
      }
      this.previousHash = expectedPrevious;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    this.initialized = true;
  }
}
