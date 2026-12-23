import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createRCommanderHttpHost } from '../src/http.js';
import { RCOMMANDER_VERSION } from '../src/version.js';

describe('loopback Streamable HTTP host', () => {
  let host: ReturnType<typeof createRCommanderHttpHost> | undefined;

  afterEach(async () => {
    if (host) {
      await host.close();
      host = undefined;
    }
  });

  async function startHost(): Promise<URL> {
    host = createRCommanderHttpHost(0);
    host.server.listen(0, '127.0.0.1');
    await once(host.server, 'listening');

    const address = host.server.address() as AddressInfo;
    expect(address.address).toBe('127.0.0.1');
    return new URL(`http://127.0.0.1:${address.port}/mcp`);
  }

  function requestWithHostHeader(endpoint: URL, hostHeader: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const request = httpRequest({
        hostname: endpoint.hostname,
        port: Number(endpoint.port),
        path: endpoint.pathname,
        method: 'POST',
        headers: {
          host: hostHeader,
          'content-type': 'application/json'
        }
      }, (response) => {
        response.resume();
        response.once('end', () => resolve(response.statusCode ?? 0));
      });

      request.once('error', reject);
      request.end('{}');
    });
  }

  it.skipIf(process.platform !== 'win32')('serves the local filesystem and PowerShell tool surface over the official Streamable HTTP client', async () => {
    const endpoint = await startHost();
    const client = new Client({
      name: 'rcommander-http-test-client',
      version: RCOMMANDER_VERSION
    });
    const transport = new StreamableHTTPClientTransport(endpoint);

    try {
      await client.connect(transport);

      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name)).toEqual(['system_info', 'fs_list', 'fs_search', 'powershell_execute', 'fs_read', 'fs_write', 'fs_stat', 'fs_move', 'fs_delete', 'fs_hash', 'process_list', 'process_details', 'process_start', 'process_wait', 'process_terminate', 'resource_cpu', 'resource_memory', 'resource_storage', 'resource_network_interfaces', 'resource_network_connections', 'service_list', 'service_details', 'environment_list', 'environment_get', 'service_control', 'environment_set', 'environment_delete', 'system_config', 'git_status', 'git_diff', 'git_log', 'git_branch_list', 'git_branch_create', 'git_branch_switch', 'git_branch_delete', 'git_stage', 'git_unstage', 'git_commit', 'dev_environment', 'dev_project_scripts', 'dev_run_script', 'package_manager_discover', 'npm_package_list', 'npm_package_install', 'npm_package_remove', 'npm_package_update', 'npm_package_outdated', 'choco_package_list', 'choco_package_install', 'choco_package_upgrade', 'choco_package_uninstall', 'desktop_monitors', 'desktop_windows', 'desktop_screenshot', 'desktop_window_focus', 'desktop_window_control', 'desktop_mouse', 'desktop_keyboard', 'mcp_server_list', 'mcp_server_configure', 'mcp_server_enable', 'mcp_server_disable', 'mcp_server_remove', 'mcp_server_start', 'mcp_server_stop', 'mcp_server_restart', 'mcp_server_status', 'mcp_server_refresh', 'mcp_server_tools_list', 'mcp_server_tool_call', 'prompt_list', 'prompt_get', 'prompt_create', 'prompt_update', 'prompt_set_enabled', 'prompt_delete', 'skill_list', 'skill_get', 'skill_create', 'skill_update', 'skill_set_enabled', 'skill_delete', 'ai_context_adapter_list', 'ai_context_render']);

      const result = await client.callTool({
        name: 'system_info',
        arguments: {}
      });
      const textBlock = result.content.find((item) => item.type === 'text');
      expect(textBlock?.type).toBe('text');

      if (!textBlock || textBlock.type !== 'text') {
        throw new Error('system_info did not return text content.');
      }

      const status = JSON.parse(textBlock.text) as {
        status?: string;
        service?: string;
        capabilities?: Record<string, boolean>;
      };

      expect(status.status).toBe('ok');
      expect(status.service).toBe('rcommander');
      expect(status.capabilities).toBeDefined();
      expect(status.capabilities?.filesystem).toBe(true);

      const listedFs = await client.callTool({ name: 'fs_list', arguments: { path: process.cwd() } });
      expect(listedFs.isError).not.toBe(true);
      const searchedFs = await client.callTool({ name: 'fs_search', arguments: { root: process.cwd(), query: 'package' } });
      expect(searchedFs.isError).not.toBe(true);
      const command = await client.callTool({ name: 'powershell_execute', arguments: { script: '$PSVersionTable.PSVersion.ToString()' } });
      expect(command.isError).not.toBe(true);
    } finally {
      await client.close();
    }
  });

  it('rejects browser requests with a non-local Origin header', async () => {
    const endpoint = await startHost();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        origin: 'https://untrusted.example',
        'content-type': 'application/json'
      },
      body: '{}'
    });

    expect(response.status).toBe(403);
  });

  it('rejects an unexpected Host header', async () => {
    const endpoint = await startHost();
    const status = await requestWithHostHeader(endpoint, 'evil.example');

    expect(status).toBe(403);
  });

  it('does not expose routes other than /mcp', async () => {
    const endpoint = await startHost();
    const response = await fetch(new URL('/admin', endpoint));

    expect(response.status).toBe(404);
  });
});
