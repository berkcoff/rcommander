# MCP Bridge B2 — Host integration technical review

**Date:** 2026-12-08

**Repository:** C:\Users\evgeny\rcommander

**Reviewed baseline:** 3e5ed8f6e610b85ab7ce6a06365063a1e46f8cea (main, ahead of origin/main by 7 commits)

**B1:** COMPLETE — isolated Bridge Core

**B2:** REVIEW COMPLETE; IMPLEMENTATION COMPLETE — see MCP_BRIDGE_B2_IMPLEMENTATION_PROGRESS_2026-12-08.md

## 1. Review scope and method

This is a read-only technical review of the Host integration boundary, atomic proxy-slot replacement and notification batching. It inspected the current Host manager, Host bootstrap/registration instrumentation, B1 Bridge public surface, the B1/B2 implementation contract, the ADR and existing manager/Bridge tests.

No production source, configuration, package metadata, dependency, running process or tunnel-client was changed. No test was run as part of this B2 review. No file was staged, committed or pushed.

## 2. Executive conclusion

B2 is technically feasible within the approved architecture and should retain the existing 1,024 physical reserved slots (512 plain + 512 output-schema) and 512 active-tool aggregate ceiling. However, the existing Host manager cannot simply be wired to B1 as-is.

The central change is to make the Bridge the sole owner of upstream MCP Client/session/catalog state, while the Host manager remains the owner of configuration, secure transport construction, stdio process identity and Host lifecycle. A separate Host projection component must translate one complete Bridge snapshot into the existing proxy slots through a synchronous, rollback-capable transaction.

The current manager's refresh path is not atomic, and the current Bridge event API does not itself provide a durable projection retry/acknowledgement mechanism. These are the principal integration design gates.

## 3. Findings

### B2-R1 — P1: Existing refresh exposes an empty/partial catalog and rollback is not reliable

**Evidence:** src/mcp-manager.ts, refresh(), registerProxies(), unregisterProxies() and releaseProxySlot().

The current refresh sequence unregisters all old slots, awaits registration of the new tool set, and on failure attempts to re-register the previous definitions. The old catalog is therefore removed before the replacement is ready. In addition, the rollback error is swallowed. This does not satisfy the required previous-catalog-preservation guarantee.

**Required B2 disposition:**
- Do not reuse the current unregister-then-register refresh sequence.
- Precompute a complete projection plan before touching any registered slot.
- Keep an explicit immutable record of the currently committed slot bindings, including callbacks, schemas, descriptions, annotations, pool/index and ownership.
- Apply all slot and ownership-map changes synchronously in one event-loop turn, with no await.
- On a synchronous update failure, restore the exact previous bindings and ownership maps before leaving the batch.
- If rollback itself fails, fail closed for affected routes independently of best-effort slot cleanup, mark projection health degraded, and reconcile to a known safe disabled-slot view.

### B2-R2 — P1: Notification batching is required; notification delivery failure is a separate problem

**Evidence:** ADR §17.7 and the installed SDK 2.4.0 behavior recorded there; Host registration instrumentation is in src/mcp-server.ts.

The SDK emits tools/list_changed for each registerTool() and RegisteredTool.update(). A multi-slot update can therefore create a notification burst. A disposable fixture previously demonstrated that wrapping the public McpServer.sendToolListChanged() method can suppress intermediate calls and emit one notification after the synchronous batch, while ordinary updates outside the batch still notify independently.

**Required B2 disposition:**
- Use a narrowly scoped synchronous notification batch around the projection transaction.
- Preserve the original method's this, return value and synchronous exception behavior.
- Do not suppress native Host tool changes outside an active Bridge projection transaction.
- Emit exactly one notification after a successful catalog commit; a successful local rollback requires no notification if the externally visible catalog is unchanged.
- Do not roll back a locally committed catalog merely because downstream notification delivery later fails.

**Remaining technical evidence gate:** the public sendToolListChanged() surface returns void, while notification delivery is asynchronous. The exact mechanism for safely observing delivery rejection without changing SDK semantics or creating an unhandled rejection is not yet proven. This must be resolved with a disposable SDK fixture before implementation is accepted. The prior wrapper experiment proves batching feasibility, not asynchronous delivery-error observability.

