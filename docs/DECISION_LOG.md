# Decision Log

| ID | Decision | Status |
|---|---|---|
| ZM-001 | Full-featured local Windows MCP agent | OWNER APPROVED |
| ZM-002 | ChatGPT is primary target client; server remains MCP-client independent | OWNER APPROVED |
| ZM-003 | Windows 11 x64 is target OS; current dev-host is Windows 10 Pro build 19045 | OWNER APPROVED / HOST FACT |
| ZM-004 | TypeScript + Node.js | OWNER APPROVED |
| ZM-005 | Official MCP TypeScript SDK v2 packages: server + client | OWNER APPROVED |
| ZM-006 | Allowlist security model; deny by default | OWNER APPROVED |
| ZM-007 | OpenAI Secure MCP Tunnel as external transport for direct-local ChatGPT integration | OWNER_APPROVED 2026-12-05 (reaffirmed by ZM-015) |
| ZM-008 | Background tasks and batch operations | OWNER APPROVED |
| ZM-009 | System-secret access only after separate user agreement and explicit permission | OWNER APPROVED |
| ZM-010 | Modular architecture, least privilege, audit, testing gates and separate repository | OWNER APPROVED |
| ZM-011 | Trusted approval cannot be inferred from tool arguments/model text; separate owner-verifiable channel required | SECURITY REQUIREMENT |
| ZM-012 | Three local owner-consent modes fully cancelled; capability categories are configured only in ChatGPT plugin settings; local process runs under launching Windows account privileges with ordinary application safeguards | SUPERSEDED / OWNER DECISION 2026-12-05 |
| ZM-013 | Former OAuth 2.1 Resource Server direction for ChatGPT-to-MCP authentication | HISTORICAL / AUTH FLOW REASSESSMENT REQUIRED (ZM-015) |
| ZM-014 | Former local Sign in with ChatGPT account-pairing requirement | HISTORICAL / NOT A CURRENT REQUIREMENT UNLESS RE-ESTABLISHED (ZM-015) |
| ZM-021 | RCommander public ChatGPT app/plugin and local AI platform brand; package, CLI, server, repository and per-user paths migrate to RCommander | OWNER APPROVED 2026-12-07 |

## ZM-012 Р Р†Р вЂљРІР‚Сњ approved authorization model

- HISTORICAL ONLY: the owner initially approved three modes (persistent, current-session and one-time per-operation). The owner later explicitly cancelled all three in full; the latest decision below is authoritative.
- Historical initial wording required explicit local interactive PowerShell launch/activation before protected operations. OD-ACT-03 later defined the normal installed npm-module/CLI invocation as the owner-intent signal, and OD-ACT-02/07 later approved verified persistent-consent recovery after Host restart. Remote MCP connectivity and tunnel reconnects still do not create or extend consent.
- The restricted mode uses a minimal local Allow interaction rather than a mandatory detailed operation-review window; exact operation scope must still be bound internally and enforced by policy.
- Full authorization remains limited to configured allowlists and enabled capabilities. It does not authorize secrets or capabilities that have not passed their release gates.
- See `docs/security/OWNER_AUTHORIZATION_MODES.md`. This decision approves the model and design work, not capability activation or production approval-channel code.

## HISTORICAL - ZM-013 Р Р†Р вЂљРІР‚Сњ OAuth protocol direction

- The owner approved OAuth 2.1 Authorization Code with PKCE S256 as the standard user-authentication direction for the ChatGPT custom MCP connection.
- Zone MCP acts only as the OAuth Resource Server: it publishes resource metadata, challenges unauthenticated requests and validates access tokens. It does not issue authorization codes, access tokens or refresh tokens.
- An external Authorization Server / identity provider issues tokens. The provider has not been selected; see OD-AUTH-01.
- Secure MCP Tunnel remains transport only and does not establish a verified end-user identity.
- The local PowerShell Launcher and ZM-012 owner authorization remain separate mandatory gates. OAuth login never activates Windows access.
- The separate local pairing identity requirement is ZM-014. OpenAI now documents a Sign in with ChatGPT dynamic-client flow for open-source/local apps using a loopback callback on `127.0.0.1`; no public IP, public callback, partner API key or client secret is documented for that flow.
- OpenAI distinguishes the separate commercial identity integration (selected partners) from its open-source/local-app Sign in with ChatGPT route. The latter explicitly separates identity scopes (`openid profile email`) from optional plan-usage scopes and documents retaining a valid ID token when plan usage is not granted. This suggests an identity-only local pairing path without plan usage; actual eligibility for this private repository/local personal deployment still requires a controlled registration test.
- Keep the Sign in with ChatGPT identity token separate from any bearer token used for the Zone MCP MCP resource. The two flows have different client roles, audiences and purposes.
- Decision records: `docs/security/OAUTH_AUTHORIZATION.md` and `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`.
- No OAuth provider, callback, authorization/token endpoint, browser page or token verifier is implemented yet.

## HISTORICAL - ZM-014 Р Р†Р вЂљРІР‚Сњ verified ChatGPT account for local pairing

- The owner requires the pairing page to show and confirm the actual ChatGPT account, not an arbitrary third-party identity-provider account.
- The preferred official mechanism is Sign in with ChatGPT. The local app must validate the OpenAI-issued ID token before displaying an account as verified.
- The local app and browser use the documented HTTP loopback callback on `127.0.0.1`; do not require a static public IP, public DNS, public HTTPS callback, router port forwarding or an inbound Home-PC port for this flow.
- ChatGPT account pairing is separate from local Windows authorization. Normal local launch of the installed Zone MCP npm module is the owner intent signal; internal local-context/IPC checks and ZM-012 mode selection remain mandatory. No additional human-presence proof is required (OD-ACT-03).
- Eligibility for the currently private repository and identity-only scopes without ChatGPT plan-usage permissions remains OPEN. Do not request plan-usage scopes as a workaround; return to the owner if identity-only is unavailable.
- The Sign in with ChatGPT ID token is not interchangeable with a bearer access token for the Zone MCP MCP resource under ZM-013.
- Research record: `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`. This is a requirement and research direction, not implementation authorization.

## Verified environment facts

- Home-PC reports Windows 10 Pro, version 10.0.19045, x64.
- Node.js v26.13.1; npm 12.2.3.
- PowerShell 7.6.10; Windows PowerShell 5.1.19041.6456.
- Git 2.56.1.windows.2.
- npm registry reports `@modelcontextprotocol/server` 2.4.0 and `@modelcontextprotocol/client` 2.4.0.
- `@modelcontextprotocol/node` 2.1.2 is pinned as the official Node.js HTTP adapter; its peer dependency accepts server `^2.4.0`.
- npm registry reports TypeScript 6.0.3, tsx 4.23.15, Zod 4.6.7, Vitest 5.1.2 and @types/node 26.6.11 at verification time.

## Clarifications / implementation decisions still open

- Whether Windows 11 becomes available as a separate test host before desktop automation release.
- Exact allowlisted roots and operation rights for each root.
- Whether the server and Windows Agent begin in one process or separate local process.
- Implementation details for the local activation handoff and minimal Allow interaction; dedicated secret/high-risk consent remains separately gated.
- Secret provider(s) to support first (Credential Manager, DPAPI, environment injection, other).
- Exact command profiles; no arbitrary shell until a separate reviewed decision.
- Desktop automation library/API and packaging model.
- Task persistence store and recovery guarantees.
- Audit retention period and privacy profile.
- ChatGPT custom MCP eligibility and Platform tunnel permissions at integration time.

## Change control

Owner-approved decisions may be changed only by explicit owner instruction. Proposed implementation details remain PROPOSED until reviewed. A technical limitation must be documented, not silently used to weaken security.

## Stage 2 implementation record (technical status, not capability approval)

- Security primitives are implemented under `src/security/`; see `docs/security/STAGE2_IMPLEMENTATION.md` for exact scope and test evidence.
- `config/default.example.json` remains empty-allowlist and grants no machine access.
- The Security Engine is not connected to MCP OS tools or an OS executor. The MCP server still registers only `system_info`.
- The approval channel remains a deny-only default adapter. The owner-verifiable approval UX has not been selected or implemented.
- Local principal authentication, handle-level TOCTOU enforcement, Windows ACL verification, audit retention/cross-process locking, Windows 11 validation and final security review remain open gates.

## ZM-012 design follow-up Р Р†Р вЂљРІР‚Сњ local activation handoff

- The owner authorized detailed design of the local interactive PowerShell activation handoff and IPC, without implementing the channel or enabling OS capabilities.
- Design baseline: docs/security/LOCAL_ACTIVATION_IPC_DESIGN.md.
- The design preserves the mandatory local activation gate even when ChatGPT is already connected to an unactivated MCP host. Activation must bind to that exact host instance; an ambiguous or different process must never be activated as a fallback.
- Windows Named Pipes are documented as a candidate, not a final technology decision. DACL, OS-observed peer identity, challenge-response and replay protection remain OD-ACT-04 review items. OD-ACT-03 defines normal npm-module launch intent and accepts same-user malware as a v1 residual risk; it does not require a separate Native Launcher or human-presence proof.
- The current stdio Stage 1 host is not automatically attachable by a separate PowerShell launcher. Supported long-running host/transport topology and session identity remain open design decisions.
- This follow-up authorizes documentation/design only. It does not authorize implementation of launcher, IPC, UI, DPAPI storage, activation state machine, or any OS capability.


## OD-ACT-01 Р Р†Р вЂљРІР‚Сњ target long-lived Host topology

- **Status: CLOSED AT TARGET-ARCHITECTURE LEVEL.** The owner approved designing a long-lived single Zone MCP Host with a loopback Streamable HTTP MCP endpoint, a separate Secure MCP Tunnel client, and a local PowerShell Launcher that attaches to the exact Host instance through a local Activation Broker.
- The Host may already be running and connected to ChatGPT while remaining unactivated. Only the owner's interactive local PowerShell handoff and explicit mode selection can activate it.
- The Launcher must attach to the existing authoritative Host; it must not start a duplicate if one is healthy. If identity/attachment is ambiguous, it fails closed. If no Host exists, it may start the canonical Host, which remains unactivated until the owner completes the handoff.
- Current stdio remains the local test transport. It is not the target deployment topology because a separate PowerShell process cannot safely attach to a client's stdio streams.
- Architecture record: docs/architecture/LONG_LIVED_HOST_TOPOLOGY.md.
- **Implementation progress:** T1 passed at documentation-feasibility level: current official Secure MCP Tunnel documentation supports forwarding to a private MCP server over HTTP or stdio. The exact tunnel-client profile and live forwarding have not been configured or verified.
- T2 is implemented: a separate Streamable HTTP entry point binds only to `127.0.0.1`, validates Host and Origin, caps request bodies, and exposes only `system_info`; stdio remains the test path. See `src/http.ts` and `tests/http.test.ts`.
- The HTTP endpoint currently has no OAuth and is a loopback-only development endpoint. It must not be exposed through Secure MCP Tunnel or another network listener until OAuth Resource Server verification and local endpoint security are implemented.
- Supervisor, IPC, Launcher, activation state machine, persistent consent and all OS capabilities remain unimplemented/disabled.
- OD-ACT-02 through OD-ACT-08 remain open. OD-AUTH-01 is added for the external OAuth provider / ChatGPT identity availability.


## User distribution and guided setup Р Р†Р вЂљРІР‚Сњ owner-approved product direction; feasibility research completed

- Zone MCP is delivered as a Windows Node.js package/CLI (npm/npx-managed package location, not a conventional Windows directory picker) plus the user's own ChatGPT custom MCP connection. ChatGPT's optional interactive UI is served as MCP Apps UI resources from the server; ChatGPT does not import an arbitrary Node.js package/ZIP as the app.
- RDC comparison: its documented remote-device bootstrap detects Node.js and launches its public npm package through npx; it pairs a local device agent to RDC's hosted service. Zone MCP should reuse the npm/npx distribution pattern only, not RDC's hosted backend/account architecture.
- ChatGPT availability per current Help Center: Business and Enterprise/Edu have custom MCP/full MCP; Pro custom MCP is read/fetch only; Free and Plus are not listed as supported. Recheck before release because product availability changes.
- Secure MCP Tunnel setup requires a Platform tunnel associated with the target ChatGPT workspace, a restricted runtime key with Tunnels Read + Use, official tunnel-client, doctor/readiness verification, and ChatGPT Plugins Р Р†РІР‚В РІР‚в„ў Add custom MCP server Р Р†РІР‚В РІР‚в„ў Connection: Tunnel.
- ChatGPT connectivity, tunnel connectivity, and MCP discovery never activate local Windows access. Existing ZM-012 local owner activation and deny-by-default Security Engine gates remain mandatory.
- Full feasibility findings, supported sequence and blockers: `docs/architecture/USER_DISTRIBUTION_AND_SETUP.md`.
- Research only. No package publication, tunnel creation, key creation, OAuth, ChatGPT app/UI, Launcher/IPC or OS capability implementation authorized or performed.

## HISTORICAL - OD-AUTH-01 Р Р†Р вЂљРІР‚Сњ OAuth provider and ChatGPT identity

- **Status: OPEN.** ZM-013 MCP Resource Server token issuer/provider selection and ZM-014 Sign in with ChatGPT eligibility remain separate questions.
- For ZM-014, OpenAI documents an open-source/local Sign in with ChatGPT flow using dynamic client registration and a loopback callback. See `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`.
- Run a controlled registration test for the local personal app using only identity scopes (`openid profile email`); verify that the private repository/project context is accepted and an ID token is returned without ChatGPT plan-usage scopes.
- Do not request plan-usage scopes solely to obtain identity. If the registration flow rejects the project or requires plan-usage scopes, return to the owner; do not substitute another IdP.
- Keep the local Sign in with ChatGPT identity token separate from ZM-013 MCP Resource Server access tokens.
- No OAuth implementation may claim a verified ChatGPT account until an OpenAI-issued ID token has been validated against issuer, signature/JWKS, audience, expiry and nonce.


## npm package, CLI and first-run setup Р Р†Р вЂљРІР‚Сњ specification status

