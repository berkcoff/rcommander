# MCP Bridge B2 — Host integration implementation progress

**Date:** 2026-12-08

**Authorization:** OWNER_APPROVED — full B2 implementation

**Status:** B2 IMPLEMENTATION COMPLETE - HISTORICAL STAGE RECORD; current product acceptance is P1 COMPLETE / P2 OPEN

**B1:** COMPLETE

**Former B3 Go working-session subscription:** SUPERSEDED BY ZM-024; no new Go development is in scope

**Deployment/live Host:** NOT PERFORMED

## 1. Scope and boundary

Implemented B2 against the approved ADR-ZM-023 architecture. B1 remains the sole owner of upstream MCP Client/session, generation, catalog and routing. The existing Host manager remains responsible for configuration, credential resolution, secure stdio/HTTP transport construction, Host lifecycle and stdio PID + creation-time identity.

No second upstream MCP Client/catalog was introduced. The Host manager now delegates upstream lifecycle and discovery to McpBridge and projects complete Bridge snapshots into the existing preallocated Host proxy slots.

No production tunnel-client source, runtime configuration, dependencies, package metadata, live Host process or deployment was changed. No commit, staging or push was performed.

## 2. Implementation

### 2.1 Host projection and atomic slot transaction

- Added `src/mcp-bridge/host-projection.ts`.
- Retained the existing 512 plain + 512 output-schema physical slot pools and 512 active-tool aggregate limit.
- Added full-snapshot validation before the first mutation: up to eight servers, 64 tools per server, aggregate count, server/generation/revision consistency, final proxy-name uniqueness, schema conversion and annotation bounds.
- Added deterministic slot planning with stable slot reuse for unchanged proxy identities and deterministic allocation for additions/pool changes.
- Apply and ownership-map publication are synchronous in one event-loop turn; no await occurs inside the transaction.
- A failed update restores the exact prior slot configurations and maps. A successful rollback emits no notification because the public catalog did not change.
- If rollback fails, affected routes are cleared/fail-closed, slots are best-effort disabled, projection health becomes degraded and reconciliation retries the latest complete snapshot.
- Older revisions cannot replace a newer committed projection.

### 2.2 Notification batching and delivery errors

- Added scoped synchronous batching around projection transactions.
- A successful multi-slot commit emits one Host tools/list_changed notification.
- Native Host tool changes outside a projection transaction still notify independently.
- A successful rollback emits no catalog notification.
- The adapter observes the asynchronous low-level delivery promise and records `MCP_PROXY_NOTIFICATION_DELIVERY_FAILED` without changing the public void return contract or rolling back an already committed catalog.
- Notification delivery failure is distinguished from projection/rollback failure.

### 2.3 Reconciliation and health

- Added `bridgeRevision`, `hostCatalogRevision`, `projectionPendingRevision`, `notificationErrorCode` and `lastErrorCode`.
- Projection listener failures are caught at the Host boundary; the Bridge's listener exception swallowing is not used as an error channel.
- A bounded exponential retry schedule reconciles from `bridge.getSnapshot()`; repeated events coalesce and the latest snapshot supersedes stale work.
- Existing `mcp_server_status` and `mcp_server_list` expose additive projection health/revision/error fields; no new public MCP tool was added.

### 2.4 Manager ownership, process identity and cancellation

- Refactored `src/mcp-manager.ts` to use one `McpBridge`; removed manager-owned upstream Client/catalog/proxy registration logic.
- Kept configuration validation/persistence, Credential Manager resolution, safe child environment, HTTP DNS pinning/SSRF controls, stdio PID + creation-time ownership and Host lifecycle in the manager.
- Stdio process identity is captured in the Bridge connected hook before the first catalog becomes callable. A PID/creation-time mismatch fails closed and removes the affected route.
- Host operation signals reach Bridge start/connect, refresh/listTools, ping and tool calls. Tool-call cancellation uses the incoming MCP request signal. No uncertain tool call is replayed.
- Stop is intentionally cleanup-oriented and non-cancellable after initiation: Bridge session close remains bounded (8 seconds by default); the process wait uses the Host operation context. Host shutdown remains bounded by the existing lifecycle path.

## 3. Files changed/added

Modified:
- `src/mcp-manager.ts`
- `tests/mcp-manager.test.ts`
- `tests/mcp-manager-stdio.test.ts`

Added:
- `src/mcp-bridge/host-projection.ts`
- `tests/mcp-bridge-host-projection.test.ts`

Existing B1 Bridge files and fixtures remain part of the same in-process subsystem. No package/dependency files changed.

## 4. B2 acceptance evidence

The dedicated projection suite passes **9/9** and covers:
1. Multi-slot commit emits one notification and preserves stable slot assignments.
2. Slot update failure rolls back exactly, emits no notification and keeps the prior catalog callable.
3. Rollback failure fails closed and reconciles the latest complete snapshot.
4. Asynchronous notification delivery failure is observed without an unhandled rejection.
5. Sanitized/truncated proxy-name collisions are rejected before mutation.
6. Native Host notifications outside a projection batch remain active.
7. The 512-tool aggregate is accepted; a ninth upstream is rejected before partial projection.
8. A post-commit notification delivery failure does not roll back committed routes/catalog.
9. Tool rename, input-schema and annotation changes are projected atomically.

The five-file Host/Bridge integration suite passes **39/39**:
- `tests/mcp-manager.test.ts`
- `tests/mcp-manager-stdio.test.ts`
- `tests/mcp-manager-http.test.ts`
- `tests/mcp-bridge.test.ts`
- `tests/mcp-bridge-host-projection.test.ts`

