import type { Tool, Transport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { InMemoryTransport, McpServer, Server } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { McpBridge } from '../src/mcp-bridge/bridge.js';
import { buildAggregateSnapshot, cloneAndValidateTools, createServerSnapshot, diffCatalogs, emptyCatalog } from '../src/mcp-bridge/catalog.js';
import { RefreshCoordinator } from '../src/mcp-bridge/refresh-coordinator.js';
import type { BridgeClient, BridgeClientFactory } from '../src/mcp-bridge/upstream-session.js';
import type { ServerConfig } from '../src/mcp-manager.js';

const config: ServerConfig = {
  transport: 'streamable-http', enabled: true,
  url: 'https://mcp.example.test/mcp', headers: {}, headerSecretRefs: {}
};
const tool = (name = 'echo'): Tool => ({
  name, description: 'Echo tool',
  inputSchema: { type: 'object', properties: { value: { type: 'string' } } }
});
const transport = {} as Transport;

class FakeClient implements BridgeClient {
  callback: ((error: Error | null, items: Tool[] | null) => void) | undefined;
  tools: Tool[] = [tool()];
  failList = false;
  listCalls = 0;
  listGate: Promise<void> | undefined;
  calls: Array<{ name: string; args?: Record<string, unknown> }> = [];
  closed = false;
  constructor(private readonly modern = true, private readonly legacy = false) {}
  async connect(): Promise<void> {}
  async ping(): Promise<void> {}
  async listTools(_params?: unknown, options?: { signal?: AbortSignal }): Promise<{ tools: Tool[] }> {
    this.listCalls += 1;
    if (this.listGate) {
      if (!options?.signal) await this.listGate;
      else await new Promise<void>((resolve, reject) => {
        const onAbort = () => { options.signal?.removeEventListener('abort', onAbort); reject(options.signal?.reason ?? new Error('fixture list cancelled')); };
        if (options.signal?.aborted) onAbort();
        else {
          options.signal?.addEventListener('abort', onAbort, { once: true });
          this.listGate!.then(() => { options.signal?.removeEventListener('abort', onAbort); resolve(); }, reject);
        }
      });
    }
    if (this.failList) throw new Error('fixture list failure');
    return { tools: this.tools };
  }
  async callTool(params: { name: string; arguments?: Record<string, unknown> }): Promise<unknown> {
    this.calls.push(params);
    return { content: [{ type: 'text', text: 'ok' }] };
  }
  async close(): Promise<void> { this.closed = true; }
  get autoOpenedSubscription(): { honoredFilter?: { toolsListChanged?: boolean | undefined } } | undefined {
    return this.modern ? { honoredFilter: { toolsListChanged: true } } : undefined;
  }
  getServerCapabilities(): { tools?: { listChanged?: boolean } } | undefined {
    return { tools: { listChanged: this.legacy } };
  }
  factory: BridgeClientFactory = ({ onChanged }) => {
    this.callback = onChanged;
    return this;
  };
}

async function createPaginatedBridge(pageCount: number) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const upstream = new Server(
    { name: 'bridge-pagination-fixture', version: '1.0.0' },
    { capabilities: { tools: {} }, supportedProtocolVersions: ['2025-11-25'] }
  );
  upstream.setRequestHandler('tools/list', async (request) => {
    const cursor = (request.params as { cursor?: string } | undefined)?.cursor;
    const page = cursor === undefined ? 0 : Number(cursor);
    return {
      tools: [tool(`page_${page}`)],
      ...(page + 1 < pageCount ? { nextCursor: String(page + 1) } : {})
    };
  });
  await upstream.connect(serverTransport);
  const bridge = new McpBridge({ createTransport: async () => clientTransport });
  return { bridge, upstream };
}

