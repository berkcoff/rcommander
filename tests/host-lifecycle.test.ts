import { describe, expect, it, vi } from 'vitest';
import { HostLifecycle, HostShuttingDownError } from '../src/operations/host-lifecycle.js';

describe('D6-C Host lifecycle', () => {
  it('runs startup hooks once and before shutdown cleanup', async () => {
    const lifecycle = new HostLifecycle();
    const order: string[] = [];
    const startup = vi.fn(async () => { order.push('startup'); });
    lifecycle.registerStartupHook(startup);
    await Promise.all([lifecycle.startup(), lifecycle.startup()]);
    expect(startup).toHaveBeenCalledOnce();
    await lifecycle.shutdown(async () => { order.push('transport'); }, 100);
    expect(order).toEqual(['startup', 'transport']);
  });

  it('waits for an in-flight startup hook before running shutdown cleanup', async () => {
    const lifecycle = new HostLifecycle();
    const order: string[] = [];
    let releaseStartup!: () => void;
    lifecycle.registerStartupHook(async () => {
      order.push('startup-begin');
      await new Promise<void>((resolve) => { releaseStartup = resolve; });
      order.push('startup-end');
    });
    const startup = lifecycle.startup();
    await Promise.resolve();
    const shutdown = lifecycle.shutdown(async () => { order.push('transport'); }, 500);
    releaseStartup();
    await startup;
    await expect(shutdown).resolves.toEqual({ forced: false });
    expect(order).toEqual(['startup-begin', 'startup-end', 'transport']);
  });

  it('rejects new operations after shutdown begins and closes after active work drains', async () => {
    const lifecycle = new HostLifecycle();
    const release = lifecycle.beginOperation();
    const close = vi.fn(async () => undefined);
    const shutdown = lifecycle.shutdown(close, 100);
    expect(lifecycle.state).toBe('CANCELLING');
    expect(lifecycle.signal.aborted).toBe(true);
    expect(() => lifecycle.beginOperation()).toThrow(HostShuttingDownError);
    release();
    await expect(shutdown).resolves.toEqual({ forced: false });
    expect(close).toHaveBeenCalledOnce();
    expect(lifecycle.state).toBe('STOPPED');
  });

  it('runs registered cleanup hooks before closing the transport', async () => {
    const lifecycle = new HostLifecycle();
    const order: string[] = [];
    lifecycle.registerShutdownHook(async () => { await Promise.resolve(); order.push('cleanup'); });
    await lifecycle.shutdown(async () => { order.push('transport'); }, 100);
    expect(order).toEqual(['cleanup', 'transport']);
  });

  it('forces transport closure when a handler ignores cooperative cancellation', async () => {
    const lifecycle = new HostLifecycle();
    lifecycle.beginOperation();
    const close = vi.fn(async () => undefined);
    const started = Date.now();
    await expect(lifecycle.shutdown(close, 20)).resolves.toEqual({ forced: true });
    expect(Date.now() - started).toBeLessThan(250);
    expect(close).toHaveBeenCalledOnce();
    expect(lifecycle.state).toBe('FORCED_STOP');
  });

  it('does not exceed the grace deadline if transport close itself hangs', async () => {
    const lifecycle = new HostLifecycle();
    const started = Date.now();
    await expect(lifecycle.shutdown(() => new Promise<void>(() => undefined), 20)).resolves.toEqual({ forced: true });
    expect(Date.now() - started).toBeLessThan(250);
  });

  it('rejects a shutdown grace above the hard 10-second ceiling', () => {
    const lifecycle = new HostLifecycle();
    expect(() => lifecycle.shutdown(async () => undefined, 10_001)).toThrow(RangeError);
  });

  it('treats a synchronous transport-close exception as a forced shutdown', async () => {
    const lifecycle = new HostLifecycle();
    await expect(lifecycle.shutdown(() => { throw new Error('close failed'); }, 100)).resolves.toEqual({ forced: true });
    expect(lifecycle.state).toBe('FORCED_STOP');
  });

  it('makes repeated shutdown requests idempotent', async () => {
    const lifecycle = new HostLifecycle();
    const close = vi.fn(async () => undefined);
    const first = lifecycle.shutdown(close, 100);
    const second = lifecycle.shutdown(close, 100);
    expect(second).toBe(first);
    await first;
    expect(close).toHaveBeenCalledOnce();
  });
});
