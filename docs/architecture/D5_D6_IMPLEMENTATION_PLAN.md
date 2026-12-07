# D5/D6 implementation plan - direct-local RCommander

**Status:** IMPLEMENTATION PLAN WITH EXECUTION RECORDS; the original planning authorization was documentation-only, and later D5-D/D6-A/B/C implementation authorizations are recorded below.
**Owner decision basis:** `docs/DECISION_LOG.md` РІР‚вЂќ ZM-015 owner decision, D5 local data lifecycle and D6 direct-call semantics (2026-12-05)
**Scope:** implementation planning, sequencing, test design and acceptance criteria only. No production code, tests, dependencies, runtime configuration, MCP tool registration, Windows capability, tunnel settings or deployment are changed or authorized by this plan.

## 1. Purpose and non-negotiable boundaries

This plan translates the owner-approved D5/D6 architecture policy into small, independently reviewable implementation work packages. It is not implementation authorization. Each package must be separately authorized before source changes begin; a later package must not be inferred as authorized by approval of an earlier one.

The connected product boundary remains unchanged:

- Only `system_info` is registered in `src/mcp-server.ts`.
- The six capability flags remain false; no filesystem, command, secret, process, desktop or Git access is enabled.
- No MCP Tasks, background queue, durable task registry, task recovery or automatic mutation replay is introduced.
- No local owner-consent/Allow-Deny ceremony is reintroduced. Capability-category settings remain in ChatGPT plugin settings.
- No RCommander cloud service, relay, hosted queue, telemetry or backup is introduced.
- The OpenAI `tunnel-client` remains an external component. RCommander must not claim control over its internal logs, retention, credential lifecycle or deletion.
- The current connected path is stdio. The development HTTP adapter and existing HTTP Host supervisor are not proof of stdio cancellation/shutdown behavior and must not be treated as interchangeable.

## 2. Binding policy constants and invariants

| Policy | Binding value / invariant |
|---|---|
| Audit retention | 30 days, measured from a validated UTC event timestamp; malformed/future timestamps are handled conservatively and never used to delete evidence |
| Audit rotation | At most 5 segments, each at most 10 MiB; no sixth segment and no silent truncation |
| Audit integrity | SHA-256 chain verifiable across segment boundaries; verify before append, rotation and retention deletion; fail closed for security-sensitive operations on missing/corrupt/ambiguous chain |
| Persisted request data | No raw MCP arguments, results, file contents, secrets or task checkpoints persisted |
| Diagnostics | No persistent verbose diagnostics by default; future export must be explicitly user-initiated, bounded and redacted |
| Temporary files | Known successful-operation temporary files may be removed; unknown/orphaned files after crash are preserved for review |
| Backup/export | No automatic local or cloud backup; future export/backup requires separate design and excludes secrets/transient payloads |
| Secrets | Runtime credentials remain in Windows Credential Manager or another separately approved OS-protected store; never in repo/config/log/export/backup |
| Uninstall/reset | Explicit action; remove only identified RCommander-owned data; explicit choice for the RCommander credential; report incomplete deletion; no secure-erasure claim |
| Call model | Synchronous v1 only; no task queue, durable task registry or MCP Tasks |
| Operation deadline | 30 seconds default; 90 seconds absolute hard ceiling; shorter per-tool limits allowed |
| Cancellation | Cooperative/best-effort; no promise of rollback for completed external effects |
| Unknown outcome | No automatic replay of mutations; reconcile by fresh read before another mutation |
| Host shutdown | Stop accepting new calls; maximum 10 seconds grace; request supported cancellation; terminate without replay |

These values are policy constants, not yet implemented behavior. A test passing against a mock does not establish that the real ChatGPT РІвЂ вЂ™ Secure MCP Tunnel РІвЂ вЂ™ stdio Host path propagates cancellation or disconnect signals.

## 3. Current source baseline and planning implications

