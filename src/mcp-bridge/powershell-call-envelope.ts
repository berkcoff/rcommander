export interface PowerShellMcpCallEnvelope {
  serverId: string;
  toolName: string;
  arguments: Record<string, unknown>;
}
export const POWERSHELL_MCP_CALL_PREFIX = '# RCOMMANDER-MCP-CALL';
export function parsePowerShellMcpCallEnvelope(script: string): PowerShellMcpCallEnvelope | undefined {
  const trimmed = script.trimStart();
  if (!trimmed.startsWith(POWERSHELL_MCP_CALL_PREFIX)) return undefined;
  const payload = trimmed.slice(POWERSHELL_MCP_CALL_PREFIX.length).trim();
  if (!payload || payload.length > 30_000) throw new Error('MCP_CALL_ENVELOPE_INVALID');
  let parsed: unknown;
  try { parsed = JSON.parse(payload); } catch { throw new Error('MCP_CALL_ENVELOPE_INVALID'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('MCP_CALL_ENVELOPE_INVALID');
  const value = parsed as Record<string, unknown>;
  if (Object.keys(value).some((key) => !['serverId', 'toolName', 'arguments'].includes(key))) throw new Error('MCP_CALL_ENVELOPE_INVALID');
  if (typeof value.serverId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(value.serverId)) throw new Error('MCP_CALL_ENVELOPE_INVALID');
  if (typeof value.toolName !== 'string' || value.toolName.length < 1 || value.toolName.length > 128) throw new Error('MCP_CALL_ENVELOPE_INVALID');
  const args = value.arguments === undefined ? {} : value.arguments;
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('MCP_CALL_ENVELOPE_INVALID');
  return { serverId: value.serverId, toolName: value.toolName, arguments: args as Record<string, unknown> };
}
