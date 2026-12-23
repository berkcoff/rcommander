import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_WATCHDOG_CONFIG, type TunnelHealthSnapshot, type WatchdogAdapter, type WatchdogProbe } from '../src/watchdog/contracts.js';
import { evaluateTunnelHealth, parseTunnelHealth } from '../src/watchdog/health.js';
import { decideRecovery } from '../src/watchdog/policy.js';
import { TunnelWatchdog } from '../src/watchdog/watchdog.js';

const now = Date.parse('2026-12-23T12:00:00.000Z');
function healthyHealth(): TunnelHealthSnapshot {
  return {
    schema_version: 1, live: true, ready: true, snapshot_at: new Date(now).toISOString(),
    runtime: { lifecycle: 'running', instance_id: 'fixture', version: '0.0.23' },
    components: { 'control-plane': { status: 'ok', state: 'polling', details: { last_success: new Date(now).toISOString(), consecutive_failures: 0 } } }
  };
}
function probe(overrides: Omit<Partial<WatchdogProbe>, 'health'> & { health?: TunnelHealthSnapshot | undefined } = {}) {
  return { network: 'REACHABLE' as const, process: 'RUNNING' as const, health: healthyHealth(), observedAt: now, ...overrides };
}

describe('Tunnel Client health parsing and evaluation', () => {
  it('accepts the health response and copies only safe, allowlisted fields', () => {
    const parsed = parseTunnelHealth({ ...healthyHealth(), unexpected: 'ignored', components: { 'control-plane': { status: 'ok', state: 'polling', details: { last_success: new Date(now).toISOString(), consecutive_failures: 0, api_key: 'never-copy' } } } });
    expect(parsed?.components?.['control-plane']?.details?.consecutive_failures).toBe(0);
    expect(JSON.stringify(parsed)).not.toContain('never-copy');
    expect(parseTunnelHealth({ ...healthyHealth(), components: { 'control-plane': { status: 'ok', state: 'polling', details: { last_success: new Date(now).toISOString(), consecutive_failures: -1 } } } })).toBeUndefined();
  });
  it('rejects malformed health payloads', () => { expect(parseTunnelHealth({ live: true })).toBeUndefined(); });
  it('requires live, ready and a fresh successful control-plane poll', () => {
    expect(evaluateTunnelHealth(probe(), DEFAULT_WATCHDOG_CONFIG).state).toBe('HEALTHY');
    expect(evaluateTunnelHealth(probe({ network: 'UNREACHABLE' }), DEFAULT_WATCHDOG_CONFIG).state).toBe('NETWORK_UNAVAILABLE');
    expect(evaluateTunnelHealth(probe({ health: undefined }), DEFAULT_WATCHDOG_CONFIG).state).toBe('TUNNEL_UNREACHABLE');
    expect(evaluateTunnelHealth(probe({ process: 'STOPPED' }), DEFAULT_WATCHDOG_CONFIG).state).toBe('CLIENT_STOPPED');
    expect(evaluateTunnelHealth(probe({ process: 'UNMANAGED' }), DEFAULT_WATCHDOG_CONFIG).state).toBe('BLOCKED');
    expect(evaluateTunnelHealth(probe({ health: { ...healthyHealth(), ready: false } }), DEFAULT_WATCHDOG_CONFIG).state).toBe('TUNNEL_UNREACHABLE');
    expect(evaluateTunnelHealth(probe({ health: { ...healthyHealth(), components: { 'control-plane': { status: 'error', state: 'backoff' } } } }), DEFAULT_WATCHDOG_CONFIG).state).toBe('TUNNEL_UNREACHABLE');
  });
  it('treats a stale control-plane success timestamp as unreachable', () => {
    const stale = healthyHealth();
    stale.components!['control-plane']!.details!.last_success = new Date(now - 300_000).toISOString();
    expect(evaluateTunnelHealth(probe({ health: stale }), DEFAULT_WATCHDOG_CONFIG).state).toBe('TUNNEL_UNREACHABLE');
  });
});

describe('Watchdog recovery policy', () => {
  it('waits for the configured failure threshold before restarting', () => {
    const first = decideRecovery({ consecutiveFailures: 0, restartTimestamps: [] }, 'TUNNEL_UNREACHABLE', now, DEFAULT_WATCHDOG_CONFIG);
    const second = decideRecovery(first.nextState, 'TUNNEL_UNREACHABLE', now + 30_000, DEFAULT_WATCHDOG_CONFIG);
    const third = decideRecovery(second.nextState, 'TUNNEL_UNREACHABLE', now + 60_000, DEFAULT_WATCHDOG_CONFIG);
    expect([first.action, second.action, third.action]).toEqual(['wait', 'wait', 'restart']);
  });
  it('never restarts while the network is unavailable or process identity is blocked', () => {
    const state = { consecutiveFailures: 2, restartTimestamps: [] };
    expect(decideRecovery(state, 'NETWORK_UNAVAILABLE', now, DEFAULT_WATCHDOG_CONFIG).action).toBe('wait');
    expect(decideRecovery(state, 'BLOCKED', now, DEFAULT_WATCHDOG_CONFIG).action).toBe('wait');
  });
  it('enforces rolling restart limits', () => {
    const state = { consecutiveFailures: 2, restartTimestamps: [now - 1000, now - 500] };
    expect(decideRecovery(state, 'TUNNEL_UNREACHABLE', now, DEFAULT_WATCHDOG_CONFIG).action).toBe('restart');
    const limited = { consecutiveFailures: 2, restartTimestamps: [now - 1000, now - 500, now - 100] };
    expect(decideRecovery(limited, 'TUNNEL_UNREACHABLE', now, DEFAULT_WATCHDOG_CONFIG).action).toBe('wait');
  });
});

describe('TunnelWatchdog orchestration', () => {
  it('probes network, process and health and restarts only after repeated failure', async () => {
    let clock = now;
    let healthy = false;
    const restartTunnel = vi.fn(async () => { healthy = true; });
    const adapter: WatchdogAdapter = {
      probeNetwork: vi.fn(async () => 'REACHABLE' as const),
      inspectProcess: vi.fn(async () => 'RUNNING' as const),
      readHealth: vi.fn(async () => healthy ? healthyHealth() : undefined),
      restartTunnel, now: () => clock, sleep: async () => undefined, emit: vi.fn()
    };
    const watchdog = new TunnelWatchdog(adapter);
    await watchdog.tick();
    clock += 30_000;
    await watchdog.tick();
    clock += 30_000;
    const result = await watchdog.tick();
    expect(restartTunnel).toHaveBeenCalledOnce();
    expect(result.state).toBe('TUNNEL_UNREACHABLE');
    expect(adapter.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'restart-succeeded' }));
    const failureEvents = vi.mocked(adapter.emit).mock.calls.filter(([event]) => event.type === 'failure-detected');
    expect(failureEvents).toHaveLength(1);
  });
});
