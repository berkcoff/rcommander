> **CURRENT-DIRECTION NOTICE (2026-12-05).** This document contains design material from an earlier local Activation Broker and/or Remote Device/Relay proposal. Those parts are historical and superseded. Current product direction is direct ChatGPT-to-local RCommander connectivity through OpenAI Secure MCP Tunnel, with no RCommander-operated cloud Relay or hosted backend. Local ZM-012 consent modes and the former Activation Broker/Named Pipe owner handoff are cancelled. Do not implement old Relay, account, identity-provider, device-enrollment or consent requirements from this document. Use `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` for current boundaries; local Host lifecycle and HTTP-versus-stdio binding remain open.

# RCommander — npm Package, CLI and First-Run Setup Specification

Document role: canonical user-facing package/setup contract. Product/distribution requirements live in `USER_DISTRIBUTION_AND_SETUP.md`; implementation-level CLI/storage details live in `CLI_AND_SETUP_IMPLEMENTATION_DESIGN.md`; transport alternatives are evaluated in `STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`.

Status: **PROPOSED TECHNICAL SPECIFICATION; DOCUMENTATION ONLY.** The product distribution direction is owner-approved. Package metadata, CLI surface, wizard behavior and implementation details in this document are proposals until separately reviewed. No production implementation, npm publication, tunnel provisioning, tunnel-client installation, OAuth implementation, ChatGPT app/UI, Launcher/IPC or OS capability is authorized here.

Scope note: **component updates are explicitly deferred** until a working prototype exists. This specification covers initial package invocation, first-run setup, dependency detection, tunnel-client acquisition/verification design and operational diagnostics only. It does not define or authorize package updates, tunnel-client updates, configuration migrations, automatic update checks, rollback, or data-schema migration tooling.

## 1. Product and delivery model

RCommander is delivered as two coordinated components:

1. A Windows Node.js package containing the RCommander CLI, Host/server code, and any optional Apps SDK / MCP Apps UI resources.
2. The user's own ChatGPT custom MCP connection, created through the supported ChatGPT custom MCP flow and directed through the user's own Secure MCP Tunnel.

The npm package is not itself uploaded to ChatGPT. Optional ChatGPT UI resources are served by the RCommander server and rendered by ChatGPT. The shared ChatGPT app catalog is not a required distribution channel.

The package manager controls package/cache placement. The setup wizard must not present a conventional Windows application installation-directory picker. Durable user configuration, state and logs must be outside npm's transient package cache.

## 2. Current repository baseline (FACT; inspected 2026-12-05)

The repository is currently a development package, not a publishable release:

- `package.json.name`: `rcommander`.
- `package.json.version`: `0.1.0`.
- `private`: `true`.
- `type`: `module`.
- `engines.node`: `>=20`.
- No `bin` entry is declared.
- Existing scripts (`build`, `typecheck`, `test`, `smoke`, `start:http`, `check`) are development workflows.
- TypeScript output is produced by `tsc`; MCP SDK v2 packages are pinned in dependencies.

These are repository facts, not release decisions. In particular, do not remove `private: true`, change the engine floor, add a CLI entry, or publish the package as part of this documentation task.

## 3. Proposed package structure

The eventual published tarball should contain only runtime-required files, for example:

```text
package.json
README.md
LICENSE
CHANGELOG.md                 # only when release process is approved
 dist/
   cli.js                     # CLI entry point
   host/                      # Host and MCP runtime
   security/                  # runtime Security Engine
   setup/                     # wizard orchestration and checks
   tunnel/                    # tunnel-client detection/profile validation
   chatgpt/                   # setup guidance and optional app resources
   assets/                    # optional Apps SDK / MCP Apps UI assets
```

The exact source/output layout is an implementation choice. The package must not ship development-only tests, local credentials, `.env` files, repository state, user logs, temporary tunnel profiles, or unneeded source maps. UI assets, if added, must be packaged as server-served resources; they are not a separate ChatGPT upload.

### 3.1 package.json release shape (illustrative, not a patch)

```json
{
  "name": "rcommander",
  "version": "0.1.0",
  "private": false,
  "type": "module",
  "engines": {
    "node": "<release-supported range to be decided>"
  },
  "bin": {
    "rcommander": "./dist/cli.js"
  },
  "files": [
    "dist/**",
    "README.md",
    "LICENSE"
  ]
}
```