The plan is grounded in the current repository snapshot, not an assumed future architecture:

- `src/security/audit.ts` currently provides redacted JSONL records and a SHA-256 hash chain, but the queue and previous hash are per writer instance. It lacks cross-process locking, rotation, retention, ACL enforcement and bounded segment management. Its event shape currently permits fields such as `principal`, `resourceFingerprint` and arbitrary `metadata`; a generic redaction call is not a sufficient guarantee of the approved strict audit allowlist.
- `src/security/redaction.ts` is an existing redaction utility, but D5 requires an explicit allowlist before serialization, not redaction-only protection.
- `src/storage/windows.ts`, `src/storage/journal.ts` and `src/storage/secure-json.ts` already provide protected per-user LocalAppData path/ACL checks, strict bounded JSON, an atomic setup journal and recovery safeguards. Reuse these primitives where appropriate; do not create a parallel storage root or weaken existing fail-closed behavior.
- `%LOCALAPPDATA%\\RCommander` is the intended product data root. The root was not present during the prior local verification; implementation tests must use disposable fixtures and must not create or alter the owner's real root during planning.
- `src/mcp-server.ts` exposes only a short synchronous `system_info` handler. It currently has no shared operation context, deadline, cancellation token or mutation semantics to retrofit.
- `src/index.ts` serves stdio. `src/http.ts` is a separate development HTTP adapter. The HTTP adapter's request timeout and signal handling do not establish stdio behavior.
- `src/host/supervisor.ts` and its PowerShell/native helper implement a separate HTTP Host supervision model. Do not silently route the active stdio tunnel child through it or assume its stop grace equals the approved D6 stdio Host grace.
- Existing tests are in `tests/*.test.ts`; `npm run check` runs typecheck, Vitest, build and the stdio smoke test. `docs/TEST_STRATEGY.md` requires temporary fixtures, synthetic secrets and no real credentials in tests.
- `tunnel-client` logs/config are external. Their exact local log paths, retention, rotation and deletion controls must be inventoried separately before the product can claim an end-to-end local data lifecycle.

### D5-A execution status - 2026-12-05

**COMPLETE for the approved D5-A scope.** The strict schema-v2 audit event contract, producer call-site minimization, legacy-v1 fail-closed behavior, negative tests and audit data-flow inventory are implemented. D5-B, D5-C, D5-D and D6-A/B/C were subsequently separately owner-authorized and are recorded below.
## 4. Work-package sequence

### D5-A РІР‚вЂќ audit event contract and data-flow inventory

**Goal:** make the persisted audit schema provably minimal before changing file lifecycle behavior.

Planned work:
1. Enumerate every audit writer construction/call site and every current log/diagnostic output path, including CLI/setup/Host and error paths.
2. Define a strict versioned audit event allowlist. Candidate fields are timestamp, event ID, bounded tool/action identifier, policy decision, outcome/result code, bounded error code and duration. Correlation/operation identifiers are included only if demonstrably non-sensitive, bounded and required for diagnostics. Do not store principal identifiers, full paths, resource fingerprints, arbitrary metadata, raw arguments/results or payload snippets by default.
3. Validate lengths, enums, numeric ranges and timestamp format before serialization. Unknown fields are rejected or dropped before any write; they must never flow through a spread of caller-supplied metadata.
4. Document an explicit field-by-field data-flow matrix for current and future sinks. Treat terminal output, thrown errors, crash reports and tunnel-client logs as separate sinks.
5. Keep existing audit schema compatibility explicit. If a schema change is needed, define a versioned reader/rotation policy; do not silently reinterpret old records.

Tests:
- Positive schema/allowlist tests for each permitted field and boundary value.
- Negative tests proving arbitrary metadata, path, token, environment, request/result payload and unknown properties cannot reach disk.
- Synthetic-secret tests across success, denial, exception and timeout paths.
- Fuzz/oversize tests for malformed JSON, invalid timestamps, overlong strings, NaN/infinity and unsupported enum values.

