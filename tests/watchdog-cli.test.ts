import { describe, expect, it } from 'vitest';
import { parseCliArguments } from '../src/cli-parser.js';
import { CLI_HELP } from '../src/cli-render.js';
import { collectDiagnostics } from '../src/diagnostics.js';

describe('Tunnel Watchdog CLI contract', () => {
  it('accepts status, enable, disable and logs commands', () => {
    expect(parseCliArguments(['watchdog', 'status'])).toEqual({ command: 'watchdog-status', json: false });
    expect(parseCliArguments(['watchdog', 'enable'])).toEqual({ command: 'watchdog-enable', json: false });
    expect(parseCliArguments(['watchdog', 'disable'])).toEqual({ command: 'watchdog-disable', json: false });
    expect(parseCliArguments(['watchdog', 'logs'])).toEqual({ command: 'watchdog-logs', json: false });
  });
  it('rejects unknown watchdog actions and unsupported options', () => {
    expect(() => parseCliArguments(['watchdog'])).toThrow();
    expect(() => parseCliArguments(['watchdog', 'restart'])).toThrow();
    expect(() => parseCliArguments(['watchdog', 'enable', '--json'])).toThrow();
  });
  it('documents the disabled-by-default safety policy and lifecycle commands', () => {
    expect(CLI_HELP).toContain('watchdog enable');
    expect(CLI_HELP).toContain('disabled by default');
    expect(CLI_HELP).toContain('network connectivity is unavailable');
  });
  it('includes a read-only Watchdog state check in doctor', async () => {
    const report = await collectDiagnostics({ npm_config_user_agent: 'npm/12.2.3 node/v26.13.1 win32 x64' });
    const check = report.checks.find((item) => item.id === 'watchdog.state');
    expect(check).toBeDefined();
    expect(check?.state).toBe('READY');
    expect(check?.summary).toContain('disabled');
  });
});