This is a shape example only. `private: false` is not approved for implementation; the actual current package remains private. The final Node.js engine range must be selected against the supported Node.js release lines and all runtime dependencies at release time, not copied blindly from the development machine. The CLI entry must have a valid Node shebang, be executable in npm's supported Windows invocation paths, and avoid shell-specific assumptions.

## 4. Runtime prerequisites and environment checks

The first-run CLI must inspect, not silently modify, the machine before setup:

- Windows version and process architecture;
- Node.js executable, version and architecture;
- npm availability/version and package invocation context;
- write access to the selected per-user data directory;
- loopback availability and chosen local endpoint port;
- outbound HTTPS/DNS reachability required by the documented OpenAI services;
- presence/version/architecture of official `tunnel-client`, if already installed;
- access to the intended ChatGPT workspace and OpenAI Platform organization only through user-guided checks, not by guessing account identity.

The final supported Node/npm version range is OPEN. The current repository floor (`>=20`) is only a development baseline and must not automatically become the public support promise. The wizard may explain how to obtain a supported Node.js release, but must not silently install runtimes, elevate privileges, change PATH, or replace an existing Node installation.

If a prerequisite is missing or unsupported, return a precise diagnostic and a safe next action. Do not continue into a partially functional setup while reporting success.

## 5. CLI command contract

Proposed executable: `rcommander`.

First-run invocation:

```powershell
npx --yes rcommander@<version> setup
```

Proposed command surface:

| Command | Responsibility | Scope |
|---|---|---|
| `rcommander setup` | Run or resume first-run wizard | Initial configuration only |
| `rcommander doctor` | Run read-only prerequisite and component checks | Diagnostics |
| `rcommander status` | Show Host, tunnel and authorization readiness states | Read-only |
| `rcommander host start` | Start the canonical Host through the approved supervisor | Runtime lifecycle; not implemented |
| `rcommander host stop` | Request graceful stop of the canonical Host | Runtime lifecycle; not implemented |
| `rcommander tunnel doctor` | Check official tunnel-client presence, version, architecture and profile validity | Read-only |
| `rcommander tunnel setup` | Guide user through acquiring/verifying the official client and configuring a profile | Initial setup only; provisioning remains user-controlled |
| `rcommander tunnel start` | Start the configured tunnel-client profile | Runtime lifecycle; blocked until endpoint security gates close |
| `rcommander config show` | Display non-secret configuration with sensitive values redacted | Read-only |
| `rcommander version` | Display CLI/package and detected component versions | Read-only |

No `update`, `upgrade`, `migrate`, `rollback`, background update checker, or automatic update behavior is specified in this prototype phase. Do not expose commands that imply those features exist.

### 5.1 CLI behavior contract

- Commands must be deterministic and have documented exit codes.
- `--help` and `version` must work without creating user state or contacting external services.
- `doctor` and `status` must be read-only; they must not install software, create a tunnel, rotate credentials, activate the Host or change policy.
- `setup` must be resumable and idempotent at completed checkpoints.
- `--non-interactive` may perform diagnostics and validate supplied non-secret settings, but must stop when a human decision, browser login, credential entry or local owner approval is required.
- Never accept secrets as ordinary command-line arguments. Command lines can be captured in process listings, shell history and diagnostics.
- Never print credentials, authorization codes, tokens, private keys or full secret-bearing tunnel configuration.
- Do not use `shell: true` or construct arbitrary shell command strings for subprocess execution. Use fixed executable paths and argument arrays after validation.
- Do not request administrator elevation by default.

### 5.2 Error and exit-code model

Proposed stable exit classes:

| Code | Meaning |
|---:|---|
| 0 | Requested command completed successfully |
| 1 | Unexpected internal error |
| 2 | Invalid command or argument |
| 3 | Unsupported/missing prerequisite |
| 4 | User action required or setup paused safely |
| 5 | Security/policy gate blocked the operation |
| 6 | External service or network unavailable |
| 7 | Local component unhealthy or inconsistent state |
| 8 | Integrity/checksum/signature verification failed |

The CLI must print a short actionable message and a stable machine-readable error identifier. Full stack traces belong only in appropriately redacted local diagnostics, not routine terminal output.

## 6. First-run wizard state machine

The wizard is a sequence of durable checkpoints. It must distinguish completed, pending, blocked and failed steps, and resume without repeating completed non-secret work.

