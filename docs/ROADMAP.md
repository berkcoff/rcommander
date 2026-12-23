# CURRENT AUTHORITATIVE ROADMAP — ZM-024 / ZM-025 — 2026-12-08

**This section is the current execution authority.** It supersedes earlier roadmap ordering/status statements below wherever they conflict with ZM-024 or the current accepted implementation evidence. Dated entries are retained as project history; they must not be interpreted as active gates when superseded here.

## Product objective

Deliver the complete capability for ChatGPT to discover and invoke tools from MCP servers running on the user's local PC through RCommander, and receive their results:

**ChatGPT -> MCP connection / Secure Tunnel -> RCommander Host -> MCP Manager / MCP Bridge -> configured local MCP server -> result back to ChatGPT.**

Bridge is an internal Node.js / TypeScript subsystem, not a separate product. Filesystem, Git and other MCP servers are examples, not an exhaustive or hard-coded list.

Canonical integrated description: `docs/architecture/CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md`. Binding owner decision: ZM-024 in `docs/DECISION_LOG.md`. The earlier Bridge ADR remains historical where it conflicts with the superseding Section 24 / ZM-024 correction.

## Accepted implementation baseline

The following are accepted and are not in the remaining implementation queue:

- Package & Module Management — ACCEPTED.
- Stage 5 base Git and development workflows — BASE ACCEPTED / LIVE ACCEPTED.
- Stage 7 Desktop Adapter — LIVE ACCEPTED.
- Stage 6 Windows Launcher — LIVE ACCEPTED.
- MCP Server Manager — local and live registry acceptance recorded; stdio and Streamable HTTP upstream support, discovery, namespaced proxy calls, enabled-entry Host auto-start and identity-checked shutdown implemented.
- Global Prompts & Skills — local acceptance and live ChatGPT invocation/rendering acceptance recorded.
- B0 MCP protocol/SDK verification — COMPLETE.
- B1 Node.js / TypeScript MCP Bridge Core — COMPLETE in the current working tree.
- B2 Host integration and transactional Bridge catalog projection — COMPLETE in the current working tree.

P1 is now verified through a real ChatGPT-to-local-upstream tool call; this does not imply P2 transport notification/reconnect behavior is complete.

## Current execution order - owner-confirmed

| Priority | Work item | Current state |
|---:|---|---|
| 1 | **P1 - Real ChatGPT invocation of a local MCP-server tool** | **COMPLETE - LIVE CHATGPT-TO-UPSTREAM CALL VERIFIED 2026-12-08** |
| 2 | **P2 - Notifications, subscriptions, cancellation and reconnect through the existing transport** | **OPEN - capability assessment after P1** |
| 3 | **P3 - Extract Bridge into a separate process** | **DEFERRED** |
| 4 | **Installed Tools Discovery** | **APPROVED BACKLOG** |

### 1. P1 — Core product end-to-end acceptance

**COMPLETE - LIVE PRODUCT ACCEPTANCE RECORDED 2026-12-08.**

Using the actual configured ChatGPT MCP connection / Secure Tunnel and a real configured local upstream MCP server:

1. RCommander starts and connects to the local upstream MCP server.
2. The upstream tool is discovered by Bridge and projected by Host.
3. ChatGPT discovers that tool through the RCommander endpoint.
4. ChatGPT invokes the tool.
5. The local server performs the operation and returns a result.
6. ChatGPT receives the expected result through the same path.

P1 was completed through the actual ChatGPT MCP connection: the caller listed the Playwright upstream tools and invoked browser_tabs through the stable powershell_execute gateway; ChatGPT received the upstream result. Exact evidence is in docs/specifications/CHATGPT_FROZEN_CATALOG_GATEWAY.md. Dynamic catalog notification propagation, reconnect and cancellation across the external transport remain P2.

### 2. P2 - Notifications, subscriptions, cancellation and reconnect through the existing external transport

**OPEN / CAPABILITY ASSESSMENT AFTER P1.**

Assess and, where supported by the existing transport, verify:
- upstream `tools/list_changed` propagation to the remote ChatGPT MCP client;
- long-lived subscriptions and cancellation;
- concurrent requests and independent upstream-server behavior;
- tunnel/Host restart, reconnect and recovery;
- accurate health and error reporting.

Keep basic tool discovery/invocation separate from dynamic catalog notifications. If the external transport cannot carry an advanced behavior, first assess a Node.js / TypeScript Host or Bridge solution. Otherwise document the limitation and its product impact. Do not expand scope implicitly.

### 3. P3 — Separate-process Bridge extraction

**DEFERRED.**

The current Bridge is in-process with Host. Consider extraction only if concrete evidence demonstrates a need for process isolation, independent lifecycle, reuse or fault containment. It is not required for P1.

### 4. Installed Tools Discovery - approved backlog

The Stage 5 Installed Tools Discovery extension remains an approved backlog item from the earlier delivery order. It is not a prerequisite for P1 and must not displace the core ChatGPT-to-local-MCP acceptance. Reassess its priority after P1/P2 based on product value and current owner direction.

## Binding scope boundaries

- **No new Go development.** The deployed Secure Tunnel / tunnel-client is an existing external transport dependency. No Go B3 phase, Go source checkout search, Go multiplexer implementation or Go source modification is part of this roadmap.
- Do not treat catalog synchronization as the primary product objective; it supports tool availability but is secondary to successful tool invocation and result delivery.
- Host remains the authoritative MCP Server endpoint connected to the external transport.
- Manager owns upstream configuration, validation, credentials, transport construction, process identity and lifecycle.
- Bridge owns upstream MCP sessions, catalog discovery/aggregation, refresh and routing.
- Local MCP servers are independently configured. New entries default to disabled and configuration never installs packages. At Host startup, every entry with enabled=true auto-starts; disabled entries are skipped. Enabling an entry while Host is already running does not launch it immediately: call mcp_server_start or restart RCommander. Host shutdown closes managed upstreams; the next Host instance reads the same mcp.json and starts enabled entries.
- Preserve existing user modifications, untracked experiments and references. No blanket staging, destructive Git operation, commit or push is implied by this roadmap update.
- Current product version: 0.3.1 (GitHub Release). Owner Decision ZM-026 explicitly authorizes publication despite still-unverified historical migration SHA-256/ACL evidence; do not represent that evidence as verified.

## Local Windows launch and visibility (current behavior)

The production local path is managed by the CLI:
- `rcommander start` starts the managed production stdio tunnel; the managed Tunnel Client is launched as a hidden process and the MCP Host runs as its stdio child.
- `rcommander status`, `rcommander tunnel status` and `rcommander tunnel doctor` provide read-only status/identity/health checks.
- The managed Tunnel Client log is written to `%USERPROFILE%\.RCommander\logs\tunnel-client.log`.
- The repository's existing `Start-RCommander.ps1` is a user-owned, untracked launcher wrapper. Preserve it. It calls the globally installed `rcommander start`; it does not stream Host stdout into the console.
- A separate RCommander-Console.ps1 and Desktop shortcut RCommander-Console.lnk provide a visible development-console path: build the local checkout, run npm run cli -- start, show status / tunnel status / tunnel doctor, then follow the last 30 lines of the managed Tunnel Client log. Ctrl+C stops log viewing only; it does not stop the managed RCommander runtime. The script does not redirect or expose the MCP Host stdio protocol stream.
- For a development checkout, build first and run the local CLI with `npm run cli -- start`; then inspect with `npm run cli -- status`, `npm run cli -- tunnel status` and `npm run cli -- tunnel doctor`. Follow the managed log in a second PowerShell window with `Get-Content "$env:USERPROFILE\.RCommander\logs\tunnel-client.log" -Tail 50 -Wait`.
- This is a managed background runtime, not a foreground console-host mode. A visible CLI success message and a RUNNING status/doctor result confirm the managed tunnel process and health listener; the real P1 ChatGPT-to-upstream invocation is recorded in CHATGPT_FROZEN_CATALOG_GATEWAY.md. Do not run the stdio Host executable directly in an interactive console: stdout is the MCP protocol stream and must remain protocol-clean.

## Documentation authority

- Product topology, component responsibilities, implementation and P1/P2/P3 criteria: `docs/architecture/CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md`.
- Binding owner scope: `docs/DECISION_LOG.md`, ZM-024.
- Detailed B1/B2 implementation and tests: the Bridge implementation contract and B1/B2 progress/review documents listed in the canonical architecture.
- This roadmap controls the active work order. Earlier dated sequence sections below are historical records wherever they conflict with this current ZM-024 section.

---

# ZM-017 Stage 4 acceptance and Stage 5 implementation - 2026-12-07

**Stage 1 documentation: COMPLETE. Stage 2 filesystem tools: COMPLETE. Stage 3 process/application management: COMPLETE / LIVE ACCEPTED. Stage 4 Windows resources: LIVE ACCEPTED / SERVICE TRANSITION EDGE PENDING. Stage 5 Git and development workflows: BASE ACCEPTED. Package & Module Management: ACCEPTED. Stage 7 Desktop Adapter: LIVE ACCEPTED. Stage 6 Windows Launcher: LIVE ACCEPTED / VERIFIED TWO-VERSION INSTALL AND ROLLBACK / FULL REGRESSION AND LIVE TUNNEL ACCEPTANCE PASSED. MCP Server Manager: LIVE ACCEPTED / SEQUENTIAL THINKING, CONTEXT7 AND SERENA LOCAL PROXY TESTS PASSED / REFRESHED CHATGPT SECURE TUNNEL REGISTRY ACCEPTED WITH 83 TOOLS. Global Prompts & Skills: LIVE ACCEPTED / CRUD, ENABLE-DISABLE AND FOUR ADAPTERS VERIFIED LOCALLY / LIVE CHATGPT TOOL INVOCATION AND FOUR-ADAPTER RENDERING ACCEPTED.**

- Added five dedicated tools: `process_list`, `process_details`, `process_start`, `process_wait`, `process_terminate`.
- Process identity uses PID plus Windows creation time. Inventory is bounded to 200 entries and omits command lines. Details expose executable path, working-set memory and CPU time.
- Launch requires an absolute existing `.exe`, uses a direct argument array with `shell:false`, and does not elevate or replace the inherited environment.
- Termination requires the creation-time identity, is graceful by default, and requires explicit `force=true` for forced termination. The Host and its direct parent Tunnel Client are protected.
- Wait is request-scoped and bounded to 25 seconds. No durable task queue, background persistence, automatic replay, service or scheduled task was added.
- Acceptance: all 15 tools are visible in the refreshed ChatGPT connection and have been invoked through the live Secure MCP Tunnel. The five process tools passed live list/details/start/terminate/wait checks using an isolated child process; Host and Tunnel Client remained protected.
- Full Windows test run: `npm test` PASS (19 files passed, 2 skipped; 128 tests passed, 2 skipped; 0 failed; 210.13 seconds). The stale ten-tool expectation in `tests/http.test.ts` was updated to the current 15-tool registry.
- Final local validation: `npm run typecheck`, `npm run build` and `npm run smoke` PASS; smoke lists all 15 tools and validates filesystem, PowerShell, process lifecycle, negative cases and clean SIGTERM shutdown.

## Stage 4 — Windows resources (OWNER-APPROVED SCOPE)

- CPU and memory telemetry; physical/logical storage and free-space information.
- Network interface configuration and active network connections.
- Windows service discovery, inspection and account-permitted management.
- Environment-variable inspection/management and system-configuration information/operations.
- Use Windows APIs or PowerShell; PowerShell remains the universal interface for capabilities without a dedicated tool. Detailed Stage 4 tool and acceptance contract: docs/specifications/STAGE4_WINDOWS_RESOURCES.md. All work runs as the Host Windows account and respects native ACL/UAC permissions; no separate local Allow/Deny prompt or artificial privilege layer.
- Keep operations bounded, typed and auditable without logging raw scripts, secrets or full payloads. Do not install services, scheduled tasks or startup persistence, bypass elevation, or alter the external Tunnel Client lifecycle as part of this stage.

---

# ZM-017 implementation and live verification ? 2026-12-06

**Stage 1 ? documentation alignment: COMPLETE. Stage 2 ? dedicated filesystem tools: IMPLEMENTED AND VERIFIED.**

- Updated the active architecture, roadmap, decision log, tool catalog, module specifications, architecture references and operations runbook to reflect ZM-017. Superseded read-only/root-allowlist/Security Engine designs are explicitly historical.
- Implemented `fs_read`, `fs_write`, `fs_stat`, `fs_move`, `fs_delete`, `fs_hash`; retained `fs_list`, `fs_search`, `powershell_execute` and `system_info`.
- External verification on Windows: `npm run typecheck` PASS; full `npm test` PASS ? 124 passed, 2 skipped, 0 failed; `npm run build` PASS; `npm run smoke` PASS.
- MCP protocol smoke used the official SDK stdio client, listed all 10 tools, invoked `system_info`, exercised all six new filesystem tools against a disposable temporary directory, and verified clean SIGTERM shutdown.
- Live verification after rebuilding and restarting via the official Windows Tunnel Launcher: tunnel-client PID 19092, Host PID 20928; `/healthz` HTTP 200 `live`; `/readyz` HTTP 200 `ready`; ChatGPT's live `system_info` call returned `status: ok` and confirmed all six filesystem tools registered in the running Host.
- The live ChatGPT connector tool binding visible in this assistant session still exposes only `system_info`; direct ChatGPT invocation of the six new tool schemas is therefore not independently available in this session. The official MCP stdio protocol smoke did invoke every new tool against the rebuilt Host binary, and live `system_info` confirmed registration after restart.
- Git baseline before this work: `886774d89bdd0072aedd0433efb185199e3a8648`. Changes remain uncommitted pending final review. Existing untracked experiments and references are preserved and excluded from staging.

---

# OWNER DIRECTION UPDATE - 2026-12-06 (R0/R1)

**OWNER_APPROVED:** Zone MCP does not use the Security Engine as an authorization layer for the connected local Host. Launching Zone MCP and connecting the trusted ChatGPT MCP client is the user's trust decision. Do not add a server principal, OAuth identity layer, local consent prompts, or Security Engine checks to MCP tool calls. Keep ordinary input validation, bounded operations, Windows process permissions, and error handling. Existing Security Engine source may remain as unused legacy code; it is not in the MCP execution path.

**R0: COMPLETE / Security Engine integration removed.** The temporary MCP Security Engine adapter and tests were removed; experimental changes to Security Engine request principal/policy/audit schemas were reverted. No replacement authorization layer was added.

**R1: PASS / direct local Host `system_info`.** The existing `src/mcp-server.ts` registers `system_info` directly and runs it through the local Host operation lifecycle. `npm run typecheck`, `npm run build`, and `npm run smoke` passed. The smoke client connected over real stdio MCP, discovered `system_info`, invoked it, validated the response and confirmed all OS capability flags remain false. SIGTERM shutdown passed in 275 ms with clean stdout. No filesystem roots or OS capabilities were enabled. This local smoke does not itself re-run the already recorded live ChatGPT tunnel test.

---
# CURRENT VERIFIED EXECUTION ADDENDUM - 2026-12-05 (ZM-015 G5)

**G5: PASS for the diagnostic-only end-to-end connection.** The owner created and selected the OpenAI Secure MCP Tunnel, started the official Windows `tunnel-client` v0.0.22 against the existing local stdio Host, observed local `/healthz` = HTTP 200 `live` and `/readyz` = HTTP 200 `ready`, and connected `mcp_zone` in ChatGPT. The assistant then successfully invoked `system_info` through that connection. Returned service/version: `zone-mcp` / `0.1.0`. The returned capability flags were all `false`: filesystem, commands, secrets, processes, desktop and git.

