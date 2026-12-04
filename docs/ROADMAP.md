# Zone MCP — Roadmap and Delivery Gates

Status: Stage 0 reviewed and closed. Stage 1 is complete: protocol bootstrap passed, two commits exist, and private GitHub repository berkcoff/zone-mcp is synchronized. No Windows automation, broad filesystem access or arbitrary command execution is enabled.

## Stage 0 — Project foundation and contract
**Status: COMPLETE (documentation baseline reviewed).**  
Deliverables: project folder, architecture, security model, tool catalog, module specs, tunnel plan, data/audit model, test strategy, roadmap, decision log, runbook, Stage 0 review and SDK baseline.  
Exit evidence: docs cross-checked; actual host OS discrepancy recorded; SDK v2 package line and version verified; security approval semantics clarified.

## Stage 1 — Environment and minimal MCP bootstrap
**Status: COMPLETE.**
- Verified OS/build, Node/npm, PowerShell 7, Git and local project state.
- Initialized separate Git repository on `main`; created private GitHub remote `https://github.com/berkcoff/zone-mcp` and pushed `main`.
- Local Git identity: `kot-begem0t <berckof@gmail.com>`; configured only in this repository.
- Pinned official MCP SDK v2 server/client packages and build tooling.
- Implemented a minimal server with one harmless diagnostic tool only.
- Implemented a client using the official client SDK and stdio transport.
- Verified initialize/list-tools/call-tool round trip.
- Added typecheck/build/test scripts and generated package-lock.
- No filesystem, command, secret, process, window, mouse or keyboard tools.
**Completed checks:** typecheck, one Vitest test, build, real SDK client/server stdio smoke test, npm audit (0 vulnerabilities reported).  
**Exit criteria met:** explicit-path staging; documentation and bootstrap commits created; checks passed; `main` synchronized with `origin/main`; working tree clean.

Stage 1 commits: 1f242e558448d22cfb43c033a87132f89fe83323 (documentation baseline); 791c1b38dfcf49c9f812b733b6c3a7eab1e9316d (MCP SDK v2 bootstrap).

## Stage 2 — Security foundation
- Implement config schema, deny-by-default policy engine, capability profiles.
- Implement path canonicalization and filesystem boundary checks.
- Implement command profile validation, approvals, redaction and audit.
- Define a trusted out-of-band approval channel for sensitive/secret/destructive operations.
- Security test harness and synthetic attack cases.
**Exit:** negative tests prove that missing config, unknown path, unapproved command and invalid/replayed approval all deny.

## Stage 3 — Filesystem read operations
- system info, list, search, metadata, bounded read, compare/hash.
- Add pagination, cancellation and resource limits.
**Exit:** read-only profile works only within explicit approved roots.

## Stage 4 — Filesystem write operations
- create, write, patch, copy, move and delete.
- Dry-run plans, exact target manifests, expected hashes and approval.
- Atomic writes and conflict handling.
**Exit:** tests prove no out-of-scope writes/deletes and correct approval binding.

## Stage 5 — Command Engine
- Named command profiles, executable allowlist and fixed argument schemas.
- Process output capture, timeout, cancellation, redaction and process-tree cleanup.
**Exit:** no arbitrary script tool; command injection negative tests pass.

## Stage 6 — Process and Task Managers
- Process discovery and safe process identity.
- Long-running tasks, task IDs, progress, output, stop and recovery.
- Idempotency and concurrency controls.
**Exit:** restart/cancel/retry tests pass; no duplicate side effects.

## Stage 7 — Windows and Desktop Automation
- Window enumeration/actions, screenshots, UI Automation, mouse and keyboard.
- Target process/window binding, focus verification, emergency stop.
- Sensitive UI deny/approval rules.
- Test Windows 10 dev-host compatibility and Windows 11 target behavior separately.
**Exit:** fixture desktop tests pass; automation cannot bypass resource policy.

## Stage 8 — Git Manager and project workflows
- Status, diff, log, branches, tests/build profiles.
- Exact-path staging only and preservation of untracked/user changes.
**Exit:** disposable repository integration suite passes.

## Stage 9 — Secure MCP Tunnel and ChatGPT integration
- Verify current product plan/workspace eligibility and Platform permissions.
- Install official tunnel-client and configure secret-safe profile.
- Connect through Secure MCP Tunnel; no inbound ports.
- Read-only discovery first, then approval-required test.
**Exit:** successful tool invocation from supported client; disconnect/revocation validated.

## Stage 10 — Hardening and operational release
- Performance, rate/concurrency limits, recovery, backups, logs, updates and rollback.
- Threat review, dependency audit, reproducible build and documentation.
- Optional Windows startup integration only after explicit owner approval.
**Exit:** signed-off operational runbook and release checklist.

## Stage dependencies

Stage 2 security foundations block all write, command, desktop and secret capabilities. Stage 3 may be prototyped only after a read-only policy profile exists. Stage 9 can be tested independently with a minimal safe MCP server but does not authorize full capability activation.

## Progress reporting

Each stage records: baseline commit, scope, files changed, tests run, evidence, known risks, deviations, owner decisions and next gate. Do not mark a stage complete based only on documentation or code compilation.