```text
NOT_STARTED
  -> PREFLIGHT
  -> NODE_RUNTIME_READY
  -> PACKAGE_CONTEXT_READY
  -> USER_DATA_READY
  -> HOST_CONFIGURED
  -> TUNNEL_CLIENT_VERIFIED
  -> TUNNEL_PROFILE_CONFIGURED
  -> CHATGPT_CONNECTION_GUIDED
  -> CHATGPT_CAPABILITY_SETTINGS_GUIDED
  -> LOCAL_ACTIVATION_PENDING
  -> DIAGNOSTIC_REVIEW
  -> SETUP_COMPLETE
```

Any step may instead transition to `NEEDS_USER_ACTION`, `BLOCKED`, `UNAVAILABLE` or `ERROR`. These are explicit outcomes, not successful completion states. The state machine must not skip a security gate because a later transport step appears healthy.

### 6.1 Step definitions

1. **Preflight** — identify OS/architecture, Node/npm, package context, data-directory permissions, network prerequisites and existing RCommander installation state. Read-only.
2. **Node runtime ready** — verify the release-supported Node/npm range. If incompatible, explain the required user action; do not silently install or replace Node.
3. **Package context ready** — identify the active package invocation and version. Do not assume npx cache is a durable application directory.
4. **User data ready** — create only the approved per-user directories with restrictive permissions; do not create credentials or grant capabilities.
5. **Host configured** — validate the initial local configuration and endpoint choices. Host must remain unactivated. This checkpoint does not authorize tunnel forwarding.
6. **Tunnel-client verified** — locate an existing official client or guide the user to the official release. Verify platform/architecture and published checksum before execution. If provenance/checksum cannot be verified, block.
7. **Tunnel profile configured** — guide the user through the named profile and local endpoint. The user provisions the Platform tunnel and restricted runtime credential in the official Platform UI. The wizard must not request broad admin credentials or assume it can create resources automatically.
8. **ChatGPT connection guided** — explain how to add the user's own custom MCP connection and select the workspace-associated Tunnel. The wizard must not claim it created the ChatGPT connection unless an officially supported API actually performed and verified that action.
9. **ChatGPT capability settings guided** — direct the user to the connected RCommander plugin settings in ChatGPT to enable/disable supported categories. The local wizard does not select, mirror or persist those categories and cannot treat ChatGPT settings as Windows authorization.
10. **Local owner consent pending** — explain that the user invokes the installed RCommander npm module/CLI locally. The local flow selects one of the three ZM-012 modes only when a fresh owner choice is required; verified persistent-consent recovery follows OD-ACT-02/07 and does not require a new interactive mode selection.
11. **Diagnostic review** — display each independent readiness state and any remaining blockers.
12. **Setup complete** — allowed only when all required setup tasks are verified. It does not imply any OS capability has been enabled.

### 6.2 Readiness dimensions

Never collapse readiness into one `connected` boolean. Report independently:

- Node/npm runtime compatible;
- package invocation and runtime files valid;
- user data directory usable;
- Host configured, running and healthy;
- local endpoint authenticated and reachable;
- tunnel-client present and integrity-verified;
- tunnel profile valid;
- tunnel connected/healthy;
- ChatGPT custom MCP connection configured;
- harmless diagnostic tool discoverable/callable;
- OAuth Resource Server authentication configured and verified;
- ChatGPT identity pairing verified, if supported and enabled;
- local owner activation state;
- ChatGPT plugin capability settings reviewed by the user (the local CLI does not own or mirror these settings).

A state may be `READY`, `NOT_CONFIGURED`, `NEEDS_USER_ACTION`, `BLOCKED`, `UNAVAILABLE`, `ERROR` or `NOT_VERIFIED`. Report evidence and timestamp for checks where useful. A transport connection is not proof of identity, owner presence or Windows authorization.

## 7. tunnel-client acquisition and verification (initial setup only)

This section covers first-time detection/acquisition and integrity verification, not updates.

