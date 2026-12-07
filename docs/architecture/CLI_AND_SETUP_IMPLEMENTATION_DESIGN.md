> **CURRENT-DIRECTION NOTICE (2026-12-05).** This document contains design material from an earlier local Activation Broker and/or Remote Device/Relay proposal. Those parts are historical and superseded. Current product direction is direct ChatGPT-to-local RCommander connectivity through OpenAI Secure MCP Tunnel, with no RCommander-operated cloud Relay or hosted backend. Local ZM-012 consent modes and the former Activation Broker/Named Pipe owner handoff are cancelled. Do not implement old Relay, account, identity-provider, device-enrollment or consent requirements from this document. Use `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` for current boundaries; local Host lifecycle and HTTP-versus-stdio binding remain open.

# RCommander - CLI and Setup Implementation Design

Document role: canonical implementation-level design for CLI, protected storage, setup orchestration and diagnostics. User-facing setup requirements are in `NPM_PACKAGE_CLI_AND_SETUP_SPEC.md`; product/distribution rules are in `USER_DISTRIBUTION_AND_SETUP.md`.

Status: **IMPLEMENTATION DESIGN; CLI-0/CLI-1/CLI-2 IMPLEMENTED LOCALLY; LATER WORK PACKAGES REMAIN GATED.** This document translates `NPM_PACKAGE_CLI_AND_SETUP_SPEC.md` into an implementation architecture, module boundaries, state contracts, command behavior and a gated delivery sequence. Its original design-only authorization is superseded for CLI-0, CLI-1 and CLI-2 by the owner approvals recorded below; later work packages remain separately gated.

The owner-approved product direction and all existing security decisions remain unchanged. Details labelled PROPOSED are design recommendations, not new Owner Decisions.

## 1. Purpose and design constraints

The CLI is the local operator interface for installing/configuring and diagnosing RCommander. It is not a security authority. The Host and Security Engine remain authoritative for request authentication, policy decisions, activation state and protected operations.

Implementation must preserve these independent trust/readiness dimensions:

1. npm package invocation and runtime compatibility;
2. local user-data/configuration readiness;
3. canonical Host lifecycle and health;
4. local endpoint authentication;
5. Secure MCP Tunnel client/profile/transport readiness;
6. ChatGPT custom MCP connection and OAuth Resource Server authentication;
7. official ChatGPT account pairing, if eligibility is established;
8. local Windows owner activation of the exact Host instance;
9. Security Engine policy/allowlist decision and capability release gate.

No CLI command may infer one dimension from another. In particular, npm execution, a successful wizard, a tunnel connection, OAuth login, MCP initialize/discovery or `system_info` success never activates Windows access.

### 1.1 Non-goals in this design phase

- No component update commands, background update checks or automatic replacement.
- No config migration, schema upgrade or rollback mechanism.
- No arbitrary shell execution or generic command runner.
- No OS capability enablement.
- No automatic Platform tunnel/API-key creation.
- No assumption that Sign in with ChatGPT is eligible for this application until the open eligibility gate is resolved.

## 2. Current implementation facts and gaps

Inspected repository baseline: `main`, HEAD `0e3773550e11241c3be1a21ea41c6a11666c0f9b`.

- `package.json` remains private (`private: true`), ESM, version `0.1.0`, Node engine `>=20`, and has no `bin` entry.
- `src/index.ts` starts the stdio MCP server directly.
- `src/http.ts` starts a loopback-only Streamable HTTP endpoint at `127.0.0.1`, default port `32145`, with Host/Origin checks and request-size/time limits. It has no OAuth Resource Server verification or local endpoint authentication.
- `src/mcp-server.ts` registers only `system_info`; no OS capability tools are registered.
- `src/health.ts` reports every OS capability as disabled.
- `src/security/config.ts` validates schema version 1 and enforces `defaultDecision: deny`, `secretAccess.enabled: false`, strict object shapes and path/command constraints.
- `src/security/engine.ts` can return authorization decisions and fails closed on audit failure, but it is not connected to an OS executor or local activation lifecycle.
- The current audit directory is configured as a relative path in the existing security config. A future per-user deployment must not silently resolve durable audit data relative to the npm cache or current working directory. Audit path ownership and initialization must be resolved before Host deployment.
- At that historical baseline no CLI, user-data directory manager, setup journal, Host supervisor, Activation Broker, OAuth Resource Server or tunnel integration existed. Later CLI-0..3 work is recorded below; Host/auth/tunnel gates remain open.

These facts constrain the sequence below. A CLI shell can be built independently, but commands that claim to start a production Host or connect a tunnel must remain unavailable until their prerequisites are implemented and verified.

## 3. Proposed runtime architecture

Use a thin CLI entry point, a command dispatcher, application services and narrow infrastructure adapters. CLI parsing and presentation must not contain policy decisions or direct Windows process/security logic.

