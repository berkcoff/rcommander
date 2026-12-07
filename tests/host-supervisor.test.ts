import { describe, expect, it, vi } from 'vitest';
import {
  HostSupervisorError,
  LocalHostSupervisor,
  type HostSupervisorContext,
  type HostSupervisorStatus
} from '../src/host/supervisor.js';

const context: HostSupervisorContext = {
  location: {
    root: 'C:\\Users\\test\\AppData\\Local\\RCommander',
    localAppData: 'C:\\Users\\test\\AppData\\Local',
    userSid: 'S-1-5-21-100-200-300-1001'
  },
  installationId: 'a8d7a70c-36bd-4b89-9d31-85d5d3b88a11',
  port: 32145
};

const ready: HostSupervisorStatus = {
  state: 'READY',
  installationId: context.installationId,
  supervisorPid: 1001,
  hostPid: 1002,
  hostInstanceId: 'c4b26e90f5ef4c71955bbfd2e17a5b88',
  generation: 'bd1ef4eaf3c247f0a197dff7e9fdb812',
  endpoint: 'http://127.0.0.1:32145/mcp',
  port: 32145
};

function json(value: unknown): string {
  return JSON.stringify(value);
}

describe('local Host supervisor client', () => {
  it('parses a verified READY status', async () => {
    const runScript = vi.fn(async () => json(ready));
    const launchSupervisor = vi.fn(async () => undefined);
    const supervisor = new LocalHostSupervisor({ runScript, launchSupervisor });
    await expect(supervisor.status(context)).resolves.toEqual(ready);
    expect(runScript).toHaveBeenCalledWith('status', context, 0);
  });

  it('starts a new supervisor to reconcile a stale rendezvous and waits for READY', async () => {
    const states = [
      { state: 'STALE', detail: 'Rendezvous references stopped processes.' },
      { state: 'STARTING' },
      ready
    ];
    const runScript = vi.fn(async () => json(states.shift() ?? ready));
    const launchSupervisor = vi.fn(async () => undefined);
    const sleep = vi.fn(async () => undefined);
    const supervisor = new LocalHostSupervisor({ runScript, launchSupervisor, sleep });

    await expect(supervisor.start(context)).resolves.toEqual(ready);
    expect(launchSupervisor).toHaveBeenCalledOnce();
    expect(runScript).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('does not start when status reports a blocked or stopping state', async () => {
    for (const state of ['BLOCKED', 'STOPPING'] as const) {
      const runScript = vi.fn(async () => json({ state, detail: 'Protected state prevents automatic start.' }));
      const launchSupervisor = vi.fn(async () => undefined);
      const supervisor = new LocalHostSupervisor({ runScript, launchSupervisor });
      await expect(supervisor.start(context)).rejects.toBeInstanceOf(HostSupervisorError);
      expect(launchSupervisor).not.toHaveBeenCalled();
    }
  });

  it('returns STOPPED from a protected stop request', async () => {
    const runScript = vi.fn(async () => json({ state: 'STOPPED' }));
    const launchSupervisor = vi.fn(async () => undefined);
    const supervisor = new LocalHostSupervisor({ runScript, launchSupervisor });
    await expect(supervisor.stop(context)).resolves.toEqual({ state: 'STOPPED' });
    expect(runScript).toHaveBeenCalledWith('stop', context, 0);
  });

  it('fails closed on malformed supervisor status JSON', async () => {
    const runScript = vi.fn(async () => '{"state":"READY","hostPid":"not-a-pid"}');
    const launchSupervisor = vi.fn(async () => undefined);
    const supervisor = new LocalHostSupervisor({ runScript, launchSupervisor });
    await expect(supervisor.status(context)).rejects.toMatchObject({
      code: 'HOST_SUPERVISOR_INVALID_RESPONSE'
    });
  });
});