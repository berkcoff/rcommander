import { describe, expect, it } from 'vitest';
import { parsePowerShellMcpCallEnvelope, POWERSHELL_MCP_CALL_PREFIX } from '../src/mcp-bridge/powershell-call-envelope.js';

describe('PowerShell MCP call envelope', () => {
  it('parses a valid static gateway request', () => {
    const script = `${POWERSHELL_MCP_CALL_PREFIX}
${JSON.stringify({ serverId: 'playwright', toolName: 'browser_tabs', arguments: { action: 'list' } })}`;
    expect(parsePowerShellMcpCallEnvelope(script)).toEqual({
      serverId: 'playwright', toolName: 'browser_tabs', arguments: { action: 'list' }
    });
  });
  it('leaves ordinary PowerShell scripts untouched', () => {
    expect(parsePowerShellMcpCallEnvelope('Get-Process | Select-Object -First 1')).toBeUndefined();
  });
  it('rejects malformed, invalid and extra-field envelopes', () => {
    expect(() => parsePowerShellMcpCallEnvelope(`${POWERSHELL_MCP_CALL_PREFIX}
{`)).toThrow('MCP_CALL_ENVELOPE_INVALID');
    expect(() => parsePowerShellMcpCallEnvelope(`${POWERSHELL_MCP_CALL_PREFIX}
${JSON.stringify({ serverId: 'Bad ID', toolName: 'echo' })}`)).toThrow('MCP_CALL_ENVELOPE_INVALID');
    expect(() => parsePowerShellMcpCallEnvelope(`${POWERSHELL_MCP_CALL_PREFIX}
${JSON.stringify({ serverId: 'playwright', toolName: 'echo', extra: true })}`)).toThrow('MCP_CALL_ENVELOPE_INVALID');
  });
});
