import './security/sanitize-runtime-env.js';
import { createMcpHandler } from '@modelcontextprotocol/server';
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
  type NodeIncomingMessageLike
} from '@modelcontextprotocol/node';
import { createServer, type Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createRCommanderServer } from './mcp-server.js';

export const HTTP_HOST = '127.0.0.1';
export const DEFAULT_HTTP_PORT = 32145;
const MAX_HTTP_REQUEST_BYTES = 64 * 1024;

export interface RCommanderHttpHost {
  server: Server;
  close(): Promise<void>;
}

/**
 * Creates the loopback-only HTTP host. The MCP handler is stateless per
 * request, while this Node process remains the long-lived host process.
 *
 * Authentication is intentionally not wired yet: this endpoint exposes only
 * the harmless system_info tool and must remain loopback-only until the
 * external OAuth authorization server is selected and token verification is
 * implemented.
 */
export function createRCommanderHttpHost(port = DEFAULT_HTTP_PORT): RCommanderHttpHost {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError('HTTP port must be an integer between 0 and 65535.');
  }

  const handler = createMcpHandler(() => createRCommanderServer());
  const nodeHandler = toNodeHandler(handler, {
    maxRequestBodySize: MAX_HTTP_REQUEST_BYTES
  });
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();

  const server = createServer((request, response) => {
    if (!validateHost(request, response) || !validateOrigin(request, response)) {
      return;
    }

    let requestUrl: URL;
    try {
      requestUrl = new URL(request.url ?? '/', `http://${HTTP_HOST}`);
    } catch {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'invalid_request_url' }));
      return;
    }

    if (requestUrl.pathname !== '/mcp') {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'not_found' }));
      return;
    }

    if (!['GET', 'POST', 'DELETE'].includes(request.method ?? '')) {
      response.writeHead(405, {
        allow: 'GET, POST, DELETE',
        'content-type': 'application/json'
      });
      response.end(JSON.stringify({ error: 'method_not_allowed' }));
      return;
    }

    // Node's IncomingMessage has optional properties typed as `T | undefined`,
    // while the SDK adapter models them as optional properties; runtime shape matches.
    void nodeHandler(request as unknown as NodeIncomingMessageLike, response).catch((error: unknown) => {
      const errorType = error instanceof Error ? error.name : 'UnknownError';
      console.error('RCommander HTTP adapter error:', errorType);

      if (response.headersSent) {
        response.destroy();
        return;
      }

      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'internal_error' }));
    });
  });
  server.requestTimeout = 120_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 100;

  return {
    server,
    async close() {
      if (server.listening) {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        });
      }
      await handler.close();
    }
  };
}

function readConfiguredPort(): number {
  const raw = process.env.RCOMMANDER_HTTP_PORT;
  if (raw === undefined || raw.length === 0) return DEFAULT_HTTP_PORT;

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('RCOMMANDER_HTTP_PORT must be an integer between 1 and 65535.');
  }
  return port;
}

async function main(): Promise<void> {
  const port = readConfiguredPort();
  const host = createRCommanderHttpHost(port);

  host.server.on('error', (error) => {
    console.error('RCommander HTTP host failed:', error.message);
    process.exitCode = 1;
  });

  host.server.listen(port, HTTP_HOST, () => {
    const address = host.server.address();
    if (address && typeof address !== 'string') {
      console.log(`RCommander HTTP endpoint: http://${HTTP_HOST}:${address.port}/mcp`);
    }
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await host.close();
    } catch (error) {
      console.error('RCommander HTTP shutdown failed:', error);
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main().catch((error: unknown) => {
    console.error('RCommander HTTP startup failed:', error);
    process.exitCode = 1;
  });
}