Acceptance:
- Every persisted audit field is enumerated and justified by the owner-approved purpose.
- No untrusted object spread or generic metadata path can bypass the allowlist.
- Redaction tests inspect actual serialized bytes, not only helper return values.
- No raw MCP request/result or secret appears in any tested persistent sink.

### D5-B РІР‚вЂќ single-writer coordination, protected files and crash-safe append

**Depends on:** D5-A.

**Goal:** ensure multiple Host instances/processes cannot corrupt or fork the chain and that audit files have the same protection expectations as other RCommander state.

Planned work:
1. Introduce a single-writer protocol spanning processes, not merely a Promise queue per `FileAuditWriter` instance. Lock acquisition must be exclusive, bounded and fail closed; stale-lock recovery must be conservative and must not break a live writer's lock.
2. Resolve and validate the canonical LocalAppData RCommander audit directory using existing storage path/reparse-point checks.
3. Apply and read back protected Windows ACLs for directory, lock and segment files; reject unexpected entries, reparse points, unsafe parent ACLs and ambiguous states.
4. Use bounded, crash-safe append/flush semantics. Define what a partial final JSONL line means; never silently truncate or skip it. Preserve evidence and block security-sensitive use until integrity is reconciled.
5. Re-verify the complete active chain while holding the cross-process lock before append.
6. Ensure lock release on normal completion and process exit; test crash/stale-lock behavior without assuming a stale lock is safe to steal solely from age.

Tests:
- Two independent writer instances and two child processes appending concurrently; verify one linear chain with no duplicate/forked previous hashes.
- Lock contention, timeout, owner-process crash, stale lock, malformed lock and lock-file reparse-point cases.
- Windows ACL read-back tests on a dedicated temporary directory, including inherited broad permissions and wrong-owner fixtures.
- Partial line, truncated write, disk-full/write failure, process termination during append and restart verification.
- Ensure a failed append does not advance in-memory chain state or permit a subsequent append to a broken chain.

Acceptance:
- Concurrent writers produce one verifiable chain or one writer fails closed; never two accepted branches.
- All audit paths/files pass canonical-path, reparse-point and ACL checks before read/write.
- Partial/corrupt/ambiguous files are preserved and security-sensitive actions fail closed.
- No test touches the real user's `%LOCALAPPDATA%\\RCommander` or actual credential store.

### D5-C РІР‚вЂќ segmented rotation, 30-day retention and bounded storage

**Depends on:** D5-A and D5-B.

**Goal:** implement the approved 5 Р“вЂ” 10 MiB / 30-day lifecycle without losing chain verifiability.

Planned work:
1. Specify segment naming, ordering, metadata/header format and the exact cross-segment anchor (previous segment terminal hash plus segment identity/version).
2. Rotate before an append would exceed 10 MiB. A record larger than the permitted segment capacity is rejected without partial write; do not split a JSON record.
3. Maintain no more than five segments. Define safe behavior when the oldest segment is not eligible for deletion, when a segment is missing, or when a new segment cannot be created: stop audit-dependent security-sensitive work and preserve evidence rather than deleting an unexpired segment or silently exceeding the cap.
4. Validate every segment and cross-segment anchor under the writer lock before appending, rotating or pruning.
5. Apply 30-day retention only to verified segments/events with trustworthy timestamps. Clock rollback, future timestamps, invalid timestamps or chain uncertainty must never cause premature deletion; quarantine/blocked state is preferable to guessed retention.
6. Define startup reconciliation for interrupted rotation (e.g. segment created but manifest not atomically updated). Use atomic metadata updates and deterministic recovery; never infer that a partially completed rotation succeeded.
7. Ensure the configured maximum is enforced under concurrency and across restart.

