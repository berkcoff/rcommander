# Official MCP TypeScript SDK v2 — Baseline

## Source of truth

- Official repository: https://github.com/modelcontextprotocol/typescript-sdk
- v2 docs: https://ts.sdk.modelcontextprotocol.io/v2/
- Packages: `@modelcontextprotocol/server`, `@modelcontextprotocol/client`.

The official repository's `main` branch is the v2 line. New development must not use the legacy v1 package `@modelcontextprotocol/sdk`.

## Verified npm versions (Stage 1 bootstrap)

| Package | Version |
|---|---:|
| `@modelcontextprotocol/server` | 2.4.0 |
| `@modelcontextprotocol/client` | 2.4.0 |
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

No HTTP framework adapter is required for stdio bootstrap. Add an official adapter only when implementing a real HTTP transport. Tunnel work remains a later gated stage.

## References

- Official SDK repository and v2 package overview.
- Official v2 first-server guide.
- Official v2 client connection guide.
