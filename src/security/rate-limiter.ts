export class TokenBucketRateLimiter {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly clock: () => number = Date.now
  ) {
    if (!Number.isFinite(capacity) || capacity < 1 ||
        !Number.isFinite(refillPerSecond) || refillPerSecond <= 0) {
      throw new RangeError('Rate limiter capacity and refill rate must be positive.');
    }
    this.tokens = capacity;
    this.lastRefill = clock();
  }

  tryConsume(cost = 1): boolean {
    if (!Number.isFinite(cost) || cost <= 0 || cost > this.capacity) return false;

    const now = Math.max(this.lastRefill, this.clock());
    const elapsedSeconds = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSeconds * this.refillPerSecond);
    this.lastRefill = now;

    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }

  get availableTokens(): number {
    return this.tokens;
  }
}