- Prefer the official OpenAI Platform download flow or official `openai/tunnel-client` release page.
- Select the exact Windows architecture (amd64/x64 or arm64) based on detected OS/process architecture and documented compatibility.
- Verify the downloaded archive/binary against the checksum manifest obtained from the same official release context. If signature/provenance verification is available, verify it as an additional control.
- Download to a dedicated temporary directory, verify before extraction or execution, reject path traversal in archive entries, and move only the verified binary to the approved application data/bin location.
- Record source URL, release identifier, architecture, expected checksum, actual checksum, verification result and timestamp. Do not record credentials.
- Do not silently execute an unverified binary or fall back to a similarly named third-party package.
- Do not embed a tunnel-client binary in the npm package unless a later explicit packaging/security review approves that model.
- Do not create the Platform tunnel or API key automatically as an assumed capability. The user or Platform administrator provisions these resources. Runtime credentials must use a later-approved secure input/storage flow; do not place them in command arguments, logs, source control or ordinary plaintext config.
- `tunnel-client doctor --profile <name> --explain` may be invoked only after the profile is configured and the command arguments are validated. Doctor output must be redacted before storage/display.

**Security blocker:** the current RCommander HTTP endpoint is a loopback-only development endpoint without OAuth Resource Server verification or local endpoint authentication. It must not be forwarded through Secure MCP Tunnel until the relevant authentication and Host trust gates are implemented and reviewed. Tunnel-client acquisition/checksum research does not authorize a live tunnel connection.

## 8. Configuration and per-user data model

Proposed Windows root:

```text
%LOCALAPPDATA%\\RCommander\\
  config\\
    config.json
  state\\
    setup-state.json
    installation.json
  logs\\
  cache\\
  bin\\
    tunnel-client\\
  temp\\
```

This is a proposal and must be checked against Windows ACL behavior during implementation. Do not store durable data under npm's cache or inside the repository checkout.

Configuration principles:

- Store only non-secret local runtime settings in ordinary JSON: schema version, selected local port, non-secret profile names and paths/identifiers. Do not store or mirror ChatGPT plugin capability-category selections.
- Store secret references/credential handles, not secret values, in ordinary configuration.
- Never persist OAuth authorization codes, access/refresh tokens, tunnel runtime keys or private keys in logs, shell history, command-line arguments or repository files.
- A supported Windows secret store (DPAPI CurrentUser and/or Credential Manager) remains a design choice requiring a dedicated security review. Do not claim that either is already implemented.
- Apply restrictive per-user ACLs to config, state, logs and binary directories. Verify ACLs rather than assuming LocalAppData is sufficient protection.
- Redact secrets and personal identifiers from diagnostic bundles; require explicit user action before exporting diagnostics.
- Keep audit records separate from disposable cache and do not silently delete them during setup recovery.

A first-prototype config may carry a schema identifier/version so it can reject unknown or malformed data. **Schema migrations and automatic config upgrades are deferred** with the broader component-update work. During this phase, incompatible or malformed configuration must be preserved and reported; do not rewrite it automatically.

## 9. Interrupted setup and recovery

The wizard must be restart-safe without introducing an update/migration subsystem:

- Persist a small setup journal after each completed non-secret checkpoint.
- Record step ID, status, timestamp, non-secret inputs/outputs and a correlation ID. Never store credentials, tokens or authorization codes in the journal.
- On restart, revalidate the external fact represented by a checkpoint before trusting it (for example, recheck that a binary still exists and its checksum still matches).
- Repeat safe idempotent steps; do not repeat external side effects blindly.
- If a Platform tunnel was created manually but the wizard did not record it, ask the user to select/enter the existing tunnel ID rather than create another one.
- If a secret-entry step is interrupted, treat the secret as not saved unless the secure store confirms successful persistence. Ask the user to enter it again through the protected input path.
- If binary verification fails or a download is incomplete, quarantine/delete only the wizard's own temporary file after confirming its exact path; never overwrite unrelated files.
- If configuration is malformed or an unknown schema is encountered, preserve the original file, block dependent setup steps and provide a recovery report. Do not silently reset it.
- A `setup --resume` option may be provided; plain `setup` should also detect and offer safe continuation.
- Recovery must not activate the Host, widen allowlists, restore consent, or bypass a security gate.

## 10. ChatGPT connection and Apps SDK packaging boundary

The npm package may include server-side Apps SDK / MCP Apps UI resources when those are implemented. The user still creates their own ChatGPT custom MCP connection using the supported ChatGPT interface and their workspace-associated Secure MCP Tunnel.

The wizard may provide precise instructions and validate what can be checked locally. It must not claim that a local package upload creates a ChatGPT app, and must not require public App Directory publication for the intended private custom-connection workflow.

