# Stage 2 — Security Engine implementation record

Date: 2026-12-04
Status: **FOUNDATION IMPLEMENTED; ZM-012 AUTHORIZATION MODEL APPROVED; LOCAL ACTIVATION/APPROVAL IMPLEMENTATION AND OS-BOUNDARY HARDENING REMAIN OPEN.**

## 1. Implemented code

- `src/security/config.ts`: strict Zod v4 configuration schema, unknown-key rejection, safe local absolute Windows paths, safe relative audit directory, duplicate-ID and dangling-reference checks, fail-closed config loading.
- `src/security/policy.ts`: deny-by-default capability/action evaluator; mutating and sensitive actions require a broker-issued proof object, not a caller boolean.
- `src/security/path-guard.ts`: lexical and real-path containment, rejection of traversal/device/UNC/ADS/reserved paths, operation-specific path rules, symlink/junction escape check.
- `src/security/command-guard.ts`: named executable profile validation, fixed argument schemas/allowlists, explicit `shell: false`, working-directory boundary and argument limits. It does not spawn processes.
- `src/security/approval.ts`: one-time, expiring, exact-scope grants; trusted-channel interface; default channel denies; challenge expiry is rechecked after the confirmation response; broker-issued proof is unforgeable by ordinary input and single-use in policy evaluation.
- `src/security/redaction.ts`: redaction of common credential patterns, bearer tokens, private-key blocks, nested sensitive fields and explicitly supplied known values.
- `src/security/audit.ts`: JSONL audit writer, redaction and per-process serialized appends; SHA-256 hash chain is checked before appending to an existing log.
- `src/security/engine.ts`: central authorization orchestration, strict runtime request schema validation, immutable validated configuration, configuration-derived policy version, path/command preflight, exact pending-approval scope and fail-closed audit handling. Resource fingerprints use a process-local HMAC key.
- `src/security/concurrency.ts` and `rate-limiter.ts`: in-memory concurrency leases and token-bucket rate-limiting primitives.
- `src/security/index.ts`: security module exports.

## 2. Security behavior verified

- Missing or invalid configuration is denied.
- Empty profile/path/command allowlists grant nothing.
- Unknown configuration/request keys are rejected.
- Unknown principal, capability, action, path rule or command profile is denied.
- Path traversal, UNC/device paths, alternate data streams, reserved names and symlink/junction escapes are denied.
- Mutating/command actions require a valid broker-issued proof.
- A plain object or caller-supplied boolean cannot impersonate a proof.
- Approval scope mismatch, changed policy version, expired challenge, expired grant and replay are denied.
- Approval requests can only be made for an exact, short-lived pending scope created by a successful policy preflight.
- Secret access remains hard-disabled in the configuration schema and policy engine.
- Command validation returns a fixed executable/argument vector with `shell: false`; it never executes the command.
- Audit failure denies an otherwise permitted request.
- Audit hash-chain modification is detected before further append.

## 3. Explicit non-capabilities

Stage 2 has **not** registered or enabled filesystem, command, secret, process, desktop, window, keyboard, mouse or Git MCP tools. The MCP server still exposes only `system_info`. The Security Engine is a library/prototype and is not yet wired into an operating-system executor or the MCP tool adapter.

The checked-in `config/default.example.json` contains empty profile/path/command allowlists and therefore grants no access. No machine-specific `config/local.json` was created.

## 4. Open security gates (must be resolved before Stage 2 can close)

1. Implement the owner-approved ZM-012 authorization model: verified local interactive PowerShell activation; persistent full, session full, and restricted per-operation modes; local revocation; and the minimal Allow interaction. The model is selected, but no production activation/approval channel exists and the default remains deny. The owner has not approved a mandatory detailed operation-review window. Internal approvals must still be exact-scope and policy-bound.
2. Establish the authenticated local principal from the host/agent boundary. A future MCP tool must never accept a self-asserted principal from client arguments.
3. Enforce filesystem TOCTOU protection at actual handle-open time. The current path guard is preflight only; it cannot secure a later open by itself.
4. Apply and verify restrictive Windows ACLs for config and audit paths. The current Node file mode is not proof of Windows ACL enforcement.
5. Define audit rotation/retention, cross-process locking, crash durability and stronger tamper resistance. The current hash chain is tamper-evident for accidental edits but is not keyed or signed against a privileged attacker.
6. Wire rate/concurrency limits into the future task coordinator; current limiters are standalone in-memory primitives.
7. Add Windows 11 validation (the current development host is Windows 10 Pro).
8. Conduct a security review and complete negative tests for all adapters before enabling any capability.

## 5. Validation

Latest verification on Home-PC (Windows 10 Pro): `npm run check` PASS; TypeScript source/test typecheck PASS; Vitest **30/30** PASS; TypeScript build PASS; MCP stdio handshake/listTools/callTool PASS with only `system_info`; `npm audit --omit=dev` reported **0 vulnerabilities**. `config/default.example.json` parses successfully and contains zero profiles, path rules and command profiles. `git diff --check` PASS.

Stage 2 is not considered complete until the open gates above are closed and the owner explicitly approves any capability profile.

## 6. Next safe step

Translate the approved ZM-012 model into a technical design for the local PowerShell activation handoff, authenticated principal boundary, persistent-consent protection/revocation, session lifecycle, and minimal per-operation Allow channel. Do not register OS-access tools or add active machine-specific allowlists before these gates pass.

## 7. Owner decision ZM-012

The owner approved three independent modes: persistent full authorization until revoked or invalidated by a security-relevant policy change; full authorization for the current authorization session only; and restricted one-time approval for each protected operation. Protected operations remain denied until the owner explicitly launches/activates Zone MCP locally from an interactive PowerShell session. Remote MCP connectivity, tunnel reconnects, and an already-running remotely connected server do not satisfy this gate. Restricted mode uses a minimal local Allow interaction, not a mandatory detailed operation-review window. Full authorization remains limited by allowlists, Security Engine policy, Windows permissions, and all capability release gates. See `OWNER_AUTHORIZATION_MODES.md`.


## 8. Local activation handoff design follow-up

The owner authorized detailed documentation design of the PowerShell activation handoff and IPC, without authorizing implementation. See docs/security/LOCAL_ACTIVATION_IPC_DESIGN.md. The design specifies explicit host-unactivated state, exact host-instance binding for an already ChatGPT-connected process, three ZM-012 modes, candidate local Named Pipe handshake, persistent-consent protection/revocation, session lifecycle, and fail-closed behavior.

Important integration constraint: the current Stage 1 server uses stdio and is not automatically attachable by a separate launcher. The supported long-running host and Secure MCP Tunnel topology must be settled before implementing attach-to-existing behavior. Named Pipes and DPAPI CurrentUser are candidates, not final selections. No launcher, IPC endpoint, approval UI, activation state machine, persistent consent store, or OS capability was implemented in this follow-up. Stage 2 remains open.