This proves only the current stdio diagnostic path. It does **not** prove human ChatGPT identity propagation, production authentication, Host lifecycle/recovery, disconnect/restart behavior, any Windows resource access, or production readiness. ChatGPT authentication was set to `No authentication` for this narrowly scoped first test. The initial Runtime API key had `All` permissions; the owner later confirmed it was revoked after validating the replacement `Read` + `Use` key. Do not record or expose key material.

The local profile is outside the repository at `%USERPROFILE%\.config\tunnel-client\zone-mcp-local.yaml`; it references `env:CONTROL_PLANE_API_KEY`. The runtime key was entered locally and supplied through the process environment; no key value was added to the repository. The verified tunnel-client binary remains in the user's temporary directory. Tunnel ID: `tunnel_6b13f9ae3e6081919836cb8abe06efea`. Workspace identifier as displayed by the owner: `0c335af7-89a9-4154-bb9a-402fdfb83772` (recorded as supplied; association was not independently audited here).

**Scope boundary:** no production source, package metadata, lockfile, tests, OS capability, service, PATH, or repository-local tunnel profile was changed. No additional MCP tool was enabled. Existing untracked `experiments/**` and `references/**` artifacts remain preserved and unstaged.

**Historical G5 next-stage plan (superseded by the G6 execution addendum below):** key replacement/revocation and the controlled diagnostic restart/recovery test were subsequently completed. Production authentication/identity and broader Host lifecycle review remain separate open gates. D5/D6 architecture decisions are now recorded as OWNER_APPROVED below. No OS capabilities or production implementation are authorized by this validation record.

---
# CURRENT OWNER-APPROVED BASELINE Р Р†Р вЂљРІР‚Сњ 2026-12-05 (ZM-015)

**OWNER_APPROVED:** ChatGPT Custom MCP Server / Plugin Р Р†РІР‚В РІР‚в„ў OpenAI Secure MCP Tunnel (OpenAI-operated) Р Р†РІР‚В РІР‚в„ў local Windows tunnel-client Р Р†РІР‚В РІР‚в„ў local Zone MCP Host Р Р†РІР‚В РІР‚в„ў local Security Engine and Windows resources. Zone MCP itself operates no cloud infrastructure. Local execution remains on the user's Windows computer.

The official tunnel-client supports Windows release bundles and local MCP over stdio or Streamable HTTP. The repository already has a stdio entry point and only exposes the harmless `system_info` tool. First compatibility test: stdio + `system_info`; no additional Windows capability.

**G4/G5 UPDATE:** the owner confirmed the actual ChatGPT UI exposes custom MCP setup, selected the Tunnel connection, and completed a successful `system_info` invocation. Generic plan availability documentation is not used to override this observed account/workspace capability.

**VERIFIED:** Windows amd64 tunnel-client v0.0.22 archive SHA-256, CLI help and official stdio sample; local Zone MCP stdio smoke; owner-created Platform tunnel; local tunnel-client startup/readiness; ChatGPT custom MCP connection; end-to-end `system_info` invocation. **NOT YET VERIFIED:** production authentication/identity. Least-privilege key use and controlled diagnostic restart/recovery are recorded as verified in the later G6.1/G6.2 addendum; D5/D6 architecture decisions are recorded as OWNER_APPROVED below. No production code, OS capability or npm publication is authorized by ZM-015.

Binding record: `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md`.

---
# RCommander Roadmap and Delivery Gates
> Current product name: **RCommander**. **Zone MCP** is the former brand; dated decisions, audits and historical execution records retain their original wording for traceability.

## Current architecture and execution baseline ? 2026-12-06

**OWNER_APPROVED: ZM-017.** Zone MCP is a direct local Windows MCP integration: ChatGPT ? OpenAI Secure MCP Tunnel ? local tunnel-client ? local Zone MCP Host. The Host runs as the Windows account that launched it. Its effective Windows permissions are the access boundary; no artificial server principal, OAuth/OIDC layer, local consent prompts, per-operation Allow/Deny, Security Engine authorization, manually configured filesystem roots, or hidden elevation is part of this architecture. ChatGPT plugin settings remain the product-level capability controls. Windows ACL/UAC and ordinary application controls remain effective.

### Verified implementation snapshot

- `system_info`: registered and live-verified through ChatGPT; reports capability categories.
- `fs_list`: registered; absolute paths; bounded directory metadata enumeration; skips symbolic-link entries.
- `fs_search`: registered; literal case-insensitive name search; bounded depth, visits, results and time; skips symbolic-link entries.
- `powershell_execute`: registered; runs `powershell.exe` as the Host account; script input capped at 32,000 characters, 90-second deadline, bounded stdout/stderr; no elevation.
- Tunnel/Host restart, health/readiness and live `system_info` invocation were verified on 2026-12-06. The full suite at that point passed 119 tests with 2 skipped.
- Dedicated file read/write/stat/move/delete/hash tools are the next implementation tranche. Dedicated process, resource and Git tools remain future convenience interfaces; PowerShell is already the universal route within the Host account's Windows permissions.
- Secrets and desktop/UI automation are not implemented. Do not infer them from the broad ZM-017 direction.

### Approved delivery sequence

1. **Documentation alignment ? COMPLETE:** active documents aligned with ZM-017; superseded designs retained as historical records.
2. **Filesystem tools ? COMPLETE:** `fs_read`, `fs_write`, `fs_stat`, `fs_move`, `fs_delete`, `fs_hash`, alongside `fs_list` and `fs_search`; bounded I/O, explicit overwrite/move/delete semantics and unknown-outcome handling implemented and verified.
3. **Process and application management — COMPLETE / LIVE ACCEPTED:** `process_list`, `process_details`, `process_start`, `process_wait`, `process_terminate`; live ChatGPT tunnel acceptance and local validation complete.
4. **Windows resources — IN PROGRESS:** CPU, memory, storage/free space, network interfaces/connections, Windows services, environment variables and system configuration through account-permitted interfaces.
5. **Development workflows:** Git status/diff/log/branches and project build/test/runtime/package-manager workflows. Never stage all or destroy untracked/user data implicitly.
6. **Installation and operations:** unified Windows Launcher, dependency checks, tunnel diagnostics and lifecycle, recovery, upgrade/uninstall with explicit data preservation.

### Common implementation contract

All operations execute under the Host process token. Use strict typed schemas, absolute path validation, bounded input/output and I/O, explicit deadlines, cooperative cancellation where supported, stable error codes and accurate completion reporting. A timeout/disconnect after a mutation may mean `OUTCOME_UNKNOWN`; never automatically replay it. Do not log raw scripts, file contents, secrets or full tool payloads. These are reliability safeguards, not a second permission system. Do not install services, scheduled tasks, startup persistence or alter external tunnel-client lifecycle without a separate explicit approval.

The dated stage breakdown and earlier architecture proposals below are retained as **historical project records**. Where they conflict with ZM-017 or this current baseline, ZM-017 and this section prevail; they are not active implementation gates.

## Stage 0 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Project foundation and contract
**Status: COMPLETE (documentation baseline reviewed).**  
Deliverables: project folder, architecture, security model, tool catalog, module specs, tunnel plan, data/audit model, test strategy, roadmap, decision log, runbook, Stage 0 review and SDK baseline.  
Exit evidence: docs cross-checked; actual host OS discrepancy recorded; SDK v2 package line and version verified; security approval semantics clarified.

## Stage 1 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Environment and minimal MCP bootstrap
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

## Stage 2 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Security foundation
**Status: FOUNDATION IMPLEMENTED; SECURITY INTEGRATION GATES OPEN.**
- Implemented strict Zod config schema, deny-by-default policy engine and capability profiles.
- Implemented Windows path preflight guard with canonical/real-path containment and symlink escape checks.
- Implemented fixed command-profile validation; no shell or process execution.
- Implemented scope-bound one-time approval broker with deny-only default channel and single-use broker proof.
- Implemented redaction, JSONL audit hash chain, fail-closed audit handling, concurrency and rate-limiter primitives.
- Added central SecurityEngine orchestration and negative tests.
- No OS-access tools are registered; only system_info remains exposed.
- Implementation record: `docs/security/STAGE2_IMPLEMENTATION.md`.
**Open exit gates for future OS adapters:** handle-level TOCTOU protection; runtime Security Engine integration; verified Windows ACLs; limiter integration; Windows 11 validation; security review. The former local approval UX and owner-consent modes are cancelled; the first read-only group uses the owner-approved direct-local trusted-client boundary recorded below.

## Historical: first Windows read-only toolset design (2026-12-05)

**SUPERSEDED by OWNER_APPROVED ZM-017 (2026-12-06).** The former root allowlist, read-only-only restriction, Security Engine runtime authorization, server principal and staged R0-R5 gates are not current requirements. The historical design file is retained for traceability only and must not be used as an implementation specification. Current filesystem scope includes read, write, stat, move, delete, hash, list and search under the Host account's Windows permissions.

## Stage 3 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Filesystem read operations
- `system_info`, `fs_list`, `fs_search`, `fs_stat`, bounded `fs_read` and `fs_hash`; `fs_compare` deferred.
- Add pagination, cancellation and resource limits.
**Exit:** read-only profile works only within explicit approved roots.

## Stage 4 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Filesystem write operations
- create, write, patch, copy, move and delete.
- Dry-run plans, exact target manifests, expected hashes and approval.
- Atomic writes and conflict handling.
**Exit:** tests prove no out-of-scope writes/deletes and correct approval binding.

## Stage 5 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Command Engine
- Named command profiles, executable allowlist and fixed argument schemas.
- Process output capture, timeout, cancellation, redaction and process-tree cleanup.
**Exit:** no arbitrary script tool; command injection negative tests pass.

## Stage 6 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Process and Task Managers
- Process discovery and safe process identity.
- Long-running tasks, task IDs, progress, output, stop and recovery.
- Idempotency and concurrency controls.
**Exit:** restart/cancel/retry tests pass; no duplicate side effects.

## Stage 7 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Windows and Desktop Automation
- Window enumeration/actions, screenshots, UI Automation, mouse and keyboard.
- Target process/window binding, focus verification, emergency stop.
- Sensitive UI deny/approval rules.
- Test Windows 10 dev-host compatibility and Windows 11 target behavior separately.
**Exit:** fixture desktop tests pass; automation cannot bypass resource policy.

## Stage 8 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Git Manager and project workflows
- Status, diff, log, branches, tests/build profiles.
- Exact-path staging only and preservation of untracked/user changes.
**Exit:** disposable repository integration suite passes.

## Stage 9 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Secure MCP Tunnel and ChatGPT integration
- Verify current product plan/workspace eligibility and Platform permissions.
- Install official tunnel-client and configure secret-safe profile.
- Connect through Secure MCP Tunnel; no inbound ports.
- Read-only discovery first, then approval-required test.
**Exit:** successful tool invocation from supported client; disconnect/revocation validated.

## Stage 10 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Hardening and operational release
- Performance, rate/concurrency limits, recovery, backups, logs, updates and rollback.
- Threat review, dependency audit, reproducible build and documentation.
- Optional Windows startup integration only after explicit owner approval.
**Exit:** signed-off operational runbook and release checklist.

## Stage dependencies

Stage 2 security foundations block all write, command, desktop and secret capabilities. Stage 3 may be prototyped only after a read-only policy profile exists. Stage 9 can be tested independently with a minimal safe MCP server but does not authorize full capability activation.

## Historical OAuth integration gate (ZM-013) - reassessment required under ZM-015

**Status: HISTORICAL / REASSESSMENT REQUIRED.** The former OAuth Resource Server design is not automatically required by the accepted direct-local tunnel flow. Verify the authentication mode required by the current ChatGPT Custom MCP connection. Do not introduce a Zone MCP identity provider or OAuth broker.
- Use OAuth 2.1 Authorization Code + PKCE S256 for the ChatGPT custom MCP user-authentication flow.
- Zone MCP is a Resource Server; an external Authorization Server / IdP authenticates the user and issues tokens.
- Publish RFC 9728 Protected Resource Metadata and validate issuer, audience/resource, expiry, signature/introspection and scopes before any protected request.
- ChatGPT custom MCP OAuth should use refresh tokens/offline access where the provider supports it.
- Secure MCP Tunnel is transport only and does not provide verified end-user identity.
- For local pairing identity (ZM-014), OpenAI documents an open-source/local Sign in with ChatGPT flow using dynamic client registration and an HTTP loopback callback on `127.0.0.1`; static public IP, public callback, public HTTPS endpoint, inbound port forwarding, partner API key and client secret are not required by that documented flow.
- OpenAI distinguishes its partner-limited commercial identity integration from the open-source/local-app route. The latter documents `openid profile email` identity scopes separately from optional plan-usage scopes and supports retaining a valid ID token when plan usage is not granted. This makes identity-only local pairing a documented candidate; eligibility of this private-repository/local personal project still requires a controlled registration test.
- Keep the Sign in with ChatGPT pairing ID token separate from ZM-013 MCP Resource Server access tokens. Do not request plan-usage scopes just to obtain identity.
- Provider/eligibility gate: OD-AUTH-01. No OAuth route, local callback, browser UI or token verifier is implemented.
- Details: `docs/security/OAUTH_AUTHORIZATION.md` and `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`.

## Historical OD-AUTH-01 - not a current gate unless re-established under ZM-015 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ OAuth provider and ChatGPT identity

**Status: HISTORICAL / NOT A CURRENT GATE unless re-established under ZM-015.**
- ZM-013 covers ChatGPT-to-MCP Resource Server access-token validation; ZM-014 covers local Sign in with ChatGPT account pairing. These are separate OAuth/OIDC flows with distinct audiences and purposes.
- OpenAI's documented open-source/local Sign in with ChatGPT flow uses dynamic client registration, PKCE S256, state/nonce, a stable host ID, and an HTTP loopback callback bound to `127.0.0.1`.
- No static public IP, public DNS, public HTTPS callback, router port forwarding or inbound Home-PC port is required by that documented local callback flow. The app needs outbound HTTPS to OpenAI endpoints. Secure MCP Tunnel separately needs outbound HTTPS to `api.openai.com:443` and local reachability to the MCP endpoint.
- The current GitHub repository is private. Confirm project eligibility and whether identity-only scopes (`openid profile email`) are available without ChatGPT plan-usage scopes. If not, return to the owner; do not request additional plan permissions as a workaround.
- Do not label an external Microsoft/Google/GitHub identity as a ChatGPT identity. Validate the OpenAI ID token signature/JWKS, issuer, audience, expiry and nonce; bind by issuer + subject + issued client ID.
- Research record: `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`. No OAuth route, callback listener, browser UI, credential storage or token verifier is implemented.

## User distribution and guided setup requirements

**Status: OWNER-APPROVED PRODUCT DIRECTION; TECHNICAL FEASIBILITY DOCUMENTED; NOT IMPLEMENTED.** The product consists of (1) a Windows Node.js package/CLI launched through npm/npx, with package location managed by npm rather than a conventional directory picker, and (2) the user's own ChatGPT custom MCP connection. ChatGPT's optional in-conversation UI is delivered as MCP Apps UI resources from the server; it is not an arbitrary ZIP/Node package uploaded into ChatGPT. Current ChatGPT Help Center: Business and Enterprise/Edu support custom MCP with full MCP; Pro custom MCP is read/fetch only; Free and Plus are not listed as supported. Secure MCP Tunnel requires a Platform tunnel, workspace association, restricted runtime key (Tunnels Read + Use), official tunnel-client binary, doctor/readiness check, then ChatGPT Plugins Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р Р†Р вЂљРІвЂћСћР В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В РІР‚В Р В Р вЂ Р В РІР‚С™Р РЋРІР‚С”Р В Р Р‹Р РЋРІР‚С” Add custom MCP server Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р Р†Р вЂљРІвЂћСћР В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В РІР‚В Р В Р вЂ Р В РІР‚С™Р РЋРІР‚С”Р В Р Р‹Р РЋРІР‚С” Connection: Tunnel. Latest release observed during research: v0.0.22 (2026-12-02), Windows amd64/arm64 assets. Live tunnel setup remains blocked: current Zone MCP HTTP endpoint has no OAuth Resource Server verification or local endpoint authentication, and existing architecture explicitly prohibits forwarding it through Tunnel until those gates close. Full findings and sequence: `docs/architecture/USER_DISTRIBUTION_AND_SETUP.md`. Documentation only; no implementation authorized.

