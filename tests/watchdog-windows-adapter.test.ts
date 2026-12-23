import { describe, expect, it } from 'vitest';
import { parseTunnelProcessStatus } from '../src/watchdog/windows-adapter.js';

describe('Windows Watchdog PowerShell status parser', () => {
  it('parses RUNNING and extracts the managed PID from CRLF output', () => {
    expect(parseTunnelProcessStatus('Tunnel Client: RUNNING.\r\nVersion: 0.0.23.\r\nPID: 13628.\r\n'))
      .toEqual({ state: 'RUNNING', pid: 13628 });
  });

  it('parses STOPPED output', () => {
    expect(parseTunnelProcessStatus('Tunnel Client: STOPPED.\r\n'))
      .toEqual({ state: 'STOPPED' });
  });

  it('parses UNMANAGED output', () => {
    expect(parseTunnelProcessStatus('Tunnel Client: UNMANAGED.\r\n'))
      .toEqual({ state: 'UNMANAGED' });
  });

  it('returns UNKNOWN for missing, malformed or invalid PID output', () => {
    expect(parseTunnelProcessStatus('')).toEqual({ state: 'UNKNOWN' });
    expect(parseTunnelProcessStatus('Tunnel Client: RUNNING.\r\n')).toEqual({ state: 'UNKNOWN' });
    expect(parseTunnelProcessStatus('Tunnel Client: RUNNING.\r\nPID: 0.\r\n')).toEqual({ state: 'UNKNOWN' });
    expect(parseTunnelProcessStatus('Tunnel Client: RUNNING.\r\nPID: 12x.\r\n')).toEqual({ state: 'UNKNOWN' });
  });

  it('does not trust a successful-looking status when PowerShell exits non-zero', () => {
    expect(parseTunnelProcessStatus('Tunnel Client: RUNNING.\r\nPID: 13628.\r\n', 1))
      .toEqual({ state: 'UNKNOWN' });
  });
});