- The owner-approved product model remains: a Node.js/npm-managed Windows package plus the user's own ChatGPT custom MCP connection, with guided setup and capability choices subordinate to Security Engine and mandatory local owner activation.
- `docs/architecture/NPM_PACKAGE_CLI_AND_SETUP_SPEC.md` now documents the proposed package/CLI contract, first-run state machine, prerequisite checks, tunnel-client initial acquisition/checksum verification, data/secret boundaries, setup recovery and release-readiness checklist.
- Current `package.json` remains unchanged (`private: true`, no CLI `bin`, Node `>=20` development engine floor). The illustrative package shape and CLI name/commands are proposals, not package metadata changes or new Owner Decisions.
- **Explicit scope deferral:** all component-update work is postponed until a working prototype exists: npm/tunnel-client updates, update checks, config migrations/schema upgrades, rollback and unattended replacement.
- This is documentation only. No package publication, tunnel provisioning/client installation, live tunnel forwarding, OAuth, ChatGPT UI, Host supervisor, Launcher/IPC or OS capability implementation is authorized or performed.


## CLI and setup implementation design - proposed architecture

- `docs/architecture/CLI_AND_SETUP_IMPLEMENTATION_DESIGN.md` defines the proposed layered CLI/application-service/platform-adapter architecture, command availability registry, typed readiness and setup-step contracts, resumable wizard orchestration, setup journal persistence, config-versus-effective-policy separation, diagnostic checks, process-runner security constraints and a Windows-focused test strategy.
- The design identifies current implementation gaps: no CLI/bin entry, only `system_info`, no Host supervisor/Activation Broker/PowerShell Launcher, no OAuth Resource Server or local endpoint authentication, and no production-ready audit destination under the proposed per-user data root.
- Proposed work packages CLI-0 through CLI-3 cover the safe local CLI shell, read-only diagnostics, protected user-data/journal and deny-by-default setup bootstrap. CLI-4 through CLI-6 are blocked on the existing OD-ACT and OD-AUTH/local endpoint-auth gates; tunnel forwarding must remain disabled until those gates close. Apps UI remains optional and later.
- All new module names, interfaces, command behaviors and work-package sequencing are PROPOSED, not new Owner Decisions.
- Documentation only: no code, package metadata, npm publication, tunnel-client install/configuration, OAuth, ChatGPT UI, Host supervisor, Launcher/IPC or OS capability was implemented or authorized.
- Component updates and configuration migrations remain explicitly deferred until a working prototype exists.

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
- Historical initial CLI-3 implementation: stored five non-secret requested categories (filesystem, commands, processes, desktop, git) in separate strict `setup-preferences.json`. This was superseded by the later owner-approved ChatGPT-only capability-settings boundary; see the architecture candidate/reconciliation entry at the end of this log.
- Protected JSON files use exact allowlisted names, root/file ACL verification, exclusive writer locks, same-directory temporary files, flush, atomic rename, bounded reads and read-back verification. Malformed/unsafe/unknown files and orphan locks/temp files block setup and are preserved.
- Setup journal advances to `CONFIG_READY` only after configuration and preferences validate. Cancellation does not create config or preferences; partial states resume without overwriting existing valid files.
- `doctor` now inspects config parse/readiness without writes. The default config remains a bootstrap template not consumed by Host; relative `audit.directory` is not approved for Host deployment until audit path resolution is separately reviewed.
- Validation: 62/62 tests, TypeScript typecheck, build and MCP smoke handshake passed on Windows 10 Pro. No real `%LOCALAPPDATA%\ZoneMCP` directory was created. No Host, Activation, OAuth, ChatGPT identity, Tunnel, Apps UI, secrets store, migration, update or npm publication was implemented. All six bootstrap capabilities remain false.
## Host supervisor, local activation and authentication dependency audit - 2026-12-05

**Status: TECHNICAL AUDIT COMPLETE; no implementation authorization inferred.** See `docs/security/HOST_SUPERVISOR_AND_AUTH_DEPENDENCY_AUDIT.md`.
- Reconfirmed that the current HTTP endpoint is loopback-only but has neither local endpoint authentication nor OAuth Resource Server verification; it remains prohibited from Secure MCP Tunnel forwarding.
- Confirmed the independent trust boundaries: tunnel control-plane credential, ChatGPT-to-MCP Resource Server access token, tunnel-client-to-local-Host authentication, and local PowerShell owner activation.
- Current official tunnel-client documentation supports MCP-side mTLS for HTTP and static `MCP_EXTRA_HEADERS` from env/file. These are feasibility candidates only; mTLS does not prove ChatGPT identity or owner consent. No local auth or tunnel test was run.
- OD-ACT-01 remains closed only at target-topology level. OD-ACT-02 through OD-ACT-08 and OD-AUTH-01 remain OPEN. ZM-013 provider selection and ZM-014 Sign in with ChatGPT eligibility remain separate.
- Additional deployment blockers: relative Security Engine audit path, CLI-3 bootstrap config not yet consumed by Host, and per-request MCP server instances requiring Host-owned shared authorization state.
- All six OS capabilities remain disabled; only `system_info` is registered. No Host, IPC, Launcher, OAuth, Tunnel, certificate, secret, Windows service/task, or capability implementation was performed.

## OD-ACT-02 and OD-ACT-07 - owner-approved authorization session and single connection - 2026-12-05

**Status: OWNER_APPROVED / DECISION CLOSED.** See docs/security/OD_ACT_02_07_AUTHORIZATION_SESSION_AND_CLIENT_MODEL.md.
- Approved authorization binding: installation identity + runtime Host instance/generation + Windows owner SID + verified OAuth Resource principal (issuer, subject) + ZM-012 consent mode. A restarted Host creates a new runtime generation; it never trusts or resumes the previous in-memory session or client-supplied MCP session ID.
- Approved connection cardinality: exactly one logical ChatGPT MCP connection and one Resource principal per Zone MCP Host/installation. MCP protocol requests/streams for that one connection are not separate clients. A second independent ChatGPT connection or a different principal is denied and audited; replacement requires explicit local owner action, revocation and a fresh authentication/activation flow.
- Approved recovery: network/transport loss, tunnel-client restart, and full Host process restart trigger automatic reconnection of the same logical connection. A Host restart does not by itself require another interactive PowerShell activation if a protected persistent-consent record and every binding verify: installation, Windows SID, exact Resource principal, consent mode and Security Engine policy/configuration fingerprint. Recovery reconstructs a fresh runtime session without extending or changing consent, identity, scopes, policy, capabilities or expiry.
- Approved fail-closed exception: if any required binding/state is missing, changed, ambiguous, expired, malformed or fails integrity/ACL/DPAPI/audit verification, automatic recovery is prohibited; the connection enters REAUTHENTICATION_REQUIRED, protected operations remain denied, and a fresh authentication/owner-consent flow is required. No account fallback or weaker mode is permitted.
- ZM-012 mode boundaries remain: persistent consent can support verified recovery; current-session consent is not silently converted to persistent; it may be restored only while the original authorization session is verifiably active, otherwise fresh authentication/activation is required; one-time approvals remain exact and single-use.
- ZM-013 Resource principal, ZM-014 verified ChatGPT identity, local tunnel-client peer and Windows owner SID remain separate. Email/name equality is not proof; do not label a Resource principal as a verified ChatGPT account without cryptographic account linkage.
- This closes the project-decision gates only. No implementation, Host, IPC, OAuth, Tunnel, Launcher, consent persistence, or capability enablement is authorized by this ratification. OD-ACT-03..06, OD-ACT-08 and OD-AUTH-01 remain open.

## Owner approval - independent authorization gates and implementation boundaries - 2026-12-05

**Status: OWNER_APPROVED / PROCESS RULE.**
- OD-ACT-03, OD-ACT-04, OD-ACT-05, OD-ACT-06, OD-ACT-08 and OD-AUTH-01 are independent decision gates. OD-ACT-03 and OD-ACT-04 are OWNER_APPROVED/CLOSED at design-requirements level; OD-ACT-05, OD-ACT-06, OD-ACT-08 and OD-AUTH-01 remain OPEN and require separate analysis/ratification.
- Closing a design/Owner Decision gate is not implementation authorization. Each implementation stage requires a separate explicit owner authorization after its design and dependencies are reviewed.
- No implementation of Host lifecycle/supervisor, Launcher, IPC/Activation Broker, local consent UI/persistence/revocation, OAuth Resource Server/provider, or related protected capabilities is authorized by this process approval.

## OD-ACT-03 Р Р†Р вЂљРІР‚Сњ Local npm-module launch and activation intent Р Р†Р вЂљРІР‚Сњ 2026-12-05

**Status: OWNER_APPROVED; OD-ACT-03 CLOSED AT REQUIREMENTS LEVEL ONLY; IMPLEMENTATION NOT AUTHORIZED.** See `docs/security/OD_ACT_03_LAUNCHER_AUTHENTICITY_AND_OWNER_PRESENCE_REVIEW.md`.
- The normal local launch of the installed Zone MCP npm module (for example via `npx` or its installed CLI from PowerShell) is the primary user-facing intent signal; no separate Native Launcher installation or additional human-presence ceremony is required.
- Host/Broker must internally verify the local IPC peer, Windows security context, installation identity and exact Host instance/generation. Exact OS APIs, IPC/DACL and peer-token verification remain OD-ACT-04.
- Malware already running with the same Windows user privileges is an explicitly accepted v1 residual risk. Remote activation, other Windows users, wrong Host/installation context, replay and unauthorized background activation remain rejected.
- Activation handoff must use fresh, short-lived, Host-bound, one-time challenges; stale, duplicated, cross-installation, cross-Host and replayed requests fail closed. OD-ACT-04 defines the concrete protocol and key lifecycle.
- The OD-ACT-03 requirements decision is closed only. OD-ACT-04/05/06/08 and OD-AUTH-01 remain independent gates; no implementation authorization is inferred.
## OD-ACT-04 Р Р†Р вЂљРІР‚Сњ Named Pipe security and activation handshake review Р Р†Р вЂљРІР‚Сњ 2026-12-05

**Historical status at the time of OD-ACT-04 ratification: design gate closed; no separate D3 prototype authorization had yet been granted. Later D3-D6 authorization and current status are recorded below.** See `docs/security/OD_ACT_04_NAMED_PIPE_AND_HANDSHAKE_REVIEW.md`.
- Recommended Windows Named Pipes using explicit Win32 `CreateNamedPipeW`/`CreateFileW` APIs; Node `node:net` alone is not an adequate security boundary because it does not expose the required DACL and peer-token verification surface.
- Proposed first-instance and remote-client rejection flags, protected DACL scoped to the active logon SID, narrowly granted data rights, and no client `FILE_CREATE_PIPE_INSTANCE`/generic-write grant.
- Proposed OS-observed peer verification using `GetNamedPipeClientProcessId`, `GetNamedPipeClientSessionId`, `ImpersonateNamedPipeClient`, and `GetTokenInformation`; PID alone is not authentication.
- Proposed one-connection/one-challenge protocol bound to installation, Host instance/generation, pipe connection and observed Windows token; CSPRNG nonce, monotonic expiry, atomic one-time consumption, no persistent/shared IPC secret.
- Preferred runtime candidate is an internal PowerShell/.NET adapter bundled in the npm module, not a separate installation or user-facing Launcher; validate it in an isolated prototype before production integration.
- The proposed negative-test matrix was narrowed by owner ratification to Windows 10 on the local PC only; Windows 11 and remote-PC compatibility are out of scope. No prototype, pipe, Broker, Host, UI, consent store, OAuth, Tunnel, capability, commit or push was performed. OD-ACT-04 was subsequently ratified and closed at design-requirements level only; prototype/implementation requires separate explicit authorization.


## OD-ACT-04 Р Р†Р вЂљРІР‚Сњ Owner ratification Р Р†Р вЂљРІР‚Сњ 2026-12-05

**Status: OWNER_APPROVED / DESIGN-REQUIREMENTS GATE CLOSED. At the time of ratification, separate D3 authorization had not yet been granted; the later D3-D6 authorization is recorded below.**
- The owner ratified the complete OD-ACT-04 technical contract (sections AР Р†Р вЂљРІР‚СљF): Win32 Named Pipes; first-instance and remote-client rejection flags; protected logon-SID-scoped DACL and narrow access masks; OS-observed pipe PID/session plus impersonation-token verification; strict bounded framing; Host/installation/generation-bound single-use challenge; ephemeral CSPRNG material with no reusable IPC secret; and the internal bundled PowerShell/.NET adapter boundary.
- v1 platform scope is limited to Windows 10 on the user local PC. Windows 11, other Windows versions, remote PCs and cross-machine compatibility are out of scope and must not be represented as supported or tested.
- At the time of ratification, the contract did not itself authorize the D3 isolated IPC prototype, Activation Broker/Host implementation, Security Engine integration, capability enablement, or production implementation. The later separate D3-D6 authorization is recorded below; production release and protected capability enablement remain outside its scope. OD-ACT-06, OD-ACT-08 and OD-AUTH-01 remain independent.

## Owner authorization - D3-D6, OD-ACT-05 and local integration implementation scope - 2026-12-05

Status: **OWNER_APPROVED / IMPLEMENTATION SCOPE AUTHORIZED WITH DEPENDENCY BOUNDARIES.**

- The owner explicitly authorized implementation work D3-D6, OD-ACT-05 and their local integration. Work is to proceed in staged, independently validated steps on the owner's local Windows 10 PC only.
- ZM-012 was explicitly reconfirmed: (1) persistent full authorization, (2) full authorization for the current authorization session, and (3) restricted one-time Allow/Deny for each protected operation. These modes are not product usage quotas and must not silently fall back or upgrade.
- OD-ACT-03 remains in force: normal local launch of the installed npm module is the owner-intent signal; internal local-context/IPC checks remain mandatory; no separate Native Launcher or additional human-presence ceremony is introduced.
- D3-D6 and local integration do not authorize enabling OS capabilities or bypassing Security Engine policy. OD-ACT-06 record/DPAPI/revocation details, OD-ACT-08 in-flight side-effect semantics, and OD-AUTH-01/ZM-013/ZM-014 remain separate dependency boundaries. Do not invent unresolved contracts or expose the current unauthenticated HTTP endpoint through Secure MCP Tunnel.
- The detailed OD-ACT-05 local UI contract and Desktop Commander comparison are recorded in `docs/security/OD_ACT_05_LOCAL_MODE_SELECTION_AND_APPROVAL_UI_REVIEW.md`.
## Owner clarification - ChatGPT capability settings and local ZM-012 consent - 2026-12-05

