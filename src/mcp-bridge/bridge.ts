import type { Tool, Transport } from '@modelcontextprotocol/client';
import type { ServerConfig } from '../mcp-manager.js';
import { buildAggregateSnapshot, createServerSnapshot, diffCatalogs, emptyCatalog, proxyToolName } from './catalog.js';
import type { BridgeToolDescriptor, CatalogChangeReason, CatalogChangedEvent, ServerCatalogSnapshot, ServerId, ToolCatalogSnapshot, UpstreamStatus } from './contracts.js';
import { asServerId } from './contracts.js';
import { RefreshCoordinator } from './refresh-coordinator.js';
import { ToolRouter } from './router.js';
import { UpstreamSession, type BridgeClientFactory } from './upstream-session.js';

export interface BridgeDependencies {
  createTransport: (serverId: string, config: ServerConfig, signal?: AbortSignal) => Promise<Transport>;
  clientFactory?: BridgeClientFactory;
  closeTimeoutMs?: number;
  fallbackPollIntervalMs?: number;
}
interface RuntimeEntry {
  session: UpstreamSession; coordinator: RefreshCoordinator; state: UpstreamStatus['state'];
  revision: number; lastSuccessfulRefreshAt?: string; lastErrorCode?: string;
  fallbackPollTimer?: NodeJS.Timeout;
}
export const DEFAULT_FALLBACK_POLL_INTERVAL_MS = 30_000;

