import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { HostLifecycle } from '../src/operations/host-lifecycle.js';
import { McpServerManager, type ManagerConfig } from '../src/mcp-manager.js';

function isProcessAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH'; }
}

async function waitUntilExited(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (!isProcessAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !isProcessAlive(pid);
}

describe('MCP Server Manager stdio transport', () => {
  it('starts an exact executable with no inherited host secrets, proxies tools and stops the owned child', async () => {
    const fixturePath = path.join(process.cwd(), 'tests', 'fixtures', 'stdio-echo-server.mjs');
    let config: ManagerConfig = {
      version: 1,
      mcpServers: {
        fixture: { transport: 'stdio', enabled: true, command: process.execPath, args: [fixturePath], cwd: process.cwd(), env: {}, secretRefs: {} }
      }
    };
    const host = new McpServer({ name: 'zone-manager-stdio-host', version: '1.0.0' });
    const [hostClientTransport, hostServerTransport] = InMemoryTransport.createLinkedPair();
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config),
      saveConfig: async (next) => { config = structuredClone(next); },
      getProcessDetails: async (pid) => ({ pid, creationTime: '2026-12-06T00:00:00.000Z' } as any),
      waitForProcess: async () => ({ status: 'exited' } as any)
    });
    await host.connect(hostServerTransport);
    const hostClient = new Client({ name: 'stdio-manager-test-client', version: '1.0.0' });
    await hostClient.connect(hostClientTransport);
    const previousSecret = process.env.CONTROL_PLANE_API_KEY;
    process.env.CONTROL_PLANE_API_KEY = 'host-secret-sentinel';
    let pid: number | undefined;
    const created = createOperationContext({ timeoutMs: 45_000 });
    try {
      const started = await manager.start('fixture', created.context) as { pid?: number; state: string; toolCount: number };
      pid = started.pid;
      expect(started.state).toBe('running');
      expect(started.toolCount).toBe(2);
      expect(pid).toBeGreaterThan(0);

      const secretProbe = await hostClient.callTool({ name: 'mcp_fixture__host_secret_probe', arguments: {} });
      expect(secretProbe.content).toEqual([{ type: 'text', text: 'ABSENT' }]);
      const echo = await hostClient.callTool({ name: 'mcp_fixture__echo', arguments: { text: 'stdio transport works' } });
      expect(echo.content).toEqual([{ type: 'text', text: 'stdio transport works' }]);

      const stopped = await manager.stop('fixture', created.context) as { state: string };
      expect(stopped.state).toBe('stopped');
      expect(await waitUntilExited(pid!)).toBe(true);
      const tools = await hostClient.listTools();
      expect(tools.tools.map((tool) => tool.name)).not.toContain('mcp_fixture__echo');
    } finally {
      if (pid && isProcessAlive(pid)) await manager.stop('fixture', created.context).catch(() => undefined);
      created.dispose();
      if (previousSecret === undefined) delete process.env.CONTROL_PLANE_API_KEY;
      else process.env.CONTROL_PLANE_API_KEY = previousSecret;
      await hostClient.close().catch(() => undefined);
      await host.close().catch(() => undefined);
    }
  });
  it('closes the exact stdio child during Host shutdown', async () => {
    const fixturePath = path.join(process.cwd(), 'tests', 'fixtures', 'stdio-echo-server.mjs');
    const config: ManagerConfig = {
      version: 1,
      mcpServers: {
        fixture: { transport: 'stdio', enabled: true, command: process.execPath, args: [fixturePath], cwd: process.cwd(), env: {}, secretRefs: {} }
      }
    };
    const host = new McpServer({ name: 'stdio-shutdown-host', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const lifecycle = new HostLifecycle();
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config)
    }, lifecycle);
    await host.connect(serverTransport);
    const created = createOperationContext({ timeoutMs: 45_000 });
    let pid: number | undefined;
    try {
      const started = await manager.start('fixture', created.context) as { pid?: number };
      pid = started.pid;
      expect(pid).toBeGreaterThan(0);
      await expect(lifecycle.shutdown(async () => { await host.close(); }, 9_000)).resolves.toEqual({ forced: false });
      expect(await waitUntilExited(pid!)).toBe(true);
    } finally {
      created.dispose();
      await clientTransport.close().catch(() => undefined);
      await host.close().catch(() => undefined);
      if (pid && isProcessAlive(pid)) throw new Error('Managed stdio child survived Host shutdown.');
    }
  });

});

  it('fails closed when a managed stdio PID is reused with a different creation time', async () => {
    const fixturePath = path.join(process.cwd(), 'tests', 'fixtures', 'stdio-echo-server.mjs');
    const config: ManagerConfig = {
      version: 1,
      mcpServers: {
        fixture: { transport: 'stdio', enabled: true, command: process.execPath, args: [fixturePath], cwd: process.cwd(), env: {}, secretRefs: {} }
      }
    };
    let creationTime = '2026-12-08T00:00:00.000Z';
    const host = new McpServer({ name: 'stdio-identity-host', version: '1.0.0' });
    const [hostClientTransport, hostServerTransport] = InMemoryTransport.createLinkedPair();
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config),
      getProcessDetails: async (pid) => ({ pid, creationTime } as any)
    });
    await host.connect(hostServerTransport);
    const hostClient = new Client({ name: 'stdio-identity-client', version: '1.0.0' });
    await hostClient.connect(hostClientTransport);
    const operation = createOperationContext({ timeoutMs: 45_000 });
    let pid: number | undefined;
    try {
      const started = await manager.start('fixture', operation.context) as { pid?: number; state: string };
      pid = started.pid;
      expect(started.state).toBe('running');
      expect(pid).toBeGreaterThan(0);
      creationTime = '2026-12-08T00:00:01.000Z';
      const status = await manager.status('fixture', operation.context) as { state: string };
      expect(status.state).toBe('disconnected');
      const tools = await hostClient.listTools();
      expect(tools.tools.map((tool) => tool.name)).not.toContain('mcp_fixture__echo');
      expect(await waitUntilExited(pid!)).toBe(true);
    } finally {
      operation.dispose();
      await hostClient.close().catch(() => undefined);
      await host.close().catch(() => undefined);
      if (pid && isProcessAlive(pid)) throw new Error('PID-reused stdio child survived fail-closed cleanup.');
    }
  });