**Status: OWNER_APPROVED.** Capability categories and their enable/disable settings are configured exclusively in the connected Zone MCP plugin settings on the ChatGPT side. The local Windows approval UI must not duplicate this category-selection interface.

Local ZM-012 remains a separate owner-consent layer for using capabilities enabled in ChatGPT: persistent full authorization, full authorization for the current authorization session, or restricted one-time Allow/Deny per protected operation. The local Security Engine independently evaluates every operation against local policy. A ChatGPT-side setting is not itself a Windows authorization or a Security Engine grant and cannot bypass local policy.

## D3 isolated Named Pipe prototype - implementation result - 2026-12-05

**Status: PARTIAL PROTOTYPE VALIDATION / D3 NOT ACCEPTED.** This entry records execution under the separate owner authorization for D3-D6 above. It supersedes earlier "prototype not authorized" status wording only for the authorized isolated prototype scope.

- Added isolated experiment files under experiments/d3-named-pipe-prototype/; no production source, Host, Broker, Launcher, Security Engine, capability, OAuth, Tunnel, or consent persistence was changed.
- On the local Windows 10 PC, the harness passed: Win32 first-instance pipe creation; protected single-ACE Logon-SID DACL read-back; expected first-instance collision rejection; client CreateFileW with the approved desired access mask and SECURITY_IDENTIFICATION; OS-observed client PID/session; impersonation-token User SID, Logon SID, TokenSessionId and raw AuthenticationId equality; one successful Host/installation/generation-bound challenge response; and duplicate challenge rejection.
- Empirical DACL finding: mask 0x00100003 alone caused CreateFileW ERROR_ACCESS_DENIED. Mask 0x00100083 succeeded. The additional 0x80 is FILE_READ_ATTRIBUTES. The client desired-access mask remains 0x00100003. The DACL still excludes FILE_APPEND_DATA / FILE_CREATE_PIPE_INSTANCE (0x4), FILE_GENERIC_WRITE and broad principal ACEs. See experiment README.
- At the time of this initial partial run, the prototype lacked a complete 3-second cancellation bound for a stalled synchronous read. The subsequent overlapped I/O update below implements and repeatedly validates the connection/read timeout and cancellation paths. Remaining D3 blockers are the T3 rendezvous identity and the untested negative/failure matrix.
- Different-user/session, remote-client, malformed/oversized/partial/slow-frame, expiry, concurrency, failure-injection, Host restart/generation and Broker failure tests remain outstanding. The client-side server PID check uses an in-memory PID stand-in because the protected T3 rendezvous record is not implemented.
- No D3 acceptance, production IPC approval, D4 transition, commit or push is claimed. Continue D3 hardening and validation only; stop before production integration.

## D3 overlapped I/O timeout/cancellation update - 2026-12-05

**Status: PARTIAL VALIDATION / D3 NOT ACCEPTED.** The isolated prototype was extended to use FILE_FLAG_OVERLAPPED on both Named Pipe server and client handles. ConnectNamedPipe, ReadFile and WriteFile now use per-operation OVERLAPPED structures and events. A monotonic 3-second deadline applies across each local connection/handshake attempt. Pending I/O is cancelled with CancelIoEx; completion is drained with GetOverlappedResult before the event/OVERLAPPED state is released. Immediate completions are also checked against the deadline.

Latest local Windows 10 run passed:
- positive same-logon handshake, peer token verification and one-time challenge consumption;
- duplicate challenge response rejection;
- protected Logon-SID DACL read-back and first-instance collision rejection;
- stalled peer after challenge: pending server read cancelled in approximately 3.0 seconds;
- no connecting client: pending ConnectNamedPipe cancelled in approximately 3.0 seconds.

The timeout is a local IPC safety/reliability bound, not a product usage quota. It does not meter or cap ChatGPT requests or Zone MCP operations.

D3 remains NOT ACCEPTED. T3 rendezvous/server process-creation identity is absent; the harness still uses an in-memory expected PID. Different-user/logon-session, remote-client, malformed/oversized/partial/slow-write, expiry, concurrency and failure-injection tests remain outstanding. See experiments/d3-named-pipe-prototype/README.md.

D3 overlapped harness repeatability: after the timeout/cancellation implementation and cancellation-completion checks were finalized, the complete isolated harness passed three consecutive runs on the local Windows 10 PC. Each run included positive handshake, DACL read-back, first-instance collision, duplicate replay rejection, stalled-read cancellation (~3 seconds) and idle-connect cancellation (~3 seconds). This is repeatability evidence for the exercised paths only; it does not close the outstanding negative-test matrix or T3 rendezvous dependency.

## Owner clarification - Zone MCP product usage and quota model - 2026-12-05

**Status: OWNER-APPROVED PRODUCT CONSTRAINT.** Zone MCP is intended to provide a local Windows MCP agent and ChatGPT plugin experience comparable to Remote Desktop Commander, without Zone MCP proprietary cloud usage metering or a Zone MCP cloud service that counts operations to impose quotas or usage-based billing. Do not introduce daily/monthly, per-user, per-device, per-session, or arbitrary operation-count quotas.

This does not prohibit the already selected OpenAI Secure MCP Tunnel transport. OpenAI/ChatGPT/Secure MCP Tunnel service-side limits, plan/workspace eligibility and external rate/queue/deadline limits remain outside Zone MCP's control. They cannot be removed by Zone MCP and must not be bypassed through parallel tunnel clients.

Technical safety and stability bounds remain required where justified: bounded message size, local IPC deadlines/cancellation, safe concurrency, output/read bounds, audit integrity and process/resource safeguards. Such controls are not usage quotas and must not be repurposed as them.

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

## Architecture candidate evaluation and CLI-3 reconciliation - 2026-12-05

**Status: TECHNICAL EVALUATION COMPLETE; OD-ACT-01 UNCHANGED.**

- Evaluated direct stdio + Secure MCP Tunnel as an alternative to the owner-approved HTTP target. Current official tunnel-client documentation supports stdio child processes, but explicitly documents that connector-forwarded Authorization has no HTTP-header hop to a stdio child. This cannot currently provide the exact verified OAuth Resource principal required by the approved authorization-session model. The candidate is therefore **NOT ACCEPTED for production**. See `docs/architecture/STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`.
- OD-ACT-01 remains OWNER-APPROVED: one long-lived Host, loopback Streamable HTTP MCP endpoint, separate Secure MCP Tunnel client. Stdio remains for local development/tests. No decision or implementation authorization is inferred from this evaluation.
- Reconciled stale Host topology/IPC/product docs with OD-ACT-02/07 persistent-consent recovery and OD-ACT-03 normal npm-module/CLI owner intent. A separate installed Native Launcher or standalone PowerShell activation application is not required. Current-session and one-time approvals do not survive Host restart; persistent consent can recover only after every approved durable binding verifies.
- Reconciled CLI-3 with the owner-approved capability-settings boundary: removed local capability-category selection and `setup-preferences.json` persistence. The local setup now creates only a strict deny-by-default HTTP Host bootstrap config; ChatGPT plugin settings remain the sole category selector; local ZM-012 modes remain separate owner consent.
- The initial CLI-3 implementation record above is historical and is superseded by this reconciliation. The bootstrap config is not consumed by the production Host; its relative audit directory remains a blocker for Host integration.
- The npm package remains `private: true`; no publication, commit or push occurred. No actual Local AppData initialization, Host, Broker, OAuth, Tunnel, ChatGPT connection or capability was enabled.
- D3 remains OPEN / NOT ACCEPTED; D4 has not started. The remaining real environment checks and production T3 dependencies are not waived by this architecture review.

## Post-reconciliation validation - 2026-12-05

After removing the local category picker/preferences file and aligning the bootstrap configuration with the approved HTTP Host target, Home-PC Windows 10 Pro validation completed successfully: TypeScript source/test typecheck PASS; Vitest **61/61** PASS across 7 files; TypeScript build PASS; MCP stdio smoke handshake PASS; only `system_info` discovered/called; all OS capabilities remained disabled; `git diff --check` PASS. No real Local AppData initialization, Host/Tunnel/OAuth/ChatGPT connection, commit or push occurred.

## Owner decision - simplified Desktop Commander-style trust model - 2026-12-05

**Status: OWNER_APPROVED / SIMPLIFIED TRUST MODEL.** See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.

Zone MCP adopts the simpler Desktop Commander-style local execution and trust assumption: the local MCP process executes supported operations under the Windows account of the user who launched it; remote Device authentication is to the relay/service using OAuth; the relay forwards requests to the running local process; the connected AI client is trusted within configured product boundaries. Zone MCP does not try to prove that each request was personally initiated by the human owner or distinguish ordinary AI requests from prompt injection / a compromised client.

This supersedes OD-ACT-03/OD-ACT-04 only where they require the additional owner-presence, Logon SID / AuthenticationId, Named Pipe impersonation and challenge-handshake security boundary. D3/T3 are no longer prerequisites; stop D3, do not start D4, and retain experiments only as historical artifacts. No production T3 implementation is authorized for the superseded design.

ChatGPT plugin settings remain the approved location for capability-category enable/disable settings. Ordinary application safeguards (schemas, allowlists, path validation, bounded I/O, safe process spawning, audit/redaction and reliability limits) may remain, but are not an OS sandbox or proof of human intent. The no-Zone-MCP-usage-quota constraint remains unchanged.

This record does not itself select or authorize a Zone MCP-owned relay service and does not silently replace the previously selected OpenAI Secure MCP Tunnel. The concrete remote transport remains to be reconciled. ZM-012 / OD-ACT-05's three local consent modes are also unresolved by this decision and must not be assumed either retained or removed until owner clarification. OD-ACT-06/08 and OD-AUTH-01/ZM-013/ZM-014 require reassessment against the selected transport. Documentation direction only; no production code, credential, relay, capability, publication or deployment change is authorized by this record.

\n

## Owner decision - cancel all local ZM-012 authorization modes - 2026-12-05

**Status: OWNER_APPROVED / SUPERSEDES ZM-012 THREE-MODE CONSENT MODEL AND DEPENDENT OD-ACT-05 UX.**

The owner explicitly confirmed that all three local authorization modes are cancelled in full:

1. Persistent full authorization.
2. Full authorization for the current authorization session.
3. Per-operation local `Allow / Deny`.

Capability categories and their enable/disable settings remain exclusively in the connected Zone MCP plugin settings in ChatGPT. No local Windows category-selection UI and no separate local owner-consent/activation ceremony will be implemented for ordinary supported operations.

The local MCP process executes under the Windows account/token of the user who launched it, following the selected Desktop Commander-style trust model. Ordinary application safeguards remain: safe schemas, path and command validation, application allowlists/guardrails, resource and output bounds, timeouts, audit/redaction, secret/high-risk exclusions and fail-closed behavior as appropriate. These are not human-approval modes or an OS sandbox.

Consequences:
- Earlier ZM-012 and OD-ACT-05 approvals are superseded to the extent they require the three modes, local mode selection, local per-operation approval UI, or persistent consent.
- OD-ACT-06 persistent-consent record design and OD-ACT-08 revocation/in-flight-consent contract are no longer prerequisites in their former form; reassess remaining lifecycle needs separately.
- Do not continue D3 Named Pipe testing or D4 work for the superseded owner-consent IPC design. Do not implement the former production Activation Broker/owner-handoff path.
- The former T3 protected rendezvous dependency tied to that IPC/activation architecture is superseded. A simpler process lifecycle/supervisor may still be designed if required by the local-agent/relay architecture, but it is a separate scope and must not inherit the cancelled consent protocol.
- Transport authentication and device-to-relay OAuth remain separate concerns; this decision does not remove the need to authenticate remote devices/relay connections or protect credentials.
- No production implementation, relay deployment, credential storage, capability enablement, publication or commit is authorized by this decision record alone.

The Desktop Commander-style trust assumption is documented in `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`: the connected AI client is trusted within application guardrails; the product does not attempt to prove personal human initiation of each request or determine whether a request arose from prompt injection or a compromised client.

## Owner decision - cancel local ZM-012 modes and reconcile setup - 2026-12-05

**Status: OWNER_APPROVED / SUPERSEDES THE THREE-MODE LOCAL CONSENT MODEL.** The owner explicitly cancelled persistent, current-session and per-operation local Allow/Deny modes. Capability-category enable/disable remains exclusively in ChatGPT plugin settings. The local process runs under the launching Windows account and retains ordinary application safeguards; these are not human-consent ceremonies or an OS sandbox.

CLI-3 source audit confirms that no `setup-preferences.json` or local capability-category selector exists in the current setup implementation. The wizard creates only a protected deny-by-default HTTP Host bootstrap configuration with empty local policy profiles/rules. Stale ZM-012 consent language in the wizard, CLI output and help text is removed. No category selection or category preference is stored locally.

The former ZM-012 and dependent OD-ACT-05 consent UX, OD-ACT-06 persistent-consent record and OD-ACT-08 consent-revocation/in-flight-consent contracts are superseded in their former scope. Reassess only generic process shutdown, credential revocation and operation cancellation requirements under the simplified architecture; do not retain the old owner-consent machinery by inertia.

## Next independent stage - simplified Remote Device and relay architecture design - 2026-12-05

**Status: PLANNED / DESIGN ONLY; NO IMPLEMENTATION AUTHORIZATION.** Before further Host, OAuth or remote transport implementation, produce one reconciled architecture contract covering:

1. Local agent lifecycle and process ownership: launch, singleton policy if needed, restart/crash recovery, graceful stop, health/readiness and local endpoint exposure.
2. Remote Device identity and OAuth enrollment: device registration, authorization flow, token audience/scopes, refresh/rotation, revocation and recovery.
3. Relay service: device-to-relay outbound channel, authenticated ChatGPT-to-relay requests, request correlation/routing, reconnect/backpressure, bounded payloads and failure behavior.
4. Credential storage: Windows-protected storage, least privilege, rotation, redaction, backup/recovery and uninstall/revoke behavior.
5. ChatGPT plugin integration: how the user connects the plugin, how ChatGPT-side category settings map to local tool exposure, and how the relay authenticates the ChatGPT-side caller without claiming proof of human initiation.
6. Threat model and trust boundaries: explicitly accept the trusted-AI-client assumption; retain application-level validation/allowlists/resource safeguards; identify prompt-injection and compromised-client residual risks.
7. Operations and economics: no Zone MCP proprietary usage metering or arbitrary operation quotas; distinguish external platform limits from local reliability/resource safeguards; define relay hosting and service operations without silently introducing per-operation billing.
8. Test and release gates: Windows 10 local agent, separate device process, relay integration, ChatGPT connection, credential revocation, reconnect/restart, negative auth tests, audit and failure injection.

