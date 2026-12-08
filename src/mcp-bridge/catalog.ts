import type { Tool } from '@modelcontextprotocol/client';
import { asServerId, type BridgeCapability, type BridgeToolDescriptor, type CatalogChangeReason, type CatalogChangedEvent, type ServerCatalogSnapshot, type ServerId, type ToolCatalogSnapshot, type UpstreamGeneration, type UpstreamState } from './contracts.js';
export const MAX_TOOLS_PER_SERVER = 64;
const TOOL_NAME = /^[A-Za-z0-9_-]{1,128}$/;
export class BridgeCatalogError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'BridgeCatalogError'; }
}
function validateJson(value: unknown, depth = 0): void {
  if (depth > 32) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_TOO_DEEP');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_INVALID'); return; }
  if (Array.isArray(value)) { if (value.length > 4096) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_TOO_LARGE'); for (const item of value) validateJson(item, depth + 1); return; }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 4096) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_TOO_LARGE');
    for (const [key, item] of entries) { if (key.length > 1024) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_INVALID'); validateJson(item, depth + 1); }
    return;
  }
  throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_INVALID');
}
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
export function proxyToolName(serverId: string, toolName: string): string {
  const safe = toolName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(serverId) || !safe || !/^[A-Za-z0-9]/.test(safe)) throw new BridgeCatalogError('BRIDGE_TOOL_NAME_INVALID');
  return `mcp_${serverId}__${safe}`;
}
export function cloneAndValidateTools(input: readonly Tool[], serverId: string): readonly Readonly<Tool>[] {
  if (!Array.isArray(input) || input.length > MAX_TOOLS_PER_SERVER) throw new BridgeCatalogError('BRIDGE_TOOL_LIMIT_EXCEEDED');
  const names = new Set<string>(); const result: Readonly<Tool>[] = [];
  for (const raw of input) {
    if (!raw || typeof raw.name !== 'string' || !TOOL_NAME.test(raw.name) || !raw.inputSchema || typeof raw.inputSchema !== 'object' || Array.isArray(raw.inputSchema)) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_INVALID');
    if (names.has(raw.name)) throw new BridgeCatalogError('BRIDGE_TOOL_NAME_COLLISION');
    names.add(raw.name);
    if (raw.description !== undefined && (typeof raw.description !== 'string' || Buffer.byteLength(raw.description, 'utf8') > 8192)) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_INVALID');
    let serialized: string;
    try { serialized = JSON.stringify(raw); }
    catch { throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_INVALID'); }
    if (Buffer.byteLength(serialized, 'utf8') > 32768) throw new BridgeCatalogError('BRIDGE_TOOL_DEFINITION_TOO_LARGE');
    const copy = JSON.parse(serialized) as Tool;
    validateJson(copy);
    proxyToolName(serverId, copy.name);
    result.push(deepFreeze(copy));
  }
  return Object.freeze(result);
}
export function createServerSnapshot(input: { serverId: ServerId; generation: UpstreamGeneration; revision: number; state: UpstreamState; capability: BridgeCapability; tools: readonly Tool[] }): ServerCatalogSnapshot {
  const definitions = cloneAndValidateTools(input.tools, input.serverId);
  const descriptors = definitions.map((definition) => Object.freeze({
    serverId: input.serverId, upstreamGeneration: input.generation, serverCatalogRevision: input.revision,
    originalName: definition.name, proxyName: proxyToolName(input.serverId, definition.name), definition
  })) satisfies BridgeToolDescriptor[];
  return Object.freeze({ serverId: input.serverId, upstreamGeneration: input.generation, revision: input.revision,
    state: input.state, capability: input.capability, observedAt: new Date().toISOString(), tools: Object.freeze(descriptors) });
}
export function buildAggregateSnapshot(bridgeGeneration: number, revision: number, servers: readonly ServerCatalogSnapshot[]): ToolCatalogSnapshot {
  const ordered = [...servers].sort((a,b) => a.serverId.localeCompare(b.serverId));
  return Object.freeze({ bridgeGeneration, revision, observedAt: new Date().toISOString(), servers: Object.freeze(ordered), tools: Object.freeze(ordered.flatMap((s) => s.tools)) });
}
export function diffCatalogs(previous: ToolCatalogSnapshot, next: ToolCatalogSnapshot, changedServerIds: readonly ServerId[], reason: CatalogChangeReason): CatalogChangedEvent {
  const before = new Map(previous.tools.map((t) => [t.proxyName, JSON.stringify(t.definition)]));
  const after = new Map(next.tools.map((t) => [t.proxyName, JSON.stringify(t.definition)]));
  const added = [...after.keys()].filter((n) => !before.has(n)).sort();
  const removed = [...before.keys()].filter((n) => !after.has(n)).sort();
  const changed = [...after.keys()].filter((n) => before.has(n) && before.get(n) !== after.get(n)).sort();
  return Object.freeze({ bridgeGeneration: next.bridgeGeneration, previousRevision: previous.revision, revision: next.revision,
    changedServerIds: Object.freeze([...changedServerIds]), added: Object.freeze(added), removed: Object.freeze(removed), changed: Object.freeze(changed), reason });
}
export function emptyCatalog(generation = 1): ToolCatalogSnapshot { return buildAggregateSnapshot(generation, 0, []); }
export function serverId(value: string): ServerId { return asServerId(value); }