### B2-R3 — P1: Bridge projection failure needs explicit acknowledgement and reconciliation

**Evidence:** src/mcp-bridge/bridge.ts, publish() calls listeners synchronously and catches/ignores listener exceptions.

The Bridge commits its own snapshot before notifying Host listeners. If Host projection fails, the Bridge snapshot has already advanced, but the current event API has no acknowledgement, retry or projection-health channel. Because listener exceptions are swallowed, throwing from the Host adapter cannot communicate failure back to Bridge or trigger a later event. A successful Bridge refresh may therefore leave Host and Bridge catalogs at different revisions indefinitely.

**Required B2 disposition:**
- The Host adapter must catch projection errors itself and never rely on throwing through onCatalogChanged().
- Track at least bridgeRevision, hostCatalogRevision, projectionPendingRevision and a bounded projection-health/error category.
- Provide an explicit internal reconciliation path that can re-read bridge.getSnapshot() and retry the latest complete snapshot even if no new Bridge event arrives.
- Coalesce repeated pending revisions; never queue one projection task per notification.
- Ensure a newer snapshot supersedes an older pending projection.
- Expose projection degradation through existing Host status/list surfaces without adding a new public MCP tool.

### B2-R4 — P1: Preserve a single owner for upstream sessions while retaining Host process-identity controls

**Evidence:** src/mcp-manager.ts currently owns Client, transport, tool definitions, proxy slots and stdio PID/creation-time metadata. B1 McpBridge now owns Client, transport, upstream generations, tool snapshots and routing.

Keeping both old ActiveServer state and B1 session/catalog state as independently mutable authorities would create duplicate lifecycle and stale-state hazards. Conversely, moving all process supervision into Bridge would weaken the existing Host security/lifecycle boundary.

**Required B2 disposition:**
- Bridge is the only authority for upstream MCP Client/session, generation, catalog and tool routing.
- Host manager remains the authority for config validation/persistence, credential resolution, secure transport creation, Host operation/lifecycle tracking and stdio PID + creation-time ownership.
- Keep Host process metadata keyed to the matching server/session generation; do not allow metadata from an earlier generation to validate a newer session.
- Verify/capture stdio process identity before the first Bridge snapshot becomes publicly callable. The current manager performs process identity capture before proxy publication; B2 must preserve that ordering, potentially by validating inside the Host transport factory before returning the transport to Bridge.
- On stop/restart, close the Bridge-owned session and preserve the existing exact PID + creation-time wait/verification semantics. Do not add a second upstream Client to the manager.

### B2-R5 — P1: Complete aggregate validation must precede every slot mutation

**Evidence:** B1 catalog.ts enforces 64 tools per server and validates original names, but Bridge itself does not enforce the Host's maximum of eight configured servers or 512 aggregate active tools. Its proxy-name function sanitizes and truncates names to 80 characters; it validates each generated name but does not check aggregate generated-name uniqueness.

**Required B2 disposition:**
- Validate the complete aggregate snapshot against the Host's eight-server and 512-active-tool limits.
- Detect collisions across the final public proxy names after sanitization/truncation, not merely duplicate upstream names.
- Validate every input/output schema and annotation using the Host's established conversion/validation path before changing a slot.
- Build a deterministic plan across both slot pools. Preserve existing slot assignments for unchanged proxy identities where possible; allocate new slots only for additions or pool changes.
- Validate all capacity and ownership constraints before beginning the transaction.
- Keep native Host tools and their registrations untouched.

### B2-R6 — P2: Operation cancellation/deadlines need an explicit Host-to-Bridge mapping

**Evidence:** B1 McpBridge.start() accepts an optional signal, but its transport factory does not accept one; refresh() has no signal parameter; refreshEntry() calls listTools() without a signal; stop() has no signal. The existing Host manager passes OperationContext.signal to connect/listTools/ping/process operations.

**Required B2 disposition:**
- Define how Host operation deadlines and cancellation reach Bridge connect, refresh, tool call and shutdown operations.
- Do not allow a cancelled Host management operation to leave unbounded discovery/projection work running.
- Preserve per-call timeout/cancellation and never replay an uncertain tool call.
- If B1 API changes are needed for this mapping, treat them as part of a separately authorized B2 implementation plan, not as implicit permission in this review.

