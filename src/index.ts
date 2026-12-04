import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createZoneMcpServer } from './mcp-server.js';

await serveStdio(createZoneMcpServer);