```text
npm / npx invocation
        |
        v
src/cli.ts (entry point; argv; exit code)
        |
        v
CLI parser + command registry
        |
        +---- setup command ---- SetupOrchestrator
        |                         |
        |                         +-- Wizard UI (terminal prompts)
        |                         +-- Step handlers
        |                         +-- Setup journal repository
        |                         +-- Readiness checks
        |
        +---- doctor/status ----- DiagnosticsService
        |
        +---- config show ------- ConfigReadService (redacted)
        |
        +---- host commands ----- HostLifecyclePort (future supervisor adapter)
        |
        +---- tunnel commands --- TunnelClientPort (future verified adapter)
        |
        v
Infrastructure adapters
  - Windows environment/runtime inspection
  - filesystem/data directory and ACL checks
  - config/journal persistence
  - process runner (fixed executable + argv only)
  - Host control channel (future; authenticated)
  - tunnel-client detection/doctor (future; verified binary)
```

### 3.1 Module layout proposal

```text
src/
  cli.ts
  cli/
    parser.ts
    dispatcher.ts
    commands/
      help.ts
      version.ts
      setup.ts
      doctor.ts
      status.ts
      config-show.ts
      host.ts
      tunnel.ts
    output/
      terminal.ts
      json.ts
      redaction.ts
  setup/
    orchestrator.ts
    state-machine.ts
    step-registry.ts
    steps/
      preflight.ts
      runtime-check.ts
      data-directory.ts
      host-config.ts
      tunnel-client-check.ts
      tunnel-profile-guide.ts
      chatgpt-guide.ts
      capability-preferences.ts
      activation-pending.ts
      final-review.ts
    journal.ts
    contracts.ts
  diagnostics/
    service.ts
    checks/
      os.ts
      node-runtime.ts
      npm-context.ts
      data-directory.ts
      host.ts
      endpoint.ts
      tunnel-client.ts
      tunnel-profile.ts
      oauth.ts
      local-activation.ts
  config/
    paths.ts
    load.ts
    redact.ts
    defaults.ts
  platform/
    windows/
      environment.ts
      filesystem.ts
      acl.ts
      process-runner.ts
  host/                 # future Host lifecycle adapter only after OD-ACT gates
  tunnel/               # future tunnel-client adapter only after endpoint gates
  security/             # existing Security Engine; not bypassed by CLI
```

The exact file layout is PROPOSED. Avoid creating empty folders or speculative abstractions in code before the first implementation tranche is authorized. The architectural boundary is more important than exact names.

### 3.2 Dependency direction

- `cli.ts` depends on the dispatcher only.
- Commands depend on application-service interfaces, not on Node filesystem/process APIs directly.
- `SetupOrchestrator` depends on typed step handlers, journal and readiness ports.
- Step handlers depend on narrow platform ports; they cannot invoke arbitrary commands.
- Host and tunnel adapters are optional dependencies and must report `UNAVAILABLE` until their release gates are satisfied.
- Security Engine remains independent of CLI presentation. CLI selections may propose preferences but cannot write effective grants or fabricate trusted principals/approval proofs.

Use dependency injection for process runner, filesystem, prompt UI, clock and state repository. This allows deterministic unit tests without Windows side effects.

## 4. CLI parsing and dispatch

### 4.1 Parsing rules

The CLI should use a small, maintained argument parser selected during implementation review. Do not write a complex ad-hoc parser. The parser must:

- reject unknown commands, flags, duplicate singleton flags and malformed values;
- distinguish global flags from command-specific flags;
- support `--help` without initializing user state;
- support `--json` for machine-readable diagnostics without changing command semantics;
- support `--non-interactive` only where safe; commands requiring owner input must stop with `NEEDS_USER_ACTION`;
- never accept passwords, API keys, OAuth codes/tokens or other secrets as flag values;
- avoid printing the full raw argv array in logs or error reports.

`--yes` must not mean blanket authorization. It may suppress confirmation only for narrowly defined, non-security-changing idempotent setup actions after their effects are explained. It must never approve permissions, accept a secret, create external resources, activate a Host or bypass a blocked gate.

### 4.2 Command availability registry

Each command declares:

- command path and help text;
- required readiness predicates;
- whether it is read-only;
- allowed side effects;
- whether interactive input is mandatory;
- its exit-code mapping.

The dispatcher checks command availability before invoking the handler. A blocked command returns a stable `BLOCKED` result and does not attempt a partial operation.

### 4.3 Command behavior by phase

| Command | Initial safe implementation | Later gated behavior |
|---|---|---|
| `--help`, `version` | Available; no filesystem/network writes | None |
| `doctor` | Read-only OS/Node/npm/package/data-dir checks | Host, endpoint, tunnel and OAuth checks when adapters exist |
| `status` | Report known facts as `NOT_CONFIGURED` / `NOT_VERIFIED` | Query authenticated Host and tunnel state |
| `setup` | Interactive preflight and safe local setup checkpoints only | Add tunnel/chatgpt guidance and later gated integrations |
| `config show` | Read config if present; redact all secret-like fields | No secret reveal mode |
| `host start/stop` | Return `BLOCKED` / `NOT_IMPLEMENTED` until supervisor contract is implemented | Control only canonical Host via authenticated local channel |
| `tunnel doctor` | Detect existing binary metadata without executing unverified files | Invoke verified official client with validated args and redact output |
| `tunnel setup` | Show instructions; no downloads/provisioning until explicit implementation gate | Acquire and verify official client, configure local profile securely |
| `tunnel start` | Return `BLOCKED` while endpoint authentication/OAuth gates remain open | Start only approved profile after Host readiness checks |