Deliverables: updated system/transport architecture, sequence diagrams, authentication and credential contracts, threat model, staged roadmap, and explicit list of unresolved owner decisions. The stage must not implement or deploy a relay, create credentials, connect a production ChatGPT plugin, enable OS capabilities or publish npm. Implementation authorization is a separate subsequent owner decision.
## Owner authorization - Remote Device/relay architecture design and uncommitted-artifact audit - 2026-12-05

**Status: OWNER_AUTHORIZED / DESIGN AND AUDIT ONLY.** The owner authorized execution of the next design stage for Zone MCP Remote Device and relay, and a full audit of remaining uncommitted working-tree artifacts. This authorization does not authorize implementation, deployment, account/credential creation, production OAuth, ChatGPT connection, capability enablement, npm publication, or deletion of untracked files.

The design deliverable is `docs/architecture/REMOTE_DEVICE_AND_RELAY_ARCHITECTURE.md`. It proposes a two-sided authentication model (ChatGPT OAuth client to the relay; separately enrolled Remote Device OAuth to the relay), outbound Device connectivity, relay-mediated call routing, and a local stdio MCP executor running under the launching Windows account. The detailed contract remains PROPOSED pending owner ratification and unresolved decisions listed in that document.

The uncommitted-artifact audit is `docs/security/UNCOMMITTED_WORKING_TREE_AUDIT_2026-12-05.md`. It found four untracked artifact groups: the Desktop Commander v0.3.1 research snapshot, a failing T3 integration experiment, and two historical D3 manual scripts. All were preserved untouched and unstaged. No cleanup or commit/push was authorized/performed by this audit.
## Owner authorization - Remote Device architecture contract documentation - 2026-12-05

**Status: OWNER_AUTHORIZED / DOCUMENTATION ONLY.** The owner approved execution of the next documentation stage after the initial Remote Device/Relay architecture proposal. This authorizes drafting concrete protocol interfaces, recommended dispositions for the six open topics, and a separate proposed R1-R6 implementation plan. It does not authorize production implementation or imply that the six recommendations are already owner-approved.

Created `docs/architecture/REMOTE_DEVICE_ARCHITECTURE_CONTRACT_V1.md`. It records:

- ChatGPT -> Relay OAuth Authorization Code + PKCE S256, RFC 9728 protected-resource metadata, RFC 8414/OIDC discovery, resource/audience validation and per-request authorization; Device -> Relay RFC 8628 Device Authorization Grant with a separate device audience/scopes.
- Zone MCP account namespace and multi-Device recommendation; actual ChatGPT-account identity verification remains BLOCKED. The earlier owner-approved requirement to verify/display the actual ChatGPT account is preserved. Neither a Zone MCP account, generic OIDC subject nor OpenAI mTLS transport certificate is accepted as proof of that identity.
- Individual ChatGPT tool toggles as the proposed first-release settings UX; an MCP Apps settings UI remains the alternative if category-level one-click toggles are mandatory.
- Managed relay and relational durable job-state recommendation, with proposed (not approved) retention defaults of 15 minutes for pending payloads, 24 hours for result payloads and 30 days for minimal redacted metadata.
- Synchronous-first calls; MCP Tasks only after compatibility is verified because the cited 2025-11-25 Tasks specification describes the capability as experimental.
- Logical API inventory, atomic claim/lease invariants, explicit failure/error semantics, security/privacy invariants and draft R1-R6 stages.

The six recommendations and remaining blockers are explicitly labeled PROPOSED / requiring owner ratification. No vendor/provider, cloud region or production service has been selected. No source code, credentials, relay, ChatGPT connection, Windows capability, npm publication, commit or push was changed/performed. ZM-012, D3/D4 and Activation Broker remain excluded.
## Owner decision D1 - Zone MCP account linking instead of ChatGPT identity proof - 2026-12-05

**Status: OWNER_APPROVED / D1 OPTION A.** The owner chose the Desktop Commander-style model. Zone MCP authenticates its own account; Remote Device enrollment and ChatGPT Connector authorization are separate flows linked to the same Zone MCP account. Relay routes calls only when the authenticated Connector and active target Device resolve to that same account. The UI displays the Zone MCP account and its linked Devices/connectors, and must not claim “ChatGPT account verified”.

This explicitly supersedes the earlier owner requirement that the pairing page verify/display the actual ChatGPT account. It does not remove ChatGPT-to-Relay OAuth authentication, Device OAuth enrollment, distinct token audiences/scopes, independent revocation or local Security Engine checks. D1 is resolved; D2-D6 and local process topology remain open. No implementation is authorized by this decision.
## Desktop Commander OAuth implementation research - D2 refinement - 2026-12-05

The public repository's `src/remote-device/device-authenticator.ts` confirms a custom Device Authorization client: `POST /device/start`, then browser verification URL + user code, followed by `POST /device/poll`; request includes `client_id=mcp-device`, `scope=mcp:tools`, device metadata and PKCE S256 challenge. Polling handles pending/slow-down and returns access/refresh tokens and device ID. The Remote Device README documents persistent local credentials and endpoint binding to a Supabase project.

The public repository does not include the full Remote MCP backend/authorization server. Therefore the exact provider and server-side OAuth flow used for ChatGPT connector authorization cannot be conclusively verified from public source. Do not infer that Supabase is necessarily the issuer of both ChatGPT and Device tokens. Zone MCP's recommended model remains one account authority with two distinct grants/audiences (ChatGPT Authorization Code + PKCE S256; Device Authorization Grant RFC 8628 or a rigorously specified compatible custom facade). Vendor selection remains OPEN pending a disposable-environment interoperability test.
## Owner decision D2 - managed Identity Provider plus Zone MCP OAuth broker - 2026-12-05

**Status: OWNER_APPROVED / D2 OPTION A.** The owner approved a managed Identity Provider for account authentication and foundational user sessions, with a thin Zone MCP OAuth broker as the policy/protocol boundary. Zone MCP retains responsibility for ChatGPT OAuth/resource-server compatibility, linking the ChatGPT Connector and Remote Device to one Zone MCP account, distinct token audiences/scopes, routing authorization, Device lifecycle and independent revocation. The broker must not become a duplicate credential/password identity provider.

The provider vendor remains OPEN pending a disposable-environment interoperability test covering ChatGPT OAuth discovery and Authorization Code + PKCE S256, resource/audience validation, Device Authorization (RFC 8628) or compatible enrollment, refresh rotation and revocation. No implementation authorization is implied.
## Owner decision D3 - multi-Device account model - 2026-12-05

**Status: OWNER_APPROVED / OPTION A.** One Zone MCP account may have multiple active enrolled Remote Devices from the first release. Each Device has its own immutable device ID, credential family, lifecycle/status and independent revocation. Revoking one Device must not disconnect other Devices or the ChatGPT Connector. Every operation is routed to exactly one explicitly authorized target Device; Relay must never broadcast to all Devices or select a target randomly, and the model cannot override target authorization by supplying an arbitrary device ID. Multi-Device support does not imply simultaneous execution of one operation on several machines and does not create a device-count or usage quota. D3 is closed. D4-D6 and local process topology remain open; the managed Identity Provider vendor remains open pending interoperability tests. No implementation authorization.

## Owner decision D4 - ChatGPT settings UX and capability categories - 2026-12-05

**Status: OWNER_APPROVED / OPTION A.** Follow the Desktop Commander-style model: organize related MCP tools into stable logical capability categories, but do not implement independent category-level switches in a custom Zone MCP MCP Apps UI. Do not add a duplicate local category selector to the Windows wizard or local configuration. Use ChatGPT's native app permission controls. Personal ChatGPT permissions are app-level modes; individual action toggles are available to Enterprise/Edu administrators where supported and must not be promised universally. Category grouping is organizational, not an authorization boundary: Relay policy and the local Security Engine independently enforce every invocation. D4 is closed. D5-D6, provider vendor and local process topology remain open. No implementation authorization.

## Desktop Commander Relay hosting and retention research - D5 - 2026-12-05

**Status: RESEARCH COMPLETE / D5 OWNER DECISION OPEN. No hosting provider, region or retention schedule approved.**

The current public Desktop Commander Remote Device README documents `desktopcommander.app` service endpoints, three allowlisted Supabase project endpoints for backend/session binding, and AWS MQTT certificate revocation during device logout. Its public backend implementation and deployment configuration are not available, so exact production hosting, data region, backup policy and full remote-service subprocessor chain cannot be independently established.

The README documents a server-side `mcp_remote_calls` table used as a transient durable queue for tool arguments/results. Terminal rows become eligible for deletion after one minute, with a one-hour creation-time backstop. The README explicitly distinguishes this queue from local tool-call history, which remains on the user's computer. The public sources do not establish backup deletion timing or prove physical erasure from backups.

Root `PRIVACY.md` separately describes optional opt-out telemetry (enabled by default) sent to Google Analytics with a stated 14-month retention. It excludes file contents, full paths and command arguments. This telemetry retention is not the remote-call queue retention and is not adopted as a Zone MCP default.

Zone MCP D5 proposal is a managed Relay + managed PostgreSQL durable job queue, primary region selected before beta (EU/EEA preferred only if validated against product scope and legal/subprocessor requirements), short-lived payload retention, 30-day minimal redacted metadata, explicit encrypted backup expiry, and separate minimized/disabled-by-default telemetry. Proposed initial payload defaults: pending jobs 15 minutes; completed result up to 1 hour after terminal completion, shortened after acknowledged delivery where feasible. These are proposals only. Owner must decide hosting/provider/region, result grace period, metadata retention, backup window and telemetry policy.

## D5 research addendum - hosted service and legal retention statements - 2026-12-05

The current public `desktop-commander/remote-desktop-commander` repository identifies `mcp.desktopcommander.app` as a hosted beta MCP service and explicitly states that its implementation is proprietary/not open source. Its published architecture confirms the hosted Relay-to-Device forwarding path, but does not disclose cloud/database vendor, physical region, deployment topology or backup retention. The Device README continues to identify Supabase project endpoints and AWS MQTT certificate revocation as client-side integration details; these do not prove the full hosting stack.

The hosted service Terms of Service (2026-08-01) say general Content may be retained up to 30 days after account closure (section 1.2), while Remote tool arguments/results are deleted immediately after completion (section 1.7). The Device README describes a technical sweeper with terminal-row deletion eligibility after one minute and a one-hour creation-time backstop. These are different layers/statements and are not perfectly aligned. The actual deletion latency, backups/replicas expiry and verified erasure remain undisclosed. The linked Remote Privacy Policy could not be retrieved in this review. The open-source MCP `PRIVACY.md` concerns local-client Google Analytics telemetry (14 months), not the hosted Remote service.

No D5 choice is approved. Keep the existing Zone MCP retention values as proposals only; do not describe them as copied from Desktop Commander or as verified deletion guarantees.


## Owner correction — direct local Zone MCP architecture; supersede Relay D1-D3 and redefine D5 — 2026-12-05

**Status: OWNER_CONFIRMED PRODUCT CONSTRAINT / DOCUMENTATION CORRECTION AUTHORIZED.** The owner explicitly corrected the architecture: the Zone MCP plugin being developed connects directly to the local Zone MCP installation. Zone MCP is not a cloud product and must not be designed around a Zone-operated cloud Relay.

**Current direct topology:** ChatGPT → OpenAI Secure MCP Tunnel (external OpenAI transport) → local tunnel-client on the user's Windows PC → local Zone MCP Host → local Security Engine and Windows resources. The tunnel is not a Zone MCP-operated Relay. No Zone MCP hosted backend, public MCP service, account namespace, managed identity provider, OAuth broker, Remote Device enrollment service, device registry, distributed cloud queue, cloud database, cloud backup or hosted telemetry service is part of the current product architecture.

**Decision supersession:**

- D1 (Zone MCP account linking between ChatGPT Connector and Remote Devices) is **SUPERSEDED / NOT APPLICABLE** because neither the Relay account namespace nor separate Connector/Device grants exist in the direct-local topology.
- D2 (managed Identity Provider plus Zone MCP OAuth broker) is **SUPERSEDED / NOT APPLICABLE** as a Relay/account-service decision. Do not select or integrate an identity-provider vendor for that obsolete architecture.
- D3 (multiple Remote Devices per Zone MCP account) is **SUPERSEDED / NOT APPLICABLE** because the Remote Device registry and account-to-device routing model are removed.
- D4 (logical capability categories with native ChatGPT plugin settings and no duplicate local category selector) remains **OWNER_APPROVED**; it is independent of the Relay architecture. The former reference to Relay policy as an enforcement layer is inapplicable; the local Security Engine and ordinary application safeguards validate every invocation.

The historical D1-D3 records are append-only and are not deleted or rewritten. Their status is changed by this later owner correction. The former Remote Device/Relay architecture and contract are retained only as historical research, each marked superseded at the top.

**D5 is redefined:** it is a local Windows data storage and deletion decision, not a cloud hosting/provider/region/backup decision. Inventory local configuration/policy, OS-protected credentials, security/audit logs, transient MCP request arguments/results, task state and temporary files. Define separate minimization, rotation, retention, deletion and uninstall behavior. Keep data local by default; do not introduce Zone MCP cloud persistence or hosted telemetry. No numeric retention period is approved until the local runtime storage inventory is verified and the owner reviews the retention matrix.

**D6 is re-scoped:** direct local MCP operation semantics only. There is no distributed Relay queue, remote Device claim/lease protocol or cloud job state machine. Synchronous short operations are the default proposal; official MCP Tasks may be considered for long-running work only after support is verified for the actual ChatGPT/tunnel path. Timeout, cancellation, shutdown and crash/unknown-outcome behavior remain OPEN.

