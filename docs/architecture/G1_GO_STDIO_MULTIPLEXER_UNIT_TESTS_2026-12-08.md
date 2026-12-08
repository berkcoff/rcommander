# G1 — Go stdio multiplexer state-machine tests

**Date:** 2026-12-08
**Status:** G1 PASS.
**Base:** G0 commit 6935dd58b6b01576bca8ba4746d2997ccd4ff0cd.
**Scope:** isolated experiment only. No production dispatcher, tunnel-client binary, configuration or active process was changed.

## 1. Changes in G1

G1 strengthened the disposable G0 router and added deterministic unit tests using an in-memory net.Pipe peer.

Router hardening:
- Added writeFull so a short write cannot silently truncate a JSON-RPC frame; zero progress returns io.ErrShortWrite.
- A write failure now fails the session and closes the underlying connection, releasing pending work.
- Retired wire IDs are retained in a bounded FIFO set (maximum 1024).
- Subscription queue overflow removes the subscription from active routing, retires its long-lived request ID and completes the subscription with ErrSubscriptionOverflow. A later terminal response is therefore recognized as retired rather than as an unknown response that would poison the shared session.
- Subscription-open timeout retires the request and completes the local subscription state; a late acknowledgement is ignored.

## 2. Test inventory

There are 15 test functions in the package (including the child-process fixture entry point):

1. Concurrent ordinary calls and tools/list while a long-lived subscription is active.
2. Out-of-order response mapping and late response after timeout.
3. Child-process exit releases a pending request.
4. Independent routing and cancellation of multiple subscriptions.
5. Full-write behavior with a short-writing writer.
6. Zero-progress writer returns io.ErrShortWrite.
7. Unknown response ID fails the session.
8. Malformed JSON-RPC frame fails the session.
9. Explicit close releases a pending call.
10. Subscription queue overflow retires its request ID; late terminal response does not close the session.
11. Retired wire-ID set remains bounded at 1024 entries.
12. Write failure closes the connection and fails the pending call.
13. Subscription-open timeout ignores a late acknowledgement; a subsequent call still succeeds.
14. Caller JSON-RPC ID preserves its JSON type (numeric ID remains numeric).
15. Fixture entry point used to host the real child-process integration test.

## 3. Verification

Toolchain:
- go version go1.27.4 windows/amd64
- CGO_ENABLED=0

Commands:
- go fmt ./... — PASS
- go test -count=1 -v ./... — PASS
- go test -count=50 ./... — PASS (ok ... 19.748s)
- go vet ./... — PASS

Race detector was not run. The isolated Go distribution reports CGO_ENABLED=0, and GCC/Clang were not available on PATH. This is an explicit verification limitation, not a passing race result.

## 4. G1 acceptance

**G1: PASS.** The state machine now has deterministic coverage for the core request/subscription lifecycle, bounded tombstones, write failures, malformed/unknown frames, queue overflow and late messages.

## 5. G2 boundary

G1 does not prove integration with the actual Go tunnel-client's existing child-session owner or control-plane transport. The installed tunnel-client is a packaged executable; its source repository/worktree is not present in the inspected RCommander checkout or installed component directory. The next G2 fixture must therefore use an explicit, disposable child-session boundary and must not be described as production integration unless it is wired to the actual owner implementation.

The next safe G2 step is to connect this Go session to a disposable MCP stdio server built with the same installed TypeScript MCP SDK used by RCommander tests, then verify initialize → tools/list → tools/call and subscription delivery on one child process. This validates SDK/stdio interoperability, but still does not establish the remote control-plane behavior.