Do not return exit code 0 for an unimplemented or blocked command. Use the documented error/status class and explain the unmet gate.

## 5. Application-service contracts

The following are logical TypeScript contracts, not existing code. Names and exact types may change after implementation review.

```ts
export type ReadinessState =
  | 'READY'
  | 'NOT_CONFIGURED'
  | 'NEEDS_USER_ACTION'
  | 'BLOCKED'
  | 'UNAVAILABLE'
  | 'ERROR'
  | 'NOT_VERIFIED';

export interface ReadinessCheck {
  id: string;
  state: ReadinessState;
  summary: string;
  evidence?: string;
  checkedAt: string;
  remediation?: string;
}

export interface SetupStepResult {
  stepId: string;
  state: 'COMPLETED' | 'NEEDS_USER_ACTION' | 'BLOCKED' | 'ERROR';
  outputs: Record<string, string | number | boolean | null>;
  reasonCode?: string;
}
```

Rules:
- `evidence` and `outputs` contain non-secret metadata only.
- A check returning `NOT_VERIFIED` cannot satisfy a prerequisite.
- `UNAVAILABLE` means the capability/check cannot currently be evaluated; it is not equivalent to `READY`.
- Readiness is descriptive, not an authorization grant.
- Timestamps use ISO 8601 UTC.
- Error details exposed to users must be redacted and bounded.

## 6. Setup state machine and orchestration

### 6.1 Orchestrator responsibilities

`SetupOrchestrator` owns ordering, checkpoint persistence, resume and terminal outcomes. It does not implement Windows ACLs, HTTP authentication, OAuth, Host activation or tunnel transport itself.

Each step has a typed contract:

- stable `stepId`;
- declared prerequisite step IDs;
- declared side-effect class (`READ_ONLY`, `LOCAL_IDEMPOTENT`, `EXTERNAL_USER_ACTION`, `SECURITY_GATED`);
- `inspect()` to determine whether the step is already satisfied;
- `run()` to perform only that step's permitted action;
- `verify()` to re-check the postcondition independently;
- bounded remediation text.

A step may report complete only after `verify()` succeeds. A user clicking Continue or entering a value is not proof that the external condition is satisfied.

### 6.2 Transition rules

- Steps execute in a declared dependency graph, not by arbitrary numeric index.
- A step cannot run while any prerequisite is `BLOCKED`, `ERROR`, `UNAVAILABLE` or `NOT_VERIFIED`.
- `NEEDS_USER_ACTION` pauses the wizard; it is not failure and not success.
- Resume re-runs `inspect()` for every completed checkpoint whose external facts may have changed.
- A failed step may be retried only if its side-effect contract says retry is safe.
- External resource creation must never be repeated automatically after an ambiguous timeout. The wizard asks the user to verify/select the existing resource.
- Security-gated steps are not executable merely because the wizard reached them. They require a separate implementation/release gate.
- The final `SETUP_COMPLETE` state means the declared setup checklist is satisfied; it never means protected Windows capabilities are enabled.

### 6.3 Proposed step dependency graph

```text
PREFLIGHT
  -> NODE_RUNTIME_READY
  -> PACKAGE_CONTEXT_READY
  -> USER_DATA_READY
  -> HOST_CONFIGURED
       |
       +-> TUNNEL_CLIENT_VERIFIED -> TUNNEL_PROFILE_CONFIGURED
       |                                      |
       +--------------------------------------+
                                              v
                              CHATGPT_CONNECTION_GUIDED
                                              v
                         CHATGPT_CAPABILITY_SETTINGS_GUIDED
                                              v
                               LOCAL_OWNER_CONSENT_PENDING
                                              v
                                  DIAGNOSTIC_REVIEW
                                              v
                                   SETUP_COMPLETE
```

The tunnel/chatgpt branch remains blocked until its own gates are implemented. The wizard may display instructions and mark `NEEDS_USER_ACTION`, but must not claim connection success without verifiable evidence.

## 7. Setup journal and local persistence

### 7.1 Journal record

Proposed minimal record:

```json
{
  "journalVersion": 1,
  "installationId": "opaque-random-id",
  "runId": "opaque-random-id",
  "updatedAt": "2026-12-05T00:00:00.000Z",
  "currentStep": "USER_DATA_READY",
  "steps": {
    "PREFLIGHT": {
      "state": "COMPLETED",
      "verifiedAt": "2026-12-05T00:00:00.000Z",
      "outputs": { "platform": "win32", "arch": "x64" }
    }
  }
}
```

This is illustrative. No secret, token, authorization code, credential, personal account email, raw command line or unredacted tunnel profile may be stored in the journal.

### 7.2 Atomic persistence