**Transport caveat:** OpenAI Secure MCP Tunnel remains the direct transport direction. Production binding (loopback Streamable HTTP versus stdio), local Host lifecycle, tunnel-client supervision and exact authentication/context propagation remain OPEN for technical review. The current loopback HTTP endpoint is unauthenticated and is not tunnel-ready. The prior stdio candidate's conclusion was based on the superseded identity/account model and must be reassessed; neither transport is declared production-ready by this correction. Never infer ChatGPT identity from tunnel ID, runtime key, process identity or arbitrary MCP metadata.

**Unaffected constraints:** all three local ZM-012 owner-consent modes, local category selector and former Activation Broker/Named Pipe owner handoff remain cancelled. Local Security Engine safeguards remain mandatory. No production implementation, tunnel credential creation, live ChatGPT connection, capability activation, npm publication or deployment is authorized by this documentation correction.

Current contract: `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`. Historical Relay documents: `docs/architecture/REMOTE_DEVICE_AND_RELAY_ARCHITECTURE.md` and `docs/architecture/REMOTE_DEVICE_ARCHITECTURE_CONTRACT_V1.md`.

## ZM-015 — Direct local ChatGPT integration via OpenAI Secure MCP Tunnel — 2026-12-05

**Status: OWNER_APPROVED.** The owner explicitly accepts OpenAI Secure MCP Tunnel as OpenAI-operated external transport. The approved path is ChatGPT Custom MCP Server / Plugin → OpenAI Secure MCP Tunnel → local Windows tunnel-client → local Zone MCP Host → local Security Engine and Windows resources. Zone MCP itself operates no cloud service. See `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md` for the binding decision, technical evidence, scope boundaries and test gates.

### Supersession and reconciliation

- ZM-007 is current again as the accepted OpenAI external transport; its former Relay-era supersession wording is corrected.
- ZM-013 is **not** a blanket requirement to introduce a Zone MCP OAuth broker or external identity-provider product. Its former OAuth Resource Server assumptions are historical pending a fresh review of the authentication mode actually required by the ChatGPT Tunnel connection. Do not silently remove authentication; determine the supported flow from current OpenAI documentation and controlled evidence.
- ZM-014 actual-ChatGPT-account pairing is **not a current product requirement** for the approved direct-local tunnel path unless a concrete supported authentication requirement demonstrates that it is needed. No substitute IdP or Zone MCP identity service is authorized.
- OD-ACT-01's former mandatory long-lived HTTP Host + PowerShell Launcher + Activation Broker/Named Pipe topology is superseded. The owner cancelled the local activation/consent ceremony. STDIO is the first local compatibility candidate because the official tunnel-client supports a supervised stdio child and the repository already has a stdio entry point. Production transport remains subject to G2/G3 evidence in ZM-015.
- The existing loopback HTTP endpoint remains a development candidate only; it is unauthenticated and must not be exposed through a tunnel.
- The three ZM-012 local owner-consent modes, local Allow/Deny UI and former activation handoff remain cancelled. Ordinary local security/stability safeguards remain mandatory.
- D4 capability-category settings exclusively in ChatGPT remain OWNER_APPROVED.
- Historical Relay/Remote Device/OAuth/Activation Broker documents are retained for audit but do not override ZM-015.

### Current ChatGPT availability gate

The OpenAI Help Center article `Connecting custom MCP servers in ChatGPT` currently lists Business and Enterprise/Edu for full custom MCP support, and Pro for read/fetch-only custom MCP connections. Free is not listed. Project context currently indicates a Free plan, so actual ChatGPT custom-server eligibility is OPEN and must be checked in the account/workspace UI before any claim of integration readiness. Do not change plan, workspace or billing as part of this decision.

### Scope

This decision authorizes documentation reconciliation and controlled local verification using only the existing harmless `system_info` tool. It does not authorize tunnel creation, runtime-key generation, external account changes, npm publication, production deployment or activation of additional Windows capabilities.
### ZM-015 verification status - 2026-12-05

- G1 repository/local Host baseline: PASS (`npm run check`; 67 tests; build; real stdio MCP smoke with `system_info`).
- G2 official Windows tunnel-client v0.0.22: PASS (x64 archive SHA-256 matched GitHub release digest and SHA256SUMS; quickstart/run help and official stdio sample inspected).
- G3 actual tunnel-client child forwarding: PARTIAL / NOT RUN because no Platform tunnel ID or runtime key exists. No credentials/resources were created.
- G4 ChatGPT custom MCP eligibility: OPEN; Free is not listed by the current Help Center; actual UI/workspace access not inspected.
- Detailed evidence: `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md`.

### ZM-015 G4 update — 2026-12-05

- **USER-VERIFIED:** owner confirms ChatGPT web UI exposes `Plugins -> Add custom MCP server` in the intended account/workspace.
- This resolves the prior UI-availability concern; do not continue to describe the menu as unavailable based solely on generic plan documentation.
- Still OPEN: availability of Tunnel connection choice, authentication options, actual tunnel selection/creation, plugin creation, tool discovery and end-to-end `system_info` call.
- No external account action or Platform resource creation was performed or authorized by this confirmation.

## ZM-015 first ChatGPT connection — USER-VERIFIED auth choice and Tunnel provisioning contract — 2026-12-05

**Status: first-test auth mode OWNER-SELECTED; external provisioning NOT DONE.**

- The owner inspected the actual ChatGPT `Add custom MCP server` form and confirmed Connection choices `Server URL` / `Tunnel`, plus Authentication choices `OAuth`, `No authentication`, and `OAuth or no authentication`.
- For the first connectivity proof, select **`No authentication`**, and expose only the existing diagnostic `system_info` tool. This is a test-only choice, not a final product auth policy or authorization to expose Windows capabilities.
- Do not select OAuth or mixed mode for this test: current Host has no OAuth Resource Server or per-tool `securitySchemes`; no Zone MCP Authorization Server/IdP is approved. The stdio path has no HTTP Authorization-header hop. The runtime key authenticates tunnel-client to OpenAI, not the human ChatGPT user.
- Official Secure MCP Tunnel docs require a `tunnel_id`, a Runtime API key, and a locally reachable stdio or HTTP MCP server. Creating/editing a tunnel requires `Tunnels Read + Manage`; running the client or selecting the tunnel requires `Tunnels Read + Use`. Platform organization and ChatGPT workspace permissions/associations are separate.
- The verified v0.0.22 CLI `admin tunnels create --help` confirms required `--name`, required `--description`, and at least one `--organization-id` and/or `--workspace-id`. CLI CRUD additionally requires a separate OpenAI Admin API key with Platform admin-key permission. The CLI help says to wait 25–30 seconds after creation before expecting active/ready state.
- Keep the Admin API key separate from the Runtime API key. The daemon uses `CONTROL_PLANE_API_KEY`; never use the Admin API key as the daemon key. The v0.0.22 `sample_mcp_stdio_local` uses a tunnel ID plus local stdio command and defaults the runtime key reference to `env:CONTROL_PLANE_API_KEY`.
- Repository binding after build: `node C:\Users\evgeny\zone-mcp\dist\index.js` (`src/index.ts` calls `serveStdio(createZoneMcpServer)`). Future workflow: `tunnel-client init --sample sample_mcp_stdio_local ...`; `doctor --profile ... --explain`; then `run --profile ...` with the runtime key supplied locally. No profile was created and no command was run with credentials.
- Tunnel must be associated with the target ChatGPT workspace and relevant Platform organization so it is selectable in that workspace. `zone stalker` shown as a suggestion in the ChatGPT Tunnel field was not proven to be a valid active tunnel ID.
- **NOT DONE:** no tunnel, Admin API key, Runtime API key, profile, running tunnel-client process, or ChatGPT plugin/connection was created. No production code or Windows capability was changed.

Evidence: owner screenshots/confirmation in the project conversation; official https://developers.openai.com/api/docs/guides/secure-mcp-tunnels; verified local `tunnel-client v0.0.22` commands `help quickstart`, `admin tunnels create --help`, `init --help`, and `profiles samples show sample_mcp_stdio_local`; tagged config reference https://github.com/openai/tunnel-client/blob/v0.0.22/docs/configuration.md.

### ZM-015 — Platform Tunnel created by owner — 2026-12-05

**USER-VERIFIED identifiers supplied by owner:**
- Tunnel: `tunnel_6b13f9ae3e6081919836cb8abe06efea`
- Workspace identifier shown in Platform UI: `0c335af7-89a9-4154-bb9a-402fdfb83772`

Record the Workspace identifier exactly as supplied; do not coerce it to `ws_...`. Tunnel health/status and the actual organization/workspace association have not been independently inspected. Verify the association in tunnel details before assuming the tunnel will be selectable in ChatGPT. No Runtime API key, local profile, running tunnel-client process, ChatGPT plugin/connection, or end-to-end tool call exists yet. First test remains `No authentication` + `system_info` only.

## ZM-015 G5 - first successful ChatGPT-to-local diagnostic call - 2026-12-05

**Status: PASS, diagnostic-only.** Owner-created tunnel `tunnel_6b13f9ae3e6081919836cb8abe06efea` (name `zonemcp`) was run with official Windows `tunnel-client` v0.0.22 and the existing stdio MCP child `node C:/Users/evgeny/zone-mcp/dist/index.js`. The local readiness endpoints returned `/healthz` HTTP 200 `live` and `/readyz` HTTP 200 `ready`. The owner confirmed the ChatGPT `mcp_zone` connection was connected. The assistant successfully called `system_info` through that connection; response: `status=ok`, `service=zone-mcp`, `version=0.1.0`, and all capability flags (`filesystem`, `commands`, `secrets`, `processes`, `desktop`, `git`) were `false`.

This closes the initial diagnostic connectivity gate for the stdio path only. It does not prove human ChatGPT identity propagation, production authentication, HTTP transport, disconnect/restart recovery, or any Windows resource access. The ChatGPT connection used `No authentication` for this narrowly scoped test only.

**Credential risk:** owner reports the Runtime API key was created with `All` permissions because narrower choices were unavailable. This is broader than necessary. Next action is to replace it with a restricted `Tunnels Read + Use` Runtime API key, validate the new key, and then revoke the broad key. Do not record or transmit key material. The profile uses an environment reference and is outside the repository.

Evidence and next-stage gate: `docs/operations/CHATGPT_TUNNEL_FIRST_CONNECTION_2026-12-05.md`.

## G6.1 credential verification correction - 2026-12-05

**OWNER-VERIFIED:** the owner corrected the earlier permission description: the second Runtime API key has exactly the Platform UI permissions `Read` and `Use` (not `Use` and `Write`). The owner confirms that this second key was already active for the successful ChatGPT-side `system_info` invocation recorded in G5. Therefore the successful end-to-end call is evidence that the `Read` + `Use` key works for this diagnostic tunnel path; no duplicate test is required solely to reconfirm the key.

The first Runtime API key with `All` permissions remains a separate credential and has **not** been reported revoked. Its revocation is still pending. Do not expose or record either key value. The local profile continues to use only the environment reference `env:CONTROL_PLANE_API_KEY`.

This closes the replacement-and-validation portion of G6.1 based on owner confirmation. The exact permission labels are recorded as displayed by the owner; no inference is made about additional hidden scopes. G6.1 is not fully closed until the obsolete `All` key is revoked and that action is confirmed.

## ZM-015 G6.3 - D5/D6 source audit (2026-12-05)

The current source-level D5/D6 inventory is recorded in `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`. Verified facts: protected per-user `%LOCALAPPDATA%\\ZoneMCP` setup storage and bounded strict journal exist; the audit writer is redacted/hash-chained but lacks cross-process locking, ACL/rotation/retention/deletion controls; current `system_info` persists no request/result/task payload; no backup/uninstall flow exists; the connected Host is a single synchronous stdio tool with no MCP Tasks, durable task registry, explicit cancellation/deadline or automatic replay. The development HTTP adapter's request timeout does not establish stdio behavior.

D5 numeric retention/deletion choices and D6 future operation semantics remain OPEN. The document records conservative D6 defaults as proposals, not owner-approved decisions. No production implementation or capability activation was performed.


## ZM-015 G6.1/G6.2 - credential revocation and repeatable local restart - 2026-12-05

**G6.1 owner confirmation:** the owner reports revoking the original Runtime API key with `All` permissions. The replacement key's `Read` + `Use` permissions and successful use for `system_info` were already confirmed. The revocation is owner-confirmed, not independently verified against Platform.

**G6.2 verified result:** a Windows Credential Manager Generic Credential `ZoneMCP-OpenAI-Tunnel-RuntimeKey` was verified through `CredReadW` as generic type, without revealing its secret. The local launcher `%USERPROFILE%\\.config\\tunnel-client\\Start-ZoneMcpTunnel.ps1` was created. Its `doctor` mode passed with a temporary profile and separate loopback health port. The owner stopped the prior tunnel-client PID 14820; the launcher started PID 7888. The active profile's `/healthz` and `/readyz` returned HTTP 200, and a fresh ChatGPT `system_info` call returned `status=ok`, all six capability flags false.

The launcher retrieves the credential from Windows Credential Manager at runtime and supplies `CONTROL_PLANE_API_KEY` to tunnel-client; the key is not stored in the launcher/profile/repository or printed. No Windows service, scheduled task, automatic startup, PATH modification, additional MCP tool, or OS capability was introduced. This is a verified diagnostic stdio restart/recovery path, not proof of human identity propagation or production authentication. At the time this execution record was written, D5 and D6 still awaited owner decision; the subsequent binding decision below closes those architecture gates.

## ZM-015 owner decision - D5 local data lifecycle and D6 direct-call semantics - 2026-12-05

**STATUS: OWNER_APPROVED.** The owner explicitly approved the complete D5/D6 proposal, including all numeric values below. This is an architecture/policy decision only; it does not authorize implementation, new MCP tools, Windows-resource access, or capability activation.

### D5 - local data minimization, retention and deletion

