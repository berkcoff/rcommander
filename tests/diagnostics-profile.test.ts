import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectManagedTunnelProfile } from '../src/diagnostics.js';

const roots: string[] = [];
async function fixture(profile: unknown): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rcommander-tunnel-profile-'));
  roots.push(root);
  const directory = path.join(root, process.platform === 'linux' ? 'tunnel-client' : path.join('config', 'tunnel-client'));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'zone-mcp-local.yaml');
  await writeFile(file, JSON.stringify(profile, null, 2), { mode: 0o600 });
  await chmod(file, 0o600);
  return root;
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

function profile(apiKey = 'env:CONTROL_PLANE_API_KEY', command = 'node /opt/rcommander/dist/index.js') {
  return {
    config_version: 1,
    control_plane: { base_url: 'https://api.openai.com', tunnel_id: 'tunnel_6b13f9ae3e6081919836cb8abe06efea', api_key: apiKey },
    mcp: { commands: [{ channel: 'main', command }] }
  };
}

describe('Tunnel Client generated JSON/YAML profile diagnostics', () => {
  it('accepts the official v0.0.23 control_plane/api_key and mcp.commands schema', async () => {
    const root = await fixture(profile());
    expect(await inspectManagedTunnelProfile(root)).toMatchObject({ state: 'READY' });
  });
  it('rejects literal credentials and non-RCommander commands', async () => {
    const badCredential = await fixture(profile('literal-secret'));
    expect(await inspectManagedTunnelProfile(badCredential)).toMatchObject({ state: 'BLOCKED' });
    const windowsCommand = await fixture(profile('env:CONTROL_PLANE_API_KEY', 'node C:\\Program Files\\RCommander\\dist\\index.js'));
    expect(await inspectManagedTunnelProfile(windowsCommand)).toMatchObject({ state: 'READY' });
    const badCommand = await fixture(profile('env:CONTROL_PLANE_API_KEY', 'bash -c whoami'));
    expect(await inspectManagedTunnelProfile(badCommand)).toMatchObject({ state: 'BLOCKED' });
  });
});