- Write a new journal to a unique temporary file in the same protected directory.
- Flush/close it, then replace the previous journal using a Windows-safe atomic replacement strategy that is verified on supported Windows versions.
- Preserve the previous valid journal until the replacement succeeds.
- Apply restrictive ACLs to the directory and files; verify them after creation.
- Reject symlink/reparse-point redirection outside the intended per-user data root.
- Validate strict schema and size limits on every load.
- On malformed/unknown journal version, preserve the original, report `ERROR`/`BLOCKED`, and do not silently reset or migrate it.
- Journal writes are not the Security Engine audit log and must never be used as evidence of owner authorization.

### 7.3 User data root

Continue with `%LOCALAPPDATA%\\RCommander` as the proposed root, but resolve it from the Windows known-folder API or a verified environment mapping. Do not trust an arbitrary current working directory or a user-controlled relative path. The exact ACL and reparse-point strategy requires Windows-specific review and tests.

Keep these stores distinct:

- config: non-secret local runtime settings only (not ChatGPT capability-category preferences);
- setup state: wizard checkpoints only;
- Host runtime state: process/instance rendezvous metadata under a protected contract;
- security audit: append-only audit writer with its own integrity/retention guarantees;
- cache/temp: disposable, non-authoritative data.

Do not put Security Engine audit records into the setup journal or disposable cache. Do not move the existing relative audit directory into production deployment without a reviewed absolute-path change.

## 8. Configuration loading and ChatGPT capability-settings boundary

The CLI must not invent a second policy/config format that can diverge from `ZoneConfigSchema`. Capability categories and their enable/disable settings belong exclusively in the connected RCommander plugin settings on the ChatGPT side. The local CLI/setup layer must not ask for, mirror, or persist a second category-selection list. Local ZM-012 consent remains a separate owner-consent layer, and the Security Engine independently enforces local policy.

- Existing `ZoneConfigSchema` is strict and versioned (`schemaVersion: 1`); `defaultDecision` is fixed to `deny`; secret access is fixed disabled.
- A future `config/defaults.ts` should produce a minimal valid config with empty capability profiles, empty path rules, empty command profiles, secrets disabled, audit enabled and bounded limits.
- A missing config may be represented as a first-run state by the setup layer, but the Host must not interpret missing config as permission to use a permissive default.
- Malformed, unreadable or unknown-version config must block Host protected functionality. Preserve the source file and show a redacted diagnostic.
- Do not store ChatGPT plugin capability-category choices in local setup/config fields or a typed overlay.
- Effective local policy is produced only from a reviewed allowlist configuration and approved capability implementation. ChatGPT plugin settings are not a Security Engine grant or Windows permission.
- Do not automatically create path rules for the user's home directory, entire drive, Downloads, Documents or repository.
- Do not set command profiles, arbitrary executable paths or secrets access during initial setup.

Before Host integration, resolve the mismatch between the future `%LOCALAPPDATA%` data root and the current relative `audit.directory` behavior. The Host must receive an explicit, verified audit destination; if it cannot open/write/verify audit, it must fail closed.

## 9. Readiness and diagnostics architecture

Each check is an independent adapter with bounded timeout and a stable result code. The diagnostics service aggregates results but does not collapse them into one boolean.

Recommended checks:

| Check ID | Read-only evidence | Success condition |
|---|---|---|
| `runtime.node` | Node version/architecture/executable | Meets release support matrix |
| `runtime.npm` | npm version and invocation context | Supported npm and usable package invocation |
| `package.cli` | CLI package version/entry | Valid installed/invoked package |
| `storage.user_root` | path, write/read test, ACL/reparse checks | Protected user root verified |
| `config.parse` | schema result and redacted reason | Strict config validates |
| `host.process` | authenticated supervisor/Host query | Exact canonical Host instance verified |
| `host.endpoint` | authenticated local endpoint probe | Correct Host identity + local authentication verified |
| `tunnel.binary` | file path, version metadata, checksum | Official artifact provenance/integrity verified |
| `tunnel.profile` | safe profile metadata/doctor | Valid profile; no secret output |
| `tunnel.transport` | verified local/tunnel health evidence | Tunnel reaches only expected Host endpoint |
| `oauth.resource` | Resource Server readiness | Selected provider/token validation works |
| `chatgpt.identity` | verified OIDC pairing record | Official OpenAI ID token validated; eligibility resolved |
| `owner.activation` | Host activation state via authenticated local channel | Exact Host has valid local activation |
| `security.policy` | effective policy fingerprint/state | Deny-by-default policy and audit healthy |

When a check cannot safely inspect a component because its gate is open, return `BLOCKED` or `NOT_VERIFIED`, not `READY`.

Text output should group checks by subsystem and include remediation. JSON output must use a versioned stable schema and exclude secrets. Diagnostic bundle export is a separate explicit action and must preview the files/fields being exported.

## 10. Process execution and tunnel-client adapter

The process runner is a privileged boundary even though the CLI itself is not an authorization authority.