1. **Local-only product data.** Zone MCP stores product state on the local Windows machine. No Zone MCP cloud persistence, hosted queue, cloud backup or hosted telemetry is introduced by this decision.
2. **Configuration and setup journal.** Keep required configuration and setup state under the protected per-user LocalApplicationData root while installed. Preserve strict schemas, protected ACLs, atomic writes and fail-closed recovery. Do not place credential values in product configuration or setup journals.
3. **MCP request/result data.** Do not persist raw MCP arguments, tool results, file contents, secrets or task checkpoints. Keep only the minimum data needed in memory for the active synchronous call and release it after completion.
4. **Security audit.** Retain only minimized, redacted metadata: timestamp, tool/action identifier, policy decision, outcome, error code and duration where applicable. Never record raw arguments/results, secrets, file contents or full sensitive paths.
5. **Audit retention and rotation.** Retain audit records for 30 days. Rotate into no more than 5 segments, each no larger than 10 MiB (maximum nominal active audit footprint 50 MiB). Rotation must preserve verifiable hash-chain continuity across segment boundaries. Verify the chain before append/rotation. On corruption, missing segment or uncertain continuity, fail closed for security-sensitive operations and preserve evidence; never silently truncate, rewrite or claim a clean history. Expired segments may be deleted only after integrity and retention checks succeed.
6. **Diagnostics.** No persistent verbose diagnostic logging by default. A future user-initiated diagnostic export must be explicit, bounded and redacted; it must exclude secrets and raw tool payloads.
7. **Temporary files.** Remove known temporary files after successful completion. After crash or ambiguous recovery, preserve unknown/orphaned files for review rather than silently deleting or overwriting them.
8. **Backups and export.** No automatic Zone MCP cloud or local backup is created. Any future export/backup feature requires a separate design and must exclude secrets and transient MCP payloads.
9. **Secrets.** Runtime credentials remain in Windows Credential Manager or another separately approved OS-protected store; never in repository files, product logs, configuration exports or backups. External tunnel-client secret/log handling remains the responsibility and documented limitation of that external component; Zone MCP must not claim control over its internal retention or deletion.
10. **Uninstall and reset.** A future uninstall flow must explicitly identify and remove Zone MCP-owned product data and local launcher/profile artifacts, and must provide a clear explicit choice/action for deleting the Zone MCP Credential Manager entry. Do not silently delete user data or unrelated credentials. Removing product state resets the local installation identity only as part of an explicit reset/uninstall action, not as an incidental upgrade. Report any deletion that could not be completed; do not claim secure erasure from backups or external components.

### D6 - direct local MCP call lifecycle

1. **Synchronous v1.** Keep operations synchronous on the originating MCP request. No background queue, durable task registry, automatic restart/recovery of tasks or MCP Tasks in v1. Revisit asynchronous tasks only through a separate owner-approved design after end-to-end support is verified for ChatGPT + OpenAI Secure MCP Tunnel + local Host.
2. **Deadlines.** Default operation deadline: 30 seconds. Absolute per-operation hard ceiling: 90 seconds. A tool may define a shorter bound; no operation may silently exceed 90 seconds. Operations that cannot safely complete within the bound must be rejected or redesigned as a separately approved asynchronous workflow.
3. **Disconnect and timeout.** Client disconnect, tunnel loss or caller timeout does not prove that the local operation did not execute. Do not infer rollback or non-execution from transport state.
4. **Cancellation.** Cancellation is cooperative and best-effort. It may stop work before an irreversible side effect; it cannot promise rollback of completed external effects. A cancellation acknowledgement must not be represented as proof that all effects were undone.
5. **Unknown outcomes and replay.** Never automatically replay a mutation after timeout, disconnect, Host restart or crash. If execution may have taken effect but completion is unknown, return an explicit `OUTCOME_UNKNOWN`/ambiguous result where the protocol permits, and require a fresh read/reconciliation before a new mutation. Do not claim exactly-once side effects.
6. **Host shutdown.** Stop accepting new calls, allow at most 10 seconds of bounded grace for in-flight work, request supported cooperative cancellation, then terminate. Do not persist raw request/result payloads merely to resume work after restart. An interrupted mutation may have an unknown outcome and must not be replayed automatically.
7. **Concurrency and resource bounds.** Future tools must define safe concurrency, bounded input/output and resource limits as part of their own contract. These are technical safety controls, not user-consent prompts or product usage quotas.

### Implementation boundary and acceptance

The above decisions close the **architecture decision gates** D5 and D6. They do not mean the controls are implemented or audited in production. The current diagnostic Host still exposes only `system_info`; no new MCP tool, Windows-resource access, OS capability, background task, audit rotation, uninstall routine or runtime behavior is authorized by this decision. Implementation requires a separately scoped and validated stage. Until then, the current restricted diagnostic-only boundary remains unchanged.

## ZM-015 owner authorization - D5-D and D6-A/B/C implementation - 2026-12-05

**STATUS: OWNER_AUTHORIZED for the complete scoped implementation packages D5-D, D6-A, D6-B and D6-C.** This is a separate implementation authorization following the earlier D5/D6 architecture approval.

- D5-D: implement ownership inventory, non-persistent diagnostics, preservation of failed/orphaned temporary files, dry-run-first uninstall/reset, exact product-owned path cleanup, and a separate explicit opt-in for deleting only the exact ZoneMCP runtime Credential Manager target. Include only the exact ZoneMCP launcher `Start-ZoneMcpTunnel.ps1` and profile `zone-mcp-local.yaml`; block while `tunnel-client.exe` is running, apply/verify protected ACLs after explicit confirmation, and preserve every other file in the external tunnel-client directory.
- D6-A/B/C: implement per-request in-memory deadlines (30-second default / 90-second hard maximum), cooperative cancellation and unknown-outcome/reconciliation behavior, plus stdio Host shutdown with a total 10-second bound.
- Keep the existing diagnostic-only MCP surface: `system_info` remains the only tool; no Windows capabilities or new tools are authorized.
- Do not persist raw MCP payloads or create background/durable task processing. Do not automatically replay mutations.
- Do not modify, stop, restart, upgrade or delete the external tunnel-client, its profile/logs or external backups as part of these packages. Do not restart/deploy the live Host/tunnel as a side effect of implementation. Actual tunnel-client exit/reconnect behavior remains external and requires separate safe end-to-end verification.
- Real uninstall/reset and Credential Manager deletion were not requested as user operations in this authorization; implement and test the mechanisms on disposable fixtures, retain dry-run default, and leave the real runtime credential untouched.

Execution evidence and package status are recorded in `docs/architecture/D5_D6_IMPLEMENTATION_PLAN.md`, `docs/ROADMAP.md`, `docs/architecture/D5_D_DATA_OWNERSHIP_AND_UNINSTALL.md` and `docs/architecture/D6_OPERATION_AND_STDIO_LIFECYCLE.md`.
## ZM-016 - first Windows read-only toolset trust boundary - 2026-12-05

**STATUS: OWNER_APPROVED.** For the first Windows read-only filesystem tool group, use the configured ChatGPT connector + OpenAI Secure MCP Tunnel + local Zone MCP safeguards as the trust boundary. No separate end-user OAuth/OIDC authentication is required for this scoped group. The tunnel Runtime API key authenticates tunnel-client to OpenAI; it does not prove the human ChatGPT user's identity. Zone MCP makes no per-request human identity or personal-presence claim.

Scope is limited to the first read-only filesystem group: `fs_list`, `fs_search`, `fs_stat`, bounded text-only `fs_read`, and streaming `fs_hash`, alongside `system_info`. `fs_compare` is deferred. No write, command, secret, process, desktop, Git, network or other privileged tool is approved by this decision. Future tool classes require separate policy decisions.

ChatGPT plugin settings remain the only capability-category controls. Local safeguards remain mandatory: explicit path-root allowlists, default-deny, strict schemas, server-assigned internal principal, Security Engine enforcement, Windows handle-level containment and reparse-point checks, bounded synchronous I/O, cancellation, minimized fail-closed audit and no replay. No default filesystem roots are granted. No local consent modes/UI or local category picker are reintroduced.

This is an architecture/trust decision only. It does not authorize implementation, test-root selection, configuration changes, OS capability activation, live tunnel/Host changes, deployment or npm publication. The design and staged R0-R5 plan are in `docs/architecture/FIRST_WINDOWS_READ_ONLY_TOOLSET_DESIGN.md`.

## ZM-016 implementation direction update - Security Engine removed from MCP path (2026-12-06)

**OWNER_APPROVED:** The user explicitly directed that Zone MCP does not need a Security Engine authorization layer: the user launches Zone MCP and connects the trusted ChatGPT client, which is sufficient trust. Do not add a `server principal`, OAuth identity layer, local consent prompts or per-call Security Engine authorization. Retain ordinary input validation, bounded operations, Windows process permissions and error handling. Existing Security Engine code may remain unused; it must not be inserted into the MCP tool execution path.

**R0 result:** temporary MCP adapter/tests and Security Engine schema/policy changes were removed/reverted. No replacement authorization system was introduced.

**R1 result:** `system_info` is directly registered in `src/mcp-server.ts` and executes through the local Host operation lifecycle. Typecheck, build and stdio MCP smoke passed: handshake, tool discovery and `system_info` call all succeeded; all OS capability flags remained false; SIGTERM shutdown completed in 275 ms with clean stdout. No filesystem tools or roots were enabled. The previous G5 live ChatGPT tunnel invocation remains the separate evidence for connected-client operation.
## R2 implementation update - 2026-12-06

**IMPLEMENTED LOCALLY; no commit, push, deployment or live Host/tunnel restart.** Added MCP tools `fs_list` and `fs_search` directly to the local Host without Security Engine authorization, artificial server principal, OAuth or local consent prompts. Both use the existing synchronous bounded-operation lifecycle and strict Zod input schemas.

- `fs_list`: one directory, offset 0-10,000, limit 1-200 (default 100), deterministic case-insensitive ordinal name ordering, metadata only, no recursion.
- `fs_search`: literal case-insensitive substring matching on names only; no glob, regex or content search; max depth 8, 1,000 visited entries, 100 matches and 10-second deadline; relative paths only.
- Both skip symbolic-link entries and return bounded fixed error codes. Tests exercise pagination, metadata minimization, literal recursive search, invalid paths/bounds, and root containment.
- **No filesystem roots are configured** (`CONFIGURED_FILESYSTEM_ROOTS` is an immutable empty list). Therefore every live MCP `fs_list`/`fs_search` call currently returns `FILESYSTEM_ROOTS_NOT_CONFIGURED` before filesystem I/O. No personal folders were inspected and no root was added. The filesystem capability flag remains `false`.
- R2 tool registration and fail-closed behavior are verified through the stdio smoke client; loopback HTTP tests verify the same tool surface and denial behavior. This does not activate filesystem access or prove Windows handle-level TOCTOU/reparse-point safety. Actual root activation remains separate and is not part of R2.
- Validation: typecheck passed; full suite passed (17 files / 120 tests; 2 files / 2 tests skipped); build and stdio smoke passed; `git diff --check` passed.

**R2 scope clarification:** this owner-directed `fs_list` + `fs_search` package supersedes the historical R0-R5 package table above (which placed `fs_stat` in R2 and `fs_search` in R4). Directory enumeration is streamed and bounded: `fs_list` examines at most `offset + limit + 1` names; `total` is `null` when more entries exist beyond the bounded scan. `fs_search` reads no more than the remaining visit budget plus one entry per directory to detect truncation. After this final bounded-enumeration refinement, the focused filesystem suite passed (5/5), typecheck/build/stdio smoke passed, and `git diff --check` passed. The earlier full-suite run passed 120 tests with 2 skipped before this final refinement; a full-suite rerun after the refinement was not recorded as complete.
## ZM-017 - user-launched Zone MCP grants trusted ChatGPT client full local-PC access - 2026-12-06

**STATUS: OWNER_APPROVED.** The owner directs that launching Zone MCP and connecting the trusted ChatGPT client is sufficient trust for the AI to use the local PC with the full capabilities available to the Windows account running Zone MCP. This decision supersedes the ZM-016 explicit filesystem-root allowlist/no-root-selection restriction and its read-only-only tool boundary, as well as any earlier statement that future command or resource tool classes require a separate trust/consent decision.

### Approved capability scope

1. **Filesystem:** read, enumerate, search, create, modify, rename, move and delete files/directories throughout locations accessible to the Zone MCP Windows process account; no manually configured per-directory roots or separate local path grants.
2. **PowerShell / commands:** execute PowerShell commands and scripts, including multi-step workflows, with the process account's effective Windows permissions.
3. **Processes:** inspect, start, control and terminate processes where permitted by Windows.
4. **PC resources and configuration:** inspect and manage available system resources/settings to the extent permitted by the same Windows account and installed system interfaces.
5. **Development tools:** use available Git, runtimes, package managers, build/test tools and project files under the same local permission boundary.

### Trust and privilege boundary

- Zone MCP does not add local Allow/Deny prompts, per-operation consent, a local owner-consent mode, OAuth/OIDC, a server principal, or Security Engine authorization. ChatGPT plugin capability settings remain the product-level capability controls.
- The Host runs under the Windows token of the account/process that launched it. This grants the AI the permissions that process already has; it does not bypass NTFS ACLs, UAC, application control, or other Windows protections and does not silently elevate to Administrator/SYSTEM.
- If the owner starts Zone MCP elevated, the Host inherits the elevated token; no separate elevation or privilege escalation mechanism is introduced.
- Retain ordinary engineering safeguards: strict argument parsing, correct quoting, bounded request/output sizes and operation deadlines, cancellation where supported, process lifecycle handling, clear errors, and protection against accidental tool/runtime corruption. These are reliability controls, not user-consent or path-authorization gates. Do not silently impose a reduced filesystem root allowlist or command allowlist that contradicts this decision.
- Mutating operations must report completion accurately; timeouts/disconnects may leave an unknown outcome and must not trigger automatic replay. Do not persist raw commands, arguments, file contents, secrets or tool results in audit/logs.
- No automatic background persistence, service installation, scheduled task, startup registration, or change to external tunnel-client lifecycle is authorized by this decision.

### Implementation status and migration

