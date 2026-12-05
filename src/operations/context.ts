import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

export const DEFAULT_OPERATION_DEADLINE_MS = 30_000;
export const MAX_OPERATION_DEADLINE_MS = 90_000;
export type SideEffectState = 'NOT_STARTED' | 'STARTED' | 'COMPLETED';
export type OperationFailureCode = 'DEADLINE_EXCEEDED' | 'CANCELLED' | 'OUTCOME_UNKNOWN' | 'HOST_SHUTTING_DOWN';

export class OperationFailure extends Error {
  public constructor(public readonly code: OperationFailureCode, message: string) {
    super(message);
    this.name = 'OperationFailure';
  }
}
export interface OperationContext {
  readonly id: string;
  readonly startedAt: number;
  readonly deadlineAt: number;
  readonly signal: AbortSignal;
  readonly sideEffectState: SideEffectState;
  remainingMs(): number;
  throwIfAborted(): void;
  markSideEffectStarted(): void;
  markSideEffectCompleted(): void;
}
export interface OperationContextOptions {
  readonly timeoutMs?: number;
  readonly requestSignal?: AbortSignal;
  readonly shutdownSignal?: AbortSignal;
  readonly now?: () => number;
}
export interface CreatedOperationContext {
  readonly context: OperationContext;
  readonly dispose: () => void;
  readonly deadlineSignal: AbortSignal;
  readonly cancellationSignal: AbortSignal;
}

export function createOperationContext(options: OperationContextOptions = {}): CreatedOperationContext {
  const timeoutMs = options.timeoutMs ?? DEFAULT_OPERATION_DEADLINE_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_OPERATION_DEADLINE_MS) {
    throw new RangeError('Operation deadline must be an integer between 1 and 90000 milliseconds.');
  }
  const now = options.now ?? (() => performance.now());
  const startedAt = now();
  const deadlineAt = startedAt + timeoutMs;
  const controller = new AbortController();
  const deadlineController = new AbortController();
  const cancellationController = new AbortController();
  let sideEffectState: SideEffectState = 'NOT_STARTED';
  const abortFrom = (source: AbortSignal | undefined, target: AbortController) => {
    if (!source) return;
    if (source.aborted) target.abort(source.reason);
    else source.addEventListener('abort', () => target.abort(source.reason), { once: true });
  };
  const onRequestAbort = () => cancellationController.abort(options.requestSignal?.reason);
  const onShutdownAbort = () => cancellationController.abort(options.shutdownSignal?.reason);
  if (options.requestSignal?.aborted) onRequestAbort();
  else options.requestSignal?.addEventListener('abort', onRequestAbort, { once: true });
  if (options.shutdownSignal?.aborted) onShutdownAbort();
  else options.shutdownSignal?.addEventListener('abort', onShutdownAbort, { once: true });
  const timer = setTimeout(() => {
    deadlineController.abort(new OperationFailure('DEADLINE_EXCEEDED', 'The operation deadline was exceeded.'));
  }, timeoutMs);
  abortFrom(deadlineController.signal, controller);
  abortFrom(cancellationController.signal, controller);
  const context: OperationContext = {
    id: randomUUID(), startedAt, deadlineAt, signal: controller.signal,
    get sideEffectState() { return sideEffectState; },
    remainingMs: () => Math.max(0, deadlineAt - now()),
    throwIfAborted() {
      if (!controller.signal.aborted) return;
      if (sideEffectState !== 'NOT_STARTED') throw new OperationFailure('OUTCOME_UNKNOWN', 'The operation was interrupted after a side effect may have begun or completed without a confirmed response.');
      if (deadlineController.signal.aborted) throw new OperationFailure('DEADLINE_EXCEEDED', 'The operation deadline was exceeded before a side effect began.');
      throw new OperationFailure('CANCELLED', 'The operation was cancelled before a side effect began.');
    },
    markSideEffectStarted() {
      this.throwIfAborted();
      if (sideEffectState !== 'NOT_STARTED') throw new Error('The operation side effect may be started only once.');
      sideEffectState = 'STARTED';
    },
    markSideEffectCompleted() {
      if (sideEffectState !== 'STARTED') throw new Error('No side effect is currently marked as started.');
      sideEffectState = 'COMPLETED';
    }
  };
  return {
    context,
    deadlineSignal: deadlineController.signal,
    cancellationSignal: cancellationController.signal,
    dispose() {
      clearTimeout(timer);
      options.requestSignal?.removeEventListener('abort', onRequestAbort);
      options.shutdownSignal?.removeEventListener('abort', onShutdownAbort);
    }
  };
}