- Execute only a fixed, verified executable path.
- Pass an argument array; never invoke `cmd.exe`, PowerShell or a shell to interpret a concatenated command string.
- Use `shell: false`, bounded execution time, bounded stdout/stderr and controlled environment variables.
- Never inherit arbitrary secret-bearing environment variables into child processes.
- Do not pass runtime keys or other secrets as command-line arguments.
- Redact before terminal display, journaling or diagnostic storage.
- Verify exact process identity and exit code; do not treat output text alone as success.
- For a verified tunnel-client binary, validate profile name against a strict allowlist pattern and resolve the profile from the protected data root.
- `tunnel-client doctor` may be called only after the binary's official provenance/checksum verification succeeds.
- `tunnel start` remains hard-blocked until local endpoint authentication, OAuth Resource Server verification, Host identity binding and OD-ACT trust gates are implemented and reviewed.

The initial CLI implementation should not download or execute tunnel-client. That work belongs to a later explicitly gated tranche.

## 11. Host lifecycle and activation boundary

The CLI may request Host lifecycle actions only through a future authenticated supervisor/control interface. It must not discover arbitrary Node processes by command-line substring or start a duplicate Host as fallback.

Required invariants from OD-ACT-01 and the activation design:

- exactly one authoritative Host per installation/user;
- Host instance ID changes on every process start;
- protected rendezvous record is a discovery hint, not proof of identity;
- single-instance lock uses an OS-backed primitive with restrictive security descriptor;
- local endpoint authentication is separate from the MCP transport;
- Activation Broker is a separate local IPC trust boundary, never an MCP tool;
- Installed npm-module/CLI controller attaches to the exact Host instance and fails closed on ambiguity;
- every Host starts `HOST_UNACTIVATED`, even if persistent consent exists;
- persistent consent, if eventually implemented, is loaded only after fresh local owner handoff;
- Host restart clears current-session/restricted grants; persistent consent may recover only after every OD-ACT-02/07 binding verifies, otherwise fresh authentication and local owner consent are required;
- tunnel reconnect cannot create, restore or extend authorization;
- audit/IPC/persistence failures block protected operations.

`rcommander host start` must not be implemented as a plain `spawn('node', ['dist/http.js'])` shortcut. It must wait for an authenticated Host readiness response and verify the installation/instance identity from the approved supervisor contract. Until that contract exists, the command is unavailable.

## 12. Terminal UX and interaction rules

- Use plain text fallback when terminal is non-interactive or does not support color.
- Detect interactive TTY before showing prompts; never hang waiting for input in CI or redirected stdin.
- Prompts must explain side effects before asking to continue.
- Never render secret values back to the terminal after entry.
- No permission prompt may imply that a choice activates capabilities. Distinguish "remember this setup preference" from "authorize a protected operation".
- Do not ask for Platform admin credentials. The user provisions a restricted runtime key through the official Platform UI and supplies it only through a later-reviewed secure input path.
- If a wizard step needs a browser, local PowerShell, account login or external admin, pause with a precise action and a resumable checkpoint.
- `Ctrl+C` performs bounded cleanup of only resources created by the current invocation, records an interrupted state if safe, and never revokes or changes unrelated credentials/files.

## 13. Testing strategy and acceptance criteria

### 13.1 Unit tests

- CLI parser rejects unknown/ambiguous flags and never logs raw secret arguments.
- Command registry blocks commands whose prerequisites are unmet.
- State machine rejects invalid transitions and dependency bypasses.
- Journal schema rejects unknown fields, oversized values and malformed records.
- Journal atomic-write failures preserve the previous valid state.
- Resume re-verifies external checkpoints and does not repeat ambiguous external side effects.
- Config generation is deny-by-default with empty allowlists and secrets disabled.
- Capability preference selections never mutate effective Security Engine grants.
- Diagnostics map missing/unavailable/blocked/error states correctly.
- Redaction covers tokens, authorization headers, private keys, common credential formats and tunnel-client output.

### 13.2 Windows integration tests

- Node/npm compatibility and architecture detection on each supported Windows/Node matrix.
- `%LOCALAPPDATA%` resolution, ACL verification, reparse-point rejection and atomic replacement.
- Paths containing spaces and non-ASCII characters.
- Terminal/TTY behavior in PowerShell 7 and Windows PowerShell where supported.
- Process runner argument boundaries, timeout, output cap and environment isolation.
- Host duplicate-start and exact-instance behavior only after supervisor/IPC implementation.

### 13.3 Security-negative tests

- Missing/invalid config never produces permissive defaults.
- Unknown schema does not trigger an automatic rewrite.
- Audit unavailable prevents protected operation authorization.
- Tunnel connected while Host is unactivated still yields denial.
- OAuth authenticated while local activation absent still yields denial.
- Local activation for one Host does not activate another Host.
- Host restart invalidates session/restricted grants and requires new local handoff.
- MCP arguments, environment variables, `--yes`, `--non-interactive`, or a wizard checkbox cannot create owner consent or approval proof.
- Malformed tunnel profile, unverified binary or endpoint-auth failure prevents tunnel start.

### 13.4 CLI MVP acceptance

The first safe CLI tranche is complete only when:

- `--help` and `version` work without filesystem/network side effects;
- `doctor` is read-only and accurately reports unsupported/unimplemented components;
- `status` reports independent readiness dimensions;
- `setup` can perform only the explicitly implemented local preflight/setup steps and resumes safely;
- no command can start tunnel forwarding or activate the Host;
- config remains strict deny-by-default and all capabilities remain disabled;
- tests verify all of the above on Windows;
- `package.json` remains private until a separate release decision.

## 14. Recommended implementation sequence (future work packages)

This sequence was proposed when the design was written. The owner subsequently authorized CLI-0 and CLI-1 only; CLI-2 and later work packages remain separately gated.

**CLI-0 - Contracts and command shell**
- Define typed command/result/readiness contracts and error identifiers.
- Add CLI entry point and `--help`/`version` only.
- Keep package private; do not add npm publication metadata.
- Acceptance: parser tests and no-side-effect checks.

**CLI-1 - Read-only diagnostics**
- Implement OS/Node/npm/package-context checks and `doctor`/`status` output.
- Report Host, tunnel, OAuth and activation as `NOT_CONFIGURED`, `BLOCKED` or `NOT_VERIFIED` based on actual evidence.
- Acceptance: read-only audit and no file/process/network mutation outside bounded probes.

**CLI-2 - Protected user-data root and setup journal**
- Implement path resolution, ACL/reparse checks, atomic journal persistence and recovery.
- Do not add migrations; unknown versions block and preserve data.
- Acceptance: Windows integration and fault-injection tests.

**CLI-3 - Local setup wizard and safe config bootstrap**
- Implement preflight, data-root and config checkpoints, terminal UX and resume.
- Generate only a strict deny-by-default configuration with empty effective grants.
- Capability selection, if displayed, stores preferences only.
- Acceptance: interrupted setup tests and policy-negative tests.

**CLI-4 - Host supervisor/control and local activation**
- Requires OD-ACT-02 through OD-ACT-08 and the approved IPC/endpoint-auth design to be closed; implement supervisor, exact-instance rendezvous, Launcher and Broker under their own explicit gates.
- Acceptance: exact Host attach, duplicate prevention, fresh activation, restart/revoke and fault-injection tests.

**CLI-5 - OAuth Resource Server and ChatGPT identity pairing**
- Requires OD-AUTH-01 resolution; ZM-013 and ZM-014 remain separate flows.
- Acceptance: token validation, issuer/audience/scope tests and verified ChatGPT identity only if official eligibility is established.

**CLI-6 - Tunnel-client and Secure MCP Tunnel integration**
- Requires local endpoint authentication, OAuth Resource Server validation, Host identity binding and all transport trust gates.
- Only then implement official client acquisition/checksum verification/profile setup and tunnel start/stop.
- Acceptance: no alternate endpoint, no credential leakage, reconnect does not activate, and remote harmless diagnostic call succeeds through supported ChatGPT workspace.

**CLI-7 - Apps SDK / MCP Apps resources**
- Implement optional UI resources only after the server tool contracts and supported ChatGPT client/workspace availability are verified. UI must not be an authorization authority.

No later work package may be considered implicitly authorized by completion of an earlier one.

## 15. Open design decisions before code

1. CLI parser and prompt implementation are resolved: use Node built-ins `node:util.parseArgs` and `node:readline/promises`; no third-party CLI/prompt dependency is required.
2. Initial JSON diagnostics schema v1 and CLI error identifiers/exit codes are implemented; future incompatible changes require explicit schema versioning.
3. Select Windows known-folder resolution and ACL APIs; decide whether a small native helper is needed or Node APIs suffice.
4. Specify atomic replacement behavior and reparse-point protections on Windows 10/11.
5. Decide how the setup journal and installation ID are protected against same-user tampering; do not mistake ACLs for protection against malware running as the same user.
6. Resolve absolute Security Engine audit path and audit retention/rotation/locking requirements before Host deployment.
7. Close OD-ACT-02 through OD-ACT-08, OD-AUTH-01 and local endpoint authentication before the corresponding Host/tunnel implementation.
8. Decide the exact user interaction for entering a restricted tunnel runtime credential without command-line or log exposure.
9. Define how a custom ChatGPT MCP connection can be locally verified; do not assume the CLI can inspect ChatGPT account/workspace state.

## 16. Decision and authorization status

**OWNER APPROVED (existing):** npm-managed Windows package plus user's own ChatGPT custom MCP connection; guided setup; capability categories configured exclusively in ChatGPT plugin settings; separate local ZM-012 owner consent; normal installed npm-module/CLI launch as owner intent; three ZM-012 modes; one authoritative long-lived Host with loopback HTTP target; OAuth 2.1 + PKCE direction for MCP Resource Server; verified ChatGPT account requirement for local pairing.

**PROPOSED HERE:** layered CLI architecture, module boundaries, command registry, typed readiness/step contracts, setup orchestration rules, journal model, diagnostics checks, implementation work packages and test strategy.