Plan/workspace support and Platform permissions must be checked against current official OpenAI documentation at the time of implementation/release. Do not hard-code current plan availability as a permanent product rule.

## 11. Mandatory security invariants and blocked dependencies

- One authoritative long-lived Host per installation/user, per OD-ACT-01.
- Host starts unactivated/recovery-pending; only verified persistent-consent recovery under OD-ACT-02/07 or a verified local npm-module/CLI owner-consent handoff can establish authorization.
- ChatGPT login, tunnel connection, MCP initialize/discovery, health checks and reconnects never activate Windows access.
- The tunnel is transport only; its runtime API key is not end-user identity or owner consent.
- Security Engine remains deny-by-default; setup selections cannot expand beyond implemented allowlists or capability release gates.
- No public inbound listener or router port forwarding is part of the default private deployment.
- Local endpoint authentication and OAuth Resource Server validation must be completed before forwarding the HTTP endpoint through Secure MCP Tunnel.
- OD-AUTH-01 remains open; ZM-013 Resource Server authentication and ZM-014 Sign in with ChatGPT identity pairing are separate flows.
- Host supervisor, Activation Broker/IPC, installed npm-module/CLI controller integration and ZM-012 implementation remain separately gated.
- Secret storage and the exact local endpoint credential mechanism remain unresolved security decisions.
- Only `system_info` is currently registered; all OS capabilities remain disabled.

## 12. Release-readiness checklist (future gate; no publication authorized)

Before a first public npm release, a separate release review must verify at minimum:

- package name ownership/availability, licensing, README, support policy and versioning;
- final Node.js/npm support matrix and Windows architecture coverage;
- reviewed `bin` entry and Windows `npx` invocation behavior;
- `npm pack --dry-run` contents contain only intended runtime files;
- clean install/invocation tests on supported Windows environments;
- no secrets, local config, logs, tests or development artifacts in the tarball;
- reproducible build and dependency/license/security review;
- package provenance/signing and npm account publishing protections, including 2FA where supported;
- safe CLI subprocess handling, output redaction, stable exit codes and negative tests;
- setup resume/recovery and malformed-state tests;
- tunnel-client official-source and checksum verification tests;
- OAuth Resource Server and local endpoint authentication gates closed before any live tunnel forwarding;
- Host supervisor, exact-instance activation and local owner authorization gates closed before protected operations;
- ChatGPT plan/workspace and Platform tunnel prerequisites verified against current official documentation;
- explicit Owner approval for the specific release scope.

Passing a checklist item does not itself authorize publication or OS capability activation. A separate owner authorization is required.

## 13. Deferred by explicit scope boundary

Until a working prototype exists, defer all component-update work:

- npm package update/upgrade commands and automatic update checks;
- tunnel-client update/download-refresh behavior and update policy;
- configuration migration tooling and automatic schema upgrades;
- consent/policy migration, rollback and cross-version state compatibility;
- automatic update scheduling, update notifications and unattended replacement.

The current task defines only the initial installation/setup model and read-only diagnostics. Do not expand it into update engineering.

## 14. Decision status

**OWNER APPROVED:** two-part product distribution direction; Node.js/npm-managed package location; user's own ChatGPT custom MCP connection; guided setup; capability categories configured exclusively in ChatGPT plugin settings; separate local ZM-012 owner consent; normal installed npm-module/CLI launch as owner intent.

**PROPOSED HERE:** package file layout, provisional `rcommander` bin name, command surface, wizard checkpoints, readiness states, data-directory layout, setup journal, exit codes and release checklist.

**OPEN:** exact npm publication scope/name availability; Node/npm support matrix; final package entry/output layout; Windows secret store; exact user-data ACLs; tunnel-client release acquisition mechanics; Platform tunnel provisioning UX; ChatGPT plan/workspace eligibility at release; local endpoint authentication; OAuth provider and identity eligibility; Apps SDK UI implementation boundary.

**DEFERRED:** all component updates, configuration migrations and rollback until a working prototype exists.

**AUTHORIZATION:** documentation/specification only. No code, package metadata, npm publication, tunnel provisioning/client installation, OAuth, ChatGPT UI, Host supervisor, Launcher/IPC, or OS capability implementation is authorized by this document.

## Local CLI implementation status update (2026-12-05)

CLI-0, CLI-1, CLI-2 and CLI-3 are now implemented locally in the development checkout; this does not change the remaining Host, identity, Tunnel or product distribution gates.

