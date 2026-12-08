import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { HostLifecycle } from '../src/operations/host-lifecycle.js';
import {
  buildMcpChildEnvironment,
  McpServerManager,
  mcpProxyToolName,
  mcpServerConfigSchema,
  validateMcpHttpEndpoint,
  type ManagerConfig
} from '../src/mcp-manager.js';

async function withOperation<T>(work: (signal: AbortSignal, operation: ReturnType<typeof createOperationContext>['context']) => Promise<T>): Promise<T> {
  const created = createOperationContext({ timeoutMs: 30_000 });
  try { return await work(created.context.signal, created.context); }
  finally { created.dispose(); }
}

describe('MCP Server Manager', () => {
  it('defaults configured servers to disabled and requires explicit enable before start', async () => {
    let config: ManagerConfig = { version: 1, mcpServers: {} };
    const pair = InMemoryTransport.createLinkedPair();
    const host = new McpServer({ name: 'zone-manager-test', version: '1.0.0' });
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config),
      saveConfig: async (next) => { config = structuredClone(next); },
      createTransport: async () => pair[0]
    });
    await manager.configure('sample', { transport: 'stdio', command: 'node', args: [] });
    expect(config.mcpServers.sample?.enabled).toBe(false);
    await withOperation(async (_signal, operation) => {
      await expect(manager.start('sample', operation)).rejects.toMatchObject({ code: 'MCP_SERVER_DISABLED' });
    });
    await manager.setEnabled('sample', true);
    expect(config.mcpServers.sample?.enabled).toBe(true);
    await manager.remove('sample');
    expect(config.mcpServers.sample).toBeUndefined();
    await pair[0].close();
    await pair[1].close();
    await host.close().catch(() => undefined);
  });

  it('connects to an upstream server, aggregates its tools, refreshes and removes proxies on stop', async () => {
    const upstream = new McpServer({ name: 'upstream-fixture', version: '1.0.0' });
    const [upstreamClientTransport, upstreamServerTransport] = InMemoryTransport.createLinkedPair();
    upstream.registerTool('echo', {
      description: 'Echo a string',
      inputSchema: z.object({ text: z.string() })
    }, async ({ text }) => ({ content: [{ type: 'text', text }] }));
    upstream.registerTool('sum', {
      description: 'Add two values',
      inputSchema: z.object({ left: z.number(), right: z.number() })
    }, async ({ left, right }) => ({ content: [{ type: 'text', text: String(left + right) }] }));
    await upstream.connect(upstreamServerTransport);

    const host = new McpServer({ name: 'zone-manager-host', version: '1.0.0' });
    const notificationSpy = vi.spyOn((host as any).server, 'sendToolListChanged');
    const [hostClientTransport, hostServerTransport] = InMemoryTransport.createLinkedPair();

    let config: ManagerConfig = {
      version: 1,
      mcpServers: {
        fixture: { transport: 'streamable-http', enabled: true, url: 'https://mcp.example.test/mcp', headers: {}, headerSecretRefs: {} }
      }
    };
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config),
      saveConfig: async (next) => { config = structuredClone(next); },
      createTransport: async () => upstreamClientTransport
    });
    const pingSpy = vi.spyOn((manager as any).bridge, 'ping').mockRejectedValue(new Error('PING_UNAVAILABLE'));
    await host.connect(hostServerTransport);
    const hostClient = new Client({ name: 'manager-test-client', version: '1.0.0' });
    await hostClient.connect(hostClientTransport);

    try {
      await withOperation(async (_signal, operation) => {
        const started = await manager.start('fixture', operation) as { state: string; toolCount: number };
        expect(started.state).toBe('running');
        expect(started.toolCount).toBe(2);
      });
      expect(pingSpy).not.toHaveBeenCalled();
      expect(notificationSpy).toHaveBeenCalledTimes(1);
      await withOperation(async (_signal, operation) => {
        // The initial two-tool projection is one atomic Host catalog change.
        await expect(manager.status('fixture', operation)).resolves.toMatchObject({ state: 'running', projection: 'healthy' });
      });
      expect(pingSpy).not.toHaveBeenCalled();
      let tools = await hostClient.listTools();
      expect(tools.tools.map((tool) => tool.name)).toContain('mcp_fixture__echo');
      const echoed = await hostClient.callTool({ name: 'mcp_fixture__echo', arguments: { text: 'through proxy' } });
      expect(echoed.content).toEqual([{ type: 'text', text: 'through proxy' }]);
      const stableGatewayResult = await manager.callTool('fixture', 'echo', { text: 'through stable gateway' });
      expect(stableGatewayResult).toEqual({ content: [{ type: 'text', text: 'through stable gateway' }] });
      const gatewayCatalog = await manager.toolsList('fixture') as { invocation: { transportTool: string; scriptFormat: string }; tools: Array<{ name: string }> };
      expect(gatewayCatalog.invocation.transportTool).toBe('powershell_execute');
      expect(gatewayCatalog.invocation.scriptFormat).toContain('RCOMMANDER-MCP-CALL');
      expect(gatewayCatalog.tools.map((tool) => tool.name)).toContain('echo');
      await expect(manager.callTool('fixture', 'missing_tool', {})).rejects.toMatchObject({ code: 'MCP_TOOL_NOT_FOUND' });

      await withOperation(async (_signal, operation) => {
        const refreshed = await manager.refresh('fixture', operation) as { toolCount: number };
        expect(refreshed.toolCount).toBe(2);
      });
      tools = await hostClient.listTools();
      expect(tools.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['mcp_fixture__echo', 'mcp_fixture__sum']));
      const summed = await hostClient.callTool({ name: 'mcp_fixture__sum', arguments: { left: 7, right: 5 } });
      expect(summed.content).toEqual([{ type: 'text', text: '12' }]);

      await withOperation(async (_signal, operation) => {
        const stopped = await manager.stop('fixture', operation) as { state: string };
        expect(stopped.state).toBe('stopped');
      });
      expect(notificationSpy).toHaveBeenCalledTimes(2);
      tools = await hostClient.listTools();
      expect(tools.tools.map((tool) => tool.name)).not.toContain('mcp_fixture__echo');
      await expect(hostClient.callTool({ name: 'mcp_fixture__echo', arguments: { text: 'after stop' } })).rejects.toBeDefined();
    } finally {
      await hostClient.close().catch(() => undefined);
      await host.close().catch(() => undefined);
      await upstream.close().catch(() => undefined);
    }
  });

  it('closes aggregated upstream transports during Host shutdown', async () => {
    const upstream = new McpServer({ name: 'shutdown-upstream', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    upstream.registerTool('echo', { inputSchema: z.object({ value: z.string() }) }, async ({ value }) => ({ content: [{ type: 'text', text: value }] }));
    await upstream.connect(serverTransport);
    const host = new McpServer({ name: 'shutdown-host', version: '1.0.0' });
    const lifecycle = new HostLifecycle();
    const config: ManagerConfig = { version: 1, mcpServers: { fixture: { transport: 'streamable-http', enabled: true, url: 'https://mcp.example.test/mcp', headers: {}, headerSecretRefs: {} } } };
    const manager = new McpServerManager(host, { loadConfig: async () => structuredClone(config), createTransport: async () => clientTransport }, lifecycle);
    await withOperation(async (_signal, operation) => { await manager.start('fixture', operation); });
    await expect(lifecycle.shutdown(async () => { await host.close(); }, 2_000)).resolves.toEqual({ forced: false });
    await withOperation(async (_signal, operation) => { await expect(manager.status('fixture', operation)).resolves.toMatchObject({ state: 'stopped' }); });
    await upstream.close().catch(() => undefined);
  });

  it('blocks private-network HTTP targets, URL credentials, query secrets and insecure headers', async () => {
    await expect(validateMcpHttpEndpoint('http://10.0.0.8/mcp')).rejects.toMatchObject({ code: 'MCP_HTTP_REQUIRES_HTTPS' });
    await expect(validateMcpHttpEndpoint('https://127.0.0.1/mcp')).rejects.toMatchObject({ code: 'MCP_HTTP_PRIVATE_ADDRESS_BLOCKED' });
    await expect(validateMcpHttpEndpoint('https://user:pass@example.com/mcp')).rejects.toMatchObject({ code: 'MCP_HTTP_URL_INVALID' });
    await expect(validateMcpHttpEndpoint('https://example.com/mcp?token=secret')).rejects.toMatchObject({ code: 'MCP_HTTP_URL_INVALID' });
    await expect(validateMcpHttpEndpoint('http://127.0.0.1:8123/mcp')).resolves.toBeInstanceOf(URL);
    await expect(validateMcpHttpEndpoint('https://192.0.2.10/mcp')).rejects.toMatchObject({ code: 'MCP_HTTP_PRIVATE_ADDRESS_BLOCKED' });
    await expect(validateMcpHttpEndpoint('https://[fc00::1]/mcp')).rejects.toMatchObject({ code: 'MCP_HTTP_PRIVATE_ADDRESS_BLOCKED' });
    expect(mcpServerConfigSchema.safeParse({
      transport: 'streamable-http', enabled: false, url: 'https://mcp.example.test/mcp',
      headers: { Authorization: 'Bearer plaintext' }, headerSecretRefs: {}
    }).success).toBe(false);
    expect(mcpServerConfigSchema.safeParse({
      transport: 'stdio', command: 'node', args: [], env: { OPENAI_API_KEY: 'plaintext' }
    }).success).toBe(false);
    expect(mcpServerConfigSchema.safeParse({
      transport: 'stdio', command: 'node', args: [],
      secretRefs: { OPENAI_API_KEY: 'RCommander-MCP-fixture-OPENAI_API_KEY' }
    }).success).toBe(false);
  });

  it('requires server-scoped Credential Manager targets and scrubs inherited host secrets', async () => {
    let config: ManagerConfig = { version: 1, mcpServers: {} };
    const host = new McpServer({ name: 'manager-config-test', version: '1.0.0' });
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config),
      saveConfig: async (next) => { config = structuredClone(next); }
    });
    await expect(manager.configure('serena', {
      transport: 'stdio', command: 'node', args: [],
      secretRefs: { SERENA_TOKEN: 'RCommander-MCP-context7-SERENA_TOKEN' }
    })).rejects.toMatchObject({ code: 'MCP_CREDENTIAL_REFERENCE_MISMATCH' });
    const parsed = mcpServerConfigSchema.parse({ transport: 'stdio', command: 'node', args: [] });
    if (parsed.transport !== 'stdio') throw new Error('Expected stdio configuration.');
    const childEnv = buildMcpChildEnvironment(parsed, {
      CONTROL_PLANE_API_KEY: 'host-secret', OPENAI_API_KEY: 'host-secret', GITHUB_TOKEN: 'host-secret',
      CONTEXT7_API_KEY: 'explicit-secret-reference'
    });
    expect(childEnv.CONTROL_PLANE_API_KEY).toBeUndefined();
    expect(childEnv.OPENAI_API_KEY).toBeUndefined();
    expect(childEnv.GITHUB_TOKEN).toBeUndefined();
    expect(childEnv.CONTEXT7_API_KEY).toBe('explicit-secret-reference');
    expect(mcpProxyToolName('serena', 'find-symbol')).toBe('mcp_serena__find-symbol');
    expect(mcpProxyToolName('serena', 'find symbol')).toBe('mcp_serena__find_symbol');
    await host.close().catch(() => undefined);
  });
});
