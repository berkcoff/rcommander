# Official MCP TypeScript SDK v2 — Baseline

## Source of truth

- Official repository: https://github.com/modelcontextprotocol/typescript-sdk
- v2 docs: https://ts.sdk.modelcontextprotocol.io/v2/
- Packages: `@modelcontextprotocol/server`, `@modelcontextprotocol/client`.

The official repository's `main` branch is the v2 line. New development must not use the legacy v1 package `@modelcontextprotocol/sdk`.

## Verified npm versions (Stage 1 bootstrap and T2 HTTP adapter)

| Package | Version |
|---|---:|
| `@modelcontextprotocol/server` | 2.4.0 |
| `@modelcontextprotocol/client` | 2.4.0 |
| `@modelcontextprotocol/node` | 2.1.2 |
| `typescript` | 6.0.3 |
| `zod` | 4.6.7 |
| `vitest` | 5.1.2 |
| `@types/node` | 26.6.11 |

These versions were observed in the npm registry and pinned in package.json/package-lock.json. They are a reproducible baseline, not a claim that they remain latest forever.

## Runtime and module conventions

- SDK v2 requires Node.js 20 or newer; current host Node.js 26.13.1 satisfies this.
- ESM is required by the SDK packages; set `"type": "module"`.
- Use TypeScript strict mode.
- SDK examples use Zod v4 imports such as `import * as z from 'zod/v4'`.
- TypeScript 6+ no longer auto-includes `@types/*`; set `compilerOptions.types = ["node"]`.

## Server API shape

```ts
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

function createServer(): McpServer {
  const server = new McpServer({ name: 'zone-mcp', version: '0.1.0' });
  server.registerTool(
    'system_info',
    {
      description: 'Return non-sensitive Zone MCP bootstrap status.',
      inputSchema: z.object({})
    },
    async () => ({
      content: [{ type: 'text', text: 'Zone MCP bootstrap is online.' }]
    })
  );
  return server;
}

await serveStdio(createServer);
```

Stdio stdout is the protocol stream: diagnostic logging must go to stderr only.

## Client API shape

```ts
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const client = new Client({ name: 'zone-mcp-smoke-client', version: '0.1.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['dist/index.js']
});

await client.connect(transport);
const tools = await client.listTools();
const result = await client.callTool({ name: 'system_info', arguments: {} });
await client.close();
```

The client must spawn the built server as a child process. Do not import server internals into the client smoke test; the purpose is to verify the actual MCP protocol handshake and tool round trip.

## Package selection

Required for Stage 1:
- `@modelcontextprotocol/server`
- `@modelcontextprotocol/client`
- `zod`
- `typescript`
- `@types/node`
- `vitest`

No HTTP framework adapter is required for stdio bootstrap. For the T2 Node HTTP entry point, `@modelcontextprotocol/node` 2.1.2 is pinned alongside server 2.4.0; its peer dependency accepts server `^2.4.0`. It supplies the official Node adapter and localhost Host/Origin validation helpers.

## Streamable HTTP API shape (SDK v2.4.0)

- `createMcpHandler(factory)` exposes a web-standard request handler. The current 2026-07-28 protocol path is stateless per request: the factory builds a fresh `McpServer` for each request.
- The Node process can still be the long-lived Host. Any authorization mode, activation generation, audit writer and other cross-request state must be held by Host-owned services shared by the factory, not by an individual `McpServer` instance.
- The current protocol revision does not use `Mcp-Session-Id`; do not bind ZM-012 session authorization to that header or to a ChatGPT conversation ID.
- `@modelcontextprotocol/node` provides `toNodeHandler`, `localhostHostValidation` and `localhostOriginValidation`. The Zone MCP HTTP entry point uses these helpers and binds only to `127.0.0.1`.
- The HTTP development endpoint currently exposes only `system_info`, has no OAuth and is not configured in Secure MCP Tunnel.
- The config schema accepts `stdio` and `http`, but startup currently uses explicit entry points (`dist/index.js` for stdio and `dist/http.js` for HTTP); configuration-driven transport selection is not implemented yet.

Tunnel work remains a later gated stage.

## References

- Official SDK repository and v2 package overview.
- Official v2 first-server guide.
- Official v2 client connection guide.
