import { Client, type Tool, type Transport } from '@modelcontextprotocol/client';
import type { BridgeCapability, ServerId } from './contracts.js';
import { RCOMMANDER_VERSION } from '../version.js';
export interface BridgeClient {
  connect(transport: Transport, options?: { timeout?: number; signal?: AbortSignal }): Promise<void>;
  listTools(params?: unknown, options?: { timeout?: number; signal?: AbortSignal }): Promise<{ tools: Tool[] }>;
  callTool(params: { name: string; arguments?: Record<string, unknown> }, options?: Record<string, unknown>): Promise<unknown>;
  ping(options?: { timeout?: number; signal?: AbortSignal }): Promise<void>;
  close(): Promise<void>;
  readonly autoOpenedSubscription: { honoredFilter?: { toolsListChanged?: boolean | undefined }; closed?: Promise<'local' | 'graceful' | 'remote'> } | undefined;
  getServerCapabilities(): { tools?: { listChanged?: boolean } } | undefined;
}
export type BridgeClientFactory = (options: { onChanged: (error: Error | null, items: Tool[] | null) => void }) => BridgeClient;
export function createSdkBridgeClient(options: { onChanged: (error: Error | null, items: Tool[] | null) => void }): BridgeClient {
  return new Client({ name: 'rcommander-bridge', version: RCOMMANDER_VERSION }, {
    versionNegotiation: { mode: 'auto' }, listMaxPages: 64,
    listChanged: { tools: { autoRefresh: false, debounceMs: 0, onChanged: options.onChanged } }
  }) as unknown as BridgeClient;
}
export class UpstreamSession {
  readonly client: BridgeClient;
  private connected = false; private closed = false;
  private capabilityValue: BridgeCapability = 'unavailable';
  constructor(readonly serverId: ServerId, readonly generation: number, readonly transport: Transport,
    private readonly onNotification: (error: Error | null) => void, clientFactory: BridgeClientFactory = createSdkBridgeClient) {
    this.client = clientFactory({ onChanged: onNotification });
  }
  async connect(signal?: AbortSignal): Promise<void> {
    if (this.connected || this.closed) throw new Error('BRIDGE_SESSION_INVALID_STATE');
    await this.client.connect(this.transport, { timeout: 15000, ...(signal ? { signal } : {}) });
    this.connected = true;
    const subscription = this.client.autoOpenedSubscription;
    if (subscription?.honoredFilter?.toolsListChanged === true) {
      this.capabilityValue = 'modern-subscription';
      if (subscription.closed) {
        void subscription.closed.then((reason) => {
          if (this.closed || reason === 'local') return;
          this.capabilityValue = 'polling-fallback';
          this.onNotification(new Error('BRIDGE_SUBSCRIPTION_LOST'));
        });
      }
    } else {
      this.capabilityValue = this.client.getServerCapabilities()?.tools?.listChanged === true ? 'legacy-unverified' : 'polling-fallback';
    }
  }
  observeNotification(): void {
    if (this.capabilityValue === 'legacy-unverified' || this.capabilityValue === 'polling-fallback') {
      this.capabilityValue = 'legacy-notification';
    }
  }
  get capability(): BridgeCapability { return this.capabilityValue; }
  async listTools(signal?: AbortSignal): Promise<readonly Tool[]> {
    if (!this.connected || this.closed) throw new Error('BRIDGE_SESSION_NOT_CONNECTED');
    return (await this.client.listTools(undefined, { timeout: 15000, ...(signal ? { signal } : {}) })).tools;
  }
  async ping(signal?: AbortSignal): Promise<void> {
    if (!this.connected || this.closed) throw new Error('BRIDGE_SESSION_NOT_CONNECTED');
    await this.client.ping({ timeout: 5000, ...(signal ? { signal } : {}) });
  }
  async callTool(name: string, args: Record<string, unknown>, definition: Tool, signal?: AbortSignal): Promise<unknown> {
    if (!this.connected || this.closed) throw new Error('BRIDGE_SESSION_NOT_CONNECTED');
    return this.client.callTool({ name, arguments: args }, { timeout: 30000, ...(signal ? { signal } : {}), toolDefinition: definition });
  }
  async close(timeoutMs = 8000): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    const cleanup = (async () => {
      await this.client.close().catch(() => undefined);
      const disposable = this.transport as Transport & { dispose?: () => Promise<void> };
      await disposable.dispose?.().catch(() => undefined);
    })();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('BRIDGE_SESSION_CLOSE_TIMEOUT')), timeoutMs);
    });
    try { await Promise.race([cleanup, timeout]); }
    finally { if (timer) clearTimeout(timer); }
  }
}