**OPEN:** same-user journal tamper resistance beyond ACLs, audit absolute path, local endpoint credential mechanism, supervisor/IPC implementation details, OAuth provider/eligibility and secure tunnel credential input. Windows ACL/atomic-write behavior, setup wizard contracts and protected initial configuration behavior were resolved for CLI-0 through CLI-3; see the implementation updates.

**BLOCKED:** Host start/stop before supervisor and endpoint authentication; tunnel start before OAuth Resource Server and local endpoint authentication; local activation before approved Launcher/Broker implementation; protected operations before all ZM-012/Security Engine gates.

**DEFERRED:** all component updates, configuration migrations, schema upgrades and rollback until a working prototype exists.

**ORIGINAL DESIGN AUTHORIZATION:** design/documentation only. The owner subsequently authorized CLI-0, CLI-1, CLI-2 and CLI-3 implementation; see the implementation updates below. That authorization does not cover CLI-4+, npm publication, tunnel download/install/configuration or forwarding, OAuth, ChatGPT UI, Host supervisor, Launcher/IPC or OS capabilities.

## CLI-0 and CLI-1 implementation update (2026-12-05)

**Status: IMPLEMENTED LOCALLY; validation passed; not committed or published.**

- CLI-0 adds a Node built-in `node:util.parseArgs` command parser, typed invocation/diagnostic contracts, stable error identifiers and exit codes, a CLI entry point, help and version output. No third-party parser dependency was added.
- CLI-1 adds read-only `doctor` and `status` commands with text and versioned JSON output. Checks cover Windows/Node runtime, npm invocation metadata, package/bin consistency, bootstrap capability state, and the known unimplemented or gated storage/config/Host/endpoint/tunnel/OAuth/identity/activation dimensions.
- At CLI-1 completion diagnostics did not spawn child processes; after CLI-2, `doctor` uses a fixed PowerShell process for read-only Known Folder/ACL inspection. It does not enumerate arbitrary processes, probe network endpoints, execute tunnel-client, create directories or write configuration.
- Unimplemented components are reported as `NOT_CONFIGURED`, `BLOCKED` or `NOT_VERIFIED`; readiness never grants consent or enables Security Engine capabilities. The existing six OS capability flags remain false.
- `package.json` remains `private: true`; a local `rcommander` bin mapping and `npm run cli` development script were added. No dependency, package publication, update, migration or release automation was added.
- Validation on Home-PC: TypeScript typecheck passed; 46 tests passed; build passed; MCP smoke handshake passed; direct help/version/JSON doctor, npm-script status and safe usage-error checks passed.
- At the time of this CLI-0/CLI-1 update, CLI-2 and later work packages had not been authorized or implemented. CLI-2 was subsequently authorized and is recorded in the next section.
## CLI-2 implementation update (2026-12-05)

**Status: IMPLEMENTED LOCALLY; Windows integration tests passed; not committed or published.**

- `rcommander storage init` explicitly creates `%LOCALAPPDATA%\RCommander` and a version 1 setup journal. `rcommander storage status` verifies existing state without creating or changing files. `doctor` now reports separate user-root and setup-journal readiness checks.
- The Local AppData path is obtained from the Windows Known Folder API through a fixed, non-interactive Windows PowerShell executable. The current user's SID is obtained from the Windows identity API. The CLI does not trust the current working directory or a user-supplied relative path.
- Local paths are required; UNC/device paths and symlink/reparse-point path components are rejected. The Local AppData parent ACL is checked: the current user, SYSTEM and Built-in Administrators must retain Full Control; unknown principals may not receive effective write/modify/delete/ownership/ACL-change rights on the parent.
- The RCommander root and journal files receive a protected, non-inheriting DACL with exactly three Full Control allow entries: current user SID, SYSTEM and Built-in Administrators. The current user is the owner. The ACL is read back and verified; extra or inherited ACEs fail closed.
- Setup journal schema v1 is strict and capped at 64 KiB. It stores opaque installation/run UUIDs, timestamp, current step and bounded checkpoint states only. Unknown fields/versions, malformed JSON, oversized files, invalid ACLs and identity replacement are rejected. No token, credential, email, command line or tunnel profile is accepted by the schema.
- Journal replacement uses an exclusive writer lock, a unique temporary file in the same directory, file flush, protected ACL verification, same-volume rename and read-back verification. The previous journal is not deleted before replacement. Existing locks and orphaned temporary/unknown files are preserved and reported for manual recovery; no automatic stale-lock deletion or migration is performed.
- Windows integration tests use temporary directories, not the user's real Local AppData. They verify ACL creation/read-back, idempotent initialization, atomic replacement, stale-lock fail-closed behavior, malformed-journal preservation, orphan-temp detection and installation identity immutability.
- `doctor` and `storage status` perform read-only filesystem/ACL inspection. They invoke only a fixed PowerShell script with data passed through environment variables; no shell, arbitrary command, network access or file writes are used by diagnostics.
- The real `%LOCALAPPDATA%\RCommander` directory was **not** initialized during development. The owner can initialize it explicitly later with `rcommander storage init`.
- Limitations: Windows 10 Pro Home-PC was tested; Windows 11 has not been tested. Same-user malware/processes can still alter files because the user owns the directory; ACLs are not cryptographic tamper evidence. Power-loss durability and hostile same-user TOCTOU are not claimed. No DPAPI/secret storage, config bootstrap, audit relocation, migration, Host, activation, OAuth, Tunnel or Apps UI was implemented.