- Available local commands: `--help`, `--version`, `version`, `doctor`, `status`, `storage init`, `storage status` and interactive `setup`.
- `storage init` explicitly initializes the protected `%LOCALAPPDATA%\RCommander` directory and strict setup journal v1. `storage status` and `doctor` inspect without creating or changing user state.
- Windows Known Folder resolution, user SID discovery, parent ACL validation, exact protected DACL application/read-back, reparse-point rejection, bounded strict journal validation and atomic replacement are implemented and covered by Windows integration tests (55/55 repository tests pass).
- Historical initial CLI-3 implementation created a separate `setup-preferences.json` containing requested capability categories. That implementation has been superseded: current CLI-3 setup creates only a strict deny-by-default `security-config.json`; the local category picker and preferences file have been removed to comply with the owner-approved ChatGPT-only capability-settings boundary. No secret store, audit relocation, update/migration, Host, activation, OAuth, Tunnel or Apps UI implementation is included.
- The package remains private and has not been published. Component updates and configuration migrations remain deferred until a working prototype exists.

## CLI-3 setup wizard implementation status (2026-12-05)

- Added interactive rcommander setup; non-interactive use is rejected before user-data writes. The wizard supports cancellation and resume from a partially written but valid state.
- Creates only a schema-v1 default-deny loopback HTTP Host configuration with empty policy profiles/path rules/command profiles and secret access disabled. The current Host does not load this file; its relative audit directory remains an inert placeholder pending separate Host/audit review.
- The original category-picker and separate preferences file were removed after the owner-approved clarification that capability settings belong exclusively in ChatGPT plugin settings. Local ZM-012 consent remains separate.
- The config uses protected ACLs, bounded strict JSON validation and no-overwrite atomic creation. Malformed files and recovery artifacts are preserved and block setup.
- doctor now validates the protected configuration read-only. No real Local AppData directory was initialized; no Host/activation/OAuth/Tunnel/Apps UI or update/migration work was performed.

## Owner decision supersession - local consent and remote topology - 2026-12-05

The owner cancelled all three ZM-012 local consent modes and their local selection/approval UI. The setup wizard must not request or persist local capability-category preferences; ChatGPT plugin settings are the only category selector. The earlier separate local consent/activation flow is historical and must not be implemented. The current direction is direct local ChatGPT-to-Zone-MCP connectivity through OpenAI Secure MCP Tunnel. No RCommander Remote Device, Relay, hosted identity service or cloud deployment is part of the target. Reassess local Host lifecycle and transport-specific authentication before implementation.
## ZM-015 supersession addendum - 2026-12-05

This addendum supersedes conflicting earlier requirements in this specification:

- No RCommander cloud, Relay, account service, Remote Device registry, managed identity provider or RCommander OAuth broker is part of the product.
- The owner-approved external path is OpenAI Secure MCP Tunnel -> local Windows tunnel-client -> local RCommander Host. RCommander execution remains local.
- Do not require the former OD-ACT-01 long-lived HTTP Host + Activation Broker/Launcher/Named Pipe topology. The local owner-consent modes and activation ceremony are cancelled.
- Do not treat OAuth Resource Server, Sign in with ChatGPT pairing or local endpoint principal binding as blanket requirements for the first stdio test. Inspect the current ChatGPT/Tunnel authentication contract and record evidence before selecting an auth mode. The official `sample_mcp_stdio_local` explicitly skips HTTP OAuth discovery because stdio has no PRMD endpoint; this does not alone prove what ChatGPT connector auth selection is required.
- The first compatibility proof is Windows tunnel-client + existing stdio MCP Host + `system_info` only. No additional Windows capability, production forwarding, Platform resource creation, key generation or npm publication is authorized by ZM-015.
- Free is not listed in the current OpenAI Help Center availability for custom MCP. Confirm actual account/workspace eligibility before planning an end-to-end ChatGPT test.
- Detailed decision and current evidence: `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md`.

## Future reusable Node.js module and VS Code integration

The package/setup design must be read together with `docs/architecture/NODE_MODULE_AND_VSCODE_INTEGRATION_TARGET.md`. RCommander is planned as a reusable Node.js ESM module with a documented public API, explicit exports, TypeScript declarations and adapter boundaries. A future Visual Studio Code extension may consume that core as a separate adapter. These are future requirements only; the current package remains private and no extension or package restructure is authorized here.
