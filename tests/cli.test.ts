import { describe, expect, it, vi } from 'vitest';
import { parseCliArguments } from '../src/cli-parser.js';
import { collectDiagnostics } from '../src/diagnostics.js';
import { CLI_HELP } from '../src/cli-render.js';
import { isCliEntrypoint, runCli } from '../src/cli.js';
import { CLI_EXIT_CODES, CliError } from '../src/cli-contracts.js';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { initializeUserStorageAt } from '../src/storage/journal.js';
import { resolveUserDataLocation } from '../src/storage/platform.js';
import { CONFIG_FILE_NAME, createProtectedJsonAt } from '../src/storage/secure-json.js';
import { createDefaultRCommanderConfig } from '../src/setup/defaults.js';
import type { UserDataLocation } from '../src/storage/contracts.js';
import type { HostSupervisorPort } from '../src/host/supervisor.js';
import { RCOMMANDER_VERSION } from '../src/version.js';

describe('CLI entrypoint resolution', () => {
  it('recognizes invocation through an npm junction or directory symlink', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'rcommander-cli-link-'));
    const linkedDirectory = path.join(base, 'linked-src');
    const modulePath = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
    try {
      await symlink(path.dirname(modulePath), linkedDirectory, process.platform === 'win32' ? 'junction' : 'dir');
      const linkedEntry = path.join(linkedDirectory, path.basename(modulePath));
      expect(isCliEntrypoint(linkedEntry, modulePath)).toBe(true);
      expect(isCliEntrypoint(undefined, modulePath)).toBe(false);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('CLI argument contract', () => {
  it('defaults to help without initializing diagnostics', () => {
    expect(parseCliArguments([])).toEqual({ command: 'help', json: false });
    expect(parseCliArguments(['--help'])).toEqual({ command: 'help', json: false });
  });
  it('accepts version and read-only diagnostic commands', () => {
    expect(parseCliArguments(['--version'])).toEqual({ command: 'version', json: false });
    expect(parseCliArguments(['doctor', '--json'])).toEqual({ command: 'doctor', json: true });
    expect(parseCliArguments(['status'])).toEqual({ command: 'status', json: false });
    expect(parseCliArguments(['storage', 'init'])).toEqual({ command: 'storage-init', json: false });
    expect(parseCliArguments(['storage', 'status'])).toEqual({ command: 'storage-status', json: false });
    expect(parseCliArguments(['setup'])).toEqual({ command: 'setup', json: false });
    expect(parseCliArguments(['host', 'start'])).toEqual({ command: 'host-start', json: false });
    expect(parseCliArguments(['host', 'status'])).toEqual({ command: 'host-status', json: false });
    expect(parseCliArguments(['host', 'stop'])).toEqual({ command: 'host-stop', json: false });
    expect(parseCliArguments(['start'])).toEqual({ command: 'start', json: false });
    expect(parseCliArguments(['stop'])).toEqual({ command: 'stop', json: false });
    expect(parseCliArguments(['restart'])).toEqual({ command: 'restart', json: false });
    expect(parseCliArguments(['tunnel', 'doctor'])).toEqual({ command: 'tunnel-doctor', json: false });
    expect(parseCliArguments(['tunnel', 'status'])).toEqual({ command: 'tunnel-status', json: false });
    expect(parseCliArguments(['tunnel', 'install'])).toEqual({ command: 'tunnel-install', json: false });
    expect(parseCliArguments(['tunnel', 'rollback'])).toEqual({ command: 'tunnel-rollback', json: false });
    expect(parseCliArguments(['tunnel', 'credential', 'set'])).toEqual({ command: 'tunnel-credential-set', json: false });
  });
  it('supports guarded uninstall/reset dry-run and explicit destructive options', () => {
    expect(parseCliArguments(['uninstall'])).toEqual({ command: 'uninstall', json: false, confirm: false, deleteRuntimeCredential: false });
    expect(parseCliArguments(['reset'])).toEqual({ command: 'reset', json: false, confirm: false, deleteRuntimeCredential: false });
    expect(parseCliArguments(['uninstall', '--confirm'])).toEqual({ command: 'uninstall', json: false, confirm: true, deleteRuntimeCredential: false });
    expect(parseCliArguments(['reset', '--confirm', '--delete-runtime-credential'])).toEqual({ command: 'reset', json: false, confirm: true, deleteRuntimeCredential: true });
    expect(() => parseCliArguments(['uninstall', '--delete-runtime-credential'])).toThrow(CliError);
    expect(() => parseCliArguments(['doctor', '--confirm'])).toThrow(CliError);
  });
  it('rejects unknown commands, unknown options, duplicate flags and extra positionals', () => {
    for (const args of [
      ['not-a-command'], ['doctor', '--unknown'], ['doctor', '--json', '--json'],
      ['doctor', 'status'], ['--version', 'doctor'], ['version', '--json'], ['storage'], ['storage', 'unknown'], ['storage', 'init', 'extra'], ['setup', '--json'], ['host'], ['host', 'restart'], ['host', 'start', 'extra'], ['host', 'status', '--json'], ['tunnel'], ['tunnel', 'doctor', 'extra'], ['tunnel', 'status', '--json'], ['tunnel', 'credential'], ['tunnel', 'credential', 'delete'], ['tunnel', 'credential', 'set', 'extra']
    ]) expect(() => parseCliArguments(args)).toThrow(CliError);
  });
  it('does not accept secret-bearing or arbitrary flags', () => {
    expect(() => parseCliArguments(['doctor', '--token', 'secret-value'])).toThrow(CliError);
    expect(() => parseCliArguments(['doctor', '--api-key=secret-value'])).toThrow(CliError);
    expect(() => parseCliArguments(['storage', 'init', '--json'])).toThrow(CliError);
  });
});

describe('read-only diagnostics', () => {
  it('reports the current owner-approved stdio trust model without stale OAuth or local-activation blockers', async () => {
    const report = await collectDiagnostics({ npm_config_user_agent: 'npm/12.2.3 node/v26.13.1 win32 x64' });
    expect(report.schemaVersion).toBe(1);
    expect(report.service).toBe('rcommander');
    expect(report.summary.overall).toBe('INCOMPLETE');
    expect(report.checks.find((item) => item.id === 'package.cli')?.state).toBe('READY');
    expect(report.checks.find((item) => item.id === 'runtime.npm')?.state).toBe('READY');
    expect(report.checks.find((item) => item.id === 'host.process')?.state).toBe('READY');
    expect(report.checks.find((item) => item.id === 'security.trust_model')?.state).toBe('READY');
    expect(report.checks.find((item) => item.id === 'tunnel.transport')?.state).not.toBe('BLOCKED');
    expect(report.checks.some((item) => ['host.endpoint', 'oauth.resource', 'chatgpt.identity', 'owner.activation'].includes(item.id))).toBe(false);
    expect(report.checks.find((item) => item.id === 'security.capabilities')?.state).toBe('READY');
  });
  it('describes protected storage with platform-correct security evidence', async () => {
    const report = await collectDiagnostics({ npm_config_user_agent: 'npm/12.2.3 node/v22.22.1 linux x64' });
    const storageChecks = report.checks.filter((item) => item.id === 'storage.user_root' || item.id === 'storage.setup_journal');
    expect(storageChecks).toHaveLength(2);
    if (process.platform === 'linux') {
      for (const item of storageChecks) expect(item.summary + ' ' + item.evidence).not.toMatch(/Windows|Known Folder|SYSTEM\/Administrators/);
    } else if (process.platform === 'win32') {
      for (const item of storageChecks) expect(item.summary + ' ' + item.evidence).not.toMatch(/XDG|effective UID|private modes/);
    }
  });
  it('does not infer npm readiness when invocation metadata is absent', async () => {
    const report = await collectDiagnostics({});
    expect(report.checks.find((item) => item.id === 'runtime.npm')?.state).toBe('NOT_VERIFIED');
  });
});

async function withHostStorageFixture(run: (location: UserDataLocation) => Promise<void>): Promise<void> {
  const base = await mkdtemp(path.join(tmpdir(), 'rcommander-cli-host-'));
  try {
    const resolved = await resolveUserDataLocation();
    const root = path.join(base, 'RCommander');
    const location: UserDataLocation = {
      ...resolved,
      root,
      localAppData: base,
      ...(resolved.xdgPaths ? {
        xdgPaths: {
          ...resolved.xdgPaths,
          config: path.join(base, 'config'),
          data: root,
          state: path.join(base, 'state'),
          cache: path.join(base, 'cache')
        }
      } : {})
    };
    await initializeUserStorageAt(location);
    await createProtectedJsonAt(location, CONFIG_FILE_NAME, createDefaultRCommanderConfig());
    await run(location);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

describe('CLI execution', () => {
  it('prints help without invoking diagnostics', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['--help'], { stdout, stderr });
    expect(result).toBe(CLI_EXIT_CODES.success);
    expect(stdout).toHaveBeenCalledWith(CLI_HELP);
    expect(stderr).not.toHaveBeenCalled();
  });
  it('returns the diagnostics-incomplete result when readiness is not yet complete', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['doctor'], { stdout, stderr });
    expect(result).toBe(CLI_EXIT_CODES.diagnosticsIncomplete);
    expect(stdout).toHaveBeenCalledOnce();
    expect(stderr).not.toHaveBeenCalled();
  });
  it('dispatches managed Tunnel Client lifecycle and diagnostic commands through the script adapter', async () => {
    const calls: string[] = [];
    const stdout = vi.fn();
    const stderr = vi.fn();
    const tunnelScript = vi.fn(async (mode: 'start' | 'stop' | 'restart' | 'status' | 'doctor' | 'install' | 'rollback') => {
      calls.push(mode);
      return { stdout: mode + ' completed', stderr: '', exitCode: 0 };
    });
    for (const [args, expected] of [
      [['start'], 'start'], [['stop'], 'stop'], [['restart'], 'restart'],
      [['tunnel', 'status'], 'status'], [['tunnel', 'doctor'], 'doctor'],
      [['tunnel', 'install'], 'install'], [['tunnel', 'rollback'], 'rollback']
    ] as const) {
      expect(await runCli([...args], { stdout, stderr }, { tunnelScript })).toBe(CLI_EXIT_CODES.success);
      expect(stdout).toHaveBeenLastCalledWith(expected + ' completed');
    }
    expect(calls).toEqual(['start', 'stop', 'restart', 'status', 'doctor', 'install', 'rollback']);
    expect(stderr).not.toHaveBeenCalled();
  });
  it('maps a blocked Tunnel Client lifecycle result to the blocked exit code', async () => {
    const stderr = vi.fn();
    const result = await runCli(['start'], { stdout: vi.fn(), stderr }, {
      tunnelScript: async () => ({ stdout: '', stderr: 'identity mismatch', exitCode: 2 })
    });
    expect(result).toBe(CLI_EXIT_CODES.blocked);
    expect(stderr).toHaveBeenCalledWith('identity mismatch');
  });
  it('does not echo an unknown positional value that may contain a secret', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['secret-looking-value'], { stdout, stderr });
    expect(result).toBe(CLI_EXIT_CODES.usageError);
    expect(stderr.mock.calls[0]?.[0]).not.toContain('secret-looking-value');
  });
  it('requires a local TTY for the hidden runtime credential prompt', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['tunnel', 'credential', 'set'], { stdout, stderr });
    if (process.platform === 'linux' && (!process.stdin.isTTY || !process.stdout.isTTY)) {
      expect(result).toBe(CLI_EXIT_CODES.usageError);
      expect(stderr.mock.calls[0]?.[0]).toContain('local Ubuntu terminal');
      expect(stdout).not.toHaveBeenCalled();
    }
  });
  it('prints the version without running diagnostics', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['--version'], { stdout, stderr });
    expect(result).toBe(CLI_EXIT_CODES.success);
    expect(stdout).toHaveBeenCalledWith('rcommander ' + RCOMMANDER_VERSION);
    expect(stderr).not.toHaveBeenCalled();
  });
  it('requires an interactive terminal for setup when no prompt adapter is supplied', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['setup'], { stdout, stderr });
    expect(result).toBe(CLI_EXIT_CODES.usageError);
    expect(stderr.mock.calls[0]?.[0]).toContain('CLI_INTERACTIVE_REQUIRED');
    expect(stderr.mock.calls[0]?.[0]).toContain('local terminal');
    expect(stderr.mock.calls[0]?.[0]).not.toContain('PowerShell');
  });
  it('emits versioned JSON diagnostics', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    const result = await runCli(['doctor', '--json'], { stdout, stderr });
    const report = JSON.parse(stdout.mock.calls[0]?.[0] ?? '{}') as { schemaVersion?: number; checks?: unknown[] };
    expect(result).toBe(CLI_EXIT_CODES.diagnosticsIncomplete);
    expect(report.schemaVersion).toBe(1);
    expect(Array.isArray(report.checks)).toBe(true);
    expect(stderr).not.toHaveBeenCalled();
  });
  it('controls only the diagnostic Host after protected journal and deny-by-default config verification', async () => {
    await withHostStorageFixture(async (location) => {
      const ready = {
        state: 'READY' as const,
        installationId: 'a8d7a70c-36bd-4b89-9d31-85d5d3b88a11',
        supervisorPid: 1001,
        hostPid: 1002,
        hostInstanceId: 'c4b26e90f5ef4c71955bbfd2e17a5b88',
        generation: 'bd1ef4eaf3c247f0a197dff7e9fdb812',
        endpoint: 'http://127.0.0.1:32145/mcp',
        port: 32145
      };
      const supervisor: HostSupervisorPort = {
        status: vi.fn(async () => ready),
        start: vi.fn(async () => ready),
        stop: vi.fn(async () => ({ state: 'STOPPED' as const }))
      };
      const stdout = vi.fn();
      const stderr = vi.fn();
      const startResult = await runCli(['host', 'start'], { stdout, stderr }, { hostLocation: location, hostSupervisor: supervisor });
      expect(startResult).toBe(CLI_EXIT_CODES.success);
      expect(supervisor.start).toHaveBeenCalledWith(expect.objectContaining({ location, port: 32145 }));
      expect(stdout).toHaveBeenCalledWith(expect.stringContaining('Only system_info is exposed'));
      expect(stderr).not.toHaveBeenCalled();

      const statusResult = await runCli(['host', 'status'], { stdout: vi.fn(), stderr }, { hostLocation: location, hostSupervisor: supervisor });
      expect(statusResult).toBe(CLI_EXIT_CODES.success);
      expect(supervisor.status).toHaveBeenCalled();

      const stopResult = await runCli(['host', 'stop'], { stdout: vi.fn(), stderr }, { hostLocation: location, hostSupervisor: supervisor });
      expect(stopResult).toBe(CLI_EXIT_CODES.success);
      expect(supervisor.stop).toHaveBeenCalled();
    });
  }, 20_000);
});