## Progress reporting

Each stage records: baseline commit, scope, files changed, tests run, evidence, known risks, deviations, owner decisions and next gate. Do not mark a stage complete based only on documentation or code compilation.


## Stage 2 design follow-up Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ local activation handoff
**Status: DESIGN DOCUMENTED; IMPLEMENTATION NOT STARTED OR AUTHORIZED BY THIS DESIGN.**
- Added docs/security/LOCAL_ACTIVATION_IPC_DESIGN.md covering PowerShell handoff, host-instance binding, candidate Named Pipe IPC, challenge-response, the three ZM-012 modes, revocation, session lifecycle, audit, failure handling and threat tests.
- The already-connected-but-unactivated ChatGPT host is an explicit target: local activation must reach that exact host or fail safely. It must not activate a different process.
- The current stdio server does not provide automatic attachability. A supervised long-running host topology and MCP/tunnel session mapping must be resolved before promising seamless activation.
- Named Pipes and DPAPI CurrentUser remain candidates subject to implementation/security review, not final technology selections.
- No launcher, IPC, approval UI, persistent consent storage, activation code, or OS capability was implemented. Only system_info remains registered; all OS capabilities remain disabled.


## OD-ACT-01 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ long-lived Host topology
**Status: CLOSED AT TARGET-ARCHITECTURE LEVEL; T1 DOCUMENTATION GATE PASSED; T2 HTTP ENTRY POINT IMPLEMENTED.**
- Target: one long-lived Zone MCP Host, loopback Streamable HTTP MCP endpoint, separate Secure MCP Tunnel client, and PowerShell Launcher attaching to that exact Host via local Activation Broker.
- An already ChatGPT-connected Host remains unactivated until the owner runs the local Launcher and selects one of the three ZM-012 modes. Transport connectivity and reconnect never activate authorization.
- Launcher attaches to the existing authoritative Host; starts the canonical Host only when none exists; ambiguous identity or multiple candidates fail closed. No parallel Host fallback and no consent inheritance across process restart.
- Current stdio transport remains for local tests; it is not attachable by an independent PowerShell process and is not the target long-lived deployment topology.
- Architecture record: docs/architecture/LONG_LIVED_HOST_TOPOLOGY.md.
- T1 documentation feasibility passed: official Secure MCP Tunnel documentation supports a private MCP server reachable over HTTP or stdio. The exact tunnel-client profile and live forwarding remain unverified.
- T2 implemented: `src/http.ts` adds a Streamable HTTP entry point on `127.0.0.1` with Host/Origin validation and a 64 KiB request-body cap; `src/index.ts` retains stdio. The official SDK v2 handler is stateless per request; the Node Host process remains long-lived. Only `system_info` is exposed.
- The HTTP endpoint has no OAuth and is a loopback-only development endpoint. Do not configure Secure MCP Tunnel to reach it until OAuth Resource Server verification and local endpoint security are implemented.
- No supervisor, IPC, launcher, activation UI, consent persistence or OS capability has been implemented. Only system_info remains registered.


## npm package, CLI and first-run setup specification

**Status: PROPOSED TECHNICAL SPECIFICATION WRITTEN; DOCUMENTATION ONLY. Component updates explicitly deferred until a working prototype exists.**
- Specification: `docs/architecture/NPM_PACKAGE_CLI_AND_SETUP_SPEC.md`.
- Records the current development package baseline (`zone-mcp@0.1.0`, `private: true`, ESM, Node `>=20`, no `bin` entry) without changing package metadata.
- Defines a proposed CLI surface, prerequisite checks, setup state machine, readiness dimensions, tunnel-client first-acquisition/integrity verification, per-user data model, interrupted-setup recovery, and future release checklist.
- Does not authorize package publication, tunnel creation/client installation, live tunnel forwarding, OAuth, ChatGPT UI, Host supervisor, Launcher/IPC, or OS capabilities.
- **Deferred:** npm/tunnel-client updates, update checks, configuration migrations, schema upgrades, rollback and unattended replacement until a working prototype exists.
- No production code, package.json, package-lock or runtime behavior changed.


## CLI and setup implementation design

**Status: PROPOSED IMPLEMENTATION DESIGN WRITTEN; DOCUMENTATION ONLY.**
- Design: `docs/architecture/CLI_AND_SETUP_IMPLEMENTATION_DESIGN.md` translates the package/setup specification into CLI layers, module boundaries, command availability rules, typed readiness/step contracts, wizard orchestration, setup journal, config/policy separation, diagnostics, process-runner constraints, testing strategy and gated work packages CLI-0 through CLI-7.
- Current code facts were rechecked: no CLI/bin entry, only `system_info` is registered, all OS capabilities remain disabled, HTTP is loopback-only without OAuth Resource Server verification or local endpoint authentication, and no Host supervisor/Activation Broker/Launcher exists.
- The first proposed implementation tranche is deliberately safe: CLI shell, read-only diagnostics, protected setup journal and deny-by-default local config bootstrap. Host lifecycle and tunnel commands remain blocked until their independent security gates close.
- No source code, package metadata, npm publication, tunnel-client download/install, OAuth, ChatGPT UI, Host supervisor, Launcher/IPC or OS capability changed or implemented.
- Component updates and configuration migrations remain deferred until a working prototype exists.

## CLI-0 / CLI-1 implementation status - 2026-12-05

**Status: IMPLEMENTED LOCALLY; no commit or push.**
- CLI-0 now provides a strict command shell (`--help`, `--version`, `version`) with typed contracts, stable CLI error identifiers and exit codes. The parser uses Node's built-in `node:util.parseArgs`; no third-party dependency was added.
- CLI-1 now provides read-only `doctor` and `status` commands with text and versioned JSON output. It reports actual Windows/Node/npm/package metadata and explicitly labels the not-yet-implemented data root/config, Host supervisor, endpoint authentication, Tunnel, OAuth, ChatGPT identity and local activation dimensions.
- At CLI-1 completion diagnostics did not spawn child processes; after CLI-2, `doctor` uses a fixed PowerShell process for read-only Known Folder/ACL inspection. It does not enumerate arbitrary processes, probe network endpoints, execute tunnel-client or write files. Readiness remains descriptive and never activates or grants OS access.
- The package remains private. Only a local CLI bin mapping and npm development script were added; no publish/release, update, migration or tunnel provisioning work was performed.
- All six bootstrap OS capabilities remain disabled. Tunnel forwarding remains blocked until OAuth Resource Server verification, local endpoint authentication and Host trust gates close. Local owner activation remains unimplemented.
- Validation: TypeScript typecheck passed; 46 tests passed; build passed; MCP smoke test passed; direct CLI help/version/JSON diagnostics, npm-script status and safe usage-error checks passed.
- At the time of this CLI-0/CLI-1 status entry, CLI-2 and later work packages had not yet been authorized; CLI-2 is subsequently recorded below.
## CLI-2 protected user storage and setup journal - implementation status (2026-12-05)

**Status: IMPLEMENTED LOCALLY; validated on Windows 10 Pro; no commit or push.**
- Added `src/storage/` with Windows Known Folder/SID resolution, reparse-point checks, Local AppData parent ACL validation, exact protected user-root/file DACL application and read-back verification.
- Added strict setup journal v1 (64 KiB cap, UUID installation/run identity, timestamp, bounded checkpoint IDs/states, no arbitrary outputs or secret fields) and same-directory atomic replacement with exclusive lock, file flush, protected temp-file ACL and post-write verification.
- Existing malformed/unknown-version journals are preserved and block setup. Stale locks, orphaned temporary files and unknown root entries are preserved and block automatic recovery; no automatic cleanup or migration.
- Added `zone-mcp storage init` (explicit write) and `zone-mcp storage status` (read-only). `doctor` reports user-root and journal readiness. The real `%LOCALAPPDATA%\ZoneMCP` directory was not initialized during development.
- Windows integration tests use disposable temporary roots and verify ACLs, idempotency, replacement, stale lock, malformed journal, orphan temporary file and installation identity checks. Same-user tampering and power-loss durability are not claimed.
- No config bootstrap, secret store, audit relocation, migration, Host, activation, OAuth, Tunnel, Apps UI, package publication or component updates were implemented. All existing security gates and six disabled OS capabilities remain unchanged.
- Validation: TypeScript typecheck passed; 55/55 tests passed; build passed; MCP smoke handshake passed; CLI help/status/doctor checks passed.
## CLI-3 setup wizard and safe configuration bootstrap - implementation status (2026-12-05)

**Status: IMPLEMENTED LOCALLY; no commit or push.**
- Added `zone-mcp setup` interactive wizard with terminal-only prompting, injectable prompt port, explicit confirmation, cancellation and resumable/idempotent behavior.
- Creates `security-config.json` from existing `ZoneConfigSchema` v1 with stdio transport, `defaultDecision: deny`, empty capability profiles/path rules/command profiles, secret access disabled, conservative limits and audit redaction enabled. Existing configuration is validated and never overwritten.
- Historical initial CLI-3 implementation stored requested categories in `setup-preferences.json`; this was superseded by the later owner-approved ChatGPT-only capability-settings boundary. See the current architecture and implementation snapshot at the end of this roadmap.
- Protected JSON files use exact allowlisted names, root/file ACL verification, exclusive writer locks, same-directory temporary files, flush, atomic rename, bounded reads and read-back verification. Malformed/unsafe/unknown files and orphan locks/temp files block setup and are preserved.
- Setup journal advances to `CONFIG_READY` only after configuration and preferences validate. Cancellation does not create config or preferences; partial states resume without overwriting existing valid files.
- `doctor` now inspects config parse/readiness without writes. The default config remains a bootstrap template not consumed by Host; relative `audit.directory` is not approved for Host deployment until audit path resolution is separately reviewed.
- Validation: 62/62 tests, TypeScript typecheck, build and MCP smoke handshake passed on Windows 10 Pro. No real `%LOCALAPPDATA%\ZoneMCP` directory was created. No Host, Activation, OAuth, ChatGPT identity, Tunnel, Apps UI, secrets store, migration, update or npm publication was implemented. All six bootstrap capabilities remain false.
## Host supervisor and authentication dependency audit - 2026-12-05

**Status: AUDIT COMPLETE; implementation remains gated.** See `docs/security/HOST_SUPERVISOR_AND_AUTH_DEPENDENCY_AUDIT.md`.
- OD-ACT-01 remains closed at target-topology level only; OD-ACT-02..08 and OD-AUTH-01 remain open.
- Separate gates: local tunnel-client-to-Host authentication, ChatGPT-to-MCP OAuth Resource Server validation, official ChatGPT account pairing, and local Windows owner activation.
- Current endpoint is not tunnel-ready. Official tunnel-client documentation identifies HTTP mTLS and file/env-backed static MCP headers as local-auth candidates; neither has been prototyped or approved as final.
- Resolve session/ingress identity, OAuth provider/identity eligibility, IPC/Launcher trust, consent/revocation, audit destination and Host config consumption before integrated Host lifecycle implementation.
- No Windows capabilities, Host, Launcher, IPC, OAuth routes or live Tunnel were enabled or implemented by this audit.

## OD-ACT-02 / OD-ACT-07 - authorization session and single-connection policy - 2026-12-05

**Status: OWNER_APPROVED / DECISION CLOSED; implementation separately gated.** See docs/security/OD_ACT_02_07_AUTHORIZATION_SESSION_AND_CLIENT_MODEL.md.
- One Zone MCP Host has exactly one logical ChatGPT MCP connection and one verified Resource principal. Independent second connections/principals are denied.
- The same logical connection automatically reconnects after transport/tunnel interruption and full Host process restart, provided protected persistent consent and all bindings (installation, Windows SID, Resource principal, consent mode, Security Engine policy/configuration fingerprint) verify.
- Host restart creates a fresh runtime session; automatic recovery does not reuse old in-memory session IDs, create/extend consent, or require another interactive activation solely because the process restarted.
- Any failed/mismatched/ambiguous/integrity-invalid binding prohibits recovery and enters REAUTHENTICATION_REQUIRED; fresh authentication/owner-consent is required. ZM-012 current-session and one-time modes are not silently upgraded to persistent consent; current-session recovery requires proof that the original authorization session remains active.
- OD-ACT-03..06, OD-ACT-08, OD-AUTH-01 and ZM-013/ZM-014 remain separate gates. No implementation, Host, IPC, OAuth, Tunnel or Windows capability changes are included.

## Independent authorization gates - owner-approved process boundary - 2026-12-05

**Status: OWNER_APPROVED / PROCESS RULE.**
- OD-ACT-03 is OWNER_APPROVED/CLOSED at requirements level. OD-ACT-05, OD-ACT-06, OD-ACT-08 and OD-AUTH-01 remain separate OPEN gates and require independent handling/approval; OD-ACT-04 is now closed at design-requirements level only.
- Decision closure and implementation authorization are separate milestones. A closed gate does not authorize implementation.
- Every implementation stage requires a separate explicit owner authorization. No Host, Launcher, IPC, consent, OAuth or protected Windows capability implementation is authorized by this rule.

## OD-ACT-03 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Local npm-module launch and activation intent Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ 2026-12-05

**Status: OWNER_APPROVED; REQUIREMENTS GATE CLOSED; IMPLEMENTATION NOT AUTHORIZED.** See `docs/security/OD_ACT_03_LAUNCHER_AUTHENTICITY_AND_OWNER_PRESENCE_REVIEW.md`.
- Normal local launch of the installed Zone MCP npm module is the primary user-facing intent signal; no separate Native Launcher installation or additional human-presence ceremony is required.
- Host/Broker performs internal OS-observed local IPC peer, Windows security-context, installation and exact Host-instance verification; exact APIs and IPC/DACL remain OD-ACT-04.
- Same-user malware/UI automation is an explicitly accepted v1 residual risk. Remote activation, other Windows users, wrong Host/installation context, replay and unauthorized background activation remain rejected.
- OD-ACT-03 is closed at requirements level only. OD-ACT-04 owns exact IPC APIs and peer verification; its design contract is now OWNER_APPROVED, while implementation remains separately gated.
## OD-ACT-04 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Named Pipe security and activation handshake Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ 2026-12-05

**Historical status at the time of OD-ACT-04 ratification: design gate closed; no separate D3 prototype authorization had yet been granted. Later D3-D6 authorization and current status are recorded below.** See `docs/security/OD_ACT_04_NAMED_PIPE_AND_HANDSHAKE_REVIEW.md`.
- Proposed native Windows Named Pipe API with explicit DACL, logon-SID scoping, `PIPE_REJECT_REMOTE_CLIENTS`, `FILE_FLAG_FIRST_PIPE_INSTANCE`, and no client right to create additional pipe instances.
- Peer verification uses OS-observed pipe PID/session and impersonation-token SID/logon SID/session; caller-supplied identity and PID-only checks are rejected.
- Challenge is CSPRNG-generated, Host-instance/generation-bound, short-lived, connection-bound and atomically single-use. No reusable IPC secret or HMAC key is introduced; persistent consent remains OD-ACT-06.
- A small internal PowerShell/.NET adapter bundled with the npm module is the preferred implementation candidate; it is not a separate Native Launcher or user installation. Prototype feasibility remains untested.
- Required negative tests cover other users/sessions, remote clients, pipe squatting, replay, malformed/oversized frames and impersonation failures on Windows 10 local PC only. Windows 11 and remote PCs are outside v1 support scope.
- OD-ACT-04 is OWNER_APPROVED/CLOSED at design-requirements level. The isolated D3-D6 work was later separately authorized by the owner; production Broker/Host release, capability enablement and unresolved dependency work remain gated. v1 platform scope: Windows 10 on the user local PC only.