export class BridgeError extends Error {
  constructor(readonly code: string, options?: { cause?: unknown }) { super(code, options); this.name = 'BridgeError'; }
}
export type BridgeConnectedHook = (serverId: string, generation: number, transport: Transport) => Promise<void> | void;
export class McpBridge {
  private readonly sessions = new Map<ServerId, RuntimeEntry>();
  private readonly generations = new Map<ServerId, number>();
  private readonly listeners = new Set<(event: CatalogChangedEvent) => void>();
  private readonly serverSnapshots = new Map<ServerId, ServerCatalogSnapshot>();
  private bridgeGeneration = 1;
  private snapshot = emptyCatalog(this.bridgeGeneration);
  private closed = false;
  private readonly router = new ToolRouter((id, generation) => {
    const entry = this.sessions.get(id);
    return entry?.session.generation === generation && (entry.state === 'running' || entry.state === 'degraded') ? entry.session : undefined;
  });
  constructor(private readonly dependencies: BridgeDependencies) {}
  getSnapshot(): ToolCatalogSnapshot { return this.snapshot; }
  onCatalogChanged(listener: (event: CatalogChangedEvent) => void): () => void {
    this.listeners.add(listener); return () => this.listeners.delete(listener);
  }
  async start(serverIdValue: string, config: ServerConfig, signal?: AbortSignal, onConnected?: BridgeConnectedHook): Promise<UpstreamStatus> {
    if (this.closed) throw new BridgeError('BRIDGE_CLOSED');
    const serverId = asServerId(serverIdValue);
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(serverId)) throw new BridgeError('BRIDGE_SERVER_ID_INVALID');
    if (this.sessions.has(serverId)) return this.status(serverId);
    if (signal?.aborted) throw signal.reason ?? new BridgeError('BRIDGE_UPSTREAM_START_CANCELLED');
    const generation = (this.generations.get(serverId) ?? 0) + 1;
    this.generations.set(serverId, generation);
    const transport = await this.dependencies.createTransport(serverId, config, signal);
    if (signal?.aborted) {
      const cleanup = transport as Transport & { dispose?: () => Promise<void>; close?: () => Promise<void> };
      const close = cleanup.dispose ?? cleanup.close;
      await close?.call(cleanup).catch(() => undefined);
      throw signal.reason ?? new BridgeError('BRIDGE_UPSTREAM_START_CANCELLED');
    }
    let entry!: RuntimeEntry;
    let session!: UpstreamSession;
    session = new UpstreamSession(serverId, generation, transport, (error) => {
      if (this.sessions.get(serverId) !== entry) return;
      if (error?.message === 'BRIDGE_SUBSCRIPTION_LOST') {
        entry.state = 'running';
        delete entry.lastErrorCode;
        const current = this.serverSnapshots.get(serverId);
        if (current) this.serverSnapshots.set(serverId, { ...current, state: 'running', capability: 'polling-fallback' });
        this.publish(serverId, 'recovery');
        this.scheduleFallbackPoll(serverId, entry);
      } else if (error) {
        entry.lastErrorCode = 'BRIDGE_NOTIFICATION_REFRESH_FAILED';
      } else {
        session.observeNotification();
        if (session.capability === 'legacy-notification' || session.capability === 'modern-subscription') {
          this.clearFallbackPoll(entry);
        }
      }
      entry.coordinator.requestRefresh(generation);
    }, this.dependencies.clientFactory);
    entry = {
      session,
      coordinator: new RefreshCoordinator(generation, (refreshSignal) => this.refreshEntry(serverId, entry, refreshSignal), (error) => {
        if (this.sessions.get(serverId) === entry) {
          entry.state = 'degraded';
          entry.lastErrorCode = error instanceof Error && 'code' in error
            ? String((error as { code: unknown }).code) : 'BRIDGE_CATALOG_REFRESH_FAILED';
          const current = this.serverSnapshots.get(serverId);
          if (current && current.state !== 'degraded') {
            this.serverSnapshots.set(serverId, { ...current, state: 'degraded' });
            this.publish(serverId, 'recovery');
          }
          if (this.usesFallbackPolling(entry.session.capability)) this.scheduleFallbackPoll(serverId, entry);
        }
      }),
      state: 'connecting',
      revision: this.serverSnapshots.get(serverId)?.revision ?? 0
    };
    this.sessions.set(serverId, entry);
    let connectedHookFailed = false;
    try {
      await session.connect(signal);
      if (signal?.aborted) throw signal.reason ?? new BridgeError('BRIDGE_UPSTREAM_START_CANCELLED');
      try { await onConnected?.(serverId, generation, transport); }
      catch (error) { connectedHookFailed = true; throw error; }
      if (signal?.aborted) throw signal.reason ?? new BridgeError('BRIDGE_UPSTREAM_START_CANCELLED');
      entry.state = 'synchronizing';
      await entry.coordinator.refreshNow(generation, signal);
      return this.status(serverId);
    } catch (error) {
      entry.coordinator.close();
      this.sessions.delete(serverId);
      if (this.serverSnapshots.delete(serverId)) this.publish(serverId, 'configuration-change');
      await session.close(this.dependencies.closeTimeoutMs).catch(() => undefined);
      if (connectedHookFailed) throw error;
      if (error instanceof BridgeError) throw error;
      throw new BridgeError('BRIDGE_UPSTREAM_START_FAILED', { cause: error });
    }
  }
  async refresh(serverIdValue: string, signal?: AbortSignal): Promise<UpstreamStatus> {
    const serverId = asServerId(serverIdValue);
    const entry = this.sessions.get(serverId);
    if (!entry) throw new BridgeError('BRIDGE_SERVER_NOT_RUNNING');
    await entry.coordinator.refreshNow(entry.session.generation, signal);
    return this.status(serverId);
  }
  async stop(serverIdValue: string): Promise<void> {
    const serverId = asServerId(serverIdValue);
    const entry = this.sessions.get(serverId);
    if (!entry) return;
    entry.state = 'stopping';
    entry.coordinator.close();
    this.clearFallbackPoll(entry);
    this.sessions.delete(serverId);
    this.serverSnapshots.delete(serverId);
    this.publish(serverId, 'configuration-change');
    let closeFailed = false;
    try { await entry.session.close(this.dependencies.closeTimeoutMs); } catch { closeFailed = true; }
    if (closeFailed) throw new BridgeError('BRIDGE_SESSION_CLOSE_FAILED');
  }
  status(serverIdValue: string): UpstreamStatus {
    const serverId = asServerId(serverIdValue);
    const entry = this.sessions.get(serverId);
    const snapshot = this.serverSnapshots.get(serverId);
    if (!entry) return {
      serverId, state: 'disconnected', generation: this.generations.get(serverId) ?? 0,
      capability: snapshot?.capability ?? 'unavailable', catalogRevision: snapshot?.revision ?? 0,
      synchronizationMode: 'notifications', lastErrorCode: 'BRIDGE_SERVER_NOT_RUNNING'
    };
    return {
      serverId, state: entry.state, generation: entry.session.generation,
      capability: entry.session.capability, catalogRevision: entry.revision,
      synchronizationMode: this.usesFallbackPolling(entry.session.capability) ? 'polling' : 'notifications',
      ...(this.usesFallbackPolling(entry.session.capability)
        ? { refreshIntervalMs: this.dependencies.fallbackPollIntervalMs ?? DEFAULT_FALLBACK_POLL_INTERVAL_MS } : {}),
      ...(entry.lastSuccessfulRefreshAt ? { lastSuccessfulRefreshAt: entry.lastSuccessfulRefreshAt } : {}),
      ...(entry.lastErrorCode ? { lastErrorCode: entry.lastErrorCode } : {})
    };
  }
  async ping(serverIdValue: string, signal?: AbortSignal): Promise<void> {
    const entry = this.sessions.get(asServerId(serverIdValue));
    if (!entry) throw new BridgeError('BRIDGE_SERVER_NOT_RUNNING');
    await entry.session.ping(signal);
  }
  async callTool(proxyNameValue: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const descriptor = this.snapshot.tools.find((tool) => tool.proxyName === proxyNameValue);
    return this.router.call(descriptor, args, signal);
  }
  async callDescriptor(descriptor: BridgeToolDescriptor, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.router.call(descriptor, args, signal);
  }
  async shutdown(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const entries = [...this.sessions.entries()];
    for (const [, entry] of entries) { entry.state = 'stopping'; entry.coordinator.close(); this.clearFallbackPoll(entry); }
    this.sessions.clear();
    this.serverSnapshots.clear();
    this.publish(asServerId('bridge'), 'configuration-change');
    const outcomes = await Promise.allSettled(entries.map(([, entry]) => entry.session.close(this.dependencies.closeTimeoutMs)));
    this.listeners.clear();
    if (outcomes.some((outcome) => outcome.status === 'rejected')) throw new BridgeError('BRIDGE_SHUTDOWN_FAILED');
  }
  private async refreshEntry(serverId: ServerId, entry: RuntimeEntry, signal?: AbortSignal): Promise<void> {
    if (this.sessions.get(serverId) !== entry) return;
    const tools: readonly Tool[] = await entry.session.listTools(signal);
    if (this.sessions.get(serverId) !== entry) return;
    const previous = this.serverSnapshots.get(serverId);
    const sameDefinitions = previous && JSON.stringify(previous.tools.map((t) => t.definition)) === JSON.stringify(tools);
    const nextRevision = previous ? previous.revision + (sameDefinitions ? 0 : 1) : 1;
    const nextState = 'running';
    const next = createServerSnapshot({
      serverId, generation: entry.session.generation, revision: nextRevision,
      state: nextState, capability: entry.session.capability, tools
    });
    entry.revision = nextRevision;
    entry.lastSuccessfulRefreshAt = next.observedAt;
    delete entry.lastErrorCode;
    entry.state = nextState;
    this.serverSnapshots.set(serverId, next);
    this.publish(serverId, previous ? 'upstream-notification' : 'initial');
    if (this.usesFallbackPolling(entry.session.capability)) this.scheduleFallbackPoll(serverId, entry);
    else this.clearFallbackPoll(entry);
  }
  private usesFallbackPolling(capability: UpstreamStatus['capability']): boolean {
    return capability === 'polling-fallback' || capability === 'legacy-unverified';
  }
  private scheduleFallbackPoll(serverId: ServerId, entry: RuntimeEntry): void {
    if (this.closed || this.sessions.get(serverId) !== entry || !this.usesFallbackPolling(entry.session.capability) || entry.fallbackPollTimer) return;
    const interval = this.dependencies.fallbackPollIntervalMs ?? DEFAULT_FALLBACK_POLL_INTERVAL_MS;
    entry.fallbackPollTimer = setTimeout(() => {
      delete entry.fallbackPollTimer;
      if (this.closed || this.sessions.get(serverId) !== entry || !this.usesFallbackPolling(entry.session.capability)) return;
      void entry.coordinator.refreshNow(entry.session.generation).then(
        () => this.scheduleFallbackPoll(serverId, entry),
        () => this.scheduleFallbackPoll(serverId, entry)
      );
    }, interval);
    entry.fallbackPollTimer.unref?.();
  }
  private clearFallbackPoll(entry: RuntimeEntry): void {
    if (entry.fallbackPollTimer) clearTimeout(entry.fallbackPollTimer);
    delete entry.fallbackPollTimer;
  }
  private publish(changedServerId: ServerId, reason: CatalogChangeReason): void {
    const previous = this.snapshot;
    const next = buildAggregateSnapshot(this.bridgeGeneration, previous.revision + 1, [...this.serverSnapshots.values()]);
    const event = diffCatalogs(previous, next, [changedServerId], reason);
    const membershipChanged = previous.servers.length !== next.servers.length ||
      previous.servers.some((old) => !next.servers.some((item) => item.serverId === old.serverId));
    const stateChanged = previous.servers.some((old) => {
      const current = next.servers.find((item) => item.serverId === old.serverId);
      return current && (current.state !== old.state || current.capability !== old.capability);
    });
    if (event.added.length || event.removed.length || event.changed.length || membershipChanged || stateChanged) {
      this.snapshot = next;
      for (const listener of this.listeners) { try { listener(event); } catch { /* isolated observer */ } }
    }
  }
}
export function bridgeProxyName(serverId: string, originalName: string): string { return proxyToolName(serverId, originalName); }
