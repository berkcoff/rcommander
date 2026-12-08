function waitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('BRIDGE_REFRESH_CANCELLED'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(signal.reason ?? new Error('BRIDGE_REFRESH_CANCELLED')); };
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
  });
}

export class RefreshCoordinator {
  private dirty = false;
  private running: Promise<void> | undefined;
  private closed = false;
  constructor(
    private readonly generation: number,
    private readonly refresh: (signal?: AbortSignal) => Promise<void>,
    private readonly onError: (error: unknown, generation: number) => void
  ) {}
  requestRefresh(generation: number): void {
    if (this.closed || generation !== this.generation) return;
    this.dirty = true;
    if (!this.running) void this.drain().catch((error) => this.onError(error, this.generation));
  }
  refreshNow(generation: number, signal?: AbortSignal): Promise<void> {
    if (this.closed || generation !== this.generation) return Promise.resolve();
    this.dirty = true;
    return this.running ? waitWithSignal(this.running, signal) : this.drain(signal);
  }
  private async drain(signal?: AbortSignal): Promise<void> {
    if (this.running) return this.running;
    const task = (async () => {
      while (this.dirty && !this.closed) {
        if (signal?.aborted) throw signal.reason ?? new Error('BRIDGE_REFRESH_CANCELLED');
        this.dirty = false;
        try { await this.refresh(signal); }
        catch (error) {
          if (signal?.aborted) throw error;
          this.onError(error, this.generation);
          if (!this.dirty) break;
        }
      }
    })();
    this.running = task;
    try { await task; }
    finally {
      if (this.running === task) this.running = undefined;
      if (this.dirty && !this.closed) this.requestRefresh(this.generation);
    }
  }
  close(): void { this.closed = true; this.dirty = false; }
  get isRefreshing(): boolean { return this.running !== undefined; }
}
