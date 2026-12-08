# G2 — Go multiplexer ↔ TypeScript MCP stdio child fixture

**Date:** 2026-12-08
**Status:** G2a PASS (SDK stdio interoperability); G2b BLOCKED (actual tunnel-client child-session owner not available as source).
**Scope:** disposable child-process fixture only. No production source, configuration, active tunnel-client or RCommander Host process was changed.

## 1. Fixture and versions

The Go test launches a real Node.js child process through OS stdin/stdout pipes. The child is an MCP server built with the same installed TypeScript SDK packages used by RCommander:

- Node.js v26.13.1.
- @modelcontextprotocol/server v2.4.0.
- @modelcontextprotocol/client v2.4.0 is installed in the RCommander workspace; the G2 server fixture uses the server package.
- Go 1.27.4 windows/amd64.
- Protocol revision negotiated by the fixture: 2026-07-28.

Fixture:
- experiments/g0-stdio-multiplexer/fixtures/stdio-sdk-server.mjs
- experiments/g0-stdio-multiplexer/mux_sdk_integration_test.go

The fixture advertises tools.listChanged, exposes echo and add_dynamic_tool, dynamically registers dynamic_beta, and emits tools/list_changed.

## 2. Verified flow

On one child stdio connection, the Go session successfully completed:

1. initialize and protocol-version negotiation.
2. notifications/initialized.
3. tools/list with the initial tool catalog.
4. tools/call echo and verified the returned text.
5. tools/call add_dynamic_tool, which registers dynamic_beta and calls the SDK's sendToolListChanged().
6. Receipt and routing of notifications/tools/list_changed into the session notification queue.
7. A subsequent tools/list containing dynamic_beta.
8. tools/call dynamic_beta and verification of its result.

This proves the Go session's one-reader router can coexist with ordinary MCP requests and real TypeScript SDK stdio notifications from a child process.

## 3. Subscription finding

The fixture also probes subscriptions/listen after initialize and notifications/initialized. With the installed TypeScript Server SDK 2.4.0 over StdioServerTransport, the server returns:

- JSON-RPC error code: -32601
- Message: Method not found

This is a direct runtime result from the child fixture, not an inferred timeout. The installed SDK's HTTP createMcpHandler has a dedicated subscriptions/listen route, while the stdio server path used by this fixture rejects the method.

Consequences:
- Do not design the local stdio side around assuming that this SDK server accepts subscriptions/listen.
- The tested stdio path emits notifications/tools/list_changed when the server advertises tools.listChanged and invokes sendToolListChanged().
- The remote control-plane subscription is a separate protocol leg and remains unverified. This test says nothing about whether the remote client opens a subscription through the control plane.

The Go session now returns a received JSON-RPC error from OpenSubscription immediately rather than waiting for its context deadline. Uncorrelated server notifications are exposed on Session.Events; a full bounded notification queue fails the session rather than silently dropping a catalog-change signal.

## 4. Verification

- go fmt ./... — PASS
- go test -run '^TestG2' -count=1 -v ./... — PASS
- go test -count=20 ./... — PASS (13.478s).
- go vet ./... — PASS.

## 5. G2 acceptance

**G2a: PASS.** The isolated Go multiplexer interoperates with a real child process running the installed TypeScript MCP Server SDK over stdio, routes ordinary protocol responses and receives a dynamic tools/list_changed notification.

**G2b: BLOCKED.** This fixture is not the actual Go tunnel-client child-session owner. The installed tunnel-client is only present as a packaged executable (v0.0.22); its source repository/worktree was not present in the inspected RCommander workspace or installed component directory. No production owner adapter can be safely integrated or claimed without that source-level boundary.

## 6. Remaining release gates

- Inspect the actual Go tunnel-client session owner and identify the exact place where the multiplexer can be inserted without bypassing its dispatcher/control-plane lifecycle.
- Verify the remote control plane holds a long-lived subscription stream independently of ordinary request lifecycles.
- Verify remote-client subscription request, acknowledgement, notification delivery and refreshed tools/list end-to-end.
- Preserve generation fencing, reconnect, bounded queues and cancellation semantics in the production adapter.

G2a is not evidence that the remote control-plane path works.