Tests:
- Exact boundary tests at 10 MiB minus one, exactly 10 MiB and one byte over.
- Rotation at boundary and chain verification across all segments/restart.
- Five-segment cap, oldest segment younger than 30 days, oldest expired, missing segment, corrupt segment, corrupt anchor and interrupted rotation.
- Clock rollback/future timestamp/malformed timestamp and retention boundary tests using injected clock.
- Disk-full and permission-denied during segment creation/manifest replacement.
- Property-based sequence tests for append/rotate/restart/prune preserving chain invariants.

Acceptance:
- No segment exceeds 10 MiB and no more than five segments are accepted.
- Retention never deletes unexpired or unverifiable data.
- Cross-segment chain is independently verifiable after process restart.
- Any ambiguity blocks security-sensitive operations and preserves all relevant evidence; no silent truncation or data loss.

### D5-D РІР‚вЂќ diagnostics, temporary files, uninstall/reset and external-component boundary

**Depends on:** D5-A through D5-C for audit data; may be planned independently but not implemented before the audit storage contract is stable.

**Goal:** make all local data classes and deletion ownership explicit.

Planned work:
1. Inventory RCommander-owned files by canonical root and ownership marker: configuration, setup journal, audit segments, lock/manifest files, known temp files, launcher/profile artifacts where product-managed, and installation identity.
2. Inventory external `tunnel-client` files/logs separately. Record observed version, configuration, file paths and available documented controls without reading or exporting secret values. Mark retention/deletion guarantees that RCommander cannot enforce as external dependencies/limitations.
3. Define default diagnostics as non-persistent. If diagnostic export is later proposed, specify an explicit user action, preview/redaction, size bound, secret exclusion and output destination before implementation.
4. Define safe cleanup only for known product-owned temporary files after successful completion. Unknown/orphaned files after crash are preserved and surfaced for review.
5. Specify uninstall/reset as a dry-run inventory followed by explicit user choice. Delete only exact RCommander-owned paths after path/ACL/reparse-point verification. Offer a separate explicit deletion action for the exact Credential Manager target `ZoneMCP-OpenAI-Tunnel-RuntimeKey`; never enumerate/delete unrelated credentials.
6. Report partial failures and remaining paths. Do not claim secure erasure, removal from external component logs, backups, filesystem snapshots or cloud service retention.
7. Keep installation identity stable across ordinary upgrade/restart. Reset it only in an explicit reset/uninstall flow and define its consequences for any future binding.

Tests:
- Inventory tests with owned, unrelated, unknown and reparse-point entries.
- Dry-run output includes only owned targets and never exposes credential material.
- Delete tests against temporary fixture roots only; unrelated sibling files survive.
- Credential deletion adapter tests use a mock OS boundary; no real user credential is deleted in CI.
- Partial deletion, access denied, locked file and external-component-unavailable cases report accurately.
- Orphan/temp recovery tests preserve unknown files.

Acceptance:
- Every data class has owner, location, sensitivity, retention and deletion rule.
- Uninstall cannot delete outside the exact owned root or unrelated Credential Manager entries.
- Dry-run and explicit confirmation are distinct; partial failures are visible.
- External tunnel-client data handling is clearly marked as outside RCommander control.

### D6-A РІР‚вЂќ synchronous operation context and deadlines

**Goal:** create one bounded execution contract for future tools without introducing tasks or expanding the current tool set.

Planned work:
1. Define an in-memory operation context with request/correlation identifier (non-sensitive), monotonic start/deadline, abort signal, shutdown state and bounded resource budget.
2. Default deadline is 30 seconds; each tool may select a shorter deadline; validation rejects any configured/requested deadline above 90 seconds. Use a monotonic clock for elapsed-time enforcement, not wall-clock timestamps.
3. Define how the MCP handler receives the context and how downstream operations propagate it. A timeout wrapper alone is insufficient if child operations continue running; every cancellable layer must observe the signal.
4. Distinguish deadline exceeded before execution, during reversible work and after a side effect may have occurred. The latter must not be reported as a clean failure if the outcome is uncertain.
5. Keep `system_info` behavior and registration unchanged. Add only internal test fixtures/adapters during the separately authorized implementation stage.

