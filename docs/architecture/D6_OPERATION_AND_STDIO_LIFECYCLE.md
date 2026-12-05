# D6 - Operation deadlines, cancellation and stdio Host lifecycle

Date: 2026-12-05
Status: D6-A and D6-B IMPLEMENTED AND VERIFIED; D6-C local stdio lifecycle IMPLEMENTED AND VERIFIED on Windows. Full aggregate check: 115 tests passed / 2 skipped across 16 passing files (18 test files total), build PASS, MCP stdio smoke PASS including SIGTERM child exit in 281 ms with clean stdout. After the final uninstall revalidation change, typecheck, 39 focused tests, build and smoke passed again. Actual tunnel-client end-to-end exit/reconnect behavior remains external and NOT VERIFIED.

## D6-A - Operation context

```text
Default deadline: 30,000 ms
Absolute per-operation ceiling: 90,000 ms
Elapsed-time source: monotonic performance.now()
Persistence: in-memory only
```

`src/operations/context.ts` provides a per-request context with generated non-sensitive correlation UUID, monotonic start/deadline, remaining budget, AbortSignal, and side-effect state (`NOT_STARTED / STARTED / COMPLETED`). The MCP handler propagates the SDK's `ctx.mcpReq.signal` and the Host shutdown signal. The only currently registered tool remains `system_info`; it has no OS side effect and is wrapped with the default 30-second deadline. No tools or capabilities were added.

Deadlines above 90 seconds and invalid values are rejected. Deadline/cancellation is cooperative: downstream work must observe the signal. A timeout wrapper cannot forcibly stop arbitrary in-process code. An operation that ignores cancellation remains tracked as active until its promise settles; the stdio Host applies the hard shutdown bound to that case.

## D6-B - Cancellation and unknown outcome

- Request abort, deadline and Host shutdown are propagated through the same operation signal.
- Before any side effect starts, interruption is `CANCELLED` or `DEADLINE_EXCEEDED`.
- After a side effect may have started or completed but the caller has not received a confirmed result, interruption is `OUTCOME_UNKNOWN`. This does not claim rollback or non-execution.
- No automatic mutation retry/replay is implemented. No durable operation ledger, raw args/results, task checkpoints or payloads are persisted.
- `ReconciliationGate` is an in-memory future-tool guard: after an ambiguous outcome it blocks a subsequent mutation until a fresh read issues a one-time reconciliation permit. A new ambiguous result invalidates any earlier permit.
- The current `system_info` tool has no mutations, so the reconciliation gate is tested as an internal fixture/API and is not exposed as a new MCP tool.

## D6-C - stdio Host shutdown

The production entrypoint uses the MCP SDK's `serveStdio` handle and a transport-specific `HostLifecycle` (the HTTP `LocalHostSupervisor` is not reused).

1. A single SIGINT/SIGTERM handler starts an idempotent shutdown; stdin EOF also initiates shutdown.
2. Lifecycle moves out of ACCEPTING, rejects new tool operations and aborts in-flight operation contexts cooperatively.
3. The Host waits for active handlers, but the complete drain plus transport close is bounded by the 10-second grace.
4. If work or transport close does not settle by the deadline, the process exits with failure; it does not claim rollback, replay or successful completion.
5. The stdio transport is closed independently of the external tunnel-client. The Host never kills or restarts tunnel-client.
6. MCP stdout remains protocol-only. Diagnostics are restricted to stderr.

The `npm run smoke` path now spawns a disposable stdio Host child, emits SIGTERM inside that child, waits for its exit and verifies no stdout protocol noise. Unit tests cover drain, new-call rejection, duplicate signals, cooperative cancellation and forced closure when work/transport ignores cancellation.

## External tunnel boundary / manual test

The actual tunnel-client is an external process. Its internal child-exit/reconnect semantics are not controlled by ZoneMCP. The running tunnel process was observed during D5-D inventory and was deliberately not stopped/restarted to avoid disrupting the active connection. Consequently, the manual end-to-end tunnel disconnect/reconnect test is NOT VERIFIED; local stdio Host behavior is verified independently. No claim is made that the external tunnel reconnects or terminates in a particular way.