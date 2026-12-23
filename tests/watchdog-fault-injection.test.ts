import { describe, expect, it, vi } from 'vitest';
import { type NetworkReachability, type TunnelHealthSnapshot, type TunnelProcessState, type WatchdogAdapter } from '../src/watchdog/contracts.js';
import { TunnelWatchdog } from '../src/watchdog/watchdog.js';

function healthyHealth(at: number): TunnelHealthSnapshot {
  const stamp = new Date(at).toISOString();
  return {
    schema_version: 1, live: true, ready: true, snapshot_at: stamp,
    runtime: { lifecycle: 'running', instance_id: 'fault-injection-fixture', version: '0.0.23-test' },
    components: { 'control-plane': { status: 'ok', state: 'polling', details: { last_success: stamp, consecutive_failures: 0 } } }
  };
}

function fixture(options: {
  network?: NetworkReachability;
  process?: TunnelProcessState;
  healthInitially?: boolean;
  restartFails?: boolean;
  restartRestores?: boolean;
} = {}) {
  let clock = Date.now();
  let network = options.network ?? 'REACHABLE';
  let process = options.process ?? 'RUNNING';
  let healthy = options.healthInitially ?? true;
  const restartFails = options.restartFails ?? false;
  const restartRestores = options.restartRestores ?? true;
  const restartTunnel = vi.fn(async () => {
    if (restartFails) throw new Error('injected restart failure');
    if (restartRestores) healthy = true;
    process = 'RUNNING';
  });
  const adapter: WatchdogAdapter = {
    probeNetwork: vi.fn(async () => network),
    inspectProcess: vi.fn(async () => process),
    readHealth: vi.fn(async () => healthy ? healthyHealth(clock) : undefined),
    restartTunnel,
    now: () => clock,
    sleep: async () => undefined,
    emit: vi.fn()
  };
  return {
    adapter, restartTunnel,
    setNetwork(value: NetworkReachability) { network = value; },
    setProcess(value: TunnelProcessState) { process = value; },
    setHealthy(value: boolean) { healthy = value; },
    advance(ms: number) { clock += ms; },
    clock: () => clock
  };
}

describe('Windows Watchdog fault-injection scenarios (isolated adapter)', () => {
  it('does not restart during a network outage, even after repeated checks', async () => {
    const f = fixture({ network: 'UNREACHABLE', healthInitially: false });
    const watchdog = new TunnelWatchdog(f.adapter);
    for (let i = 0; i < 6; i += 1) { await watchdog.tick(); f.advance(30_000); }
    expect(f.restartTunnel).not.toHaveBeenCalled();
    expect(watchdog.lastObservation?.state).toBe('NETWORK_UNAVAILABLE');
  });

  it('restarts after three consecutive local health failures and returns healthy on the next probe', async () => {
    const f = fixture({ healthInitially: false });
    const watchdog = new TunnelWatchdog(f.adapter);
    await watchdog.tick(); f.advance(30_000);
    await watchdog.tick(); f.advance(30_000);
    const recovery = await watchdog.tick();
    expect(f.restartTunnel).toHaveBeenCalledOnce();
    expect(f.adapter.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'restart-succeeded' }));
    expect(recovery.state).toBe('TUNNEL_UNREACHABLE');
    f.advance(30_000);
    const healthy = await watchdog.tick();
    expect(healthy.state).toBe('HEALTHY');
    expect(healthy.consecutiveFailures).toBe(0);
  });

  it('does not restart when the managed process identity is unknown or unmanaged', async () => {
    const f = fixture({ process: 'UNKNOWN', healthInitially: false });
    const watchdog = new TunnelWatchdog(f.adapter);
    for (let i = 0; i < 6; i += 1) { await watchdog.tick(); f.advance(30_000); }
    expect(f.restartTunnel).not.toHaveBeenCalled();
    expect(watchdog.lastObservation?.state).toBe('BLOCKED');
    f.setProcess('UNMANAGED');
    await watchdog.tick();
    expect(f.restartTunnel).not.toHaveBeenCalled();
  });

  it('recovers a stopped managed process after the failure threshold', async () => {
    const f = fixture({ process: 'STOPPED', healthInitially: false });
    const watchdog = new TunnelWatchdog(f.adapter);
    await watchdog.tick(); f.advance(30_000);
    await watchdog.tick(); f.advance(30_000);
    await watchdog.tick();
    expect(f.restartTunnel).toHaveBeenCalledOnce();
    expect(f.adapter.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'restart-succeeded' }));
  });

  it('enforces the rolling restart limit across repeated failures', async () => {
    const f = fixture({ healthInitially: false, restartRestores: false });
    const watchdog = new TunnelWatchdog(f.adapter);
    for (let cycle = 0; cycle < 4; cycle += 1) {
      await watchdog.tick(); f.advance(30_000);
      await watchdog.tick(); f.advance(30_000);
      await watchdog.tick(); f.advance(30_000);
    }
    expect(f.restartTunnel).toHaveBeenCalledTimes(3);
    expect(watchdog.lastObservation?.restartCountInWindow).toBe(3);
    expect(watchdog.lastObservation?.consecutiveFailures).toBeGreaterThanOrEqual(3);
  });

  it('records a failed restart without exposing the injected error', async () => {
    const f = fixture({ healthInitially: false, restartFails: true });
    const watchdog = new TunnelWatchdog(f.adapter);
    await watchdog.tick(); f.advance(30_000);
    await watchdog.tick(); f.advance(30_000);
    await watchdog.tick();
    const events = vi.mocked(f.adapter.emit).mock.calls.map(([event]) => event);
    expect(events.some((event) => event.type === 'restart-failed')).toBe(true);
    expect(JSON.stringify(events)).not.toContain('injected restart failure');
  });
});