export class OperationTracker {
  readonly #active = new Map<string, SideEffectState>();
  get activeCount(): number { return this.#active.size; }
  snapshot(): readonly { id: string; sideEffectState: SideEffectState }[] {
    return [...this.#active].map(([id, sideEffectState]) => ({ id, sideEffectState }));
  }
  track(id: string): { update(state: SideEffectState): void; release(): void } {
    if (this.#active.has(id)) throw new Error('Duplicate operation identifier.');
    this.#active.set(id, 'NOT_STARTED');
    let released = false;
    return {
      update: (state) => { if (!released) this.#active.set(id, state); },
      release: () => { if (!released) { released = true; this.#active.delete(id); } }
    };
  }
}

export async function runBoundedOperation<T>(
  work: (context: OperationContext) => Promise<T> | T,
  options: OperationContextOptions & { tracker?: OperationTracker; onUnsettled?: (id: string) => void; onSettled?: () => void } = {}
): Promise<T> {
  const created = createOperationContext(options);
  const context = created.context;
  const tracked = options.tracker?.track(context.id);
  const workPromise = Promise.resolve().then(() => work(context));
  let settled = false;
  const settledPromise = workPromise.then(
    (value) => ({ kind: 'success' as const, value }),
    (error: unknown) => ({ kind: 'error' as const, error })
  );
  void settledPromise.finally(() => { settled = true; tracked?.release(); created.dispose(); options.onSettled?.(); });
  let rejectAbort: (() => void) | undefined;
  const abortedPromise = new Promise<never>((_, reject) => {
    rejectAbort = () => {
      try { context.throwIfAborted(); }
      catch (error) { reject(error); }
    };
    if (context.signal.aborted) rejectAbort();
    else context.signal.addEventListener('abort', rejectAbort, { once: true });
  });
  try {
    const outcome = await Promise.race([settledPromise, abortedPromise]);
    if (outcome.kind === 'error') throw outcome.error;
    return outcome.value;
  } catch (error) {
    if (tracked) tracked.update(context.sideEffectState);
    if (!settled) options.onUnsettled?.(context.id);
    throw error;
  } finally {
    if (rejectAbort) context.signal.removeEventListener('abort', rejectAbort);
    if (context.signal.aborted && tracked) tracked.update(context.sideEffectState);
    if (!settled) created.dispose();
  }
}

export class ReconciliationGate {
  readonly #pending = new Set<string>();
  readonly #permits = new Map<string, symbol>();
  markOutcomeUnknown(resourceKey: string): void {
    if (!resourceKey || resourceKey.length > 256) throw new RangeError('A bounded non-empty resource key is required.');
    this.#pending.add(resourceKey);
    this.#permits.delete(resourceKey);
  }
  recordFreshRead(resourceKey: string): symbol | undefined {
    if (!this.#pending.has(resourceKey)) return undefined;
    const permit = Symbol('fresh-read-reconciliation');
    this.#permits.set(resourceKey, permit);
    return permit;
  }
  assertMutationAllowed(resourceKey: string, permit?: symbol): void {
    if (!this.#pending.has(resourceKey)) return;
    const expected = this.#permits.get(resourceKey);
    if (expected === undefined || permit !== expected) {
      throw new OperationFailure('OUTCOME_UNKNOWN', 'A fresh read/reconciliation is required before another mutation.');
    }
    this.#pending.delete(resourceKey);
    this.#permits.delete(resourceKey);
  }
  isReconciliationRequired(resourceKey: string): boolean { return this.#pending.has(resourceKey); }
}
