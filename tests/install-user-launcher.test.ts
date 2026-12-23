import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sourceScript = join(process.cwd(), 'scripts', 'install-user-launcher.mjs');

async function createPackageFixture(startReady = true) {
  const root = await mkdtemp(join(tmpdir(), 'rcommander-package-'));
  const scripts = join(root, 'scripts');
  const dist = join(root, 'dist');
  await mkdir(scripts);
  await mkdir(dist);
  const script = join(scripts, 'install-user-launcher.mjs');
  await copyFile(sourceScript, script);
  const help = startReady ? 'Commands:\n  start [options]\n' : 'Commands:\n  host start\n';
  await writeFile(join(dist, 'cli.js'), 'process.stdout.write(' + JSON.stringify(help) + ');\n', 'utf8');
  return { root, script };
}

async function runInstall(profile: string, globalInstall: boolean, startReady = true) {
  const fixture = await createPackageFixture(startReady);
  const result = spawnSync(process.execPath, [fixture.script], {
    encoding: 'utf8',
    env: {
      ...process.env,
      USERPROFILE: profile,
      npm_config_global: globalInstall ? 'true' : 'false'
    }
  });
  return { ...fixture, result };
}

describe.skipIf(process.platform !== 'win32')('per-user PowerShell launcher installation', () => {
  it('creates the launcher for a global npm install when production start is available', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-launcher-'));
    const fixture = await runInstall(profile, true);
    try {
      const launcher = join(profile, 'RCommander', 'Start-RCommander.ps1');
      const content = await readFile(launcher, 'utf8');

      expect(fixture.result.status).toBe(0);
      expect(content).toContain('# RCommander-Managed-Launcher: v1');
      expect(content).toContain("Get-Command -Name 'rcommander'");
      expect(content).toContain('& $cli.Source start @Arguments');
      expect(content).not.toContain('CONTROL_PLANE_API_KEY');
      expect(content).not.toContain('Bearer ');
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  it('is idempotent and preserves a user-modified managed launcher', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-launcher-'));
    const fixture = await runInstall(profile, true);
    try {
      const launcher = join(profile, 'RCommander', 'Start-RCommander.ps1');
      const original = await readFile(launcher, 'utf8');
      expect(fixture.result.status).toBe(0);

      const second = spawnSync(process.execPath, [fixture.script], {
        encoding: 'utf8',
        env: { ...process.env, USERPROFILE: profile, npm_config_global: 'true' }
      });
      expect(second.status).toBe(0);
      expect(await readFile(launcher, 'utf8')).toBe(original);

      const customized = original + '\r\n# user customization\r\n';
      await writeFile(launcher, customized, 'utf8');
      const third = spawnSync(process.execPath, [fixture.script], {
        encoding: 'utf8',
        env: { ...process.env, USERPROFILE: profile, npm_config_global: 'true' }
      });
      expect(third.status).toBe(0);
      expect(await readFile(launcher, 'utf8')).toBe(customized);
      expect(third.stderr).toContain('PRESERVED_USER_MODIFIED');
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  it('removes only the exact generated legacy ZoneMCP launcher after creating the RCommander launcher', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-legacy-launcher-'));
    const fixture = await createPackageFixture(true);
    const legacyDirectory = join(profile, 'ZoneMCP');
    const legacyPath = join(legacyDirectory, 'Start-ZoneMCP.ps1');
    const legacyContent = [
      '# ZoneMCP-Managed-Launcher: v1',
      '[CmdletBinding()]',
      'param(',
      '    [Parameter(ValueFromRemainingArguments = $true)]',
      '    [string[]]$Arguments',
      ')',
      '',
      "$ErrorActionPreference = 'Stop'",
      "$cli = Get-Command -Name 'zone-mcp' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1",
      'if ($null -eq $cli) {',
      "    Write-Error 'Zone MCP CLI was not found on PATH. Open a new PowerShell window or repair the global npm installation.'",
      '    exit 1',
      '}',
      '& $cli.Source start @Arguments',
      'exit $LASTEXITCODE',
      ''
    ].join('\r\n');
    try {
      await mkdir(legacyDirectory);
      await writeFile(legacyPath, legacyContent, 'utf8');
      const result = spawnSync(process.execPath, [fixture.script], {
        encoding: 'utf8',
        env: { ...process.env, USERPROFILE: profile, npm_config_global: 'true' }
      });
      expect(result.status).toBe(0);
      expect(await readFile(join(profile, 'RCommander', 'Start-RCommander.ps1'), 'utf8')).toContain("Get-Command -Name 'rcommander'");
      await expect(readFile(legacyPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  it('does not create user files for a local npm installation', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-launcher-'));
    const fixture = await runInstall(profile, false);
    try {
      expect(fixture.result.status).toBe(0);
      await expect(readFile(join(profile, 'RCommander', 'Start-RCommander.ps1'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  it('preserves an existing unmanaged file at the launcher path', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-launcher-'));
    const fixture = await runInstall(profile, true);
    try {
      const directory = join(profile, 'RCommander');
      const launcher = join(directory, 'Start-RCommander.ps1');
      await writeFile(launcher, '# user-owned file\r\n', 'utf8');

      const result = spawnSync(process.execPath, [fixture.script], {
        encoding: 'utf8',
        env: { ...process.env, USERPROFILE: profile, npm_config_global: 'true' }
      });
      expect(result.status).toBe(0);
      expect(await readFile(launcher, 'utf8')).toBe('# user-owned file\r\n');
      expect(result.stderr).toContain('PRESERVED_UNMANAGED_FILE');
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  it('defers launcher creation until the production start command exists', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-launcher-'));
    const fixture = await runInstall(profile, true, false);
    try {
      expect(fixture.result.status).toBe(0);
      expect(fixture.result.stderr).toContain('deferred until the production rcommander start command is available');
      await expect(readFile(join(profile, 'RCommander', 'Start-RCommander.ps1'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform !== 'linux')('native Linux CLI launcher behavior', () => {
  it('does not create a Windows launcher on Linux', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'rcommander-linux-profile-'));
    const fixture = await createPackageFixture(true);
    try {
      const result = spawnSync(process.execPath, [fixture.script], {
        encoding: 'utf8',
        env: { ...process.env, HOME: profile, USERPROFILE: profile, npm_config_global: 'true' }
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Linux uses the native rcommander CLI');
      await expect(readFile(join(profile, 'RCommander', 'Start-RCommander.ps1'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(profile, { recursive: true, force: true });
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});