**CLI-2 acceptance:** passed locally on Windows 10 Pro with TypeScript typecheck, 55/55 tests, build and MCP smoke handshake. The complete validation record is in the stage handoff.
## CLI-3 setup wizard and configuration bootstrap (2026-12-05; current reconciled state)

**Status: IMPLEMENTED LOCALLY; not committed or published. The original category-picker implementation is superseded.**

- Added `rcommander setup`, an interactive local terminal wizard. Non-interactive invocations fail with `CLI_INTERACTIVE_REQUIRED` before touching user data. The prompt adapter is injectable for deterministic tests.
- The wizard initializes or resumes the protected user-data root and setup journal, validates existing configuration, preserves malformed/unknown files, and advances the journal to `CONFIG_READY` only after the config is verified. Cancellation writes no config.
- Creates only `security-config.json`, validated with strict `ZoneConfigSchema` v1. The template targets loopback HTTP at `127.0.0.1:32145`, uses `defaultDecision: deny`, empty capability profiles/path rules/command profiles and `secretAccess.enabled: false`. Existing files are never overwritten.
- The initial local capability-category picker and `setup-preferences.json` were removed after the owner-approved clarification: category enable/disable settings live exclusively in the connected ChatGPT plugin settings. Local ZM-012 modes are a separate owner-consent layer. The CLI does not mirror or persist ChatGPT category choices.
- Protected JSON creation uses the protected root/file ACL, exclusive writer lock, unique same-directory temp file, flush, ACL read-back, atomic rename and content read-back. The config is bounded to 64 KiB. Existing files, stale locks and unknown/temp files are never silently replaced or cleaned.
- `doctor` validates the protected config read-only and reports `config.parse` as `READY`, `NOT_CONFIGURED` or `BLOCKED`.
- Resume behavior is idempotent: a valid existing config is preserved; the journal checkpoint may be advanced without rewriting it.
- This remains a deny-by-default bootstrap template only; the current Host does not load it. `audit.directory` is still a relative placeholder and is not approved for production Host use. Do not start Host until the absolute audit destination and Host integration are separately reviewed.
- Tests use disposable Windows temporary roots. No real `%LOCALAPPDATA%\RCommander` directory was initialized. No Host, Activation Broker, OAuth, ChatGPT identity pairing, Tunnel, Apps UI, secrets store, migration, update mechanism, npm publication or OS capability was implemented. All capability flags remain false.

**CLI-3 validation:** refreshed after the category-picker removal; see the latest validation snapshot in `DECISION_LOG.md` and `ROADMAP.md`. Windows 10 Pro only; Windows 11 remains untested.

## Owner decision supersession - local setup boundary - 2026-12-05

The owner cancelled all local ZM-012 consent modes. The CLI/setup implementation must not add local owner-consent modes, local per-operation Allow/Deny, or a duplicate capability-category selector. Category enable/disable remains exclusively in ChatGPT plugin settings. The current wizard's only write is the protected deny-by-default HTTP bootstrap config; ordinary local Security Engine safeguards remain independent. The former owner-activation IPC/consent lifecycle described in earlier sections is historical. Future Host lifecycle must be redesigned/reviewed for direct local ChatGPT-to-Zone-MCP connectivity through OpenAI Secure MCP Tunnel; no RCommander Relay is part of the target.
## ZM-015 supersession addendum - 2026-12-05

This addendum is authoritative over conflicting earlier work-package gates and status statements in this document.

- The approved topology is ChatGPT Custom MCP Server / Plugin -> OpenAI Secure MCP Tunnel -> local Windows tunnel-client -> local RCommander Host. RCommander operates no cloud infrastructure.
- The former mandatory OAuth Resource Server, Sign in with ChatGPT pairing, local endpoint identity binding and OD-ACT Activation Broker/Launcher requirements are not automatically prerequisites for the direct stdio candidate. Determine the actual authentication configuration required by the supported ChatGPT Tunnel connection. Do not waive authentication without evidence and do not introduce a RCommander identity provider or broker.
- The three local owner-consent modes, local Allow/Deny UI and local activation ceremony remain cancelled. Keep ordinary Security Engine safeguards and fail-closed behavior.
- CLI-4's former Launcher/Broker/activation scope and CLI-5's former account-pairing scope are superseded, not implementation tasks. CLI-6 must be re-scoped: first validate the official Windows tunnel-client and existing stdio Host with only `system_info`; no production endpoint exposure, extra OS capabilities or Platform provisioning is implied.
- The local HTTP endpoint remains unauthenticated and is not approved for tunnel exposure.
- The current ChatGPT Help Center does not list Free for custom MCP; account/workspace eligibility is an external blocker to verify before end-to-end ChatGPT testing.
- See `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md` for current status and observed G1-G4 evidence.