## OD-ACT-04 Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ Owner ratification and Windows 10 v1 scope Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р РЋРІвЂћСћ 2026-12-05

**Historical status at the time of OD-ACT-04 ratification: design gate closed; no separate D3 prototype authorization had yet been granted. Later D3-D6 authorization and current status are recorded below.**
- Complete technical contract sections AР В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р вЂ™Р’В Р В Р’В Р вЂ™Р’В Р В РІР‚в„ўР вЂ™Р’В Р В Р’В Р В РІР‚В Р В Р’В Р Р†Р вЂљРЎв„ўР В Р Р‹Р Р†РІР‚С›РЎС›Р В Р’В Р вЂ™Р’В Р В Р’В Р Р†Р вЂљР’В Р В Р’В Р вЂ™Р’В Р В Р вЂ Р В РІР‚С™Р РЋРІвЂћСћР В Р’В Р В Р вЂ№Р В Р Р‹Р Р†РІР‚С›РЎС›F ratified: Win32 Named Pipes, restrictive protected DACL/logon-SID scoping, OS-token peer verification, strict bounded framing, Host-bound single-use challenge/replay protection, ephemeral-only challenge material and bundled internal PowerShell/.NET adapter boundary.
- v1 support and compatibility target: only the user local Windows 10 PC. Windows 11, other Windows versions, remote PCs and cross-machine compatibility are explicitly out of scope and unverified.
- At the time of ratification, D3 prototype and production implementation were separately gated. D3-D6 were later authorized as staged local work; production Broker/Host release, capability enablement and Security Engine integration remain subject to the boundaries recorded below. OD-ACT-06, OD-ACT-08 and OD-AUTH-01 remain independent.

## D3-D6 implementation authorization - owner-approved scope - 2026-12-05

**Status: OWNER_APPROVED / IMPLEMENTATION SCOPE AUTHORIZED WITH DEPENDENCY BOUNDARIES.**

The owner authorized D3-D6, OD-ACT-05 and local integration. Execute in stages on the owner's local Windows 10 PC. Preserve the three ZM-012 modes: persistent full, current authorization session, and exact one-time per-operation Allow/Deny. No arbitrary usage quotas are introduced. No OS capability is enabled merely by completing these stages. OD-ACT-06, OD-ACT-08 and OD-AUTH-01/ZM-013/ZM-014 remain separate dependency gates; stop rather than invent unresolved behavior. See `docs/security/OD_ACT_05_LOCAL_MODE_SELECTION_AND_APPROVAL_UI_REVIEW.md`.
## OD-ACT-05 owner clarification - capability settings and local consent - 2026-12-05
**Status: OWNER_APPROVED.** Capability categories and their enable/disable settings live exclusively in the connected Zone MCP plugin settings on the ChatGPT side; do not duplicate them in the local Windows approval UI. The local ZM-012 modes remain a separate owner-consent layer (persistent, current session, per-operation Allow/Deny) for using those capabilities. The local Security Engine independently enforces local policy; ChatGPT settings do not grant Windows access or bypass local checks.

## D3 isolated Named Pipe prototype - current execution status - 2026-12-05

**Status: PARTIAL / NOT ACCEPTED.** The separate owner authorization for D3-D6 permits this isolated experiment; it does not authorize production IPC release. Prototype artifacts: experiments/d3-named-pipe-prototype/.

Validated on local Windows 10: protected Logon-SID DACL read-back, first-instance collision rejection, same-logon peer PID/session and impersonation-token checks, one successful challenge-response and duplicate challenge rejection. The measured minimum working DACL ACE mask is 0x00100083 (adds FILE_READ_ATTRIBUTES); the client requested-access mask remains 0x00100003 and no FILE_APPEND_DATA / FILE_CREATE_PIPE_INSTANCE or FILE_GENERIC_WRITE is granted.

The 3-second overlapped connection and stalled-read timeout/cancellation paths are now implemented and passed three consecutive local Windows 10 harness runs. D3 remains open because the remaining negative/failure matrix and T3 rendezvous/server process-creation identity are not complete; the prototype still uses an in-memory PID stand-in. Do not start production Broker/Host integration or declare D3 complete. See experiments/d3-named-pipe-prototype/README.md.

## Product usage model clarification - no proprietary usage quotas - 2026-12-05

**Status: OWNER-APPROVED PRODUCT CONSTRAINT.** Zone MCP is intended as a local Windows MCP agent comparable in user experience/distribution to Remote Desktop Commander, without a Zone MCP proprietary cloud device/account quota service or Zone MCP cloud usage metering. Do not introduce daily/monthly, per-user, per-device, per-session, or arbitrary operation-count quotas, nor billing/accounting based on the number of local operations.

This does not mean removing technical safety controls. Bounded message sizes, local IPC deadlines/cancellation, safe concurrency, output/read bounds, audit integrity and process/resource safeguards remain permitted and required where justified by security and stability. They must not be repurposed as usage quotas.

The selected ChatGPT transport currently relies on OpenAI Secure MCP Tunnel. OpenAI/ChatGPT/Tunnel service-side limits, plan/workspace eligibility and external rate/queue/deadline limits remain outside Zone MCP's control. Do not claim they are removed, and do not bypass them by multiplying tunnel clients. See docs/architecture/TRANSPORT_AND_TUNNEL.md.

D3's 3-second overlapped I/O deadline is a local activation-channel reliability control only; it is not a usage quota.

## D3 expanded negative matrix and T3 rendezvous identity update - 2026-12-05

**Status: PARTIAL VALIDATION / D3 NOT ACCEPTED.** The isolated prototype was extended; D4 has not started.

- Added `D3T3Prototype.cs`: a disposable protected rendezvous directory/record with protected DACL (current account SID, SYSTEM, Builtin Administrators), strict 16 KiB schema, SHA-256 corruption checksum, installation/Host/generation/pipe binding, PID, process creation FILETIME and full image path. The client-side check uses `GetNamedPipeServerProcessId`, then verifies the live process creation identity and image path against the record. Negative checks reject a stale creation identity, wrong expected account SID, substituted image path and record tampering.
- The record checksum is unkeyed and detects accidental/corrupt changes only; it is not a MAC and does not protect against same-user malware. No DPAPI key, reusable IPC secret or credential was introduced. The record test uses a disposable temporary directory, not the real Local AppData profile.
- Expanded Named Pipe matrix: remote UNC `\\localhost\pipe\...` rejected with `ERROR_ACCESS_DENIED`; second concurrent client rejected with `ERROR_PIPE_BUSY`; client disconnect before header; oversized frame; malformed JSON/UTF-8; unknown field/version; partial header/body; slow bytewise write; wrong nonce/challenge/installation/Host/generation; expired challenge; replay; stalled read; idle connect. All these exercised cases passed.
- Full runner now executes the T3 record tests followed by the Named Pipe tests. It passed **three consecutive complete runs** on the local Windows 10 PC (exit code 0 each; about 23 seconds per run).
- Important remaining process-boundary gap: the protocol client is still a thread inside the server harness process, not a separate Launcher process. The client and server therefore share a PID and Windows token. This does not yet validate the actual cross-process IPC peer boundary or a distinct client PID.
- Still untested: actual different-user and same-account/different-logon-session access; a second physical remote computer; impersonation/token-query/RevertToSelf failure injection; live Host/Broker restart/crash/private-channel loss; audit failure; and remote MCP/Tunnel isolation. The local UNC probe is not a second-computer test. Generation mismatch is tested at protocol level, not by restarting a real Host.
- T3 identity sub-dependency is prototyped, not fully closed: no production supervisor/singleton/mutex, protected production rendezvous lifecycle, stale-record recovery, or endpoint authentication exists. The record prototype does not authorize or implement production T3.
- No production source (`src/`), actual Local AppData, accounts, system security settings, capabilities, OAuth, Tunnel, Host, Broker or Launcher were changed or enabled. No commit/push.
- Upstream Desktop Commander was inspected separately at GitHub HEAD `d8a8b1198ce7de0928b6865e92a7c0ea37ba4f6b` (package version `0.3.5`). Its main MCP entry uses `FilteredStdioServerTransport` derived from `StdioServerTransport`; the Remote Device path is separate. The inspected upstream `src` contained no Win32 Named Pipe API usage. It is useful for npm/STDIO/remote-device lifecycle comparison, not as a substitute for OD-ACT-04 IPC security.

**Decision: keep D3 OPEN / NOT ACCEPTED. Do not start D4.** See `experiments/d3-named-pipe-prototype/README.md` for the reproducible local harness and exact remaining blockers.

## D3 separate-process client and final repeatability update - 2026-12-05

**Status: PARTIAL VALIDATION / D3 NOT ACCEPTED.** This update supersedes the earlier D3 entry that described the positive protocol client as an in-process thread.

- Added `D3Client.cs` and `Run-D3-Client.ps1`. The runner builds a temporary client assembly and starts a separate PowerShell client process. The positive handshake now crosses a real process boundary; the server observes a distinct client PID and validates the OS peer token (User SID, Logon SID, Session ID and AuthenticationId).
- The separate client reads the protected rendezvous record, checks its DACL/schema/checksum, calls `GetNamedPipeServerProcessId`, and verifies the server PID, process creation FILETIME and image path against the live process before sending HELLO.
- Added a restricted-token negative access check: disabling the current Logon SID causes the OS pipe open to fail with `ERROR_ACCESS_DENIED`. This validates the Logon-SID DACL gate but does not replace a real second-logon-session test.
- The full cross-process runner, including T3 record checks, remote UNC rejection, first-instance collision, concurrent-client rejection, replay, malformed/oversized/partial/slow frames, challenge field/expiry rejection and both 3-second cancellation cases, passed **three consecutive complete runs** on the local Windows 10 PC (exit code 0 each).
- This closes the isolated D3/T3 **cross-process identity prototype dependency**: the separate client validates the exact server process against the protected record and the server validates the distinct client process token. It does not implement the production T3 supervisor, singleton mutex, production rendezvous lifecycle, stale-record recovery or endpoint authentication.
- Still untested: actual different-Windows-user access; a true second logon session for the same account; a second physical remote computer; `ImpersonateNamedPipeClient`/token-query/`RevertToSelf` failure injection; live Host/Broker restart/crash/private-channel loss; audit failure; and remote MCP/Tunnel isolation. The disabled-Logon-SID token and local UNC tests are useful OS-level checks but are not substitutes for those omitted environments/failure injections.
- D3 remains **OPEN / NOT ACCEPTED**. D4 has not started. No production source, actual Local AppData, accounts, system security settings, capabilities, OAuth, Tunnel, Host or Broker were changed or enabled. No commit/push.

## D3 failure-path injection and repeatability update - 2026-12-05

**Status: PARTIAL VALIDATION / D3 NOT ACCEPTED.** This update supersedes the earlier note that impersonation/token-query/RevertToSelf failure injection had not been exercised.

- Added isolated test seams around peer impersonation and revert. The harness forces `ImpersonateNamedPipeClient` to report failure, injects a token-query failure after impersonation, and makes the `RevertToSelf` wrapper report failure after performing the real revert (so the test thread is not left impersonating). All three paths fail closed and the pipe is disconnected. These are controlled fault-injection tests, not naturally occurring Windows API failures.
- The final full cross-process runner, including the three injected failure paths and all prior D3/T3 checks, passed **three consecutive complete runs** on the local Windows 10 PC (exit code 0 each).
- Remaining environment/runtime gaps are unchanged: no actual second Windows account, no true second logon session, no second physical remote computer, no live Host/Broker restart or crash, no audit failure path, and no production MCP/Tunnel isolation path. The restricted token with disabled Logon SID is an OS access-check proxy, not a second logon session.
- The isolated D3/T3 cross-process identity prototype is validated. Production T3 supervisor/singleton/rendezvous lifecycle, production endpoint authentication and all Host/Broker integration remain unimplemented and separately gated.
- **D3 remains OPEN / NOT ACCEPTED. D4 has not started.** No production source, actual Local AppData, accounts, system security settings, capabilities, OAuth, Tunnel, Host or Broker were changed or enabled. No commit/push.

## Current architecture and implementation snapshot - 2026-12-05

**Current target:** retain OD-ACT-01's single long-lived Host with loopback Streamable HTTP MCP endpoint and separate OpenAI Secure MCP Tunnel client. Direct stdio + Tunnel was evaluated and not accepted for production because the documented stdio path does not forward the per-request Authorization header needed to verify the exact OAuth Resource principal. Stdio remains the local development/test transport. See `docs/architecture/STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`.

**Local owner control:** normal invocation of the installed npm module/CLI is the approved owner-intent signal; no separate Native Launcher/standalone PowerShell activation app. Persistent-consent recovery after Host restart is permitted only under all OD-ACT-02/07 binding checks. Current-session and one-time grants do not survive Host restart.

**CLI-3 reconciliation:** local category selection and `setup-preferences.json` were removed. Capability categories are configured only in the connected ChatGPT plugin settings; local ZM-012 consent and Security Engine policy remain separate. Setup creates only a deny-by-default HTTP bootstrap config, not consumed by the production Host. Relative audit destination remains unresolved.

**Active gates:** OD-ACT-04 D3 remains OPEN / NOT ACCEPTED; D4 not started. Production T3 Host supervisor/rendezvous lifecycle, HTTP endpoint authentication, OD-ACT-06, OD-ACT-08, OD-AUTH-01/ZM-013 and ZM-014 remain separate gates. Only `system_info` is registered and all OS capabilities remain disabled.

**Repository hygiene:** working changes are local and uncommitted. Do not stage broadly, commit, push, publish npm package, initialize real Local AppData or enable Host/Tunnel/capabilities as part of this documentation/code reconciliation.

## Reconciliation validation result - 2026-12-05

Home-PC Windows 10 Pro: typecheck PASS; Vitest **61/61** PASS (7 files); build PASS; MCP stdio smoke handshake PASS with only `system_info`; all OS capabilities disabled; `git diff --check` PASS. No real Local AppData initialization or live Host/Tunnel/OAuth/ChatGPT operation occurred.

## Current owner direction - simplified Desktop Commander-style trust model - 2026-12-05

**Status: OWNER_APPROVED / ARCHITECTURE RECONCILIATION REQUIRED.** See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.

- Local MCP operations run as the Windows user who launched the local process. No separate per-request Windows owner identity proof or Named Pipe impersonation handshake is part of the target trust boundary.
- Remote Device authenticates to a relay/service using OAuth; the relay forwards requests to the running local process. The AI client is trusted within configured product boundaries; Zone MCP does not attempt to distinguish human-originated requests from prompt injection or compromised-client requests.
- OD-ACT-03/04's extra owner-presence / Logon SID / AuthenticationId / Named Pipe challenge requirements are superseded to that extent. D3 is stopped, D4 must not start, and T3 for that superseded design is not a prerequisite. Retain the prototype as historical evidence only.
- ChatGPT plugin settings remain the approved place for capability-category selection. Ordinary application safeguards and stability bounds may remain; they are not a Windows sandbox. The no-proprietary-usage-metering/no-arbitrary-quota constraint remains.
- Remote target: a Zone MCP Remote Device authenticates outbound to a Zone MCP relay/service using OAuth; the relay forwards to the running local process. This supersedes OpenAI Secure MCP Tunnel as the intended product remote transport. Design the OAuth/device enrollment, ChatGPT-to-relay authentication, relay API, lifecycle, credential storage and service deployment before implementation. No arbitrary usage quotas or usage-metered billing.
- ZM-012 / OD-ACT-05 local consent modes remain unresolved; OD-ACT-06/08 and OD-AUTH-01/ZM-013/ZM-014 require reassessment. Do not continue implementation based on their old assumptions until the revised architecture is approved.
- This is a documentation/architecture direction, not blanket production implementation authorization. No production code or capabilities were changed.