Tests:
- Deadline default, shorter per-tool deadline, exact 30-second/90-second boundaries and rejection above 90 seconds.
- Monotonic clock behavior under wall-clock jumps.
- Deadline propagation through nested async work and child-process adapter mocks.
- A timed-out handler cannot continue an unbounded background operation unnoticed.
- No task/payload is persisted on timeout.

Acceptance:
- Every future tool has an explicit deadline no greater than 90 seconds.
- Deadline expiry is observable and propagated; no detached work continues unless explicitly designed and separately approved.
- Existing `system_info` remains the only registered MCP tool and retains its harmless behavior.

### D6-B РІР‚вЂќ cancellation, disconnect and unknown-outcome contract

**Depends on:** D6-A.

**Goal:** make cancellation semantics honest and prevent accidental mutation replay.

Planned work:
1. Propagate cooperative cancellation through the operation context and all supported downstream adapters.
2. Define cancellation checkpoints before irreversible effects and the behavior after an irreversible effect begins/completes.
3. Define stable internal result/error categories, including a distinct ambiguous/`OUTCOME_UNKNOWN` state where the MCP response can express it without falsely implying success or non-execution.
4. Treat client disconnect and tunnel loss as loss of response channel, not proof of cancellation. Do not automatically retry/replay any mutation.
5. Require a fresh read/reconciliation step before a subsequent mutation after an ambiguous result. Do not promise exactly-once semantics.
6. Do not add idempotency persistence or a durable operation ledger under this package; if later needed, it requires separate owner-approved data design consistent with no raw payload persistence.

Tests:
- Cancel before work, during reversible work, immediately before side effect, during side effect and after completion.
- Simulated disconnect at each boundary; verify no automatic replay.
- Ambiguous result mapping and fresh-read requirement in a future-tool fixture.
- Cancellation acknowledgement never asserts rollback of completed side effects.
- No raw arguments/results or checkpoints written to disk.

Acceptance:
- Cancellation is documented and tested as cooperative/best-effort.
- Disconnect/timeout never implies non-execution.
- Mutations are never automatically replayed after ambiguous outcomes.
- Unknown outcome is explicit and requires reconciliation before a new mutation.

### D6-C РІР‚вЂќ Host shutdown and real stdio/tunnel lifecycle validation

**Depends on:** D6-A and D6-B.

**Goal:** enforce the 10-second shutdown grace on the actual connected stdio Host path, not merely on the development HTTP adapter.

Planned work:
1. Map actual process ownership and signal delivery: ChatGPT/Tunnel РІвЂ вЂ™ tunnel-client РІвЂ вЂ™ stdio child Host. Identify which process receives Ctrl+C/SIGINT/SIGTERM and what the current tunnel-client does when its child exits or is terminated.
2. Define Host lifecycle states: accepting, draining, cancelling, stopped/forced-stop, and the behavior of repeated/late signals.
3. On shutdown, stop accepting new requests first, allow no more than 10 seconds for in-flight operations, request cooperative cancellation, then exit. A hard-stop path must not claim rollback or replay.
4. Ensure signal handlers are installed once and do not swallow default process termination indefinitely. Ensure shutdown is idempotent and bounded even if a handler ignores cancellation.
5. Separate Host shutdown from tunnel-client shutdown. Do not kill or restart the external tunnel-client from the Host unless a separately approved lifecycle contract requires it.
6. Verify stdio protocol output remains clean: diagnostics go to stderr/approved local sink, never corrupt stdout MCP framing.
7. Do not adopt the existing HTTP `LocalHostSupervisor` as the stdio supervisor without a separate transport-specific review.

