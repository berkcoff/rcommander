import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { createServer } from 'node:http';

import * as z from 'zod/v4';
import { describe, expect, it } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { McpServerManager, type ManagerConfig } from '../src/mcp-manager.js';

describe('MCP Server Manager Streamable HTTP transport', () => {
  it('connects to a loopback Streamable HTTP server and proxies its tools', async () => {
    const httpServer = createServer(async (incoming, outgoing) => {
      const upstream = new McpServer({ name: 'http-fixture', version: '1.0.0' });
      const upstreamTransport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      try {
        upstream.registerTool('echo_http', {
          description: 'Echo a string over Streamable HTTP.',
          inputSchema: z.object({ text: z.string() })
        }, async ({ text }) => ({ content: [{ type: 'text', text }] }));
        await upstream.connect(upstreamTransport);
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
        const method = incoming.method ?? 'GET';
        const init: RequestInit & { duplex?: 'half' } = { method, headers };
        if (method !== 'GET' && method !== 'HEAD') {
          const chunks: Buffer[] = [];
          for await (const chunk of incoming) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          init.body = Buffer.concat(chunks);
        }
        const request = new Request(`http://${incoming.headers.host ?? '127.0.0.1'}${incoming.url ?? '/mcp'}`, init);
        const response = await upstreamTransport.handleRequest(request);
        const body = Buffer.from(await response.arrayBuffer());
        outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()));
        outgoing.end(body);
      } catch {
        outgoing.writeHead(500).end();
      } finally {
        await upstreamTransport.close().catch(() => undefined);
        await upstream.close().catch(() => undefined);
      }
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '::', resolve));
    const address = httpServer.address();
    if (!address || typeof address === 'string') throw new Error('HTTP fixture failed to bind.');

    const host = new McpServer({ name: 'zone-manager-http-host', version: '1.0.0' });
    const [hostClientTransport, hostServerTransport] = InMemoryTransport.createLinkedPair();
    let config: ManagerConfig = {
      version: 1,
      mcpServers: {
        httpfixture: { transport: 'streamable-http', enabled: true, url: `http://localhost:${address.port}/mcp`, headers: {}, headerSecretRefs: {} }
      }
    };
    const manager = new McpServerManager(host, {
      loadConfig: async () => structuredClone(config),
      saveConfig: async (next) => { config = structuredClone(next); }
    });
    await host.connect(hostServerTransport);
    const hostClient = new Client({ name: 'http-manager-test-client', version: '1.0.0' });
    await hostClient.connect(hostClientTransport);
    const operation = createOperationContext({ timeoutMs: 45_000 });
    try {
      const started = await manager.start('httpfixture', operation.context) as { state: string; toolCount: number };
      expect(started.state).toBe('running');
      expect(started.toolCount).toBe(1);
      const result = await hostClient.callTool({ name: 'mcp_httpfixture__echo_http', arguments: { text: 'streamable http works' } });
      expect(result.content).toEqual([{ type: 'text', text: 'streamable http works' }]);
      const stopped = await manager.stop('httpfixture', operation.context) as { state: string };
      expect(stopped.state).toBe('stopped');
      const tools = await hostClient.listTools();
      expect(tools.tools.map((tool) => tool.name)).not.toContain('mcp_httpfixture__echo_http');
    } finally {
      operation.dispose();
      await hostClient.close().catch(() => undefined);
      await host.close().catch(() => undefined);
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });
});
