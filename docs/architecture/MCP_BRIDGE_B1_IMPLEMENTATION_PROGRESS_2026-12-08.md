# MCP Bridge B1 — implementation progress

**Date:** 2026-12-08

**Authorization:** OWNER_APPROVED — B1 Bridge Core only

**Status:** B1 COMPLETE; B2 COMPLETE IN THE WORKING TREE - HISTORICAL STAGE RECORD

**Current scope:** ZM-024 supersedes the former Go B3/B4 sequence; see the canonical architecture and current roadmap.

## 1. Scope applied

Implemented an isolated in-process Bridge Core under `src/mcp-bridge/` with dedicated tests. Host proxy registration, Host manager wiring/refactor, public `mcp_server_*` tools, runtime configuration, production tunnel-client, dependencies and running processes are outside the change set.

## 2. Source files

- `src/mcp-bridge/contracts.ts` — Bridge IDs, capabilities, lifecycle states, snapshots and change-event contracts.
- `src/mcp-bridge/catalog.ts` — bounded tool-definition validation, JSON normalization, Bridge-owned recursive immutable copies, proxy identity and full-definition catalog diff.
- `src/mcp-bridge/refresh-coordinator.ts` — single-flight refresh, notification burst coalescing and dirty follow-up pass.
- `src/mcp-bridge/upstream-session.ts` — MCP SDK 2.4.0 Client lifecycle, explicit modern negotiation, `listMaxPages: 64`, `autoRefresh: false`, zero SDK debounce, exact `honoredFilter.toolsListChanged` detection, subscription-loss monitoring, legacy capability classification and bounded session close.
- `src/mcp-bridge/router.ts` — generation-fenced dispatch using the original upstream tool name.
- `src/mcp-bridge/bridge.ts` — Bridge composition, per-server lifecycle, generation fencing, last-known-good snapshot retention, aggregate snapshots and post-commit change events.
- `src/mcp-bridge/index.ts` — module exports.
- `tests/mcp-bridge.test.ts` — B1-specific unit and disposable MCP fixture tests.

## 3. Verified behavior

The focused B1 test file currently contains **19 passing tests** covering:

1. SDK definitions are JSON-normalized, copied and recursively frozen without freezing SDK-owned objects.
2. The 64-tool/server limit and duplicate tool names are enforced.
3. Full definition changes, including output schema and annotations, are detected.
4. Refresh bursts coalesce; a notification during refresh schedules one follow-up pass.
5. Modern subscription capability is derived from the SDK's actual honored filter; calls route by original name; failed refreshes retain the last good catalog.
6. Calls remain routable through the last good snapshot while a refresh is in flight.
7. A close timeout removes stopped routes and catalog entries before surfacing the bounded-close error.
8. An in-flight refresh result is discarded after shutdown.
9. Legacy peers remain `legacy-unverified` until the first real notification is observed.
10. Stale callbacks from a stopped generation are ignored; restart allocates a newer generation.
11. A disposable in-memory MCP SDK server can be connected and called without Host registration; legacy list-change notification updates the catalog without manual refresh.
12. A real `serveStdio` modern peer negotiates modern protocol and delivers `tools/list_changed` through the subscription.
13. A modern peer that does not advertise list-change support is classified as `manual-refresh-only` and remains callable.
14. Unexpected modern subscription termination downgrades synchronization and a new connection restores it under a newer generation.
15. Manual-refresh-only peers remain callable while reporting degraded synchronization.
16. One failed upstream does not break a healthy independent upstream.
17. A complete 64-page catalog is accepted.
18. A 65-page result fails with `LIST_PAGINATION_EXCEEDED`; the incomplete aggregate is never published.
19. An over-limit candidate is not published.
## 4. Commands and results

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm run build` | PASS |
| `npx vitest run tests/mcp-bridge.test.ts` | PASS — 19 tests |

All **35 Vitest test files** were executed in bounded groups to accommodate the long Windows integration suites: **31 files passed, 1 failed, 3 skipped; 210 tests passed, 1 failed, 6 skipped**. The sole failure is in `tests/cli.test.ts`, “prints the version without running diagnostics”: the assertion expects `rcommander 0.2.0`, while the unchanged `package.json` declares `0.3.0`. The CLI source and package metadata were not changed in B1. This is an unrelated repository test/metadata mismatch; it does not fail the B1 suite.

## 5. SDK implementation detail confirmed during B1

The SDK's auto-opened subscription exposes `honoredFilter`, not `filter`; the exact capability bit is `honoredFilter.toolsListChanged`. B1 checks that field and observes the subscription's `closed` promise. A non-local termination downgrades the session to `manual-refresh-only`, marks it degraded and preserves the last known catalog until a new generation reconnects.

## 6. Explicitly not done

- No changes to `src/mcp-manager.ts` or Host registration/proxy slots.
- No changes to `package.json` or `package-lock.json`; no dependency installation.
- No public status tool or management API changes.
- No runtime config or live process changes.
- No tunnel-client source changes.
- No commit, staging or push.

## 7. Remaining B1 gates

- Complete the current full repository test rerun and record final totals.
- Reconcile the final B1 result against the acceptance matrix and explicitly record any unrelated repository test failure.

The B1-specific protocol, pagination, concurrency, shutdown, generation and upstream-isolation tests are now covered by the 19-test focused suite.
B2 remains a separate stage. No Host proxy registration or catalog transaction work is authorized by this progress note.


## 8. Final B1 closeout and B2 review reference — 2026-12-08

Section 7 above records the interim state before the final acceptance follow-up and is superseded by this closeout. There are **no remaining B1 acceptance gates**: the isolated B1 suite passes 19/19; typecheck and build pass. The repository-wide grouped test result and the unrelated CLI version mismatch are recorded in Sections 4 and 6 above.

B1 is **COMPLETE as an isolated Bridge Core stage**. Host proxy registration and manager wiring remain outside B1.

The separate read-only B2 Host integration review is recorded in MCP_BRIDGE_B2_HOST_INTEGRATION_REVIEW_2026-12-08.md. It does not authorize B2 implementation. **B2 remains NOT AUTHORIZED.**


## 9. B2 authorization and boundary update — 2026-12-08

The earlier statements in Sections 7–8 that B2 was not authorized are historical and were accurate when written. The owner subsequently issued a separate explicit authorization for full B2 implementation. B2 is now complete in the isolated working tree; the B1 implementation boundary itself remains unchanged.

See `MCP_BRIDGE_B2_IMPLEMENTATION_PROGRESS_2026-12-08.md` for the B2 implementation and verification record. No live Host, production tunnel-client, dependency/configuration or deployment changes were made.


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
