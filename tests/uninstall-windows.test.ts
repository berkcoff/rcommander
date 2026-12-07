import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAndVerifyAcl, assertNoReparsePoints, resolveUserDataLocation, verifyAcl } from '../src/storage/windows.js';
import { verifyManagedLauncherContent } from '../src/storage/uninstall.js';

describe('per-user launcher uninstall ownership', () => {
  it('accepts only the exact generated launcher and preserves modified content', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'rcommander-launcher-integrity-'));
    roots.push(directory);
    const file = path.join(directory, 'Start-RCommander.ps1');
    const generated = [
      '# RCommander-Managed-Launcher: v1',
      '[CmdletBinding()]',
      'param(',
      '    [Parameter(ValueFromRemainingArguments = $true)]',
      '    [string[]]$Arguments',
      ')',
      '',
      "$ErrorActionPreference = 'Stop'",
      "$cli = Get-Command -Name 'rcommander' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1",
      'if ($null -eq $cli) {',
      "    Write-Error 'RCommander CLI was not found on PATH. Open a new PowerShell window or repair the global npm installation.'",
      '    exit 1',
      '}',
      '& $cli.Source start @Arguments',
      'exit $LASTEXITCODE',
      ''
    ].join('\r\n');
    await writeFile(file, generated, 'utf8');
    await expect(verifyManagedLauncherContent(file)).resolves.toBeUndefined();

    await writeFile(file, generated + '# user customization\\r\\n', 'utf8');
    await expect(verifyManagedLauncherContent(file)).rejects.toMatchObject({ code: 'UNINSTALL_EXTERNAL_FILE_MODIFIED' });
  });
});

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe.runIf(process.platform === 'win32')('D5-D launcher/profile ACL hardening', () => {
  it('protects only an exact launcher/profile file before confirmed deletion', async () => {
    const identity = await resolveUserDataLocation();
    const profileRoot = await mkdtemp(path.join(os.tmpdir(), 'rcommander-profile-acl-'));
    roots.push(profileRoot);
    const directory = path.join(profileRoot, '.config', 'tunnel-client');
    await mkdir(directory, { recursive: true });
    const file = path.join(directory, 'Start-RCommanderTunnel.ps1');
    await writeFile(file, 'fixture only; never executed');
    const location = { ...identity, userProfile: profileRoot };
    await assertNoReparsePoints(file);
    await expect(verifyAcl(file, 'file', location.userSid)).rejects.toThrow();
    await applyAndVerifyAcl(file, 'file', location.userSid);
    await verifyAcl(file, 'file', location.userSid);
  }, 30_000);
});
