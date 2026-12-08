import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { McpServerManager, type ManagerConfig } from '../src/mcp-manager.js';
import { RCOMMANDER_VERSION } from '../src/version.js';

const enabled = process.env.RCOMMANDER_EXTERNAL_MCP_TESTS === '1';
const root = process.cwd();
const node = process.execPath;
const globalModules = join(process.env.APPDATA ?? '', 'npm', 'node_modules');
const sequentialEntry = join(globalModules, '@modelcontextprotocol', 'server-sequential-thinking', 'dist', 'index.js');
const context7Entry = join(globalModules, '@upstash', 'context7-mcp', 'dist', 'index.js');
const serenaExe = join(process.env.USERPROFILE ?? '', '.local', 'bin', 'serena.exe');

async function runUpstream(
  id: string,
  config: ManagerConfig['mcpServers'][string],
  verify: (client: Client, tools: Array<{ name: string }>) => Promise<void>
): Promise<void> {
  const host = new McpServer({ name: 'rcommander-external-acceptance', version: RCOMMANDER_VERSION });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'rcommander-external-acceptance-client', version: '1.0.0' });
  const managerConfig: ManagerConfig = { version: 1, mcpServers: { [id]: config } };
  const manager = new McpServerManager(host, { loadConfig: async () => structuredClone(managerConfig) });
  const operation = createOperationContext({ timeoutMs: 90_000 });
  await host.connect(serverTransport);
  await client.connect(clientTransport);
  let started = false;
  try {
    const result = await manager.start(id, operation.context) as { state: string; toolCount: number };
    started = true;
    expect(result.state).toBe('running');
    expect(result.toolCount).toBeGreaterThan(0);
    const listed = await client.listTools();
    const tools = listed.tools.map((tool) => ({ name: tool.name }));
    await verify(client, tools);
  } finally {
    if (started) await manager.stop(id, operation.context).catch(() => undefined);
    await manager.shutdown().catch(() => undefined);
    operation.dispose();
    await client.close().catch(() => undefined);
    await host.close().catch(() => undefined);
  }
}

describe.skipIf(!enabled)('installed third-party MCP integrations (opt-in; no package installation)', () => {
  it('discovers and invokes Sequential Thinking through a namespaced proxy', async () => {
    expect(existsSync(sequentialEntry)).toBe(true);
    await runUpstream('sequential-thinking', {
      transport: 'stdio', enabled: true, command: node, args: [sequentialEntry], cwd: root, env: {}, secretRefs: {}
    }, async (client, tools) => {
      const name = 'mcp_sequential-thinking__sequentialthinking';
      expect(tools.some((tool) => tool.name === name)).toBe(true);
      const result = await client.callTool({ name, arguments: {
        thought: 'This is a read-only MCP aggregation acceptance check.',
        nextThoughtNeeded: false, thoughtNumber: 1, totalThoughts: 1
      } });
      expect(result.isError).not.toBe(true);
      expect(result.content.some((item) => item.type === 'text')).toBe(true);
    });
  }, 120_000);

  it('discovers Context7 and performs a documentation lookup through namespaced proxies', async () => {
    expect(existsSync(context7Entry)).toBe(true);
    await runUpstream('context7', {
      transport: 'stdio', enabled: true, command: node, args: [context7Entry], cwd: root, env: {}, secretRefs: {}
    }, async (client, tools) => {
      const resolveName = 'mcp_context7__resolve-library-id';
      const queryName = 'mcp_context7__query-docs';
      expect(tools.some((tool) => tool.name === resolveName)).toBe(true);
      expect(tools.some((tool) => tool.name === queryName)).toBe(true);
      const resolved = await client.callTool({ name: resolveName, arguments: { libraryName: 'React', query: 'React useState hook documentation' } });
      expect(resolved.isError).not.toBe(true);
      const docs = await client.callTool({ name: queryName, arguments: { libraryId: '/facebook/react', query: 'useState hook usage', language: 'typescript' } });
      expect(docs.isError).not.toBe(true);
      expect(docs.content.some((item) => item.type === 'text')).toBe(true);
    });
  }, 120_000);

  it('discovers Serena and runs a symbol overview against this repository', async () => {
    expect(existsSync(serenaExe)).toBe(true);
    await runUpstream('serena', {
      transport: 'stdio', enabled: true, command: serenaExe,
      args: ['start-mcp-server', '--project', root, '--context', 'desktop-app', '--agent-interface', 'tools',
        '--enable-web-dashboard', 'false', '--open-web-dashboard', 'false', '--enable-gui-log-window', 'false', '--log-level', 'ERROR'],
      cwd: root, env: {}, secretRefs: {}
    }, async (client, tools) => {
      const name = 'mcp_serena__get_symbols_overview';
      expect(tools.some((tool) => tool.name === name)).toBe(true);
      const result = await client.callTool({ name, arguments: { relative_path: 'src/mcp-manager.ts' } });
      expect(result.isError).not.toBe(true);
      expect(result.content.some((item) => item.type === 'text')).toBe(true);
    });
  }, 120_000);
});