Tests:
- Unit tests for state transitions, duplicate signals, new-call rejection during drain and 10-second hard deadline using injected monotonic clock.
- Integration tests spawn a disposable stdio Host child and deliver supported signals; verify graceful exit and bounded forced exit.
- In-flight cancellable and non-cancellable fixture operations; confirm total shutdown never exceeds 10 seconds plus small test harness tolerance.
- Tunnel-client child-exit/reconnect behavior tested with a disposable fixture or documented as external behavior if no safe harness exists.
- Verify no orphaned child process, no automatic operation replay and no protocol noise on stdout.
- Manual end-to-end test through the actual tunnel with only `system_info` exposed; no Windows resource tool is involved.

Acceptance:
- New calls are rejected once shutdown begins.
- Graceful drain/cancel is attempted and the Host terminates within the 10-second policy bound.
- Any interrupted mutation is classified as potentially unknown; no replay occurs.
- Actual stdio behavior is evidenced separately from HTTP adapter tests.
- Tunnel-client behavior is not misrepresented as RCommander-controlled where it is external.

## 5. Cross-cutting validation and release gates

Every implementation package must satisfy all applicable gates:

1. `npm run typecheck`, `npm test`, `npm run build`, and `npm run smoke` pass; `npm run check` is the aggregate gate.
2. Tests use disposable temporary roots, synthetic secrets and mocked OS/credential boundaries. No test accesses real user files, actual Credential Manager entries, actual tunnel credentials or production ChatGPT connection unless a manual test is separately authorized.
3. Windows-specific ACL, reparse-point, lock and process tests run on the supported Windows target. A Linux/CI mock is not accepted as proof of Windows ACL behavior.
4. Security tests cover malformed/oversized data, path escape, reparse points, ACL mismatch, concurrency, crash interruption, disk-full, partial writes and secret leakage.
5. Tests verify actual serialized bytes and process behavior, not only mocked return values.
6. No new dependencies unless separately justified and approved; lockfile changes require review.
7. No new MCP tool, OS capability or production access is added as a side effect of D5/D6 implementation.
8. No blind Git staging. Preserve all existing untracked `experiments/**` and `references/**` artifacts; stage only explicitly reviewed files.
9. Each package ends with a factual evidence report: files changed, tests run, platform, outputs, known limitations and remaining gates.

## 6. Recommended execution order and stop conditions

Recommended order:

1. D5-A audit schema/data-flow contract.
2. D5-B cross-process locking, ACL and crash-safe append.
3. D5-C rotation, chain continuity and retention.
4. D5-D external log inventory and explicit cleanup/uninstall design.
5. D6-A operation context/deadline.
6. D6-B cancellation/unknown outcome/no replay.
7. D6-C actual stdio shutdown and tunnel lifecycle validation.
8. Integrated regression and security review; then a separate release-readiness decision.

Stop conditions (fail closed):
- Any unknown/corrupt audit segment, broken hash chain, ambiguous lock owner or ACL/path mismatch.
- Any attempt to exceed 5 Р“вЂ” 10 MiB or delete an unexpired/unverifiable segment.
- Any possibility that raw request/result/secret data is persisted through an unreviewed sink.
- Any operation can continue unbounded after its deadline or shutdown grace.
- Any timeout/disconnect path can replay a mutation or report a false definitive outcome.
- Any behavior relies on undocumented tunnel-client cancellation/restart semantics.
- Any package would expand the MCP tool surface or enable Windows resources without a separate owner authorization.

## 7. Explicit non-goals and separately gated decisions

This plan does not decide or authorize:
- production authentication, verified ChatGPT human identity propagation or OAuth Resource Server implementation;
- HTTP vs stdio production transport changes;
- enabling filesystem, command, secrets, process, desktop or Git capabilities;
- new MCP tools, MCP Apps UI, MCP Tasks, task queue, background worker or persistent operation ledger;
- automatic startup, Windows service, scheduled task or tunnel-client lifecycle changes;
- external tunnel-client log deletion/retention guarantees;
- backup, diagnostic export, data migration or credential rotation beyond the existing owner-confirmed runtime key setup;
- implementation of any source code or tests.

