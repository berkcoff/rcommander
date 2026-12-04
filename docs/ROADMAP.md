# Zone MCP — Roadmap and Delivery Gates

Status: Stage 0 and Stage 1 are complete. Stage 2 Security Engine foundations are implemented; T2 loopback Streamable HTTP host is implemented while OAuth provider selection, local activation/approval and OS-boundary integration gates remain open. Only system_info is registered; no operating-system access tools are enabled.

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
**Status: FOUNDATION IMPLEMENTED; SECURITY INTEGRATION GATES OPEN.**
- Implemented strict Zod config schema, deny-by-default policy engine and capability profiles.
- Implemented Windows path preflight guard with canonical/real-path containment and symlink escape checks.
- Implemented fixed command-profile validation; no shell or process execution.
- Implemented scope-bound one-time approval broker with deny-only default channel and single-use broker proof.
- Implemented redaction, JSONL audit hash chain, fail-closed audit handling, concurrency and rate-limiter primitives.
- Added central SecurityEngine orchestration and negative tests.
- No OS-access tools are registered; only system_info remains exposed.
- Implementation record: `docs/security/STAGE2_IMPLEMENTATION.md`.
**Open exit gates:** trusted local approval UX that displays the exact target/effects from a trusted plan; authenticated principal boundary; handle-level TOCTOU protection; verified Windows ACLs; audit retention/locking/durability; limiter integration; Windows 11 validation; security review.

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

## OAuth integration gate — ZM-013

**Status: PROTOCOL APPROVED; PROVIDER NOT SELECTED; IMPLEMENTATION BLOCKED ON PROVIDER.**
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

## OD-AUTH-01 — OAuth provider and ChatGPT identity

**Status: OPEN — protocol research updated; eligibility and identity-only scope unresolved.**
- ZM-013 covers ChatGPT-to-MCP Resource Server access-token validation; ZM-014 covers local Sign in with ChatGPT account pairing. These are separate OAuth/OIDC flows with distinct audiences and purposes.
- OpenAI's documented open-source/local Sign in with ChatGPT flow uses dynamic client registration, PKCE S256, state/nonce, a stable host ID, and an HTTP loopback callback bound to `127.0.0.1`.
- No static public IP, public DNS, public HTTPS callback, router port forwarding or inbound Home-PC port is required by that documented local callback flow. The app needs outbound HTTPS to OpenAI endpoints. Secure MCP Tunnel separately needs outbound HTTPS to `api.openai.com:443` and local reachability to the MCP endpoint.
- The current GitHub repository is private. Confirm project eligibility and whether identity-only scopes (`openid profile email`) are available without ChatGPT plan-usage scopes. If not, return to the owner; do not request additional plan permissions as a workaround.
- Do not label an external Microsoft/Google/GitHub identity as a ChatGPT identity. Validate the OpenAI ID token signature/JWKS, issuer, audience, expiry and nonce; bind by issuer + subject + issued client ID.
- Research record: `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`. No OAuth route, callback listener, browser UI, credential storage or token verifier is implemented.

## Progress reporting

Each stage records: baseline commit, scope, files changed, tests run, evidence, known risks, deviations, owner decisions and next gate. Do not mark a stage complete based only on documentation or code compilation.


## Stage 2 design follow-up — local activation handoff
**Status: DESIGN DOCUMENTED; IMPLEMENTATION NOT STARTED OR AUTHORIZED BY THIS DESIGN.**
- Added docs/security/LOCAL_ACTIVATION_IPC_DESIGN.md covering PowerShell handoff, host-instance binding, candidate Named Pipe IPC, challenge-response, the three ZM-012 modes, revocation, session lifecycle, audit, failure handling and threat tests.
- The already-connected-but-unactivated ChatGPT host is an explicit target: local activation must reach that exact host or fail safely. It must not activate a different process.
- The current stdio server does not provide automatic attachability. A supervised long-running host topology and MCP/tunnel session mapping must be resolved before promising seamless activation.
- Named Pipes and DPAPI CurrentUser remain candidates subject to implementation/security review, not final technology selections.
- No launcher, IPC, approval UI, persistent consent storage, activation code, or OS capability was implemented. Only system_info remains registered; all OS capabilities remain disabled.


## OD-ACT-01 — long-lived Host topology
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
