import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { describe, expect, it, vi } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { HostLifecycle } from '../src/operations/host-lifecycle.js';
import { McpServerManager, type ManagerConfig } from '../src/mcp-manager.js';

describe('MCP server Host auto-start', () => {
  it('starts enabled entries on Host startup, skips disabled entries, isolates failures and stops owned servers on shutdown', async () => {
    const upstream = new McpServer({ name: 'auto-start-upstream', version: '1.0.0' });
    const [clientTransport, upstreamTransport] = InMemoryTransport.createLinkedPair();
    upstream.registerTool('echo', {
      description: 'Echo a string',
      inputSchema: z.object({ value: z.string() })
    }, async ({ value }) => ({ content: [{ type: 'text', text: value }] }));
    await upstream.connect(upstreamTransport);

    const config: ManagerConfig = {
      version: 1,
      mcpServers: {
        fixture: { transport: 'streamable-http', enabled: true, url: 'http://127.0.0.1:8123/mcp', headers: {}, headerSecretRefs: {} },
        broken: { transport: 'streamable-http', enabled: true, url: 'http://127.0.0.1:8124/mcp', headers: {}, headerSecretRefs: {} },
        disabled: { transport: 'streamable-http', enabled: false, url: 'http://127.0.0.1:8125/mcp', headers: {}, headerSecretRefs: {} }
      }
    };
    const createTransport = vi.fn(async (id: string) => {
      if (id === 'broken') throw new Error('fixture connection failure');
      if (id !== 'fixture') throw new Error('disabled server must not be started');
      return clientTransport;
    });
    const host = new McpServer({ name: 'auto-start-host', version: '1.0.0' });
    const lifecycle = new HostLifecycle();
    const manager = new McpServerManager(host, { loadConfig: async () => structuredClone(config), createTransport }, lifecycle);

    try {
      await lifecycle.startup();
      await lifecycle.startup();
      await withOperation(async (operation) => {
        await expect(manager.status('fixture', operation)).resolves.toMatchObject({ state: 'running', toolCount: 1 });
        await expect(manager.status('broken', operation)).resolves.toMatchObject({ state: 'stopped' });
        await expect(manager.status('disabled', operation)).resolves.toMatchObject({ state: 'stopped' });
      });
      expect(createTransport).toHaveBeenCalledTimes(2);
      expect(createTransport).toHaveBeenCalledWith('fixture', expect.objectContaining({ enabled: true }), expect.any(AbortSignal));
      expect(createTransport).toHaveBeenCalledWith('broken', expect.objectContaining({ enabled: true }), expect.any(AbortSignal));
      await expect(lifecycle.shutdown(async () => { await host.close(); }, 2_000)).resolves.toEqual({ forced: false });
      await withOperation(async (operation) => {
        await expect(manager.status('fixture', operation)).resolves.toMatchObject({ state: 'stopped' });
      });
    } finally {
      await host.close().catch(() => undefined);
      await upstream.close().catch(() => undefined);
    }
  });
});

async function withOperation<T>(work: (operation: ReturnType<typeof createOperationContext>['context']) => Promise<T>): Promise<T> {
  const created = createOperationContext({ timeoutMs: 30_000 });
  try { return await work(created.context); }
  finally { created.dispose(); }
}
