import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinuxSecretServiceProvider, parseSecretCollectionLockedProperty } from '../src/secrets/linux.js';
import { SecretProviderError } from '../src/secrets/contracts.js';

afterEach(() => vi.unstubAllEnvs());

describe('Secret Service D-Bus property parsing', () => {
  it('accepts the trailing comma emitted by gdbus for boolean variants', () => {
    expect(parseSecretCollectionLockedProperty('(<true>,)')).toBe('locked');
    expect(parseSecretCollectionLockedProperty('(<false>,)')).toBe('unlocked');
    expect(parseSecretCollectionLockedProperty('(<false>)')).toBe('unlocked');
    expect(parseSecretCollectionLockedProperty('unexpected')).toBe('unknown');
  });
});

describe.runIf(process.platform === 'linux')('Linux Secret Service provider', () => {
  it('fails closed when a user D-Bus session bus is absent', async () => {
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', '');
    const provider = new LinuxSecretServiceProvider();
    await expect(provider.read('RCommander-MCP-test-API_KEY', 'mcp-server')).rejects.toMatchObject({
      code: 'SECRET_STORE_UNAVAILABLE'
    });
    await expect(provider.store('RCommander-MCP-test-API_KEY', 'mcp-server', 'not-for-argv')).rejects.toMatchObject({
      code: 'SECRET_STORE_UNAVAILABLE'
    });
    expect(await provider.inspect('runtime')).toMatchObject({
      state: 'unavailable',
      reasonCode: 'DBUS_SESSION_BUS_UNAVAILABLE'
    });
  });

  it('rejects targets outside the exact runtime and MCP server allowlists', async () => {
    const provider = new LinuxSecretServiceProvider();
    await expect(provider.read('unrelated-secret', 'mcp-server')).rejects.toMatchObject({
      code: 'SECRET_TARGET_INVALID'
    });
    await expect(provider.delete('ZoneMCP-OpenAI-Tunnel-RuntimeKey-extra', 'runtime')).rejects.toMatchObject({
      code: 'SECRET_TARGET_INVALID'
    });
  });

  it('reports a typed status without exposing secret material', async () => {
    const provider = new LinuxSecretServiceProvider();
    const status = await provider.inspect('runtime');
    expect(['available', 'unavailable', 'locked', 'unknown']).toContain(status.state);
    expect(status.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(status).not.toHaveProperty('secret');
  });
  it('fails closed when the default collection state cannot be verified', async () => {
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'unix:path=/tmp/rcommander-test-bus');
    const provider = new LinuxSecretServiceProvider(async () => 'unknown');
    expect(await provider.inspect('runtime')).toMatchObject({ state: 'unknown', reasonCode: 'SECRET_COLLECTION_STATE_UNKNOWN' });
    await expect(provider.read('ZoneMCP-OpenAI-Tunnel-RuntimeKey', 'runtime')).rejects.toMatchObject({ code: 'SECRET_STORE_STATE_UNKNOWN' });
    await expect(provider.store('ZoneMCP-OpenAI-Tunnel-RuntimeKey', 'runtime', 'not-for-argv')).rejects.toMatchObject({ code: 'SECRET_STORE_STATE_UNKNOWN' });
    await expect(provider.delete('ZoneMCP-OpenAI-Tunnel-RuntimeKey', 'runtime')).rejects.toMatchObject({ code: 'SECRET_STORE_STATE_UNKNOWN' });
  });

  it('distinguishes a locked default collection and blocks secret operations', async () => {
    vi.stubEnv('DBUS_SESSION_BUS_ADDRESS', 'unix:path=/tmp/rcommander-test-bus');
    const provider = new LinuxSecretServiceProvider(async () => 'locked');
    expect(await provider.inspect('runtime')).toMatchObject({ state: 'locked', reasonCode: 'SECRET_STORE_LOCKED' });
    await expect(provider.read('ZoneMCP-OpenAI-Tunnel-RuntimeKey', 'runtime')).rejects.toMatchObject({
      code: 'SECRET_STORE_LOCKED'
    });
    await expect(provider.store('ZoneMCP-OpenAI-Tunnel-RuntimeKey', 'runtime', 'not-for-argv')).rejects.toMatchObject({
      code: 'SECRET_STORE_LOCKED'
    });
  });

});
