import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from '../src/storage/windows.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe.runIf(process.platform === 'win32')('D5-D launcher/profile ACL hardening', () => {
  it('protects only an exact launcher/profile file before confirmed deletion', async () => {
    const identity = await resolveUserDataLocation();
    const profileRoot = await mkdtemp(path.join(os.tmpdir(), 'zone-mcp-profile-acl-'));
    roots.push(profileRoot);
    const directory = path.join(profileRoot, '.config', 'tunnel-client');
    await mkdir(directory, { recursive: true });
    const file = path.join(directory, 'Start-ZoneMcpTunnel.ps1');
    await writeFile(file, 'fixture only; never executed');
    const location = { ...identity, userProfile: profileRoot };
    await assertNoReparsePoints(file);
    await expect(verifyAcl(file, 'file', location.userSid)).rejects.toThrow();
    await applyAndVerifyAcl(file, 'file', location.userSid);
    await verifyAcl(file, 'file', location.userSid);
  }, 30_000);
});
