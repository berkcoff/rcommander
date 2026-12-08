import { performance } from 'node:perf_hooks';

export const HOST_SHUTDOWN_GRACE_MS = 10_000;
export type HostLifecycleState = 'ACCEPTING' | 'DRAINING' | 'CANCELLING' | 'STOPPED' | 'FORCED_STOP';

export class HostShuttingDownError extends Error {
  public constructor() { super('The local Host is draining and no longer accepts new operations.'); this.name = 'HostShuttingDownError'; }
}

export class HostLifecycle {
  readonly #controller = new AbortController();
  readonly #idleWaiters = new Set<() => void>();
  #state: HostLifecycleState = 'ACCEPTING';
  #active = 0;
  #startupPromise: Promise<void> | undefined;
  #shutdownPromise: Promise<{ forced: boolean }> | undefined;
  readonly #startupHooks = new Set<() => Promise<void> | void>();
  readonly #shutdownHooks = new Set<() => Promise<void> | void>();
  registerStartupHook(hook: () => Promise<void> | void): () => void {
    if (this.#state !== 'ACCEPTING' || this.#startupPromise) throw new HostShuttingDownError();
    this.#startupHooks.add(hook);
    return () => this.#startupHooks.delete(hook);
  }
  startup(): Promise<void> {
    if (this.#startupPromise) return this.#startupPromise;
    if (this.#state !== 'ACCEPTING') throw new HostShuttingDownError();
    this.#startupPromise = (async () => {
      for (const hook of [...this.#startupHooks]) await hook();
      this.#startupHooks.clear();
    })();
    return this.#startupPromise;
  }
  registerShutdownHook(hook: () => Promise<void> | void): () => void {
    if (this.#state !== 'ACCEPTING') throw new HostShuttingDownError();
    this.#shutdownHooks.add(hook);
    return () => this.#shutdownHooks.delete(hook);
  }
  get state(): HostLifecycleState { return this.#state; }
  get signal(): AbortSignal { return this.#controller.signal; }
  get activeCount(): number { return this.#active; }
  beginOperation(): () => void {
    if (this.#state !== 'ACCEPTING') throw new HostShuttingDownError();
    this.#active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#active -= 1;
      if (this.#active === 0) for (const resolve of this.#idleWaiters) resolve();
    };
  }
  waitForIdle(): Promise<void> {
    if (this.#active === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = () => { this.#idleWaiters.delete(waiter); resolve(); };
      this.#idleWaiters.add(waiter);
    });
  }
  shutdown(closeTransport: () => Promise<void>, graceMs = HOST_SHUTDOWN_GRACE_MS): Promise<{ forced: boolean }> {
    if (this.#shutdownPromise) return this.#shutdownPromise;
    if (!Number.isInteger(graceMs) || graceMs < 1 || graceMs > HOST_SHUTDOWN_GRACE_MS) {
      throw new RangeError('Host shutdown grace must be an integer between 1 and 10000 milliseconds.');
    }
    this.#state = 'DRAINING';
    this.#controller.abort(new HostShuttingDownError());
    this.#state = 'CANCELLING';
    this.#shutdownPromise = (async () => {
      const deadline = performance.now() + graceMs;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), graceMs); });
      const idle = this.waitForIdle().then(() => 'idle' as const);
      const result = await Promise.race([idle, timeout]);
      const closeRemaining = Math.max(0, deadline - performance.now());
      let closeTimer: NodeJS.Timeout | undefined;
      const closeResult = await Promise.race([
        Promise.resolve().then(async () => {
          if (this.#startupPromise) await this.#startupPromise.catch(() => undefined);
          for (const hook of [...this.#shutdownHooks]) await hook();
          this.#shutdownHooks.clear();
          await closeTransport();
        }).then(() => 'closed' as const, () => 'close-error' as const),
        new Promise<'timeout'>((resolve) => { closeTimer = setTimeout(() => resolve('timeout'), closeRemaining); })
      ]);
      if (timer) clearTimeout(timer);
      if (closeTimer) clearTimeout(closeTimer);
      const forced = result === 'timeout' || closeResult !== 'closed';
      this.#state = forced ? 'FORCED_STOP' : 'STOPPED';
      return { forced };
    })();
    return this.#shutdownPromise;
  }
}