This is an owner-approved architecture and implementation direction, not a claim that the capabilities already exist. Implementation update (2026-12-06): `fs_list` and `fs_search` now resolve absolute paths directly and rely on the effective Windows account permissions instead of a configured-root allowlist. Both remain bounded metadata/name operations and skip symbolic links. `powershell_execute` is registered and runs scripts through `powershell.exe` as the Host process account, with a 90-second operation deadline and a 64 KiB combined-per-stream output cap. The Host does not elevate privileges. Direct dedicated write/process/resource tools are not yet implemented; PowerShell is the approved universal route for those tasks. Validation: typecheck passed; focused filesystem/health/HTTP tests passed (9/9); CLI diagnostics tests passed (14/14) after updating the old capability invariant; build and stdio smoke passed, including real `powershell_execute`, `fs_list`, `fs_search` calls and clean SIGTERM shutdown. The full suite run completed with 118 passed, 2 skipped and 1 failure caused by that now-corrected stale CLI diagnostic invariant; the affected CLI file was rerun and passed 14/14. A full-suite rerun after that diagnostic-only correction remains outstanding. The live tunnel/Host was not changed or restarted.

## ZM-017 implementation update ? dedicated filesystem tools and documentation alignment (2026-12-06)

**IMPLEMENTED LOCALLY; validation status recorded in the current roadmap.** The current architecture and active roadmap were aligned with ZM-017. `ROADMAP.md`, `MCP_TOOL_CATALOG.md`, `MODULE_SPECIFICATIONS.md`, `DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`, `SYSTEM_ARCHITECTURE.md`, `FIRST_WINDOWS_READ_ONLY_TOOLSET_DESIGN.md` (explicitly historical/superseded) and `OPERATIONS_RUNBOOK.md` now distinguish current owner-approved direction from historical read-only/root-allowlist/Security Engine proposals.

Dedicated filesystem MCP tools added alongside `system_info`, `fs_list`, `fs_search` and `powershell_execute`: `fs_read` (bounded UTF-8 text), `fs_write` (bounded UTF-8, create-new by default, explicit overwrite), `fs_stat` (basic metadata), `fs_move` (no implicit destination overwrite), `fs_delete` (explicit recursive deletion for non-empty directories), and `fs_hash` (bounded streaming SHA-256). Mutations use the existing synchronous operation lifecycle and return `OUTCOME_UNKNOWN` when interruption/error occurs after a side effect may have started; no automatic replay. All tools execute under the Host Windows process account; no local consent, server principal, Security Engine authorization or configured roots were introduced.


## ZM-017 filesystem tranche ? Windows and live Host verification (2026-12-06)

**VERIFIED:** `npm run typecheck`; full `npm test` (124 passed, 2 skipped, 0 failed); `npm run build`; and `npm run smoke`. The official SDK stdio smoke discovered all 10 tools and invoked all six new filesystem tools against a disposable temporary directory (write, read, stat, hash, move, delete), followed by clean SIGTERM shutdown. The official Windows Tunnel Launcher restarted the rebuilt Host (tunnel-client PID 19092; Host PID 20928). Live `/healthz` and `/readyz` returned HTTP 200 (`live` / `ready`), and the connected ChatGPT MCP `system_info` returned `status: ok` and confirmed the six new tools registered in the running Host. The tool binding exposed to this assistant session still lists only `system_info`, so direct ChatGPT tool-schema invocation of the six new tools was not independently available; all six were nevertheless exercised through the official MCP stdio protocol against the rebuilt binary.


## ZM-018 - Zone Chat local AI conversation client and compaction - 2026-12-06

**STATUS: OWNER_APPROVED ARCHITECTURAL DIRECTION / DOCUMENTATION ONLY. IMPLEMENTATION NOT AUTHORIZED.**

The owner approves the Zone Chat direction as a future local user-facing capability in the Zone MCP ecosystem:

1. Provide a PowerShell chat client (`zone chat`) and a Windows desktop chat client (`zone desktop`).
2. Both clients share one Conversation Core, Context Manager, AI Provider Adapter, Tool Orchestrator, local conversation store and common session lifecycle. They must not become separate AI runtimes.
3. Use documented provider APIs. OpenAI Responses API is the primary integration candidate; retain a provider abstraction for future compatible providers.
4. Keep Zone Chat separate from the existing ChatGPT product UI integration. A ChatGPT subscription is not API billing and must not be reused through undocumented browser/session interfaces.
5. Reuse the existing Zone MCP Host / MCP Server Manager for local-PC tool execution. Do not create a parallel local tool execution or authorization system. API-client-to-local-MCP connectivity through Secure MCP Tunnel remains a required compatibility validation gate.
6. Maintain a canonical local conversation transcript independently from provider-specific continuation state.

**Compaction is an approved required capability, not an optional enhancement.** Zone Chat must monitor model-specific context usage and implement threshold-based warning, automatic compaction at safe turn boundaries, explicit manual compaction and hard-limit handling. It must support both:
- provider-native compaction where available (including OpenAI Responses API server-side `context_management.compact_threshold`, explicit `compaction_trigger` and standalone `/responses/compact`, subject to their distinct replay/tool/configuration rules); and
- provider-independent semantic snapshots that preserve objectives, explicit constraints, confirmed decisions, current state, completed work, unresolved questions, pending actions and exact source references.

Compaction must never delete or rewrite the canonical transcript. Provider-native opaque/encrypted compaction items must be preserved and replayed according to provider documentation, not parsed as human-readable summaries. Semantic summaries are derived, versioned artifacts with source provenance; they must not replace exact source records or silently promote proposals to approved decisions. If compaction fails or validation is uncertain, retain the last known-good context and source history.

**Delivery and scope constraints:**
- Zone Chat is a separate future workstream; this decision does not change the currently approved Zone MCP execution order, current stages, package/launcher/manager work or existing acceptance gates.
- This approval authorizes architecture analysis and documentation only.
- No production source, tests, dependencies, package metadata, runtime configuration, Host/Tunnel lifecycle, deployment or npm publication changes are authorized.
- Electron versus Tauri, provider persistence mode, exact context thresholds, local transcript retention/export/delete policy and API-client Secure MCP Tunnel integration remain OPEN pending further research and owner review.

Binding architecture document: `docs/architecture/ZONE_CHAT_ARCHITECTURE.md`.


## ZM-019 - Recursive and reversible conversation compaction - 2026-12-06

**STATUS: OWNER_APPROVED ARCHITECTURAL REQUIREMENT / DOCUMENTATION ONLY. IMPLEMENTATION NOT AUTHORIZED.**

The owner extends ZM-018 with a mandatory requirement for multi-generation (recursive) compaction of conversations that have already been compacted.

The system must be able to compact older compacted conversations/summaries again, creating higher-generation compact representations for long-term context management. This must not delete, overwrite, flatten beyond recovery or make inaccessible any original messages, tool calls/results, attachments/references, earlier summaries or provider-native continuation artifacts.

Binding invariants:

1. **Canonical transcript is immutable under compaction.** Original conversation records remain fully available.
2. **Every compaction generation is retained.** New summaries are additive, immutable derived artifacts; they never overwrite earlier summaries.
3. **Recursive compaction is source-aware.** It must use prior structured summaries, their lineage/provenance, relevant original source segments, pinned facts, approved decisions, state transitions and newer raw turns. It must not merely summarize a summary repeatedly, compounding information loss.
4. **Traceability is mandatory.** Each snapshot records its generation, parent snapshot(s), exact source message/event references or ranges, hashes, compaction method/model/version, timestamp, coverage and validation status.
5. **Loss/integrity checks precede activation.** Missing/corrupt source material or uncertain coverage must prevent a false complete-compaction claim and preserve the last known-good active context.
6. **Two user-facing views are required:** compact view of the selected current generation and full chronological original history, with navigation from any summary to its source.
7. **Historical restoration is supported.** Users can inspect/open the original uncompacted conversation and continue from a historical point as a separate branch without overwriting the current branch. Reconstructing a provider request from local history must be distinguished from restoring an exact provider-side session.
8. **Old conversations can be re-compacted as maintenance.** This must not silently change a live conversation, interrupt in-flight turns/tools or replay MCP operations.
9. **Compaction itself deletes nothing.** Storage reclamation, retention expiry and user-requested deletion are separate policies and require separate design/owner approval.

Minimum future acceptance criteria are recorded in Section 15.8 of `docs/architecture/ZONE_CHAT_ARCHITECTURE.md`. These criteria are requirements, not a claim that tests or implementation exist.

This extends ZM-018 and does not change the approved Zone MCP execution order. Scope remains analysis and documentation only: no production code, tests, dependencies, package/runtime configuration, deployment, Host/Tunnel lifecycle or npm publication changes are authorized.

Binding architecture document: `docs/architecture/ZONE_CHAT_ARCHITECTURE.md`.


## ZM-020 - User-operated recovery of context-blocked official ChatGPT conversations - 2026-12-06

**STATUS: OWNER_APPROVED PRODUCT / ARCHITECTURAL REQUIREMENT / DOCUMENTATION ONLY. IMPLEMENTATION NOT AUTHORIZED.**

The owner approves the External Conversation Recovery workflow for the case where the official ChatGPT UI reports that a conversation has reached its context limit and the user can no longer send another message in that conversation.

The workflow is explicitly user-operated:
1. The user must save/export the current official ChatGPT conversation before opening a new conversation or switching workflows.
2. The user must verify that the saved artifact exists and contains the conversation content they intend to preserve.
3. The user then opens a new conversation and uses a dedicated Zone Chat UI action to import and compact the saved conversation.
4. Zone Chat stores the imported artifact and transcript locally as a separate immutable archive, labels the source as an external ChatGPT import, reports completeness limitations, creates a derived semantic snapshot and validates it before use.
5. The original imported material and all compaction generations remain preserved. Compaction does not delete or overwrite them.

**Mandatory onboarding requirement:** Installation / first-run setup must show a detailed actionable notice explaining that Zone MCP cannot monitor or intercept the official ChatGPT UI, cannot automatically detect its context-limit notice, and cannot retrieve hidden ChatGPT context. If the official conversation becomes blocked, the user is responsible for saving/exporting it and verifying the saved copy before opening a new conversation. The same guidance must remain available later from Help / Recovery.

**Mandatory UI requirement:** Zone Chat must provide a dedicated, clearly labelled "Import and compact conversation" action for selecting a saved conversation artifact, reviewing import completeness, preserving it locally and starting the recovery compaction workflow. This is separate from the ordinary manual compaction control for native Zone Chat conversations. The action does not compact or modify the blocked official ChatGPT conversation in place.

Imported visible conversation content cannot restore hidden system/developer instructions, private internal model state/reasoning, provider cache or unavailable metadata. The import must be labelled external and potentially incomplete. Unsupported, truncated, corrupt or partial imports must never be reported as complete recovery.

This decision extends ZM-018 and ZM-019. It does not change the approved Zone MCP execution order. Scope remains analysis and documentation only: no production code, tests, dependencies, package/runtime configuration, deployment, Host/Tunnel lifecycle or npm publication changes are authorized.

Binding architecture document: docs/architecture/ZONE_CHAT_ARCHITECTURE.md, Section 16.


## ZM-021 — RCommander public brand and technical rename — 2026-12-07

**OWNER APPROVED.** The public ChatGPT app/plugin and local AI platform name is **RCommander**. Exact spelling: one word, uppercase R and C. MCP remains the integration protocol, not the product identity.

Approved technical names: npm package rcommander (private, unpublished), global CLI rcommander, MCP server/service ID rcommander, GitHub repository berkcoff/rcommander, local checkout C:\Users\evgeny\rcommander, data root %LOCALAPPDATA%\RCommander, and launcher %USERPROFILE%\RCommander\Start-RCommander.ps1.

Existing %LOCALAPPDATA%\ZoneMCP data must be preserved and migrated atomically to %LOCALAPPDATA%\RCommander only after stopping the old Host/Tunnel Client and only when ACLs, known directory layout and absence of runtime/lock state are verified. Unknown entries or an existing destination block migration; no merge or deletion is allowed. Preserve setup journal, mcp.json, third-party MCP settings, Tunnel Client binaries/manifests, logs, cache, Prompts and Skills. Remove the old launcher only when it exactly matches the generated template; preserve modified/unrecognized files.

Persisted tunnel identifiers zone-mcp-local.yaml, zone-mcp-install-manifest.json and ZoneMCP-OpenAI-Tunnel-RuntimeKey remain compatibility identifiers until a separate safe profile/credential migration is implemented. Cursor import/export remains excluded; no new capabilities, services, scheduled tasks, startup persistence, privilege escalation or npm publication are authorized. Zone Stalker is unaffected.


Implementation update (2026-12-07): Windows returned EPERM for the atomic legacy-root rename on the owner environment. The implementation now falls back only on EPERM/EACCES/EBUSY to a Robocopy copy into a new protected RCommander root, reapplies and verifies ACLs on all entries, verifies the complete path/content SHA-256 manifest, and retains the old ZoneMCP root untouched as a rollback backup. No source deletion occurs.

Binding record: docs/architecture/OWNER_DECISION_RCOMMANDER_BRAND_2026-12-07.md.
## ZM-022 - Canonical RCommander managed storage root - 2026-12-07

**OWNER APPROVED.** The canonical Managed Data Root is %USERPROFILE%\.RCommander (C:\Users\evgeny\.RCommander on the current Windows profile). %LOCALAPPDATA%\.RCommander is explicitly not selected.

The MCP server configuration is %USERPROFILE%\.RCommander\config\mcp.json. Managed areas are config, components, state, logs, cache, prompts and skills. Prompts and Skills retain their existing catalog/item schemas and are stored inside this root.

Migration source is the active %LOCALAPPDATA%\RCommander root. If it is absent, %LOCALAPPDATA%\ZoneMCP is accepted as a legacy compatibility source. Migration is gated on stopped Host/Tunnel processes, absence of writer locks/runtime state, protected source ACLs and a recognized tree. Prefer atomic rename; on expected Windows sharing/permission failures only, use verified Robocopy copy fallback with full manifest, size, SHA-256 and ACL read-back. Preserve the source on copy fallback. Do not merge, overwrite unknown data or delete rollback backups automatically.

The parent UserProfile ACL must be protected and contain exactly three full-control allow entries: current user, SYSTEM and Builtin Administrators. The .RCommander root and all managed descendants keep the existing strict protected ACL policy.

Release gate: focused/full tests, build, smoke test, real migration, hash/ACL verification, Tunnel Client restart and live ChatGPT App verification must pass before raising the package version to 0.3.0 or publishing.