## Owner decision - remove local ZM-012 consent modes - 2026-12-05

**Status: OWNER_APPROVED / ARCHITECTURE SIMPLIFICATION.**

- Cancel all three local ZM-012 modes: persistent, current-session and per-operation `Allow / Deny`.
- Configure capability categories exclusively in the connected ChatGPT plugin settings. Do not add a duplicate local Windows category-selection UI.
- The local MCP process runs under the launching Windows account privileges. Keep ordinary application safeguards (schemas, path/command checks, application guardrails, resource/output bounds, timeouts, audit/redaction and fail-closed behavior); do not treat them as human-consent ceremonies or an OS sandbox.
- ZM-012 and dependent OD-ACT-05 mode-selection/approval UI are superseded. Reassess OD-ACT-06/08 rather than implementing their former consent persistence/revocation model.
- Historical disposition: stop D3 Named Pipe owner-handoff testing and do not implement the former Activation Broker. The old protected T3 rendezvous is not a prerequisite. D4 ChatGPT-native capability settings were later OWNER_APPROVED and remain current; the Relay wording in this dated note is superseded by the direct-local ZM-015 decision.
- The Remote Device / Relay OAuth and credential requirements in this dated note were later superseded by the direct-local ZM-015 architecture; they are not current implementation requirements.

## Historical owner direction - simplified local-agent trust model and Relay next stage - 2026-12-05

**Status: HISTORICAL / PARTIALLY SUPERSEDED.** The local execution-under-launching-user and ordinary-guardrail principles remain consistent with the current direct-local model. The Relay/Remote Device topology and its next-stage plan below were superseded by ZM-015 and must not be used as current gates.

- The local MCP process executes under the Windows account of the user who launched it. The connected AI client is trusted within application guardrails; Zone MCP does not attempt to prove personal human initiation of each request or distinguish prompt injection/compromised-client requests.
- Capability categories are configured only in the connected ChatGPT plugin settings. The local wizard stores no category preferences and does not offer a duplicate selector.
- All three local ZM-012 modes are cancelled: persistent, current-session and per-operation Allow/Deny. Do not implement local consent UI, persistent consent storage, owner activation or the former Named Pipe challenge flow.
- Ordinary local safeguards remain: schemas, deny-by-default policy, allowlists/guardrails, path and command validation, safe process execution, bounded I/O/output, timeouts, audit/redaction and fail-closed behavior. These are not a sandbox or human-consent modes.
- D3 is superseded as a production gate; its experiment remains historical. D4 ChatGPT-native capability settings are OWNER_APPROVED and remain current. The former T3 protected rendezvous/owner-activation architecture is superseded.
- Intended remote architecture: a Zone MCP Remote Device authenticates outbound to a Zone MCP relay/service using OAuth; the relay forwards requests to the running local process. ChatGPT-to-relay authentication, device enrollment, relay API/service, credential storage, lifecycle and deployment are not implemented.
- No Zone MCP proprietary cloud usage metering or arbitrary operation-count quotas. External platform limits remain external; local reliability/resource bounds remain safeguards.

### [HISTORICAL / SUPERSEDED] Next stage: Remote Device and relay architecture contract

**Status: PLANNED / DESIGN ONLY.** First produce a complete architecture package before implementation: local agent lifecycle and singleton/restart policy; device OAuth enrollment/token lifecycle/revocation; relay protocol and ChatGPT-to-relay authentication; credential storage/rotation; ChatGPT plugin integration and category-setting boundary; threat model and residual trusted-client risk; reconnect/backpressure/resource safeguards; operational/hosting model; test and release gates. Include sequence diagrams and a dependency map. No relay deployment, credentials, production OAuth, ChatGPT connection, Host capability activation or npm publication in this stage. A separate owner authorization is required before implementation.

### CLI-3 category-settings reconciliation result

The current CLI-3 setup code contains no local category picker and no `setup-preferences.json`. It writes only a protected deny-by-default HTTP bootstrap config with empty capability profiles/path rules/command profiles. Stale local ZM-012 consent wording was removed from the wizard and CLI help/output. This bootstrap config is not yet consumed by the production Host; the HTTP endpoint remains unauthenticated and must not be exposed remotely.
## [HISTORICAL / SUPERSEDED] Remote Device and relay architecture design - 2026-12-05

**Status: DESIGN IN PROGRESS / PROPOSED BASELINE; IMPLEMENTATION NOT AUTHORIZED.** The owner authorized the Remote Device/relay architecture design and the full audit of remaining uncommitted fixes/artifacts.

Deliverables created:

- `docs/architecture/REMOTE_DEVICE_AND_RELAY_ARCHITECTURE.md` - proposed architecture, two distinct OAuth boundaries, relay responsibilities, outbound Device channel, local stdio executor, tool routing, idempotency/failure model, ChatGPT tool-settings mapping, threat model, staged implementation proposal and open decisions.
- `docs/security/UNCOMMITTED_WORKING_TREE_AUDIT_2026-12-05.md` - full audit and disposition of remaining untracked files.

Audit outcome:

- `references/desktop-commander/`: local v0.3.1 research snapshot; preserve, do not copy wholesale into Zone MCP or production package.
- `experiments/t3-host-supervisor-prototype/`: CLI integration test FAIL (`HOST_SUPERVISOR_UNAVAILABLE`; supervisor exits 0 without rendezvous). Historical/superseded; do not repair as a production gate.
- Two D3 manual scripts: preserved historical artifacts; manual invocation was malformed and the test never completed. D3 is superseded; do not run again.
- No untracked artifacts modified, deleted, staged or committed. No commit/push during this stage.

Important design findings: OpenAI's current plugin auth guide documents ChatGPT as an OAuth Authorization Code + PKCE client, MCP protected-resource metadata, per-request token validation, CIMD/DCR options and OpenAI-managed mTLS client certificates. The certificate identifies the ChatGPT transport, not the human user's ChatGPT account. ChatGPT app settings currently document individual tool on/off controls; no generic category-group toggle API was established. Map product categories to tool groups and verify the actual UI before claiming a single category switch exists.

Next step: owner review/ratification of the detailed architecture and resolution of open choices (identity/account model, OAuth issuers/grants, device cardinality, category settings UX, relay hosting/data retention, synchronous vs asynchronous tool completion). Only after ratification should a separate implementation scope be authorized.
## [HISTORICAL / SUPERSEDED] Remote Device architecture contract v1 - documentation execution - 2026-12-05

**Status: DOCUMENTATION DELIVERABLE CREATED / PROPOSED CONTRACT; OWNER RATIFICATION STILL REQUIRED FOR SIX OPEN DECISIONS. IMPLEMENTATION NOT AUTHORIZED.**

Created `docs/architecture/REMOTE_DEVICE_ARCHITECTURE_CONTRACT_V1.md`, refining the earlier proposed architecture into concrete boundaries, logical API inventory, OAuth profiles, device/account binding, job state invariants, proposed retention defaults, security/privacy invariants and a draft R1-R6 plan.

Recommended dispositions are explicitly marked PROPOSED, not OWNER_APPROVED:

1. Zone MCP account namespace; actual ChatGPT identity verification remains BLOCKED until an official cryptographic mechanism is demonstrated or the owner explicitly changes the earlier requirement.
2. ChatGPT Authorization Code + PKCE S256 with RFC 9728/RFC 8414 metadata and resource/audience validation; Device OAuth Device Authorization Grant (RFC 8628); provider selection remains open pending interoperability tests.
3. Multi-Device account model with explicit default/selection and per-device revocation.
4. First release uses individual ChatGPT tool toggles; an in-ChatGPT MCP Apps settings UI is required only if one-switch-per-category is mandatory.
5. Managed relay + relational durable job state; proposed retention: 15-minute pending payload, 24-hour result payload, 30-day minimal redacted metadata. Hosting provider/region and retention require owner approval and privacy review.
6. Synchronous-first operations; MCP Tasks only after actual ChatGPT client support is verified (Tasks are experimental in the cited 2025-11-25 spec).

The contract preserves the approved simplified trust model, cancelled ZM-012 modes and exclusion of D3/D4/Activation Broker. It retains stdio child execution as preferred local topology. No production code, OAuth, credentials, relay, ChatGPT connection, Windows capabilities, package publication, commit or push was performed.

Next gate: owner ratification of the explicit blocker list in section 7 of the contract. Only then finalize R1-R6 scope; each capability family and eventual release remain separately authorized.
## [HISTORICAL / SUPERSEDED] Owner decision D1 - account linking model - 2026-12-05

**Status: OWNER_APPROVED / OPTION A.** The owner approved a Desktop Commander-style Zone MCP account model: Remote Device and ChatGPT Connector authenticate independently and are linked to one Zone MCP account. The Relay authorizes routing based on common account ownership and active Device status. Actual ChatGPT human-account identity is not required and must not be claimed by the UI. This supersedes the previous actual-ChatGPT-identity verification requirement. Separate OAuth credentials/audiences and independent revocation remain required. D1 is closed; D2-D6 and local topology remain open. No implementation authorization.
## [HISTORICAL / SUPERSEDED] Owner decision D2 - identity and OAuth architecture - 2026-12-05

**Status: OWNER_APPROVED / OPTION A.** Use a managed Identity Provider for Zone MCP account authentication and foundational sessions, with a thin Zone MCP OAuth broker as the policy/protocol boundary. Zone MCP remains responsible for ChatGPT OAuth compatibility, account binding of Connector and Remote Device, distinct audiences/scopes, Relay authorization, Device lifecycle and independent revocation. No vendor selected until interoperability tests pass. No implementation authorization.
## [HISTORICAL / SUPERSEDED] Owner decision D3 - multi-Device account model - 2026-12-05

**Status: OWNER_APPROVED / OPTION A.** One Zone MCP account may have multiple active enrolled Remote Devices from the first release. Each Device has its own immutable device ID, credential family, lifecycle/status and independent revocation. Revoking one Device must not disconnect other Devices or the ChatGPT Connector. Every operation is routed to exactly one explicitly authorized target Device; Relay must never broadcast to all Devices or select a target randomly, and the model cannot override target authorization by supplying an arbitrary device ID. Multi-Device support does not imply simultaneous execution of one operation on several machines and does not create a device-count or usage quota. Historical Relay-era decision; superseded for the current direct-local architecture by ZM-015.

**Current architecture decision state:** D1-D4 OWNER_APPROVED. D4 follows the Desktop Commander-style model: logical MCP tool categories, native ChatGPT app permission controls, no custom category switches and no local category selector. Personal ChatGPT permissions are app-level modes; Enterprise/Edu administrators may configure individual actions where supported. Historical Relay-era state. D5/D6 are redefined by the current direct-local architecture and closed at the architecture-decision level by the ZM-015 owner decision; the Relay hosting/provider questions are superseded and not current gates.
## [HISTORICAL DECISION; D4 SETTINGS PRINCIPLE RETAINED, RELAY ENFORCEMENT SUPERSEDED] Owner decision D4 - ChatGPT settings UX and capability categories - 2026-12-05

**Status: OWNER_APPROVED / OPTION A.** Group related MCP tools into stable logical categories and use ChatGPT's native app permission controls, following the Desktop Commander-style model. Do not build custom category-level switches in Zone MCP MCP Apps and do not add a duplicate local category selector. Personal ChatGPT permissions are app-level modes; Enterprise/Edu administrators may configure individual actions where supported. Category grouping is organizational, not a security boundary; Relay policy and the local Security Engine validate every invocation. Historical Relay-era status; D5/D6 current direct-local decisions are recorded in the ZM-015 owner decision.

## [HISTORICAL / SUPERSEDED] D5 research - Relay hosting, data storage and deletion - 2026-12-05

**Status: RESEARCH COMPLETE / OWNER DECISION OPEN / DESIGN ONLY.**

Desktop Commander public documentation describes a managed Remote MCP service, Supabase project endpoints used for backend/session binding, AWS MQTT certificate revocation, and a transient `mcp_remote_calls` queue containing tool arguments/results. Terminal rows are eligible for deletion after one minute, with a one-hour creation-time backstop. Local tool-call history is separate and remains on the user's machine. The repository does not disclose the complete remote backend, physical data region, production deployment manifests, backup expiry or verified deletion-from-backups SLA. Its separate optional Google Analytics telemetry policy states 14-month retention and must not be confused with remote-call queue retention.

Zone MCP recommendation (not approved): managed Relay + managed PostgreSQL as the authoritative durable queue/registry; primary region selected and documented before beta; short-lived payloads; 30-day minimal redacted metadata; encrypted backups with explicit maximum expiry; no raw tool payloads in analytics; optional telemetry separate and disabled by default absent a separate owner decision. Proposed payload defaults are 15 minutes for pending jobs and up to 1 hour after terminal completion for results, with earlier deletion after acknowledged delivery where feasible.

D5 owner decision must settle hosting model/provider and region, result retrieval grace period, metadata retention, backup expiry and telemetry policy. No deployment or implementation authorization is implied.

**D5 research refinement (2026-12-05):** the hosted Remote Desktop Commander service is documented in a separate public repository as proprietary/beta; provider, region and backup retention are not disclosed. Its public legal terms say Remote tool payloads are deleted immediately after completion, while the Device README describes a one-minute terminal-row sweep with a one-hour creation-time backstop; account-closure Content retention is separately up to 30 days. These statements do not prove backup deletion. The 14-month Google Analytics policy in the open-source MCP repository is a separate local-client telemetry flow, not hosted Relay retention. This Relay-era research status is historical and does not apply to the current direct-local D5 decision.

## ZM-015 G4 UI confirmation Р Р†Р вЂљРІР‚Сњ 2026-12-05

**USER-VERIFIED:** the owner confirms the intended ChatGPT web account/workspace displays `Plugins -> Add custom MCP server`. The generic Help Center plan matrix is therefore not a blocker to the existence of this UI in the owner's actual workspace. This confirmation does not yet prove that Tunnel connection mode is offered or that a plugin can be created and invoked.

Next verification: inspect the available connection and authentication options in the UI without submitting or saving anything. External Platform tunnel creation and runtime-key generation require separate explicit approval. End-to-end test remains `system_info` only.

## ZM-015 first ChatGPT connection Р Р†Р вЂљРІР‚Сњ auth selection and Tunnel setup research Р Р†Р вЂљРІР‚Сњ 2026-12-05

**Status: first-test authentication choice confirmed; Tunnel provisioning prerequisites documented; no external resource created.**

