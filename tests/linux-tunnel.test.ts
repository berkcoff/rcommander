import { describe, expect, it } from 'vitest';
import { isLinuxTunnelRuntimeReady } from '../src/tunnel/linux.js';

describe('Linux Tunnel Client runtime readiness contract', () => {
  it('requires the managed process, health endpoint and ready endpoint to pass', () => {
    expect(isLinuxTunnelRuntimeReady({ process_running: true, healthy: true, ready: true })).toBe(true);
    expect(isLinuxTunnelRuntimeReady({ process_running: false, healthy: true, ready: true })).toBe(false);
    expect(isLinuxTunnelRuntimeReady({ process_running: true, healthy: false, ready: true })).toBe(false);
    expect(isLinuxTunnelRuntimeReady({ process_running: true, healthy: true, ready: false })).toBe(false);
    expect(isLinuxTunnelRuntimeReady({ runtime_state: 'running' })).toBe(false);
  });
});
