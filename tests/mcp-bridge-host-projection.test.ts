import type { Tool, Transport } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer, Server } from '@modelcontextprotocol/server';
import type { McpServer as HostServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { McpBridge } from '../src/mcp-bridge/bridge.js';
import { ProxySlotRegistry, ToolListNotificationBatch } from '../src/mcp-bridge/host-projection.js';
import type { ServerConfig } from '../src/mcp-manager.js';

const config: ServerConfig = {
  transport: 'streamable-http', enabled: true,
  url: 'https://mcp.example.test/mcp', headers: {}, headerSecretRefs: {}
};
const makeTool = (name: string, output = false): Tool => ({
  name,
  description: 'Fixture tool',
  inputSchema: { type: 'object', properties: { value: { type: 'string' } } },
  ...(output ? { outputSchema: { type: 'object', properties: { result: { type: 'string' } } } } : {})
});
function fakeHost(lowLevel = vi.fn(async () => undefined)): HostServer {
  const host = {
    server: { sendToolListChanged: lowLevel },
    sendToolListChanged() { return this.server.sendToolListChanged(); }
  };
  return host as unknown as HostServer;
}

describe('MCP Bridge B2 Host projection', () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => { await Promise.all(cleanups.splice(0).map((cleanup) => cleanup())); });

  it('batches a multi-slot commit into one notification and preserves stable slot assignments', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const upstream = new Server(
      { name: 'b2-projection-fixture', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    let tools: Tool[] = [makeTool('echo'), makeTool('with_output', true)];
    upstream.setRequestHandler('tools/list', async () => ({ tools }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    const state = new Map<string, any>();
    const registry = new ProxySlotRegistry(host, bridge, (pool, index, initial) => {
      const key = pool + ':' + index;
      state.set(key, initial);
      return {
        update(updates) { state.set(key, updates); host.sendToolListChanged(); },
        disable() { state.set(key, { ...state.get(key), enabled: false }); host.sendToolListChanged(); }
      };
    });
    cleanups.push(async () => { registry.dispose(); await bridge.shutdown(); await upstream.close().catch(() => undefined); });
    await bridge.start('alpha', config);
    expect(registry.activeToolCount).toBe(2);
    expect(lowLevel).toHaveBeenCalledTimes(1);
    expect(state.get('plain:0')?.name).toBe('mcp_alpha__echo');
    expect(state.get('output:0')?.name).toBe('mcp_alpha__with_output');

    tools = [makeTool('echo'), makeTool('with_output', true), makeTool('added')];
    await bridge.refresh('alpha');
    expect(registry.activeToolCount).toBe(3);
    expect(state.get('plain:0')?.name).toBe('mcp_alpha__echo');
    expect(state.get('output:0')?.name).toBe('mcp_alpha__with_output');
    expect(state.get('plain:1')?.name).toBe('mcp_alpha__added');
    expect(lowLevel).toHaveBeenCalledTimes(2);
  });

  it('rolls back a failed slot update without notifying and keeps the previous catalog callable', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const upstream = new Server(
      { name: 'b2-rollback-fixture', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    let tools: Tool[] = [makeTool('echo')];
    upstream.setRequestHandler('tools/list', async () => ({ tools }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    let fail = false;
    const registry = new ProxySlotRegistry(host, bridge, (pool, index, initial) => {
      const key = pool + ':' + index;
      let current: any = initial;
      return {
        update(updates) {
          if (fail && updates.name === 'mcp_alpha__added') throw new Error('injected slot update failure');
          current = updates;
          host.sendToolListChanged();
        },
        disable() { current = { ...current, enabled: false }; host.sendToolListChanged(); },
        get current() { return current; }
      };
    });
    cleanups.push(async () => { registry.dispose(); await bridge.shutdown(); await upstream.close().catch(() => undefined); });
    await bridge.start('alpha', config);
    const committedDescriptor = bridge.getSnapshot().tools[0]!;
    expect(lowLevel).toHaveBeenCalledTimes(1);
    tools = [makeTool('echo'), makeTool('added')];
    fail = true;
    await bridge.refresh('alpha');
    expect(registry.health.state).toBe('degraded');
    expect(registry.health.lastErrorCode).toBe('MCP_PROXY_PROJECTION_FAILED');
    expect(registry.activeToolCount).toBe(1);
    expect(registry.isRouteCurrent('mcp_alpha__echo', 1, committedDescriptor.serverCatalogRevision)).toBe(true);
    expect(registry.isRouteCurrent('mcp_alpha__added', 1)).toBe(false);
    expect(lowLevel).toHaveBeenCalledTimes(1);

    fail = false;
    await registry.reconcile();
    expect(registry.health.state).toBe('healthy');
    expect(registry.activeToolCount).toBe(2);
    expect(registry.isRouteCurrent('mcp_alpha__echo', 1, committedDescriptor.serverCatalogRevision)).toBe(false);
    expect(lowLevel).toHaveBeenCalledTimes(2);
  });

  it('fails closed when rollback itself fails and reconciles the latest complete snapshot', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const upstream = new Server(
      { name: 'b2-rollback-failure-fixture', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    let tools: Tool[] = [makeTool('echo')];
    upstream.setRequestHandler('tools/list', async () => ({ tools }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    let fail = false;
    const registry = new ProxySlotRegistry(host, bridge, (pool, index, initial) => {
      const key = pool + ':' + index;
      return {
        update(updates) {
          if (fail && (updates.name === 'mcp_alpha__added' || updates.name === 'zone_mcp_proxy_plain_001')) {
            throw new Error('injected apply/rollback failure');
          }
          state.set(key, updates);
          host.sendToolListChanged();
        },
        disable() { host.sendToolListChanged(); }
      };
    });
    const state = new Map<string, any>();
    cleanups.push(async () => { registry.dispose(); await bridge.shutdown(); await upstream.close().catch(() => undefined); });
    await bridge.start('alpha', config);
    tools = [makeTool('echo'), makeTool('added')];
    fail = true;
    await bridge.refresh('alpha');
    expect(registry.health.state).toBe('degraded');
    expect(registry.health.lastErrorCode).toBe('MCP_PROXY_ROLLBACK_FAILED');
    expect(registry.activeToolCount).toBe(0);
    expect(registry.isRouteCurrent('mcp_alpha__echo', 1)).toBe(false);
    expect(lowLevel).toHaveBeenCalledTimes(2);
    fail = false;
    await registry.reconcile();
    expect(registry.health.state).toBe('healthy');
    expect(registry.activeToolCount).toBe(2);
    expect(lowLevel).toHaveBeenCalledTimes(3);
  });

  it('observes asynchronous notification delivery failures without an unhandled rejection', async () => {
    const failure = new Error('injected notification delivery failure');
    const lowLevel = vi.fn(async () => { throw failure; });
    const host = fakeHost(lowLevel);
    const onError = vi.fn();
    const batch = new ToolListNotificationBatch(host, onError);
    batch.transaction(() => {
      host.sendToolListChanged();
      host.sendToolListChanged();
    }, () => undefined);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(failure));
    expect(lowLevel).toHaveBeenCalledTimes(1);
    batch.dispose();
  });

  it('rejects sanitized proxy-name collisions before mutating the committed slot map', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const upstream = new Server(
      { name: 'b2-collision-fixture', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    let tools: Tool[] = [makeTool('echo')];
    upstream.setRequestHandler('tools/list', async () => ({ tools }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    const registry = new ProxySlotRegistry(host, bridge, () => ({
      update() { host.sendToolListChanged(); },
      disable() { host.sendToolListChanged(); }
    }));
    cleanups.push(async () => { registry.dispose(); await bridge.shutdown(); await upstream.close().catch(() => undefined); });
    await bridge.start('alpha', config);
    expect(registry.activeToolCount).toBe(1);
    const prefix = 'a'.repeat(80);
    tools = [makeTool(prefix + 'x'), makeTool(prefix + 'y')];
    await bridge.refresh('alpha');
    expect(registry.health.state).toBe('degraded');
    expect(registry.health.lastErrorCode).toBe('MCP_UPSTREAM_TOOL_NAME_COLLISION');
    expect(registry.activeToolCount).toBe(1);
    expect(registry.isRouteCurrent('mcp_alpha__echo', 1)).toBe(true);
    expect(lowLevel).toHaveBeenCalledTimes(1);
  });

  it('preserves native Host tool-list notifications outside a projection batch', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const batch = new ToolListNotificationBatch(host, () => undefined);
    host.sendToolListChanged();
    expect(lowLevel).toHaveBeenCalledTimes(1);
    batch.transaction(() => {
      host.sendToolListChanged();
      host.sendToolListChanged();
    }, () => undefined);
    expect(lowLevel).toHaveBeenCalledTimes(2);
    batch.dispose();
  });


  it('accepts the full 512-tool aggregate and rejects a ninth upstream before any partial projection', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const transports = new Map<string, Transport>();
    const upstreams: Server[] = [];
    const bridge = new McpBridge({ createTransport: async (id) => {
      const transport = transports.get(id);
      if (!transport) throw new Error('missing fixture transport');
      return transport;
    } });
    const registry = new ProxySlotRegistry(host, bridge, () => ({
      update() { host.sendToolListChanged(); },
      disable() { host.sendToolListChanged(); }
    }));
    cleanups.push(async () => {
      registry.dispose();
      await bridge.shutdown();
      await Promise.all(upstreams.map((server) => server.close().catch(() => undefined)));
    });
    for (let serverIndex = 0; serverIndex < 8; serverIndex += 1) {
      const id = 'srv' + serverIndex;
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      transports.set(id, clientTransport);
      const upstream = new Server(
        { name: 'b2-capacity-' + id, version: '1.0.0' },
        { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
      );
      const tools = Array.from({ length: 64 }, (_, toolIndex) => makeTool('tool_' + toolIndex));
      upstream.setRequestHandler('tools/list', async () => ({ tools }));
      await upstream.connect(serverTransport);
      upstreams.push(upstream);
      await bridge.start(id, config);
    }
    expect(registry.activeToolCount).toBe(512);
    expect(lowLevel).toHaveBeenCalledTimes(8);

    const [ninthClient, ninthServerTransport] = InMemoryTransport.createLinkedPair();
    transports.set('srv8', ninthClient);
    const ninth = new Server(
      { name: 'b2-capacity-srv8', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    ninth.setRequestHandler('tools/list', async () => ({ tools: [makeTool('one')] }));
    await ninth.connect(ninthServerTransport);
    upstreams.push(ninth);
    await bridge.start('srv8', config);
    expect(registry.health.state).toBe('degraded');
    expect(registry.health.lastErrorCode).toBe('MCP_SERVER_LIMIT_REACHED');
    expect(registry.activeToolCount).toBe(512);
    expect(lowLevel).toHaveBeenCalledTimes(8);
  });


  it('keeps the committed Host catalog and routes when notification delivery fails asynchronously', async () => {
    const failure = new Error('Host transport notification failed');
    const lowLevel = vi.fn(async () => { throw failure; });
    const host = fakeHost(lowLevel);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const upstream = new Server(
      { name: 'b2-notification-failure-fixture', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    upstream.setRequestHandler('tools/list', async () => ({ tools: [makeTool('echo')] }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    const registry = new ProxySlotRegistry(host, bridge, () => ({
      update() { host.sendToolListChanged(); },
      disable() { host.sendToolListChanged(); }
    }));
    cleanups.push(async () => { registry.dispose(); await bridge.shutdown(); await upstream.close().catch(() => undefined); });
    await bridge.start('alpha', config);
    await vi.waitFor(() => expect(registry.health.notificationErrorCode).toBe('MCP_PROXY_NOTIFICATION_DELIVERY_FAILED'));
    expect(registry.health.state).toBe('healthy');
    expect(registry.activeToolCount).toBe(1);
    expect(registry.isRouteCurrent('mcp_alpha__echo', 1)).toBe(true);
    expect(lowLevel).toHaveBeenCalledTimes(1);
  });


  it('atomically projects tool rename, input-schema and annotation changes into the same committed slot', async () => {
    const lowLevel = vi.fn(async () => undefined);
    const host = fakeHost(lowLevel);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const upstream = new Server(
      { name: 'b2-definition-change-fixture', version: '1.0.0' },
      { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
    );
    let tools: Tool[] = [makeTool('echo')];
    upstream.setRequestHandler('tools/list', async () => ({ tools }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    const state = new Map<string, any>();
    const registry = new ProxySlotRegistry(host, bridge, (pool, index, initial) => {
      const key = pool + ':' + index;
      state.set(key, initial);
      return {
        update(updates) { state.set(key, updates); host.sendToolListChanged(); },
        disable() { state.set(key, { ...state.get(key), enabled: false }); host.sendToolListChanged(); }
      };
    });
    cleanups.push(async () => { registry.dispose(); await bridge.shutdown(); await upstream.close().catch(() => undefined); });
    await bridge.start('alpha', config);
    const oldDescriptor = bridge.getSnapshot().tools[0]!;
    const previousSchema = state.get('plain:0').paramsSchema;
    tools = [{
      ...makeTool('renamed'),
      title: 'Renamed tool',
      inputSchema: { type: 'object', properties: { count: { type: 'number' } } },
      annotations: { readOnlyHint: true }
    }];
    await bridge.refresh('alpha');
    const projected = state.get('plain:0');
    expect(projected.name).toBe('mcp_alpha__renamed');
    expect(projected.title).toBe('Renamed tool');
    expect(projected.annotations).toMatchObject({ readOnlyHint: true });
    expect(projected.paramsSchema).not.toBe(previousSchema);
    expect(registry.isRouteCurrent(oldDescriptor.proxyName, oldDescriptor.upstreamGeneration, oldDescriptor.serverCatalogRevision)).toBe(false);
    expect(registry.activeToolCount).toBe(1);
    expect(lowLevel).toHaveBeenCalledTimes(2);
  });

});