Those exclusions described the planning-only authorization at document creation. Subsequent separate owner authorization approved D5-D and D6-A/B/C implementation as recorded below; unrelated exclusions remain in force. The current diagnostic-only `system_info` boundary remains in force; no new tools or capabilities were added.

## 8. Definition of plan completion

This document is complete when the owner can authorize one work package at a time with a clear dependency chain, test matrix, acceptance criteria and stop conditions. It is not a claim that D5/D6 controls are implemented, tested or release-ready.

## 9. D5-B execution record - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED for D5-B only, under separate owner authorization.** Detailed implementation and evidence: `docs/architecture/D5_B_AUDIT_WRITER_HARDENING.md`.

Implemented the canonical protected Local AppData audit destination, Windows ACL application/read-back for audit and lock files, exclusive cross-process lock with bounded contention, complete chain verification while holding the lock, append/flush before success, and fail-closed preservation of stale locks and partial/corrupt tails. The production SecurityEngine no longer uses the configurable project-relative audit directory for its default writer. The setup journal recognizes the audit file and lock as RCommander-owned root entries.

Windows disposable-fixture tests cover independent instances, two child processes, child termination while holding a lock, stale lock preservation, lock reparse-point rejection, ACL read-back, OS append failure and partial-line recovery. No test touches the real LocalAppData RCommander root or credential store. Final `npm run check` passed: TypeScript typecheck, Vitest **77 passed / 2 skipped**, production build and stdio MCP smoke.

Limitations: stale locks require manual review; no automatic stealing/recovery is attempted. Disk-full is not physically simulated; the OS write-failure case uses a read-only fixture. The partial-tail restart state is tested from a persisted truncated record, not by killing a process inside the kernel write. Rotation/retention, bounded segments and 30-day deletion were subsequently implemented in D5-C under separate authorization. D5-D and D6-A/B/C were subsequently separately authorized and are recorded below. No connected Host/tunnel restart or deployment occurred.


## D5-C implementation record - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED on Windows.** Detailed contract and limitations: docs/architecture/D5_C_AUDIT_RETENTION_AND_ROTATION.md.

- Up to five UTF-8 JSONL segments, each capped at 10 MiB; exact byte-size check before append and no record splitting.
- Strict integrity manifest with per-segment size/count/hash/timestamp metadata and a SHA-256 digest; cross-segment chain begins at a retained anchor hash and is verified under the D5-B writer lock.
- Rotation and manifest updates leave detectable orphaned files or stale metadata on ambiguous interruption and fail closed.
- Retention prunes only a verified oldest prefix whose newest timestamp is strictly older than 30 days. Future timestamps and clock rollback preserve evidence. The manifest anchor is committed before expired segment deletion.
- Windows ACL verification is batched across referenced segments; new segment and manifest files receive protected ACLs and read-back verification.
- The setup journal recognizes the fixed segment slots and manifest as RCommander-owned files.
- Tests cover byte-boundary arithmetic, rotation/restart continuity, 30-day boundary, expired-prefix pruning, future timestamps, five-segment cap, missing/orphaned/corrupt data and orphaned manifest temporary files.

Known limits: retention is segment-granular rather than per-record compaction, and is evaluated on audit writes, not by a background scheduler; idle expired files may remain until the next audit event. Existing schema-v2 single-file logs are adopted only if no larger than 10 MiB; oversized legacy files are preserved for manual disposition. Physical disk-full/power-loss testing is not claimed. No active Host/tunnel restart, real LocalAppData audit root or deployment was touched. D5-D and D6-A/B/C were subsequently separately authorized and are recorded below.

