import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { FileAuditWriter } from '../src/security/audit.js';
import { resolveUserDataLocation, verifyAcl } from '../src/storage/windows.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe.runIf(process.platform === 'win32')('D5-C Windows ACL integration', () => {
  it('creates protected ACLs on the audit directory, segment and manifest', async () => {
    const identity = await resolveUserDataLocation();
    const root = await mkdtemp(path.join(os.tmpdir(), 'rcommander-audit-acl-'));
    roots.push(root);
    const file = path.join(root, 'security-audit.jsonl');
    await new FileAuditWriter(file).append({ toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success' });
    const manifest = JSON.parse(await readFile(path.join(root, 'security-audit.manifest.json'), 'utf8')) as { segments: Array<{ file: string }> };
    expect(manifest.segments).toHaveLength(1);
    await verifyAcl(root, 'directory', identity.userSid);
    await verifyAcl(path.join(root, manifest.segments[0]!.file), 'file', identity.userSid);
    await verifyAcl(path.join(root, 'security-audit.manifest.json'), 'file', identity.userSid);
  }, 30000);
});