Binding record: docs/architecture/OWNER_DECISION_RCOMMANDER_STORAGE_ROOT_2026-12-07.md.


## ZM-026 - Owner-authorized RCommander 0.3.1 publication with migration evidence exception - 2026-12-08

**OWNER APPROVED.** The owner explicitly authorizes publishing the current RCommander product state and raising its version without waiting for recovery of the original ZM-022 migration manifest. This decision supersedes only the ZM-022 publication/version hold; it does not change the canonical storage-root design or migration safety requirements.

Release identity is **0.3.1** because the public GitHub tag v0.3.0 already exists and points to an earlier storage-migration commit. Do not move, delete or rewrite that tag. Publish the new release through GitHub commit/tag/release. The npm package remains private and must not be published to the public npm registry.

Evidence boundary: original migration source/destination full SHA-256 manifest and per-entry ACL read-back remain **NOT VERIFIED**. The legacy %LOCALAPPDATA%\ZoneMCP backup remains untouched. Current managed-storage health, root ACL inspection and post-migration Tunnel Client restart are recorded separately and must not be described as proof of the missing historical migration evidence. No repeat migration, merge, overwrite or backup deletion is authorized by this release exception.

All normal release engineering checks still apply: update canonical version metadata, update current documentation, repair stale version assertions/references, run typecheck, full tests, build and smoke, verify runtime health, create a new immutable v0.3.1 tag and publish the GitHub Release.

## ZM-023 - MCP Bridge and Go tunnel-client catalog synchronization - 2026-12-07

**STATUS: OWNER_APPROVED ARCHITECTURAL DIRECTION; TECHNICAL CONTRACT DOCUMENTED; PRODUCTION IMPLEMENTATION NOT AUTHORIZED.**

The owner approves the architecture direction of a Node.js / TypeScript MCP Bridge based on the existing RCommander MCP Manager, together with a separate correction to the Go tunnel-client's actual working stdio session.

Binding architecture:
- Bridge is a distinct logical subsystem responsible for upstream MCP connections, subscriptions, complete catalog snapshots, aggregation and tool-call routing.
- RCommander Host remains the canonical configuration and lifecycle owner and remains the MCP Server connected to OpenAI Secure MCP Tunnel.
- The production tunnel-client connects to Host over stdio. If Bridge is extracted into a separate process, Host remains between tunnel-client and Bridge: Host connects to Bridge as an MCP client, mirrors the Bridge catalog into its own MCP Server, and publishes Host-side tools/list_changed.
- There are two distinct subscription hops: local MCP servers -> Bridge, and remote MCP client -> Host through Go tunnel-client (which transparently forwards the subscription stream).
- Go tunnel-client must transparently forward remote-initiated subscriptions/listen on the actual working stdio path, support concurrent ordinary requests through a generation-scoped raw JSON-RPC multiplexer, and relay notifications through the control plane. The remote MCP client owns tools/list refresh and its catalog.
- The existing src/mcp-manager.ts is the starting point. Do not create a parallel independent MCP Manager or a second mcp.json configuration writer.
- Node.js / TypeScript is the approved Bridge technology.
- A separate Bridge OS process is conditional on demonstrated isolation, independent lifecycle, multiple-consumer, reuse or operational/security requirements. It is not required merely to implement subscriptions.

The implementation contract, component boundaries, data models, sequencing, failure semantics, test matrix and open source-verification gates are recorded in docs/architecture/ADR_MCP_BRIDGE_AND_GO_TUNNEL_CLIENT_2026-12-07.md.

This decision authorizes architecture and documentation only. It does not authorize production source/test/dependency changes, runtime configuration changes, process restarts, deployment or publication. The exact downstream tunnel catalog-publication mechanism remains a mandatory source/integration verification gate; no claim of remote live catalog refresh is made until proven.


## ZM-024 - ChatGPT access to local MCP servers through RCommander - 2026-12-08

**STATUS: OWNER_APPROVED PRODUCT ARCHITECTURE AND SCOPE CORRECTION.**

The primary product objective is to let ChatGPT discover and invoke tools supplied by MCP servers running on the user's local PC through the RCommander MCP endpoint and the configured MCP connection / Secure Tunnel, and receive their results.

Binding architecture:
- End-to-end product path: ChatGPT -> MCP connection / Secure Tunnel -> RCommander Host -> MCP Manager / MCP Bridge -> configured local MCP server -> result back to ChatGPT.
- Host remains the authoritative MCP Server endpoint connected to the external tunnel.
- Manager owns upstream configuration, validation/persistence, credentials, transport construction, process identity and lifecycle.
- Bridge is an internal Node.js / TypeScript subsystem. It owns upstream MCP sessions, catalog discovery/aggregation, refresh and routing. It is not a separate product objective.
- Host projects Bridge's aggregate catalog into its own MCP tool registry and routes calls through Bridge to the correct upstream server.
- Filesystem, Git and other MCP servers are examples only, not an exhaustive list or hard-coded product boundary.
- The existing external Secure Tunnel / tunnel-client is a transport dependency. **No new Go development is in project scope.** Do not create a Go workstream, locate a Go source checkout as the next phase, or modify Go source as part of this project.
- If external transport behavior is limited, first assess whether the limitation blocks basic ChatGPT discovery/invocation/results; assess Node.js/TypeScript Host/Bridge alternatives; otherwise document the limitation and its impact. Do not silently expand scope.
- Dynamic catalog notification propagation is a distinct advanced behavior. It must not displace or become confused with the primary acceptance criterion: ChatGPT can invoke a tool from a configured local MCP server and receive its result.
- A separate Bridge process is deferred and requires concrete evidence; the current implementation is in-process.

Implementation/status correction:
- B0 protocol/SDK verification: COMPLETE.
- B1 Node.js/TypeScript Bridge Core: COMPLETE in the working tree.
- B2 Host integration and atomic catalog projection: COMPLETE in the working tree.
- P1 real product end-to-end test (ChatGPT discovers and invokes a real configured local upstream MCP tool through the actual connection and receives its result): COMPLETE / LIVE VERIFIED 2026-12-08.
- P2 dynamic catalog notifications, long-lived subscriptions, cancellation and reconnect across the external transport: OPEN / assess existing dependency capability; no Go implementation phase.
- P3 separate-process extraction: DEFERRED.

The canonical integrated architecture and current implementation description is docs/architecture/CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md. Detailed B1/B2 contracts and test evidence remain in their existing stage documents.

This decision supersedes the Go-development requirement and B3/B4 sequence in the earlier ZM-023 wording. It does not erase the historical technical investigation or claim that external tunnel behavior has been verified. B1/B2 local test success is not a substitute for P1 live product acceptance.

P1 acceptance update (2026-12-08): COMPLETE / LIVE VERIFIED. Through the actual ChatGPT MCP connection and Secure MCP Tunnel, ChatGPT queried the configured Playwright upstream catalog and invoked browser_tabs through the stable powershell_execute gateway; the upstream result returned to ChatGPT. Exact evidence is recorded in docs/specifications/CHATGPT_FROZEN_CATALOG_GATEWAY.md. P2 external notification/subscription/cancellation/reconnect behavior remains OPEN.

## ZM-025 - RCommander-managed MCP server startup and shutdown lifecycle - 2026-12-08

**OWNER APPROVED AND IMPLEMENTED.**

%USERPROFILE%\.RCommander\config\mcp.json is the authoritative configuration for RCommander-managed MCP servers.

- On RCommander Host startup, every configured entry with enabled=true is started automatically. Entries with enabled=false are skipped.
- Startup attempts are independent: one unavailable upstream is logged with its server ID and safe error code and does not prevent other enabled servers from starting.
- On Host shutdown, in-flight startup is cancelled and settled before registered cleanup closes managed upstream transports and verifies owned stdio process identities.
- Restart is an ordinary RCommander Host/Tunnel Client process restart. No separate per-server restart workflow or mcp.json rewrite is required; the new Host instance reads the same configuration and starts enabled entries.
- No external Tunnel Client profile, configuration, binary or source was changed. No package installation, Windows service, scheduled task or OS startup persistence was added.

Live acceptance on 2026-12-08: after restart, all 7 enabled entries were running with healthy Host projection. After stop, all 7 previously observed upstream PIDs were absent. After start, all 7 entries were running again. Typecheck, build and 18 focused lifecycle/manager tests passed. Subsequent full repository regression passed: all 36 test files executed; 231 tests passed, 4 skipped, 0 failed.


## RCD-CP-01 - Windows + Ubuntu cross-platform product requirement - 2026-12-23

**OWNER APPROVED — ARCHITECTURAL REQUIREMENT; SOURCE IMPLEMENTATION NOT AUTHORIZED BY THIS RECORD.**

RCommander is one cross-platform product. During installation, startup and diagnostics it must automatically detect the current OS and CPU architecture and select the appropriate platform implementation. The user must not choose an OS-specific product mode or launcher for routine use. The common TypeScript/Node.js Core and product-level CLI contract are shared; native launchers, packages and platform adapters may differ internally.

**Current scope:**
- Windows: in scope; retain native Windows acceptance.
- Ubuntu Linux: in scope; current reference environment Ubuntu 26.04.1 LTS x86_64.
- Other Linux distributions: not committed until the Windows + Ubuntu baseline is established.
- macOS: explicitly excluded/deferred because no test environment is available. No macOS code, package, tests or support promise is included.

Platform-specific services must be isolated behind explicit interfaces/adapters. OS detection alone is insufficient: capability detection is required for Linux differences such as secret storage, desktop session, service manager, permissions and installed utilities. Security guarantees must not be weakened to achieve nominal portability. Windows ACL/DPAPI/Credential Manager behavior requires a separately designed and tested Linux equivalent.

The source-level audit identified blockers in protected storage, path/security validation, CLI and Host supervision, MCP stdio executable resolution and credential lookup, postinstall launcher generation, process/resource/desktop/package-management tools, and Secure MCP Tunnel Client lifecycle. Linux support for the official Secure MCP Tunnel Client is not established by this decision or by a successful Node.js build.

Binding documents:
- docs/architecture/RCOMMANDER_CROSS_PLATFORM_ARCHITECTURE_REQUIREMENTS_2026-12-23.md
- docs/architecture/RCOMMANDER_WINDOWS_UBUNTU_CROSS_PLATFORM_AUDIT_2026-12-23.md

The audit is source-level and does not constitute Linux acceptance, a complete security audit or Windows re-certification. No source, test, dependency, runtime configuration or release changes are authorized by this decision alone.


## RCD-CP-02 - Platform foundation contracts - 2026-12-23

**DESIGN PROPOSAL PREPARED — OWNER REVIEW REQUIRED BEFORE IMPLEMENTATION.**

The Ubuntu cross-platform workstream is isolated on branch feature/ubuntu-cross-platform. The first contract design covers:
1. Platform Detection: centralized OS/architecture identity and side-effect-free capability detection.
2. Storage & Security: neutral per-user storage contract with retained Windows SID/ACL implementation and a Linux ownership/permissions/symlink/TOCTOU security contract.
3. Secret Provider: neutral versioned secret-reference contract with the existing Windows Credential Manager behavior behind an adapter; Linux backend deliberately not selected.

Design document: docs/architecture/RCOMMANDER_PLATFORM_FOUNDATION_CONTRACTS_2026-12-23.md.

The design is not source implementation. Linux secret storage, final XDG data-root location, headless behavior, exact Linux threat model and migration policy remain open for owner review. No plaintext fallback is permitted by the proposal. Existing Windows behavior must be retained and regression-tested.

Next gate: owner reviews the proposed contracts and resolves the explicit acceptance questions in section 7 of the design document. No code, dependency or credential migration work starts before that gate.


## RCD-CP-03 — Approved platform foundation baseline — 2026-12-23

**OWNER APPROVED / CONTRACT BASELINE CLOSED / IMPLEMENTATION AUTHORIZED IN ISOLATED SLICES.**

RCommander remains one product with a shared TypeScript/Node.js Core and automatically selected platform adapters.

**Supported platform baseline:**
- Windows 10 version 22H2 (build 19045) and newer, including Windows 11.
- Ubuntu 26.04.1 LTS x86_64 as the initial Linux reference.
- Other Linux distributions/architectures remain deferred.
- macOS remains excluded/deferred.

**Linux data layout:** XDG Base Directory Specification. Configuration uses XDG_CONFIG_HOME (default ~/.config), durable application data uses XDG_DATA_HOME (default ~/.local/share), mutable state/logs use XDG_STATE_HOME (default ~/.local/state), cache uses XDG_CACHE_HOME (default ~/.cache), and ephemeral IPC may use XDG_RUNTIME_DIR only after ownership and mode verification. Windows retains its existing Known Folder/Local AppData layout.

**Linux secrets:** Freedesktop Secret Service API via secret-tool/libsecret-tools, with a compatible provider such as GNOME Keyring or KWallet when its Secret Service interface is enabled. No provider installation or wallet reconfiguration without user authorization. No plaintext, environment-file, shell-profile or embedded-key encrypted-file fallback.

**Headless/SSH:** supported when the process has access to the correct user D-Bus session, a Secret Service provider is available, and the required collection is unlocked (or an approved prompt can be completed). Otherwise secret-dependent operations fail closed; non-secret-dependent features remain available.

**Security baseline:** private Linux directories 0700 and files 0600, effective-UID ownership verification, path-component/link/race defenses and fail-closed behavior. These are not a claim of protection against root, same-UID malicious processes or a compromised user session.

**Windows compatibility:** existing SID-aware ACL, reparse-point, Local AppData, Credential Manager and legacy credential-target behavior must be retained behind the Windows adapter. No implicit data/credential migration or rename is authorized.

Binding contract and compatibility records:
- docs/architecture/RCOMMANDER_PLATFORM_FOUNDATION_CONTRACTS_2026-12-23.md
- docs/architecture/RCOMMANDER_PLATFORM_FOUNDATION_WINDOWS_COMPATIBILITY_REVIEW_2026-12-23.md

The compatibility review is static source inspection only. Native Windows regression is still required. Implementation order: Platform Detection/path resolution; Linux ProtectedStorage; SecretProvider with Windows parity then Linux Secret Service; caller migration; full Ubuntu + Windows CI. Do not merge to main until both platform test suites pass.
