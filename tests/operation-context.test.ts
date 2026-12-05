import { describe, expect, it } from 'vitest';
import { createOperationContext, OperationFailure, OperationTracker, ReconciliationGate, runBoundedOperation, DEFAULT_OPERATION_DEADLINE_MS, MAX_OPERATION_DEADLINE_MS } from '../src/operations/context.js';

describe('D6-A operation context', () => {
  it('uses the 30-second default and rejects deadlines above 90 seconds', () => {
    const created = createOperationContext({ now: () => 100 });
    expect(created.context.remainingMs()).toBe(DEFAULT_OPERATION_DEADLINE_MS);
    created.dispose();
    expect(() => createOperationContext({ timeoutMs: MAX_OPERATION_DEADLINE_MS + 1 })).toThrow(RangeError);
    const maximum = createOperationContext({ timeoutMs: MAX_OPERATION_DEADLINE_MS, now: () => 100 });
    expect(maximum.context.remainingMs()).toBe(MAX_OPERATION_DEADLINE_MS);
    maximum.dispose();
  });

  it('uses an injected monotonic clock independently of wall-clock changes', () => {
    let monotonic = 100;
    const created = createOperationContext({ timeoutMs: 500, now: () => monotonic });
    monotonic = 350;
    expect(created.context.remainingMs()).toBe(250);
    monotonic = 900;
    expect(created.context.remainingMs()).toBe(0);
    created.dispose();
  });

  it('propagates request cancellation before a side effect', () => {
    const request = new AbortController();
    const created = createOperationContext({ requestSignal: request.signal });
    request.abort();
    expect(() => created.context.throwIfAborted()).toThrowError(expect.objectContaining({ code: 'CANCELLED' }));
    created.dispose();
  });

  it('classifies interruption after a side effect begins or completes as OUTCOME_UNKNOWN', () => {
    for (const completed of [false, true]) {
      const request = new AbortController();
      const created = createOperationContext({ requestSignal: request.signal });
      created.context.markSideEffectStarted();
      if (completed) created.context.markSideEffectCompleted();
      request.abort();
      expect(() => created.context.throwIfAborted()).toThrowError(expect.objectContaining({ code: 'OUTCOME_UNKNOWN' }));
      created.dispose();
    }
  });

  it('bounds a cooperative operation and signals cancellation to nested work', async () => {
    let observedAbort = false;
    await expect(runBoundedOperation(async (context) => {
      await new Promise<void>((resolve) => context.signal.addEventListener('abort', () => { observedAbort = true; resolve(); }, { once: true }));
      context.throwIfAborted();
    }, { timeoutMs: 15 })).rejects.toMatchObject({ code: 'DEADLINE_EXCEEDED' });
    expect(observedAbort).toBe(true);
  });

  it('tracks a non-cooperative timed-out operation until it actually settles', async () => {
    const tracker = new OperationTracker();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    await expect(runBoundedOperation(async () => pending, { timeoutMs: 10, tracker })).rejects.toMatchObject({ code: 'DEADLINE_EXCEEDED' });
    expect(tracker.activeCount).toBe(1);
    finish();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(tracker.activeCount).toBe(0);
  });
});

describe('D6-B reconciliation gate', () => {
  it('requires a fresh read permit after an ambiguous outcome and consumes it once', () => {
    const gate = new ReconciliationGate();
    gate.markOutcomeUnknown('resource-1');
    expect(() => gate.assertMutationAllowed('resource-1')).toThrowError(expect.objectContaining({ code: 'OUTCOME_UNKNOWN' }));
    const permit = gate.recordFreshRead('resource-1');
    expect(permit).toBeDefined();
    gate.assertMutationAllowed('resource-1', permit);
    expect(gate.isReconciliationRequired('resource-1')).toBe(false);
    expect(() => gate.assertMutationAllowed('resource-1', permit)).not.toThrow();
  });

  it('invalidates an earlier read permit when a new ambiguous outcome occurs', () => {
    const gate = new ReconciliationGate();
    gate.markOutcomeUnknown('resource-2');
    const stale = gate.recordFreshRead('resource-2');
    gate.markOutcomeUnknown('resource-2');
    expect(() => gate.assertMutationAllowed('resource-2', stale)).toThrow(OperationFailure);
  });
});
