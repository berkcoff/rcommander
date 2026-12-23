import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/storage/platform.js', () => ({
  assertNoReparsePoints: vi.fn(async () => undefined),
  applyAndVerifyAcl: vi.fn(async () => undefined),
  verifyAcl: vi.fn(async () => undefined),
  verifyAcls: vi.fn(async () => undefined),
  resolveUserDataLocation: vi.fn(async () => ({ root: 'C:\\temp\\RCommander', localAppData: 'C:\\temp', userSid: 'S-1-5-21-1-2-3-1001' }))
}));
import {
  AUDIT_MAX_SEGMENTS, AUDIT_RETENTION_DAYS, AUDIT_SEGMENT_MAX_BYTES,
  FileAuditWriter, auditSegmentFits
} from '../src/security/audit.js';

const roots: string[] = [];
async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rcommander-audit-d5c-'));
  roots.push(root);
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const baseEvent = { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success' } as const;
const fixedNow = new Date('2026-12-05T12:00:00.000Z');
const oldTimestamp = new Date(fixedNow.getTime() - (AUDIT_RETENTION_DAYS + 2) * 24 * 60 * 60 * 1000).toISOString();
const futureTimestamp = new Date(fixedNow.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString();
const smallSegment = 400;

async function manifest(root: string): Promise<any> {
  return JSON.parse(await readFile(path.join(root, 'security-audit.manifest.json'), 'utf8')) as any;
}

describe('D5-C segmented audit lifecycle', () => {
  it('enforces exact 10 MiB byte boundaries', () => {
    expect(auditSegmentFits(AUDIT_SEGMENT_MAX_BYTES - 1, 1)).toBe(true);
    expect(auditSegmentFits(AUDIT_SEGMENT_MAX_BYTES, 0)).toBe(true);
    expect(auditSegmentFits(AUDIT_SEGMENT_MAX_BYTES, 1)).toBe(false);
    expect(auditSegmentFits(AUDIT_SEGMENT_MAX_BYTES - 2, 1)).toBe(true);
    expect(auditSegmentFits(AUDIT_SEGMENT_MAX_BYTES - 2, 3)).toBe(false);
    expect(AUDIT_MAX_SEGMENTS).toBe(5);
  });

  it('rotates before the next record exceeds the segment limit and resumes the chain after restart', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    const writer = new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow });
    const first = await writer.append({ ...baseEvent, timestamp: fixedNow.toISOString() });
    const second = await writer.append({ ...baseEvent, action: 'search', timestamp: fixedNow.toISOString() });
    const third = await new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, action: 'list', timestamp: fixedNow.toISOString() });
    const state = await manifest(root);
    expect(state.segments).toHaveLength(3);
    expect(state.segments.every((segment: any) => segment.sizeBytes <= smallSegment)).toBe(true);
    const records = [];
    for (const segment of state.segments) {
      const text = await readFile(path.join(root, segment.file), 'utf8');
      records.push(...text.trim().split(/\r?\n/).map((line) => JSON.parse(line)));
    }
    expect(records.map((record: any) => record.eventId)).toEqual([first.eventId, second.eventId, third.eventId]);
    expect(records[0].previousHash).toBe(state.anchorHash);
    expect(records[1].previousHash).toBe(records[0].hash);
    expect(records[2].previousHash).toBe(records[1].hash);
  });

  it('prunes only a verified expired prefix and preserves the cross-segment anchor', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    const writer = new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow });
    const oldRecords = [];
    for (let index = 0; index < 5; index += 1) {
      oldRecords.push(await writer.append({ ...baseEvent, timestamp: oldTimestamp }));
    }
    const anchor = oldRecords[oldRecords.length - 1]!.hash;
    const after = await writer.append({ ...baseEvent, action: 'search', timestamp: fixedNow.toISOString() });
    const state = await manifest(root);
    expect(state.anchorHash).toBe(anchor);
    expect(state.segments).toHaveLength(1);
    expect(state.segments[0].recordCount).toBe(1);
    const current = JSON.parse((await readFile(path.join(root, state.segments[0].file), 'utf8')).trim());
    expect(current.eventId).toBe(after.eventId);
    expect(current.previousHash).toBe(anchor);
    const entries = await readdir(root);
    expect(entries.filter((name) => /^security-audit(?:\.\d+)?\.jsonl$/.test(name))).toHaveLength(1);
  });

  it('does not delete segments at the exact 30-day boundary', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    const boundary = new Date(fixedNow.getTime() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const writer = new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow });
    for (let index = 0; index < 5; index += 1) await writer.append({ ...baseEvent, timestamp: boundary });
    await expect(writer.append({ ...baseEvent, timestamp: fixedNow.toISOString() })).rejects.toThrow(/limit reached/i);
    expect((await manifest(root)).segments).toHaveLength(5);
  });

  it('preserves future-dated segments during clock rollback and blocks when the five-segment cap is reached', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    const writer = new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow });
    for (let index = 0; index < 5; index += 1) await writer.append({ ...baseEvent, timestamp: futureTimestamp });
    await expect(writer.append({ ...baseEvent, timestamp: fixedNow.toISOString() })).rejects.toThrow(/limit reached/i);
    const state = await manifest(root);
    expect(state.segments).toHaveLength(5);
    expect(state.anchorHash).toBe('0'.repeat(64));
    expect(state.segments.every((segment: any) => segment.newestTimestamp === futureTimestamp)).toBe(true);
  });

  it('fails closed and preserves evidence when a referenced segment is missing', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    const writer = new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow });
    await writer.append({ ...baseEvent, timestamp: fixedNow.toISOString() });
    const state = await manifest(root);
    await rm(path.join(root, state.segments[0].file));
    await expect(new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, action: 'search', timestamp: fixedNow.toISOString() })).rejects.toThrow(/missing/i);
    expect(await readFile(path.join(root, 'security-audit.manifest.json'), 'utf8')).toContain(state.manifestHash);
  });

  it('fails closed on an orphaned segment left by an interrupted rotation', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    await new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, timestamp: fixedNow.toISOString() });
    await writeFile(path.join(root, 'security-audit.1.jsonl'), '', 'utf8');
    await expect(new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, action: 'search', timestamp: fixedNow.toISOString() })).rejects.toThrow(/unreferenced|orphan/i);
    expect(await readFile(path.join(root, 'security-audit.1.jsonl'), 'utf8')).toBe('');
  });

  it('fails closed on an orphaned manifest temporary file even when the manifest is missing', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    await new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, timestamp: fixedNow.toISOString() });
    await rm(path.join(root, 'security-audit.manifest.json'));
    const orphan = path.join(root, 'security-audit.manifest.interrupted.tmp');
    await writeFile(orphan, 'preserve-this-evidence', 'utf8');
    await expect(new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, action: 'search', timestamp: fixedNow.toISOString() })).rejects.toThrow(/orphaned audit manifest temporary/i);
    expect(await readFile(orphan, 'utf8')).toBe('preserve-this-evidence');
    await expect(readFile(path.join(root, 'security-audit.manifest.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails closed on manifest corruption without deleting any segment', async () => {
    const root = await fixture();
    const file = path.join(root, 'security-audit.jsonl');
    await new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, timestamp: fixedNow.toISOString() });
    const before = await readFile(file, 'utf8');
    await writeFile(path.join(root, 'security-audit.manifest.json'), '{broken', 'utf8');
    await expect(new FileAuditWriter(file, { maxSegmentBytes: smallSegment, clock: () => fixedNow })
      .append({ ...baseEvent, action: 'search', timestamp: fixedNow.toISOString() })).rejects.toThrow(/manifest/i);
    expect(await readFile(file, 'utf8')).toBe(before);
  });
});
