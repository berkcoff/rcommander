import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { redactValue } from './redaction.js';

const zeroHash = '0'.repeat(64);

export interface AuditEventInput {
  timestamp?: string;
  correlationId?: string;
  operationId?: string;
  principal: string;
  toolName: string;
  action: string;
  decision: 'allow' | 'deny' | 'require_approval';
  policyVersion: string;
  resultCode: string;
  resourceFingerprint?: string;
  durationMs?: number;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface AuditRecord extends AuditEventInput {
  schemaVersion: 1;
  eventId: string;
  timestamp: string;
  previousHash: string;
  hash: string;
}

export interface AuditWriter {
  append(event: AuditEventInput): Promise<AuditRecord>;
}

function hashRecord(previousHash: string, payload: Omit<AuditRecord, 'hash'>): string {
  return createHash('sha256').update(previousHash).update('\n').update(JSON.stringify(payload)).digest('hex');
}

function sanitizeEvent(input: AuditEventInput): Omit<AuditRecord, 'hash' | 'previousHash'> {
  const safe = redactValue(input) as AuditEventInput;
  return {
    ...safe,
    schemaVersion: 1,
    eventId: randomUUID(),
    timestamp: safe.timestamp ?? new Date().toISOString()
  };
}

export class FileAuditWriter implements AuditWriter {
  private tail: Promise<void> = Promise.resolve();
  private previousHash = zeroHash;
  private initialized = false;

  constructor(private readonly filePath: string) {}

  async append(event: AuditEventInput): Promise<AuditRecord> {
    let output!: AuditRecord;
    const task = this.tail.then(async () => {
      await this.initialize();
      const payload = {
        ...sanitizeEvent(event),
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
        const parsed = JSON.parse(line) as AuditRecord;
        const { hash, ...payload } = parsed;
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
