export interface ConcurrencyLease {
  release(): void;
}

export class ConcurrencyLimiter {
  private active = 0;

  constructor(private readonly maximum: number) {
    if (!Number.isInteger(maximum) || maximum < 1) {
      throw new RangeError('Concurrency limit must be a positive integer.');
    }
  }

  get activeCount(): number {
    return this.active;
  }

  tryAcquire(): ConcurrencyLease | null {
    if (this.active >= this.maximum) return null;
    this.active += 1;
    let released = false;
    return Object.freeze({
      release: () => {
        if (released) return;
        released = true;
        this.active -= 1;
      }
    });
  }
}