- **USER-VERIFIED:** the actual ChatGPT form offers `Tunnel` and the Authentication choices `OAuth`, `No authentication`, and `OAuth or no authentication`.
- **Selected for the first proof only:** `No authentication`, limited to the existing `system_info` tool. This does not authorize additional Windows capabilities or settle final product authentication.
- **Tunnel creation inputs:** name, description, and at least one Platform organization ID and/or ChatGPT workspace ID. For the intended ChatGPT integration, the tunnel must be associated with the target workspace and relevant Platform organization.
- **Permissions:** tunnel CRUD needs `Tunnels Read + Manage`; tunnel-client runtime and ChatGPT tunnel selection need `Tunnels Read + Use`. CLI tunnel CRUD additionally requires a separate Platform Admin API key. Runtime uses a distinct Runtime API key through `CONTROL_PLANE_API_KEY`.
- **Verified v0.0.22 local command binding:** `node C:\Users\evgeny\zone-mcp\dist\index.js` after build. The `sample_mcp_stdio_local` profile requires tunnel ID + stdio command; run `doctor --profile <name> --explain`, then `run --profile <name>` with runtime key supplied locally.
- **Open:** actual Platform organization/workspace IDs, tunnel ID, runtime key, permission assignments, secure profile storage location, tunnel-client child forwarding, and successful ChatGPT `system_info` invocation.
- **Not done:** no tunnel or key created, no profile generated, no tunnel-client daemon started, no ChatGPT plugin saved, no source code or OS capability changed.

See `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md`, section 10, for the detailed verified contract and action boundaries.

### ZM-015 Р Р†Р вЂљРІР‚Сњ Tunnel created by owner (2026-12-05)

- **USER-VERIFIED:** owner supplied Tunnel ID `tunnel_6b13f9ae3e6081919836cb8abe06efea` and Workspace identifier `0c335af7-89a9-4154-bb9a-402fdfb83772` after creating the tunnel through Platform UI.
- Preserve the Workspace identifier exactly as supplied; its format is not assumed to be `ws_...`.
- **OPEN verification:** tunnel health/status and actual Platform organization + ChatGPT workspace associations. Do not assume the Workspace ID supplied is already attached until tunnel details confirm it.
- No Runtime API key, profile, running tunnel-client, ChatGPT plugin/connection or end-to-end call has been created. First test remains `No authentication` and `system_info` only.

## G6.1 credential status correction - 2026-12-05

**OWNER-VERIFIED:** the active second Runtime API key is `Read` + `Use` (the owner corrected the earlier mistaken description `Use` + `Write`) and this is the key used for the successful G5 `system_info` call. The replacement key is therefore verified for the diagnostic path; do not ask for a duplicate `system_info` confirmation. The original `All` key has not yet been confirmed revoked. G6.1 replacement validation is complete; full G6.1 closure remains pending confirmation that the old key is revoked. Key material is not stored or displayed.

## G6.3 D5/D6 source-audit result - 2026-12-05

A source-level review was added to `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`.

- D5 facts: protected `%LOCALAPPDATA%\\ZoneMCP` setup storage and strict bounded journal exist; audit JSONL is redacted and hash-chained but has no cross-process lock, ACL/rotation/retention/deletion controls; current `system_info` stores no request/result/task payload; tunnel-client profile/log lifecycle is a separate external-component inventory; no product backup/uninstall flow exists.
- D6 facts: the connected Host exposes one short synchronous stdio `system_info` tool; no MCP Tasks, task registry, durable task state, cancellation token, operation deadline or automatic replay exists. The HTTP adapter's 120-second Node request timeout is not evidence for stdio semantics.
- Safe D6 defaults are recorded as proposals only. No retention period or task behavior was silently owner-approved.

At the time of this source-audit entry, D5/D6 still awaited owner review. The later binding owner decision below closes the architecture decision gates. No production code, tests, dependencies, OS capability or runtime configuration changed.


# CURRENT VERIFIED EXECUTION ADDENDUM - 2026-12-05 (ZM-015 G6.1/G6.2)

**G6.1: OWNER-CONFIRMED CLOSED.** The owner reports that the original Runtime API key with `All` permissions has been revoked. The replacement key with exact UI permissions `Read` + `Use` had already been validated by the successful G5 `system_info` call. Revocation is recorded as owner-confirmed; it was not independently inspected in Platform.

**G6.2: PASS.** The owner created a Windows Credential Manager Generic Credential named `ZoneMCP-OpenAI-Tunnel-RuntimeKey`. The local `CredReadW` check successfully read it as `CRED_TYPE_GENERIC` without displaying the secret. A user-local PowerShell launcher was created at `%USERPROFILE%\\.config\\tunnel-client\\Start-ZoneMcpTunnel.ps1`; it retrieves the credential at runtime and supplies it to `tunnel-client` through the child process environment as `CONTROL_PLANE_API_KEY`. The launcher `doctor` check passed using a temporary profile on port 18081. The old client PID 14820 was stopped by the owner; the launcher started the replacement client PID 7888. The active profile health endpoints `/healthz` and `/readyz` both returned HTTP 200, and a fresh ChatGPT `system_info` call returned `status=ok` with all six OS capability flags false.

The runtime key is no longer entered on each restart. No secret value was read into chat, printed, or committed. The launcher and credential remain local/outside the repository. No service, scheduled task, auto-start, PATH change, new MCP tool, or OS capability was added. This closes the controlled single-client stop/start/recovery test for the diagnostic stdio path only; it does not close production authentication/identity, D5 or D6. Existing untracked experiment/reference artifacts remain untouched.

---

## ZM-015 D5/D6 architecture decisions approved - 2026-12-05

**OWNER_APPROVED / ARCHITECTURE GATES CLOSED; IMPLEMENTATION NOT AUTHORIZED BY THIS DECISION.** The owner approved the complete D5/D6 package recorded in `docs/DECISION_LOG.md` under **ZM-015 owner decision - D5 local data lifecycle and D6 direct-call semantics - 2026-12-05**. A later separate owner authorization approved D5-D and D6-A/B/C implementation; see the subsequent ZM-015 authorization entry and implementation records below.

Binding numeric limits: security audit retention **30 days**; maximum **5 segments x 10 MiB** each; operation deadline **30 seconds default / 90 seconds absolute maximum**; Host shutdown grace **10 seconds maximum**. Raw MCP arguments/results and task checkpoints are not persisted; audit is minimized/redacted; no automatic backups, replay or asynchronous task queue in v1. Hash-chain continuity and fail-closed handling are required. Uninstall/reset must be explicit and must not silently delete unrelated credentials or user data.

**Scope remains restricted:** the current diagnostic `system_info` tool is the only connected MCP tool. No Windows-resource access, OS capability, new tool, background task, production code, runtime configuration or deployment is authorized. The next work, if separately authorized, is implementation planning and validation against this binding contract; D5/D6 are not implementation-complete.

## D5/D6 implementation plan - 2026-12-05

**Status: PLAN DOCUMENT COMPLETE.** At plan creation the deliverable was documentation-only; D5-D and D6-A/B/C were later separately owner-authorized and executed as recorded below. The detailed phased work packages, dependencies, tests, acceptance criteria, release gates and stop conditions are in `docs/architecture/D5_D6_IMPLEMENTATION_PLAN.md`.

Recommended sequence: D5-A strict audit schema/data-flow inventory; D5-B cross-process locking, protected ACLs and crash-safe append; D5-C 30-day retention and 5 Р вЂњРІР‚вЂќ 10 MiB chain-preserving rotation; D5-D external tunnel-client inventory and explicit cleanup/uninstall design; D6-A synchronous operation context and 30/90-second deadlines; D6-B cooperative cancellation and unknown-outcome/no-replay semantics; D6-C actual stdio Host shutdown within 10 seconds and tunnel lifecycle validation.

Each package remains separately gated by explicit owner authorization. Current `system_info`-only tool surface and all six disabled Windows capability flags remain unchanged. No source, tests, dependencies, runtime configuration, credentials or deployment were changed.

## D5-A implementation - 2026-12-05

**Status: D5-A implemented and verified.** `npm run check` passed: TypeScript typecheck, all 70 Vitest tests, production build and stdio MCP smoke test. This work was performed under the owner's separate authorization for D5-A only.

- `src/security/audit.ts`: strict schema-v2 allowlist; only internal tool/action identifiers, policy decision, outcome, fixed error code and bounded optional duration, plus generated timestamp/event ID and chain metadata. Unknown fields and invalid combinations are rejected before filesystem access. No free-form metadata or generic redaction-based persistence path remains.
- `src/security/engine.ts`: both audit producers omit principal, operation/correlation identifiers, policy version and resource fingerprint; approval and policy outcomes are normalized into fixed outcome/error-code values.
- `tests/security.test.ts` and `tests/security-engine.test.ts`: strict serialized-key assertions, secret/identity/resource exclusion, invalid/oversized input, schema-v1 fail-closed and hash-chain tests.
- `docs/architecture/D5_A_AUDIT_DATA_FLOW.md`: producer-to-sink inventory and known limitations.

Schema v1 records are not migrated or rewritten; they fail closed under the v2 reader. At D5-A completion, locking, ACLs, storage relocation, rotation, retention, deletion, diagnostics export, operation deadlines, cancellation and shutdown behavior remained separate packages; D5-B was subsequently implemented under its own authorization. The current connected MCP surface remains `system_info` only and all six Windows capability flags remain false.

## D5-B implementation - 2026-12-05

**Status: D5-B implemented and verified under separate owner authorization.** The binding evidence and limitations are recorded in `docs/architecture/D5_B_AUDIT_WRITER_HARDENING.md`.

- Production audit output now resolves to `%LOCALAPPDATA%\ZoneMCP\security-audit.jsonl`; it requires the existing canonical protected ZoneMCP root and does not create or repair the real root.
- `src/security/audit.ts` now applies/verifies protected ACLs, coordinates writers across processes with an exclusive bounded lock, re-verifies the complete chain while locked, flushes before success, and preserves/blocks on stale locks, partial records or chain corruption.
- `src/security/engine.ts` uses the canonical protected writer by default rather than the project-relative `audit.directory` value. `src/storage/journal.ts` recognizes the audit file and lock as product-owned root entries.
- `tests/audit-hardening.test.ts` verifies independent writer instances, two child processes, child termination with a stale lock, stale-lock fail-closed behavior, reparse-point rejection, ACL read-back, OS append failure and partial-tail preservation.
- No dependency or lockfile change; no real user-data root/credential test; no active Host/tunnel restart or deployment. The connected MCP remains `system_info` only and all six Windows capability flags remain false.

**Verification:** Windows `npm run check` passed: TypeScript typecheck, Vitest **77 passed / 2 skipped** across 9 passing test files, production build and stdio MCP smoke (`system_info` OK; all OS capabilities disabled).

**Known limits:** Retention is segment-granular, not per-record compaction: an expired event can remain in a segment that also contains a newer event until the whole segment becomes eligible. This is conservative (it never deletes a newer or unverifiable event) but is not a hard per-event 30-day deletion deadline. Exact per-record expiry would require a separately designed, crash-safe segment compaction/re-anchoring protocol.  stale lock files require manual review; disk-full is not physically simulated (the OS write-failure fixture is read-only); the partial-tail recovery state is simulated from persisted truncated bytes rather than a forced kill during a kernel write. D5-C rotation/retention was subsequently implemented under separate authorization. D5-D cleanup/uninstall and D6-A/B/C were subsequently separately authorized and are recorded below.

## D5-C implementation - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED on Windows under separate owner authorization.** Full check passed with 85 tests passed / 2 skipped; after the final orphan-manifest guard, typecheck and the focused 9-test D5-C suite passed, and build/smoke were repeated successfully. Detailed design and evidence: `docs/architecture/D5_C_AUDIT_RETENTION_AND_ROTATION.md`.

- Up to five UTF-8 JSONL segments, each capped at 10 MiB; exact byte-size check before append and no record splitting.
- Strict integrity manifest with per-segment size/count/hash/timestamp metadata and a SHA-256 digest; cross-segment chain begins at a retained anchor hash and is verified under the D5-B writer lock.
- Rotation and manifest updates are ordered so that ambiguous crash states leave detectable orphaned files or stale metadata and fail closed. No partial segment or manifest is silently rewritten.
- Retention prunes only a verified oldest prefix whose newest timestamp is strictly older than 30 days. Future timestamps and clock rollback preserve evidence. Manifest anchor is committed before expired segment deletion.
- Windows ACL verification is batched across referenced segments; newly created segment and manifest files receive protected ACLs and read-back verification.
- `src/storage/journal.ts` recognizes the fixed segment slots and manifest as ZoneMCP-owned files.
- Tests cover exact byte-boundary arithmetic, rotation/restart, chain continuity, 30-day boundary, expired-prefix pruning, future timestamps, five-segment cap, missing/orphaned/corrupt data, manifest corruption and an orphaned manifest temporary file with a missing manifest.

**Known limits:** Retention is segment-granular, not per-record compaction: an expired event can remain in a segment that also contains a newer event until the whole segment becomes eligible. This is conservative (it never deletes a newer or unverifiable event) but is not a hard per-event 30-day deletion deadline. Exact per-record expiry would require a separately designed, crash-safe segment compaction/re-anchoring protocol. Retention is checked on audit writes, not by a background scheduler; idle expired files may remain until the next audit event. Existing schema-v2 single-file logs are adopted only if no larger than 10 MiB; oversized legacy files are preserved and fail closed for manual disposition. Physical disk-full/power-loss testing is not claimed. No active Host/tunnel restart, real LocalAppData audit root or deployment was touched. D5-D and D6-A/B/C were subsequently separately authorized and are recorded below.

## Future Node.js module and Visual Studio Code target - 2026-12-05

**Status: OWNER-REQUESTED FUTURE DIRECTION / DOCUMENTATION ONLY.** The owner requested that ZoneMCP be planned as a reusable Node.js module whose package structure and architecture follow Node.js module conventions, with a future option to integrate it into Visual Studio Code. Requirements are documented in `docs/architecture/NODE_MODULE_AND_VSCODE_INTEGRATION_TARGET.md`.

The target separates the reusable core from Windows platform adapters, MCP Host/transport, CLI and a future separate VS Code extension adapter. ESM package exports, declaration files, explicit lifecycle, public API boundaries and dependency direction are required. VS Code integration modes remain open for a later design decision. No package metadata, source layout, dependencies, workspaces, public API, npm publication or VS Code extension were changed or authorized by this documentation entry.

## D5-D implementation - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED on Windows.** Full aggregate check: typecheck PASS; 115 tests passed / 2 skipped across 16 passing files (18 test files total); build PASS; MCP stdio smoke PASS. After the final uninstall revalidation change, typecheck, 39 focused tests, build and smoke passed again. Detailed ownership, external boundary, retention/deletion rules and limitations: `docs/architecture/D5_D_DATA_OWNERSHIP_AND_UNINSTALL.md`.

- Added dry-run-first `zone-mcp uninstall` and `zone-mcp reset`; destructive product-data deletion requires `--confirm`. Credential deletion is separate and requires `--delete-runtime-credential` plus `--confirm`.
- Deletion is restricted to exact product-owned LocalAppData paths with reparse/ACL/file-type revalidation. Unknown files, locks and orphaned temp artifacts block automated deletion; partial failures are reported. No recursive deletion.
- Windows Credential Manager adapter queries/deletes only the exact generic target `ZoneMCP-OpenAI-Tunnel-RuntimeKey` using CredReadW/CredDeleteW. It does not enumerate unrelated entries or read the secret blob.
- Failed/ambiguous atomic-write temp files are preserved. Diagnostics remain non-persistent. No external tunnel-client or real credential was changed.
- Inspection found no LocalAppData ZoneMCP root. The exact runtime credential target was present. An external tunnel-client v0.0.22 artifact was observed in a temporary extraction directory; its command line/profile/log contents were not inspected.

## D6-A implementation - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED.** Added in-memory operation context with 30-second default, 90-second hard maximum, monotonic deadline, request/Host cancellation propagation, side-effect state and active-operation tracking. The existing `system_info` remains the only tool.

## D6-B implementation - 2026-12-05

