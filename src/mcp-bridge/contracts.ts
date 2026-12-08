import type { Tool } from '@modelcontextprotocol/client';
export type ServerId = string & { readonly __brand: 'ServerId' };
export type UpstreamGeneration = number;
export type BridgeGeneration = number;
export type CatalogRevision = number;
export type BridgeCapability = 'modern-subscription' | 'legacy-notification' | 'legacy-unverified' | 'polling-fallback' | 'unavailable';
export type UpstreamState = 'connecting' | 'synchronizing' | 'running' | 'degraded' | 'disconnected' | 'stopping';
export type CatalogChangeReason = 'initial' | 'upstream-notification' | 'reconnect' | 'configuration-change' | 'recovery';
export interface BridgeToolDescriptor {
  readonly serverId: ServerId; readonly upstreamGeneration: UpstreamGeneration;
  readonly serverCatalogRevision: CatalogRevision; readonly originalName: string;
  readonly proxyName: string; readonly definition: Readonly<Tool>;
}
export interface ServerCatalogSnapshot {
  readonly serverId: ServerId; readonly upstreamGeneration: UpstreamGeneration;
  readonly revision: CatalogRevision; readonly state: UpstreamState;
  readonly capability: BridgeCapability; readonly observedAt: string;
  readonly tools: readonly BridgeToolDescriptor[];
}
export interface ToolCatalogSnapshot {
  readonly bridgeGeneration: BridgeGeneration; readonly revision: CatalogRevision;
  readonly observedAt: string; readonly servers: readonly ServerCatalogSnapshot[];
  readonly tools: readonly BridgeToolDescriptor[];
}
export interface CatalogChangedEvent {
  readonly bridgeGeneration: BridgeGeneration; readonly previousRevision: CatalogRevision;
  readonly revision: CatalogRevision; readonly changedServerIds: readonly ServerId[];
  readonly added: readonly string[]; readonly removed: readonly string[];
  readonly changed: readonly string[]; readonly reason: CatalogChangeReason;
}
export interface UpstreamStatus {
  readonly serverId: ServerId; readonly state: UpstreamState;
  readonly generation: UpstreamGeneration; readonly capability: BridgeCapability;
  readonly catalogRevision: CatalogRevision; readonly lastSuccessfulRefreshAt?: string;
  readonly synchronizationMode: 'notifications' | 'polling'; readonly refreshIntervalMs?: number;
  readonly lastErrorCode?: string;
}
export const asServerId = (value: string): ServerId => value as ServerId;