Additional integration coverage includes real disposable stdio Host/upstream peers, exact child process cleanup, PID reuse with a changed creation time, modern/legacy Bridge subscriptions, generation fencing and Host cancellation during a pending catalog refresh.

## 5. Verification

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run build` | PASS |
| Five-file Host/Bridge integration suite | PASS — 39 tests |
| B2 projection transaction suite | PASS — 9 tests (included in 39) |
| Full `npm test` | 32 files passed, 1 failed, 3 skipped; 221 tests passed, 1 failed, 6 skipped |

The only full-suite failure is the pre-existing unrelated `tests/cli.test.ts` assertion “prints the version without running diagnostics”: the test expects `rcommander 0.2.0`, while the unchanged `package.json` declares `0.3.0`. B2 did not modify CLI source or package metadata. This mismatch is not silently changed as part of B2.

No live Host/tunnel-client smoke test was run. The integration smoke coverage used disposable in-memory/stdio Host and upstream fixtures, as required by the isolation boundary.

## 6. Final Git and safety disposition

- Branch: `main`.
- HEAD remains `3e5ed8f6e610b85ab7ce6a06365063a1e46f8cea`.
- Branch remains ahead of `origin/main` by 7 commits.
- Existing user-owned modifications and untracked artifacts were preserved.
- No files staged, committed or pushed.
- No package/dependency/config changes.
- No production tunnel-client or live Host process changes.
- The unrelated CLI version mismatch remains untouched.

**B2 status: IMPLEMENTATION COMPLETE in the isolated repository working tree.**
**B3 Go working-session subscription is the next required phase per ADR Section 11; B4 follows B3; B5 extraction decision follows B1-B4.**


## Version gate correction and B3 sequence clarification — 2026-12-08

### Product version

The earlier B1/B2 test records reported the CLI version assertion as an unrelated stale test. That diagnosis was incomplete. Owner-approved ZM-022 in docs/DECISION_LOG.md explicitly requires focused/full tests, build, smoke test, real migration, hash/ACL verification, Tunnel Client restart and live ChatGPT App verification to pass **before** raising the package version to 0.3.0. Those release conditions have not all been completed. Therefore the correct current product version remains **0.2.0**.

The premature 0.3.0 bump was reverted consistently in package.json, the two root package version entries in package-lock.json, and src/version.ts. CLI tests now compare against the canonical RCOMMANDER_VERSION constant. The Bridge upstream Client and smoke client also use that same constant instead of hard-coded 0.3.0. The focused CLI test passes 16/16; typecheck and build pass after the correction. Earlier statements calling the mismatch unrelated are superseded.

### Required implementation order

Section 11 defines B0 → B1 → B2 → **B3 → B4 → B5**. B3 is not an optional parallel workstream: it is the next required implementation phase after B2. It corrects the Go tunnel-client's actual working stdio path with one-reader raw JSON-RPC multiplexing, remote-initiated subscriptions/listen forwarding, concurrent ordinary requests, cancellation, reconnect/resubscribe and generation fencing. Go remains a transparent transport proxy; it must not own a tool catalog or independently initiate the Host subscription.

B4 then proves the complete Bridge → Host → Go tunnel → control plane → remote MCP client catalog-refresh path. B5 evaluates separate-process Bridge extraction only after B1–B4.

B3 has not yet been implemented. The Go tunnel-client source is external to this RCommander repository; no Go source checkout was present in the inspected RCommander tree. The next action is to locate the exact source repository and revalidate the actual working stdio session owner before modifying it. A probe-only change is not an acceptable substitute.

**Current sequence status:** B0 COMPLETE; B1 COMPLETE; B2 IMPLEMENTATION COMPLETE; B3 NEXT / NOT IMPLEMENTED; B4 NOT STARTED; B5 DEFERRED until B1–B4 evidence.


## Final version-consistency and regression verification — 2026-12-08

The ZM-022 release gate was applied: current product version remains 0.2.0 until the full release gate (including real migration, ACL/hash verification, Tunnel Client restart and live ChatGPT App verification) is satisfied. The stale 0.3.0 bump was corrected in package.json, package-lock.json root metadata and src/version.ts. Runtime MCP Client identities and smoke validation use RCOMMANDER_VERSION; tests/cli.test.ts asserts against the same canonical constant.

Verification after correction:
- npm run typecheck: PASS.
- npm run build: PASS.
- tests/cli.test.ts: 16/16 PASS.
- Five-file Bridge/Host integration set: 39/39 PASS.
- All repository test files were executed in bounded groups: 36 files total, 33 passed and 3 skipped; 223 tests passed, 6 skipped, 0 failed. The three skipped files/cases are the external MCP acceptance suite (3 tests) and two audit child-process fixture files (1 test each), intentionally skipped by their fixture guards.
- CI/read-only smoke run: PASS. Desktop interaction, live process/resource inventory, protected-storage CRUD/adapter rendering and process-environment mutation were explicitly skipped by the smoke client's CI/read-only gates. Host stdio startup/shutdown completed; shutdown was 489 ms and stdout remained clean.
- Product version references in production source, package metadata and runtime CLI now resolve to 0.2.0. Remaining 0.3.0 mentions are release-gate targets or historical records describing the premature bump and its correction.
- git diff --check: PASS.

This supersedes the earlier full-suite record that listed the CLI version assertion as the sole failure. No release version bump, package publication, live Tunnel Client restart, live ChatGPT App validation, commit or push was performed.