**Status: IMPLEMENTED AND VERIFIED.** Added cooperative cancellation categories, `OUTCOME_UNKNOWN` for ambiguous side-effect outcomes and an in-memory one-time fresh-read reconciliation gate. No automatic replay or durable payload/operation ledger. No new mutation tools.

## D6-C implementation - 2026-12-05

**Status: LOCAL STDIO IMPLEMENTATION VERIFIED; tunnel-client recovery contract inspected; live ChatGPT reinitialization NOT VERIFIED.** The stdio Host rejects new calls during drain, aborts active contexts, waits/forces close within 10 seconds, handles SIGINT/SIGTERM/stdin EOF idempotently and keeps stdout protocol-clean. A disposable child-process SIGTERM check is included in smoke. The exact running tunnel-client v0.0.22 reports `stdio-failure-policy=restart` by default. Official tunnel-client documentation says replacement child startup does not replay in-flight calls and requires fresh MCP initialization. A live ChatGPT post-replacement call was not tested because it would interrupt the active connection; schedule only when an upcoming release depends on this guarantee. See `docs/architecture/D6_C_AND_PRODUCTION_AUTH_FINDINGS_2026-12-05.md`.
## R2 implementation update - 2026-12-06

**IMPLEMENTED LOCALLY; no commit, push, deployment or live Host/tunnel restart.** Added MCP tools `fs_list` and `fs_search` directly to the local Host without Security Engine authorization, artificial server principal, OAuth or local consent prompts. Both use the existing synchronous bounded-operation lifecycle and strict Zod input schemas.

- `fs_list`: one directory, offset 0-10,000, limit 1-200 (default 100), deterministic case-insensitive ordinal name ordering, metadata only, no recursion.
- `fs_search`: literal case-insensitive substring matching on names only; no glob, regex or content search; max depth 8, 1,000 visited entries, 100 matches and 10-second deadline; relative paths only.
- Both skip symbolic-link entries and return bounded fixed error codes. Tests exercise pagination, metadata minimization, literal recursive search, invalid paths/bounds, and root containment.
- **No filesystem roots are configured** (`CONFIGURED_FILESYSTEM_ROOTS` is an immutable empty list). Therefore every live MCP `fs_list`/`fs_search` call currently returns `FILESYSTEM_ROOTS_NOT_CONFIGURED` before filesystem I/O. No personal folders were inspected and no root was added. The filesystem capability flag remains `false`.
- R2 tool registration and fail-closed behavior are verified through the stdio smoke client; loopback HTTP tests verify the same tool surface and denial behavior. This does not activate filesystem access or prove Windows handle-level TOCTOU/reparse-point safety. Actual root activation remains separate and is not part of R2.
- Validation: typecheck passed; full suite passed (17 files / 120 tests; 2 files / 2 tests skipped); build and stdio smoke passed; `git diff --check` passed.

**R2 scope clarification:** this owner-directed `fs_list` + `fs_search` package supersedes the historical R0-R5 package table above (which placed `fs_stat` in R2 and `fs_search` in R4). Directory enumeration is streamed and bounded: `fs_list` examines at most `offset + limit + 1` names; `total` is `null` when more entries exist beyond the bounded scan. `fs_search` reads no more than the remaining visit budget plus one entry per directory to detect truncation. After this final bounded-enumeration refinement, the focused filesystem suite passed (5/5), typecheck/build/stdio smoke passed, and `git diff --check` passed. The earlier full-suite run passed 120 tests with 2 skipped before this final refinement; a full-suite rerun after the refinement was not recorded as complete.
## ZM-017 owner direction - full local-PC access for trusted ChatGPT client - 2026-12-06

**OWNER_APPROVED:** Launching Zone MCP and connecting the trusted ChatGPT client grants the AI the full filesystem, PowerShell/command, process and PC-resource capabilities available to the Windows account running the Host. This supersedes ZM-016's manually configured filesystem roots and read-only-only boundary. No per-operation local consent, local path grants, Security Engine authorization, server principal or OAuth layer is introduced. The Host does not bypass Windows ACL/UAC or elevate beyond its launching process token. Ordinary engineering reliability bounds, accurate outcome reporting, no automatic mutation replay and no raw payload logging remain. This is an approved direction, not an implementation-complete claim. See ZM-017 in `docs/DECISION_LOG.md`.

**ZM-017 implementation progress (2026-12-06):** rootless s_list / s_search and the powershell_execute Host tool have been implemented locally. PowerShell runs under the launching Windows account; dedicated file-write/process/resource MCP tools remain future convenience additions, not prerequisites for the approved capability model. Typecheck, focused tests, CLI tests, build and stdio smoke passed. This earlier validation note is superseded by the subsequent verified full suite (119 passed, 2 skipped, 0 failed) after the ZM-017 implementation.


## Current execution update - 2026-12-06

**Stage 4: LIVE ACCEPTED WITH ONE CONTROL EDGE PENDING.** All 13 resource tools are visible in the refreshed ChatGPT registry and were invoked through the Secure MCP Tunnel. PowerShell child-process stdout now explicitly uses UTF-8. Live network-interface names, Russian service display names and Russian Windows system strings round-trip correctly. Process, User and Machine environment variables each passed temporary set/get/delete checks with final absence confirmed. Secret-like variable redaction passed. Service details and a no-op start on an already-running service passed; protected-service rejection returned the stable PROTECTED_SERVICE code. No service state, network setting, disk layout or persistent environment value was changed. Real service Stop/Restart transitions remain pending until a disposable service fixture can be used safely.

**Stage 5: IN PROGRESS.** Thirteen local tools cover Git status/diff/history/branches/explicit staging/commits and Node.js/npm/tool discovery plus allowlisted package-script execution. Contract: docs/specifications/STAGE5_DEVELOPMENT_WORKFLOWS.md.

**Stage 6: PLANNED.** Unified Windows Launcher, dependency checks, tunnel diagnostics/lifecycle, Zone MCP Host lifecycle and recovery, and upgrade/data-preservation behavior.

**Stage 7: OWNER-REQUESTED FUTURE DIRECTION.** Full interactive desktop control: screen/monitor discovery, mouse movement/buttons/drag/scroll, keyboard keys/chords/text input, window focus/management and screenshot-based verification. Requires a dedicated interactive-session Windows Desktop Adapter; not implemented by PowerShell or current tools.


## Stage 5 implementation update - 2026-12-06

**BASE ACCEPTED / LIVE ACCEPTED.** Thirteen tools cover Git status/diff/log, local branch list/create/switch/safe-delete, explicit path staging/unstaging, commit-from-index-only, Node/npm/Git/PowerShell environment discovery, package script listing and allowlisted npm script execution. The thirteen base tools were invoked through the live ChatGPT Secure MCP Tunnel after the 41-tool registry refresh. The Installed Tools Discovery extension is deferred until after Package & Module Management.

# OWNER EXECUTION ORDER UPDATE - 2026-12-06

The owner revised the remaining delivery order. Active sequence: (1) Package & Module Management; (2) Stage 5 extension - Installed Tools Discovery; (3) Stage 7 - Desktop Adapter; (4) Stage 6 - Windows Launcher. Existing Stage 5 Git/development workflows remain accepted. Installed Tools Discovery is deliberately scheduled after Package & Module Management and before Stage 7; it does not include package installation/update/removal. Package & Module Management initial implementation is recorded in docs/specifications/PACKAGE_MODULE_MANAGEMENT.md. No Stage 5 discovery extension, Stage 7 desktop automation or Stage 6 launcher work should start before preceding stages are accepted.


---

# OWNER-APPROVED DELIVERY UPDATE — 2026-12-06

**OWNER_APPROVED:** Three consecutive stages are now approved. This section supersedes earlier roadmap entries that listed Stage 6 as merely planned or Stage 7 as future work. Stage 7 Desktop Adapter is LIVE ACCEPTED (see `docs/specifications/STAGE7_DESKTOP_ADAPTER.md`); Package & Module Management is accepted. Stage 6 is active; the two new stages follow it sequentially.

## Stage 6 — Windows Launcher: installation and unified lifecycle

Approved scope and acceptance contract: `docs/specifications/STAGE6_WINDOWS_LAUNCHER.md`.