describe('MCP Bridge Core B1', () => {
  const bridges: McpBridge[] = [];
  afterEach(async () => {
    await Promise.all(bridges.splice(0).map((bridge) => bridge.shutdown()));
  });

  it('copies SDK definitions and recursively freezes only Bridge-owned data', () => {
    const source = tool();
    const copy = cloneAndValidateTools([source], 'alpha');
    expect(copy[0]).not.toBe(source);
    expect(Object.isFrozen(copy[0])).toBe(true);
    expect(Object.isFrozen(copy[0]!.inputSchema)).toBe(true);
    (source.inputSchema as unknown as { properties: { value: { type: string } } }).properties.value.type = 'number';
    expect((copy[0]!.inputSchema as unknown as { properties: { value: { type: string } } }).properties.value.type).toBe('string');
  });

  it('rejects more than 64 tools and duplicate names', () => {
    expect(() => cloneAndValidateTools(Array.from({ length: 65 }, (_, i) => tool(`tool_${i}`)), 'alpha'))
      .toThrowError(expect.objectContaining({ code: 'BRIDGE_TOOL_LIMIT_EXCEEDED' }));
    expect(() => cloneAndValidateTools([tool(), tool()], 'alpha'))
      .toThrowError(expect.objectContaining({ code: 'BRIDGE_TOOL_NAME_COLLISION' }));
  });

  it('detects full definition changes, including output schema and annotations', () => {
    const first = createServerSnapshot({
      serverId: 'alpha' as never, generation: 1, revision: 1, state: 'running',
      capability: 'modern-subscription', tools: [tool()]
    });
    const changed = tool();
    changed.outputSchema = { type: 'object', properties: { result: { type: 'string' } } };
    changed.annotations = { readOnlyHint: true };
    const second = createServerSnapshot({
      serverId: 'alpha' as never, generation: 1, revision: 2, state: 'running',
      capability: 'modern-subscription', tools: [changed]
    });
    const previous = buildAggregateSnapshot(1, 1, [first]);
    const next = buildAggregateSnapshot(1, 2, [second]);
    const event = diffCatalogs(previous, next, ['alpha' as never], 'upstream-notification');
    expect(event.changed).toEqual(['mcp_alpha__echo']);
  });

  it('coalesces a burst and schedules one follow-up pass for a notification during refresh', async () => {
    let release!: () => void;
    let calls = 0;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const coordinator = new RefreshCoordinator(7, async () => {
      calls += 1;
      if (calls === 1) await gate;
    }, () => undefined);
    coordinator.requestRefresh(7);
    coordinator.requestRefresh(7);
    coordinator.requestRefresh(7);
    await Promise.resolve();
    expect(calls).toBe(1);
    release();
    await vi.waitFor(() => expect(calls).toBe(2));
    expect(calls).toBe(2);
    coordinator.close();
  });

  it('starts a modern upstream, routes calls by original name and preserves the last good snapshot on refresh failure', async () => {
    const fake = new FakeClient(true, true);
    const bridge = new McpBridge({
      createTransport: async () => transport,
      clientFactory: fake.factory
    });
    bridges.push(bridge);
    const started = await bridge.start('alpha', config);
    expect(started.capability).toBe('modern-subscription');
    expect(started.state).toBe('running');
    expect(bridge.getSnapshot().tools.map((entry) => entry.proxyName)).toEqual(['mcp_alpha__echo']);

    await bridge.callTool('mcp_alpha__echo', { value: 'hello' });
    expect(fake.calls).toEqual([{ name: 'echo', arguments: { value: 'hello' } }]);

    fake.failList = true;
    const failed = await bridge.refresh('alpha');
    expect(failed.state).toBe('degraded');
    expect(failed.lastErrorCode).toBe('BRIDGE_CATALOG_REFRESH_FAILED');
    expect(bridge.getSnapshot().tools.map((entry) => entry.proxyName)).toEqual(['mcp_alpha__echo']);
  });

  it('continues routing calls through the last good snapshot while a refresh is in flight', async () => {
    const fake = new FakeClient(true, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    await bridge.start('busy', config);
    let release!: () => void;
    fake.listGate = new Promise<void>((resolve) => { release = resolve; });
    const refresh = bridge.refresh('busy');
    await vi.waitFor(() => expect(fake.listCalls).toBe(2));
    await bridge.callTool('mcp_busy__echo', { value: 'during-refresh' });
    expect(fake.calls[0]?.name).toBe('echo');
    release();
    fake.listGate = undefined;
    await refresh;
    expect(bridge.getSnapshot().tools.map((item) => item.proxyName)).toEqual(['mcp_busy__echo']);
  });

  it('removes stopped routes and catalog even when upstream close exceeds its bound', async () => {
    const fake = new FakeClient(true, false);
    fake.close = async () => new Promise<void>(() => undefined);
    const bridge = new McpBridge({
      createTransport: async () => transport,
      clientFactory: fake.factory,
      closeTimeoutMs: 10
    });
    bridges.push(bridge);
    await bridge.start('slowclose', config);
    expect(bridge.getSnapshot().tools).toHaveLength(1);
    await expect(bridge.stop('slowclose')).rejects.toMatchObject({ code: 'BRIDGE_SESSION_CLOSE_FAILED' });
    expect(bridge.getSnapshot().tools).toHaveLength(0);
    expect(bridge.status('slowclose').state).toBe('disconnected');
  });

  it('discards an in-flight refresh result after shutdown and emits no stale catalog update', async () => {
    const fake = new FakeClient(true, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    await bridge.start('closing', config);
    let release!: () => void;
    fake.listGate = new Promise<void>((resolve) => { release = resolve; });
    const refresh = bridge.refresh('closing');
    await vi.waitFor(() => expect(fake.listCalls).toBe(2));
    await bridge.shutdown();
    expect(bridge.getSnapshot().tools).toHaveLength(0);
    release();
    fake.listGate = undefined;
    await refresh;
    expect(bridge.getSnapshot().tools).toHaveLength(0);
    expect(bridge.status('closing').state).toBe('disconnected');
  });

  it('reports legacy capability as unverified until the first notification is observed', async () => {
    const fake = new FakeClient(false, true);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    const started = await bridge.start('legacy', config);
    expect(started.capability).toBe('legacy-unverified');
    expect(started.state).toBe('running');
    expect(started.synchronizationMode).toBe('polling');
    fake.callback?.(null, null);
    await vi.waitFor(() => expect(bridge.status('legacy').capability).toBe('legacy-notification'));
  });

  it('ignores callbacks from a stopped generation and assigns a newer generation after restart', async () => {
    const fake = new FakeClient(true, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    const first = await bridge.start('alpha', config);
    const staleCallback = fake.callback;
    await bridge.stop('alpha');
    const second = await bridge.start('alpha', config);
    expect(second.generation).toBeGreaterThan(first.generation);
    staleCallback?.(null, null);
    expect(bridge.status('alpha').generation).toBe(second.generation);
  });

  it('runs against a disposable MCP SDK server and forwards calls without Host registration', async () => {
    const upstream = new McpServer({ name: 'bridge-fixture', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    upstream.registerTool('echo', {
      description: 'Fixture echo',
      inputSchema: z.object({ value: z.string() })
    }, async ({ value }) => ({ content: [{ type: 'text', text: value }] }));
    await upstream.connect(serverTransport);
    const bridge = new McpBridge({ createTransport: async () => clientTransport });
    bridges.push(bridge);
    try {
      const status = await bridge.start('fixture', config);
      expect(status.catalogRevision).toBe(1);
      expect(status.capability).toBe('legacy-unverified');
      expect(status.state).toBe('running');
      expect(status.synchronizationMode).toBe('polling');
      expect(bridge.getSnapshot().tools.map((entry) => entry.originalName)).toEqual(['echo']);
      const result = await bridge.callTool('mcp_fixture__echo', { value: 'fixture-call' }) as {
        content: Array<{ type: string; text?: string }>;
      };
      expect(result.content).toEqual([{ type: 'text', text: 'fixture-call' }]);
      upstream.registerTool('added', {
        description: 'Added after connect',
        inputSchema: z.object({})
      }, async () => ({ content: [{ type: 'text', text: 'added' }] }));
      await vi.waitFor(() => expect(bridge.getSnapshot().tools.map((entry) => entry.originalName)).toEqual(['echo', 'added']));
      expect(bridge.status('fixture').capability).toBe('legacy-notification');
    } finally {
      await bridge.stop('fixture');
      await upstream.close().catch(() => undefined);
    }
  });

  it('receives a real modern tools/list_changed notification from a disposable stdio peer', async () => {
    const fixturePath = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'mcp-bridge-modern-peer.mjs');
    const bridge = new McpBridge({
      createTransport: async () => new StdioClientTransport({
        command: process.execPath, args: [fixturePath], cwd: process.cwd(), stderr: 'pipe'
      })
    });
    bridges.push(bridge);
    const events: string[] = [];
    bridge.onCatalogChanged((event) => events.push(event.reason));
    const started = await bridge.start('notify', config);
    expect(started.capability).toBe('modern-subscription');
    expect(bridge.getSnapshot().tools.map((item) => item.originalName)).toEqual(['first', 'add_second', 'stop_server']);
    try {
      await bridge.callTool('mcp_notify__add_second', {});
      await vi.waitFor(() => {
        expect(bridge.getSnapshot().tools.map((item) => item.originalName)).toEqual(['first', 'add_second', 'stop_server', 'second']);
      }, { timeout: 5000 });
      expect(events).toContain('upstream-notification');
    } finally {
      await bridge.stop('notify');
    }
  });

  it('automatically polls a real peer that does not advertise tools list changes', async () => {
    const fixturePath = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'mcp-bridge-no-list-changed-peer.mjs');
    const bridge = new McpBridge({
      createTransport: async () => new StdioClientTransport({
        command: process.execPath, args: [fixturePath], cwd: process.cwd(), stderr: 'pipe'
      }),
      fallbackPollIntervalMs: 25
    });
    bridges.push(bridge);
    const status = await bridge.start('nochanges', config);
    expect(status.capability).toBe('polling-fallback');
    expect(status.state).toBe('running');
    expect(status.synchronizationMode).toBe('polling');
    expect(status.refreshIntervalMs).toBe(25);
    const result = await bridge.callTool('mcp_nochanges__echo', { value: 'automatic-polling' }) as {
      content: Array<{ type: string; text?: string }>;
    };
    expect(result.content[0]?.text).toBe('automatic-polling');
    await bridge.callTool('mcp_nochanges__add_second', {});
    await vi.waitFor(() => {
      expect(bridge.getSnapshot().tools.map((entry) => entry.originalName)).toContain('second');
    }, { timeout: 2000 });
  });

  it('downgrades a lost modern subscription and reconnects with a newer generation', async () => {
    const fixturePath = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'mcp-bridge-modern-peer.mjs');
    const bridge = new McpBridge({
      createTransport: async () => new StdioClientTransport({
        command: process.execPath, args: [fixturePath], cwd: process.cwd(), stderr: 'pipe'
      })
    });
    bridges.push(bridge);
    const first = await bridge.start('loss', config);
    expect(first.capability).toBe('modern-subscription');
    await bridge.callTool('mcp_loss__stop_server', {});
    await vi.waitFor(() => {
      expect(bridge.status('loss').capability).toBe('polling-fallback');
      expect(bridge.status('loss').state).toBe('degraded');
      expect(bridge.status('loss').synchronizationMode).toBe('polling');
    }, { timeout: 5000 });
    await bridge.stop('loss');
    const restarted = await bridge.start('loss', config);
    expect(restarted.generation).toBeGreaterThan(first.generation);
    expect(restarted.capability).toBe('modern-subscription');
  });

  it('automatically polls a no-notification upstream and keeps its catalog current', async () => {
    const fake = new FakeClient(false, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory, fallbackPollIntervalMs: 10 });
    bridges.push(bridge);
    const status = await bridge.start('manual', config);
    expect(status.capability).toBe('polling-fallback');
    expect(status.state).toBe('running');
    expect(status.synchronizationMode).toBe('polling');
    await bridge.callTool('mcp_manual__echo', { value: 'polling-route' });
    expect(fake.calls[0]?.name).toBe('echo');
    fake.tools = [tool(), tool('new_tool')];
    await vi.waitFor(() => {
      expect(bridge.getSnapshot().tools.map((item) => item.originalName)).toContain('new_tool');
    }, { timeout: 1000 });
    expect(bridge.status('manual').state).toBe('running');
  });

  it('marks a failed fallback poll degraded and recovers after a later successful poll', async () => {
    const fake = new FakeClient(false, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory, fallbackPollIntervalMs: 10 });
    bridges.push(bridge);
    await bridge.start('poll-recovery', config);
    fake.failList = true;
    await vi.waitFor(() => expect(bridge.status('poll-recovery').state).toBe('degraded'), { timeout: 1000 });
    expect(bridge.status('poll-recovery').lastErrorCode).toBe('BRIDGE_CATALOG_REFRESH_FAILED');
    fake.failList = false;
    await vi.waitFor(() => expect(bridge.status('poll-recovery').state).toBe('running'), { timeout: 1000 });
    expect(bridge.status('poll-recovery').lastErrorCode).toBeUndefined();
  });

  it('isolates a failed upstream from another healthy upstream', async () => {
    const failed = new FakeClient(true, false);
    failed.failList = true;
    const healthy = new FakeClient(true, false);
    const clients = [failed, healthy];
    let index = 0;
    const bridge = new McpBridge({
      createTransport: async () => transport,
      clientFactory: ({ onChanged }) => {
        const client = clients[index++]!;
        client.callback = onChanged;
        return client;
      }
    });
    bridges.push(bridge);
    const badStatus = await bridge.start('bad', config);
    const goodStatus = await bridge.start('good', config);
    expect(badStatus.state).toBe('degraded');
    expect(goodStatus.state).toBe('running');
    expect(bridge.getSnapshot().tools.map((entry) => entry.serverId)).toEqual(['good']);
  });

  it('accepts a complete 64-page upstream catalog at the SDK page-walk boundary', async () => {
    const { bridge, upstream } = await createPaginatedBridge(64);
    bridges.push(bridge);
    try {
      const status = await bridge.start('pages64', config);
      expect(status.state).toBe('running');
      expect(status.synchronizationMode).toBe('polling');
      expect(bridge.getSnapshot().tools).toHaveLength(64);
      expect(bridge.getSnapshot().tools[63]?.originalName).toBe('page_63');
    } finally {
      await bridge.stop('pages64');
      await upstream.close();
    }
  });

  it('rejects a 65th page and never publishes the partial 64-page aggregate', async () => {
    const { bridge, upstream } = await createPaginatedBridge(65);
    bridges.push(bridge);
    try {
      const status = await bridge.start('pages65', config);
      expect(status.state).toBe('degraded');
      expect(status.lastErrorCode).toBe('LIST_PAGINATION_EXCEEDED');
      expect(bridge.getSnapshot().tools).toHaveLength(0);
    } finally {
      await bridge.stop('pages65');
      await upstream.close();
    }
  });

  it('does not publish an over-limit candidate', async () => {
    const fake = new FakeClient(true, false);
    fake.tools = Array.from({ length: 65 }, (_, i) => tool(`tool_${i}`));
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    const status = await bridge.start('large', config);
    expect(status.state).toBe('degraded');
    expect(bridge.getSnapshot().tools).toHaveLength(0);
  });

  it('propagates Host cancellation through a pending manual catalog refresh', async () => {
    const fake = new FakeClient(true, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    await bridge.start('cancelled', config);
    let release!: () => void;
    fake.listGate = new Promise<void>((resolve) => { release = resolve; });
    const controller = new AbortController();
    const refresh = bridge.refresh('cancelled', controller.signal);
    await vi.waitFor(() => expect(fake.listCalls).toBe(2));
    const reason = new Error('host operation cancelled');
    controller.abort(reason);
    await expect(refresh).rejects.toBe(reason);
    expect(bridge.status('cancelled').state).toBe('running');
    release();
    fake.listGate = undefined;
  });


  it('routes a previously committed descriptor independently of the newer Bridge snapshot', async () => {
    const fake = new FakeClient(true, false);
    const bridge = new McpBridge({ createTransport: async () => transport, clientFactory: fake.factory });
    bridges.push(bridge);
    await bridge.start('alpha', config);
    const committed = bridge.getSnapshot().tools[0]!;
    fake.tools = [...fake.tools, tool('added')];
    await bridge.refresh('alpha');
    await bridge.callDescriptor(committed, { text: 'last-good-snapshot' });
    expect(fake.calls.at(-1)).toEqual({ name: committed.originalName, arguments: { text: 'last-good-snapshot' } });
  });

});