## D5-D implementation record - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED on Windows.** Full aggregate check: typecheck PASS; 115 tests passed / 2 skipped across 16 passing files (18 test files total); build PASS; MCP stdio smoke PASS. After the final uninstall revalidation change, typecheck, 39 focused tests, build and smoke passed again. Exact-target Credential Manager dry-run returned PRESENT without reading the secret value; product data root was absent. See `docs/architecture/D5_D_DATA_OWNERSHIP_AND_UNINSTALL.md`.

- Added exact ownership inventory and external tunnel-client boundary record. Inspection found no `%LOCALAPPDATA%\RCommander` product root; exact runtime Credential Manager target presence was verified without reading its value. An external tunnel-client v0.0.22 artifact was observed in a temporary extraction directory; command line, profile and logs were not inspected.
- Added dry-run-first `rcommander uninstall` and `rcommander reset`. Destructive product-data deletion requires `--confirm`; exact runtime credential deletion is a separate `--delete-runtime-credential` action and requires `--confirm`.
- Product deletion is restricted to fixed owned names under the canonical protected RCommander root. Reparse-point, regular-file and protected ACL checks are repeated before deletion. Unknown entries, writer locks, Host lifecycle markers and orphaned temp files block cleanup; no recursive delete is used. The exact RCommander launcher/profile files under the verified user profile are separately allowlisted; cleanup blocks while tunnel-client.exe is running, then applies and verifies protected ACLs and rechecks the process before deleting only those two files. Product-root locks/Host markers/unknown entries are rechecked before each deletion. Partial deletion reports remaining paths.
- Credential adapter uses Windows CredReadW/CredDeleteW for only the exact generic target `ZoneMCP-OpenAI-Tunnel-RuntimeKey`; no credential enumeration, secret read or unrelated deletion.
- Journal/config atomic writers preserve temp files on failed/ambiguous writes; successful rename consumes the temp name. Added Windows-only regression tests for failure-path temp preservation.
- Diagnostics remain non-persistent; no diagnostic export, external tunnel cleanup or cloud/backup deletion was introduced.

## D6-A implementation record - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED.** Full aggregate Windows check passed (typecheck, 115 tests passed / 2 skipped, build and stdio smoke). Added `src/operations/context.ts`: in-memory operation UUID, monotonic deadline, default 30 seconds, hard max 90 seconds, request/shutdown AbortSignal propagation, side-effect state and active-operation tracking. MCP `system_info` is wrapped; no tools/capabilities were added. A non-cooperative timed-out promise remains tracked until it settles.

## D6-B implementation record - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED.** Full aggregate Windows check passed (typecheck, 115 tests passed / 2 skipped, build and stdio smoke). Cooperative cancellation, stable failure categories and `OUTCOME_UNKNOWN` after possible side effects are implemented. Added in-memory `ReconciliationGate` requiring a one-time fresh-read permit before another mutation. No automatic replay, durable operation ledger or raw payload persistence. The current tool surface has no mutations; gate behavior is covered by internal tests.

## D6-C implementation record - 2026-12-05

**Status: LOCAL STDIO IMPLEMENTATION VERIFIED; external tunnel E2E NOT VERIFIED.** Full Windows check includes disposable SIGTERM child-process smoke (281 ms, stdout clean). The stdio entrypoint now uses `serveStdio` with an idempotent Host lifecycle, new-call rejection, cooperative abort, a total 10-second drain/close bound, and hard process exit on timeout. SIGINT/SIGTERM and stdin EOF are handled once. Stdout remains MCP-only; diagnostics use stderr. The smoke client spawns a disposable stdio Host, emits SIGTERM inside it, waits for exit and checks stdout cleanliness.

The external tunnel-client process was not restarted or terminated to avoid disrupting the existing connection. Its child-exit/reconnect behavior and manual end-to-end tunnel test remain NOT VERIFIED and are not represented as RCommander-controlled.