### B2-R7 — P2: Existing tests do not cover the Host transaction acceptance gates

**Evidence:** tests/mcp-manager.test.ts covers basic start/call/refresh/stop behavior. tests/mcp-bridge.test.ts covers isolated Bridge behavior. Neither suite currently proves the B2 projection transaction, rollback or notification batching.

**Required B2 test matrix:**
1. Initial projection of empty, single-server and multi-server snapshots.
2. Add/remove/rename/schema/output-schema/annotation changes across multiple slots.
3. Stable slot reuse and deterministic allocation across both pools.
4. Duplicate final proxy names caused by sanitization/truncation rejected before mutation.
5. Aggregate server/tool limit and pool capacity rejection before mutation.
6. Exactly one Host tools/list_changed for a multi-slot successful commit.
7. No notification when a failed transaction rolls back to the identical previous public catalog.
8. Injected slot-update failure with exact successful rollback.
9. Injected rollback failure: projection degraded, affected routes fail closed, safe disabled-slot reconciliation and one notification for the resulting view.
10. Native Host tool registration/update outside the batch still emits its own notification.
11. Asynchronous notification-delivery rejection is observed/reported without unhandled rejection and without rolling back a committed catalog.
12. Calls already in flight during replacement may complete; new calls resolve only against the committed projection.
13. Bridge event projection failure is recorded and later reconciled from the latest snapshot without requiring a new upstream notification.
14. Stale Bridge generation/revision cannot overwrite a newer Host projection.
15. stdio PID + creation-time mismatch blocks publication or tears down the exact matching generation.
16. Host cancellation, bounded shutdown and independent upstream failure isolation remain intact.

## 4. Recommended B2 implementation decomposition (not authorized here)

1. **HostBridgeAdapter:** one in-process adapter connecting manager configuration/lifecycle to the B1 Bridge; no second MCP Client/catalog.
2. **ProxyProjectionPlanner:** pure function converting a complete Bridge snapshot to a validated deterministic slot plan; no side effects.
3. **ProxySlotRegistry:** owns the 512 + 512 preallocated handles, current binding snapshots and ownership maps.
4. **ProxyCatalogTransaction:** synchronous apply/rollback with scoped notification batching and a committed Host catalog revision.
5. **ProjectionHealth/Reconciler:** records pending/committed revisions and performs bounded reconciliation after failed projection or notification delivery.
6. **Manager orchestration refactor:** preserve public mcp_server_* semantics, config schema, transport security, credentials, process identity and lifecycle while delegating all upstream Client/session/catalog work to Bridge.
7. **Disposable Host integration tests:** exercise the actual SDK 2.4.0 Host server and upstream fixtures without connecting to the live Host or production tunnel-client.

Suggested implementation order after separate authorization: pure planner and validation tests; transaction/rollback and batching fixture; Host adapter and lifecycle/process metadata bridge; manager orchestration switch; end-to-end disposable Host tests; full repository regression.

## 5. Review disposition

- **B1:** COMPLETE as an isolated Bridge Core stage. Its 19/19 focused tests, typecheck and build results remain recorded in the B1 progress note and contract §16.
- **B2 architecture:** feasible; retain the existing slot model and approved responsibility split.
- **B2 implementation:** NOT AUTHORIZED. This review does not authorize source changes, Host wiring, proxy registration changes, config/dependency changes, live process changes, commits or pushes.
- **Next gate:** owner separately authorizes B2 implementation after reviewing these findings and the proposed acceptance matrix.


## 6. Implementation follow-up — 2026-12-08

The review above is the original read-only assessment and remains historically accurate. The owner subsequently authorized full B2 implementation in a separate decision. B2 has now been implemented; this supersedes the review-time statement that implementation was not authorized.

Implementation details, acceptance evidence and remaining boundaries are recorded in `MCP_BRIDGE_B2_IMPLEMENTATION_PROGRESS_2026-12-08.md`. Summary: the five-file Host/Bridge integration suite passes 39/39; typecheck and build pass. The full repository suite has one unrelated CLI version assertion failure (expected 0.2.0 versus unchanged package.json 0.3.0). No live Host/tunnel-client, deployment, package/config change, commit or push was performed.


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
