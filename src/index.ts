import './security/sanitize-runtime-env.js';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createRCommanderServer } from './mcp-server.js';
import { HostLifecycle } from './operations/host-lifecycle.js';

const lifecycle = new HostLifecycle();
const handle = serveStdio(async () => {
  const server = createRCommanderServer(lifecycle);
  await lifecycle.startup();
  return server;
}, {
  onerror(error) {
    // Never write diagnostics to stdout: it is reserved for MCP framing.
    process.stderr.write('RCommander stdio transport error: ' + error.name + '\n');
  }
});
let shutdownPromise: Promise<void> | undefined;

function shutdown(): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = lifecycle.shutdown(() => handle.close()).then(({ forced }) => {
    process.stdin.pause();
    process.stdin.destroy();
    if (forced) {
      process.stderr.write('RCommander Host exceeded its 10-second shutdown grace; terminating without replay.\n');
      process.exit(1);
    }
  }).catch(() => {
    process.stderr.write('RCommander Host shutdown failed; terminating without replay.\n');
    process.exit(1);
  });
  return shutdownPromise;
}

process.once('SIGINT', () => { void shutdown(); });
process.once('SIGTERM', () => { void shutdown(); });
process.once('SIGBREAK', () => { void shutdown(); });
process.stdin.once('end', () => { void shutdown(); });