- Private npm package; npm owns package-code installation/update/removal.
- Canonical per-user data root: `%LOCALAPPDATA%\ZoneMCP`. Configuration, state, logs, managed Tunnel Client, Prompts and Skills remain outside the npm package and survive package updates.
- Explicit install and integrity/provenance verification of the official Windows Tunnel Client; stable versioned EXE location under `%LOCALAPPDATA%\ZoneMCP\components\tunnel-client\`. The active runtime must not depend on a dated `%TEMP%` extraction directory.
- Unified CLI lifecycle: `start`, `stop`, `restart`, `status`, `doctor`; explicit Tunnel Client install/verify actions.
- During per-user install/setup, create `%USERPROFILE%\ZoneMCP\Start-ZoneMCP.ps1`. This is a PowerShell launcher script, not a `.lnk` shortcut; it resolves the installed CLI, invokes `zone-mcp start`, contains no secrets, and is preserved if user-modified. It is not a second settings directory.
- No npm postinstall download/launch, self-update, service, scheduled task, registry startup entry, elevation or automatic startup persistence.
- Ordinary npm uninstall removes package files only; product data and credentials require separate explicit product-uninstall choices.

## New Stage — MCP Server Manager: third-party MCP servers

Approved scope and acceptance contract: `docs/specifications/MCP_SERVER_MANAGER.md`.

- One global `%LOCALAPPDATA%\ZoneMCP\config\mcp.json`, with a familiar `mcpServers` structure.
- Local stdio and remote Streamable HTTP transports; strict config validation, secret references, enable/disable, process/connection lifecycle and bounded diagnostics.
- MCP tool aggregation through Zone MCP, namespaced tool names, isolated upstream failures and live call forwarding.
- Initial compatibility targets: Sequential Thinking, Serena and Context7.
- Third-party servers execute with the Host account's Windows permissions; process separation is not a security sandbox.
- Cursor configuration import/export is explicitly excluded.

## New Stage — Global Prompts & Skills

Approved scope and acceptance contract: `docs/specifications/GLOBAL_PROMPTS_SKILLS.md`.

- Global Prompts under `%LOCALAPPDATA%\ZoneMCP\prompts\`.
- Global Skills under `%LOCALAPPDATA%\ZoneMCP\skills\`, each skill with `SKILL.md` and optional references/scripts/assets.
- Explicit enable/disable, validated metadata, stable IDs and persistence across npm updates.
- MCP Prompts/Resources and management tools, plus adapters for AI clients whose support can be verified.
- No claim that MCP can rewrite a client's hidden system prompt or guarantee automatic application of skills. Skill scripts are never executed merely by discovery or reading.
- Cursor configuration import/export is explicitly excluded.

## Active execution order

1. Package & Module Management — ACCEPTED.
2. Stage 7 — Desktop Adapter — LIVE ACCEPTED.
3. Stage 6 — Windows Launcher — ACTIVE; managed data root, stable Tunnel Client 0.0.22, start/stop/restart/status/doctor and explicit official-release tunnel install/rollback are implemented. Global npm launcher and data-preservation tests passed; final package containing install/rollback commands still needs global reinstall and final regression/live verification.
4. MCP Server Manager — APPROVED, queued after Stage 6 acceptance.
5. Global Prompts & Skills — APPROVED, queued after MCP Server Manager acceptance.

Do not begin a later stage before the preceding stage's acceptance gates pass. Preserve the current uncommitted Stage 6/Stage 7 files and all untracked `experiments/**` and `references/**` artifacts; this documentation update does not authorize staging, committing or pushing unrelated work.


### Stage 6 implementation progress — 2026-12-06

**PARTIAL IMPLEMENTATION / NOT ACCEPTED.**

- %LOCALAPPDATA%\ZoneMCP initialized; managed config, components, state, logs, cache, prompts and skills directories created and Windows ACLs verified.
- Tunnel Client 0.0.22 is installed at the stable components/tunnel-client/0.0.22/windows-amd64/ path. Official archive SHA-256 and Sigstore provenance were verified. The protected manifest records SHA-256 for tunnel-client.exe and cloudflared.exe; lifecycle commands verify both.
- Explicit tunnel install/rollback commands are included in the final global npm package. The installer uses GitHub CLI to download the latest official Windows AMD64 release, verify attestations for archive/SBOM/licenses/checksum manifest, verify archive SHA-256 and embedded SPDX, and atomically select a version. The final global CLI install command downloaded and verified v0.0.22 and correctly reported it already installed/current.
- Rollback switches current.json to previous.json while retaining version directories. A successful rollback has not yet been live-tested because only one verified version is installed.
- start/stop/restart/status/doctor are implemented. PID, creation time, executable path and profile identity are checked; lifecycle operations are serialized by a per-user mutex. Stop sends targeted Ctrl+Break and uses only a bounded, identity-revalidated force fallback.
- Final global npm package installation succeeded. It created/preserved %USERPROFILE%\ZoneMCP\Start-ZoneMCP.ps1. The launcher was invoked successfully from %TEMP%, resolving the global CLI rather than the repository.
- npm uninstall preserved the launcher, data root, Tunnel Client profile, binary and Credential Manager entry. Reinstall was idempotent. A user-modified launcher was preserved across another uninstall/reinstall.
- Four user-data hashes (profile, current pointer, install manifest and setup journal) remained unchanged across npm uninstall/install.
- Product uninstall dry-run includes the generated launcher. Exact generated content is recognized; a modified launcher is marked BLOCKED and preserved.
- Live Remote Commander tests: managed start/status/stop/restart PASS; final global tunnel install and doctor PASS. Live ChatGPT system_info and powershell_execute succeeded; 58 tools registered. CONTROL_PLANE_API_KEY was verified ABSENT from the Host and its child process environment.
- npm postinstall creates the user PowerShell launcher only for global installs and only when CLI help exposes start. Local installs are no-ops; unmanaged and user-modified files are preserved. No network access or Tunnel Client launch/download occurs in postinstall.
- Full regression before the final uninstall-integrity helper: 25 files passed, 2 skipped; 162 tests passed, 3 skipped. After the helper change: typecheck/build PASS and focused uninstall tests 13/13 PASS. MCP SDK smoke passed in the full regression.

**Remaining acceptance gates:** successful rollback after a second verified release version exists; a final full regression after the last small uninstall-integrity change. npm package self-update, services and startup persistence remain explicit non-goals. No commit or push has been made; user artifacts remain unstaged.


## Stage 6 final acceptance — 2026-12-06

**LIVE ACCEPTED.** The final Windows regression passed (163 passed, 3 skipped); typecheck, build and 58-tool SDK smoke passed. Official Tunnel Client v0.0.21 provenance and SHA-256 were verified; live rollback 0.0.22 → 0.0.21 → 0.0.22 passed, and the managed service was restarted on 0.0.22. The global npm package launcher, uninstall/reinstall data preservation, and live ChatGPT system_info call passed. See docs/specifications/STAGE6_WINDOWS_LAUNCHER.md for detailed evidence.

## GitHub security automation — 2026-12-06

**IMPLEMENTED / FIRST RUN PENDING PUSH.** Windows CI (Node 20/22/24), CodeQL, pull-request dependency review, weekly Dependabot updates, npm audit, secret scanning and push protection are configured. Workflow run results are acceptance evidence and must be checked after push.


# Current execution addendum тАФ 2026-12-06

- Stage 6 acceptance evidence is complete: official Tunnel Client 0.0.22 and 0.0.21 were provenance/checksum verified; live rollback 0.0.22 тЖТ 0.0.21 тЖТ 0.0.22 passed; full regression 163 passed, 3 skipped, 0 failed; typecheck/build/58-tool smoke and live tunnel call passed. See STAGE6_WINDOWS_LAUNCHER.md.
- MCP Server Manager implementation adds mcp.json, stdio and Streamable HTTP, 11 manager tools, dynamic namespaced tool proxies, strict secret-reference and endpoint validation, and Host shutdown cleanup hooks. Focused unit and transport fixture tests pass; actual Sequential Thinking, Serena and Context7 servers each passed local discovery and representative namespaced tool invocation. Refreshed Secure MCP Tunnel acceptance remains pending.
- Global Prompts & Skills implementation adds protected catalogs, metadata/versioning, Markdown prompts, SKILL.md, enable/disable/delete, and OpenAI Responses / Anthropic Messages / Google Gemini / generic MCP formatting adapters. These are payload adapters, not direct provider API clients or client configuration import/export.
- Final local validation after the Manager and Prompts & Skills implementation: typecheck PASS; build PASS; full regression 30 files passed / 3 skipped, 183 tests passed / 6 skipped / 0 failed; npm audit 0 vulnerabilities; MCP SDK smoke PASS with 83 native tools and clean SIGTERM. Protected storage first-run work now uses a read-only missing-root fast path, combined known-folder/parent-ACL validation, batched ACL setup and atomic-file verification. Optional external integration suite: Sequential Thinking, Context7 and Serena 3/3 passed.
- No Cursor configuration import/export. No automatic third-party package installation, service, scheduled task or startup persistence.
- Untracked experiments/** and references/** remain user artifacts and are excluded from implementation staging.


## Final local validation update - 2026-12-07

- **Stage 6 remains LIVE ACCEPTED.** Official Tunnel Client 0.0.22 and 0.0.21 provenance/checksum verification passed; live rollback 0.0.22 -> 0.0.21 -> 0.0.22 passed; data preservation, lifecycle, launcher and live tunnel checks passed.
- **MCP Server Manager local acceptance:** Sequential Thinking, Context7 and Serena were each launched as owned stdio children; tool discovery, namespaced proxy invocation and exact child stop/identity verification passed. HTTP transport fixture tests passed. The HTTP transport now pins the validated DNS address set for the lifetime of the connection, preventing DNS rebinding between address validation and connection establishment.
- **Global Prompts & Skills local acceptance:** create/read/update, enable/disable, delete and context rendering for OpenAI Responses, Anthropic Messages, Google Gemini and generic MCP adapters were verified. The smoke lifecycle left no test catalog items behind.
- **Final local check:** `npm run check` completed with exit code 0 on Windows (380.22 seconds). Typecheck passed; Vitest reported 30 files passed / 3 skipped and 183 tests passed / 6 skipped / 0 failed; build passed; MCP SDK stdio smoke passed with 83 native tools. The smoke verified MCP Server Manager and Prompts/Skills tool registration/catalog reads, manager configure/enable/start/discovery/proxy/refresh/restart/stop/disable/remove, prompt/skill create/enable/render/delete, the base tool surfaces, and clean Host SIGTERM shutdown (469 ms). The opt-in external MCP acceptance file is skipped by default in `npm run check`; its three live integrations were separately executed and passed as noted above.
- **Security checks (reverified 2026-12-07):** authenticated GitHub CLI requests for `berkcoff/zone-mcp` returned 0 open Code Scanning alerts, 0 open Dependabot alerts and 0 open Secret Scanning alerts. All three requests completed successfully. The active CLI account is `berkcoff`. This confirms alert counts only; it does not independently re-audit repository security-setting toggles. `npm audit` was 0 vulnerabilities in the latest full local regression.
- **Secure MCP Tunnel refresh: LIVE ACCEPTED (2026-12-07):** owner refreshed/reconnected the existing ChatGPT custom MCP connection. The active ChatGPT registry now exposes 83 Zone MCP tools (previously 58), including all 11 MCP Server Manager tools and all Global Prompts & Skills management/render tools. Live calls through the refreshed connection passed: `system_info`, `mcp_server_list`, `prompt_list`, `skill_list`, `ai_context_adapter_list`, and `ai_context_render` for OpenAI Responses, Anthropic Messages, Google Gemini and generic MCP. The returned Manager, Prompt and Skill catalogs are empty, matching current user configuration; no entries were created or modified during acceptance. Tunnel Client 0.0.22 remains RUNNING (PID 9636); `zone-mcp tunnel doctor` previously passed managed-process identity and health-listener ownership checks for 127.0.0.1:8080. No transport or identity/OAuth architecture changes were needed.
- **GitHub automation (accepted 2026-12-07):** CI run `47729073716` and CodeQL run `47729073764` both completed successfully on implementation/workflow SHA `817ff04dcef937ec0ec5c1bfb3175cbe67414362`. All four CI jobs passed: Windows Node 20 runtime compatibility, Node 22, Node 24 and Node 26. Each applicable job passed typecheck, build, read-only MCP SDK protocol smoke and `npm audit`; Node 22/24/26 also passed unit/integration tests. `npm audit` reported 0 vulnerabilities in all four jobs. A later documentation-only commit `2c22b57d37e0bd34666e4c76f284761abd24fdef` triggered CI run `47729898499`; at the time of this update Node 20 was green and Node 22/24/26 were still running. No source, test or workflow files changed in that documentation-only commit.
- **Repository delivery:** implementation, CI read-only smoke correction and validation documentation are pushed to `origin/main`; the latest pre-acceptance documentation commit is `2c22b57d37e0bd34666e4c76f284761abd24fdef`. `.gitignore` remains a separate pre-existing user modification; `.serena/`, `experiments/**` and `references/**` remain untracked user artifacts and were not staged. No npm publication is authorized.


## RCommander rebrand and technical migration — 2026-12-07

**OWNER APPROVED / IMPLEMENTATION IN PROGRESS.** Public product and ChatGPT app/plugin name is RCommander. Package/CLI/server metadata, repository/local checkout naming and per-user data/launcher paths are being migrated to the RCommander identity. MCP remains a protocol, not the product brand.

The existing protected user-data root and configured third-party MCP servers must be preserved. The migration is fail-closed and does not merge unknown data or delete user files. Persistent Tunnel Client profile/manifest and Credential Manager identifiers remain legacy compatibility keys pending a dedicated safe migration. No npm publication, new capability activation, Cursor import/export, Windows service, scheduled task or startup persistence is included.

Binding owner decision: docs/architecture/OWNER_DECISION_RCOMMANDER_BRAND_2026-12-07.md. Acceptance requires full tests/build/smoke, storage migration verification, Tunnel Client doctor/status and live MCP checks.


## Cross-platform RCommander — Windows + Ubuntu (NEW ARCHITECTURAL REQUIREMENT)

**HISTORICAL STATUS: OWNER APPROVED / AUDIT COMPLETE / IMPLEMENTATION NOT STARTED AT THE TIME OF THIS ENTRY. Superseded by RCD-CP-03 and the implementation progress below.**

- RCommander must automatically detect OS and architecture and select the correct platform implementation. The user-facing CLI/product workflow remains unified.
- Current target scope is Windows and Ubuntu 26.04.1 LTS x86_64. Other Linux distributions are not yet committed. macOS is explicitly excluded/deferred until a test environment is available.
- The initial source audit is recorded in docs/architecture/RCOMMANDER_WINDOWS_UBUNTU_CROSS_PLATFORM_AUDIT_2026-12-23.md. The binding architecture requirement is docs/architecture/RCOMMANDER_CROSS_PLATFORM_ARCHITECTURE_REQUIREMENTS_2026-12-23.md.
- Confirmed blockers include Windows-only protected storage/security, CLI and Host supervisor, MCP stdio executable validation and Credential Manager, PowerShell launcher postinstall, and Windows-only process/resource/desktop/package-management tools. Secure MCP Tunnel Client Linux support remains unverified.
- Next implementation gate: agree platform interfaces and Linux security equivalents before source changes. Do not start a broad mechanical replacement of Windows paths or APIs.
- No source implementation, dependency change, release or macOS work is authorized by this roadmap entry.


## Ubuntu cross-platform branch — foundation contract design (superseded by approved baseline below)

**HISTORICAL STATUS: DESIGN PROPOSAL PREPARED; superseded by RCD-CP-03 and the implementation record below.**

- Dedicated branch: feature/ubuntu-cross-platform.
- Contract design: docs/architecture/RCOMMANDER_PLATFORM_FOUNDATION_CONTRACTS_2026-12-23.md.
- First contracts: Platform Detection; Storage & Security; Secret Provider.
- At the time of this entry, Linux Secret Service backend, XDG roots and headless policy were unresolved. These were subsequently decided by RCD-CP-03.
- Existing Windows ACL and Credential Manager implementations must be preserved behind adapters and covered by Windows regression.
- This entry is historical; see the approved platform baseline and implementation progress appended below.


## Cross-platform foundation — approved decisions and implementation sequence (2026-12-23)

**OWNER APPROVED / CONTRACT BASELINE CLOSED / IMPLEMENTATION IN PROGRESS ON feature/ubuntu-cross-platform.**

- Supported: Windows 10 22H2 (build 19045) and newer, including Windows 11; Ubuntu 26.04.1 LTS x86_64 as initial Linux baseline. Other Linux distributions/architectures and macOS remain deferred.
- Linux paths follow XDG: config ~/.config/rcommander, data ~/.local/share/rcommander, state/logs ~/.local/state/rcommander, cache ~/.cache/rcommander, runtime IPC under a verified XDG_RUNTIME_DIR/rcommander only.
- Linux secrets use Freedesktop Secret Service through secret-tool/libsecret-tools and an available compatible provider. GNOME Keyring and KWallet are supported when their Secret Service interface is available. No plaintext or ad-hoc encrypted-file fallback.
- Headless/SSH secret use requires the correct user D-Bus session and unlocked provider collection. Without it, secret-dependent operations block safely while unrelated features continue.
- Linux protected storage baseline: directories 0700, files 0600, effective UID ownership verification, no-follow/link/race defenses and fail-closed behavior.
- Existing Windows ACL, Known Folder/Local AppData and Credential Manager implementations remain the Windows adapter; preserve exact legacy target names and do not migrate data/credentials implicitly.
- Platform contracts: docs/architecture/RCOMMANDER_PLATFORM_FOUNDATION_CONTRACTS_2026-12-23.md.
- Static Windows compatibility review: docs/architecture/RCOMMANDER_PLATFORM_FOUNDATION_WINDOWS_COMPATIBILITY_REVIEW_2026-12-23.md.
- Implementation slices: central detection/path resolution; Linux protected storage; Windows SecretProvider wrapper and parity; Linux Secret Service provider; refactor callers; Ubuntu-native and Windows regression/CI.
- Work remains isolated on feature/ubuntu-cross-platform. No merge to main until Windows and Ubuntu validation both pass.


## Platform Foundation implementation progress — 2026-12-23

**SLICE 0 IMPLEMENTED LOCALLY / NOT YET INTEGRATED INTO PRODUCT STARTUP.**

- Added typed platform identity/capability contracts in `src/platform/contracts.ts`.
- Added side-effect-free runtime identity detection in `src/platform/detection.ts`. OS, architecture, Node version, kernel/runtime version, terminal interactivity and shell are normalized. Capabilities intentionally remain UNKNOWN until their owning adapters perform real bounded probes; environment variables alone do not prove a desktop or Secret Service is operational.
- Added XDG path resolution in `src/platform/xdg-paths.ts`. It honors valid absolute XDG overrides, ignores invalid relative overrides, and does not create directories or claim filesystem security.
- Added 8 focused tests in `tests/platform-detection.test.ts` and `tests/xdg-paths.test.ts`.
- Ubuntu validation: TypeScript typecheck PASS; focused tests 8/8 PASS; production build PASS.
- Full Ubuntu suite: 24 files passed, 10 failed, 6 skipped; 161 tests passed, 35 failed, 49 skipped. The 35 failures match the previously observed Windows-bound failure baseline; key blockers include Windows-only protected storage, Windows path expectations, `git.exe`, PowerShell tool assumptions, and Windows executable validation. The new platform/XDG tests pass. No Windows runtime test was possible from this Ubuntu host.
- This slice only establishes runtime identity and path calculation. It does NOT yet provide Linux ProtectedStorage, SecretProvider, MCP stdio execution, Host/Tunnel lifecycle, installer or full Ubuntu product operation.
- Next: implement and test the Linux storage adapter (owner/mode/no-follow/atomic-write), then SecretProvider adapters (Windows Credential Manager parity and Linux Secret Service), before refactoring current storage/MCP Manager consumers.


## 2026-12-23 — Linux ProtectedStorage and Secret Provider implementation slice

Implementation progress is recorded in [RCOMMANDER_LINUX_STORAGE_AND_SECRET_PROVIDER_IMPLEMENTATION_2026-12-23.md](architecture/RCOMMANDER_LINUX_STORAGE_AND_SECRET_PROVIDER_IMPLEMENTATION_2026-12-23.md).

- Linux XDG ProtectedStorage adapter and platform dispatch added; journal, protected JSON, managed files and uninstall now have Linux paths.
- Shared Secret Provider contract added; Windows Credential Manager read path retained behind its adapter; Linux Secret Service adapter uses secret-tool with exact attributes and fail-closed D-Bus/locked-store handling.
- MCP Manager stdio executable resolution, child environment and process lifecycle now have Linux implementations.
- Focused tests and typecheck passed as recorded in the implementation report.
- Acceptance remains OPEN: libsecret-tools is absent from the current Ubuntu image, so real secret-tool store/lookup/clear has not been exercised; KWallet runtime has not been exercised; Tunnel Client startup/secret injection and the full Linux/Windows regression matrix remain outstanding.


## 2026-12-23 — Linux adapter regression update

- Full Ubuntu suite now passes: 200 passed, 62 platform/acceptance skips, 0 failures (36 files passed, 7 skipped).
- Full Linux smoke acceptance passes, including MCP Manager stdio child lifecycle and clean Host shutdown.
- Platform capability reporting now marks Windows-only command/resource/desktop adapters unavailable on Linux; Linux package discovery and npm operations use native executables.
- Live Secret Service CRUD and Tunnel Client installation/start remain OPEN pending system package and GitHub CLI prerequisite setup; see the implementation report for exact blockers.



## 2026-12-23 — Linux Tunnel Client lifecycle adapter

**IMPLEMENTED LOCALLY / FULL UBUNTU CHECK PASS / LIVE CONNECTION PENDING LOCAL SECRET ENTRY.**

- Added the Linux TypeScript lifecycle adapter over native Tunnel Client `runtimes connect/status/stop`; Windows continues to use its existing PowerShell adapter.
- Added hidden TTY runtime-key enrollment into GNOME Keyring via the existing Secret Provider. No popup, plaintext file or command-line secret is used.
- Added validation for the actual Tunnel Client v0.0.23 JSON-compatible YAML profile schema and strict post-connect runtime health/readiness checks.
- Latest Ubuntu `npm run check`: 39 test files passed, 7 skipped; 209 tests passed, 62 skipped; typecheck, production build and MCP smoke all passed.
- Windows CI run 51246429354 passed Node 20/22/24/26 for parent commit 480b3ac; re-run Windows CI after this change.
- User authorized reusing tunnel `tunnel_6b13f9ae3e6081919836cb8abe06efea` with alias `zonemcp` from Ubuntu while Home-PC is Offline. Duplicate Windows process remains a residual possibility until Home-PC is reachable.
- Live connection is not yet started: the runtime key is absent in Ubuntu Secret Service. Use the local terminal command documented in [RCOMMANDER_LINUX_TUNNEL_RUNTIME_IMPLEMENTATION_2026-12-23.md](architecture/RCOMMANDER_LINUX_TUNNEL_RUNTIME_IMPLEMENTATION_2026-12-23.md).
