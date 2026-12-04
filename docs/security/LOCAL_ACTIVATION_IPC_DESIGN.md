# Local PowerShell Activation Handoff and IPC Design

Status: **DESIGN BASELINE — DOCUMENTATION ONLY; IMPLEMENTATION NOT AUTHORIZED BY THIS DOCUMENT**
Owner decision: ZM-012
Date: 2026-12-04
Repository baseline inspected: ba5ff101b4da6a30d524253a6bdcd31997bc4a6a

## 1. Purpose and non-goals

This document translates ZM-012 into a proposed local activation architecture. It defines how an owner-initiated interactive PowerShell launch can activate authorization for the exact Zone MCP host already connected to ChatGPT, or start a host and make that host the intended connection target.

This is a design document only. It does not implement a launcher, IPC server, named pipe, UI, persistent consent store, MCP transport, or operating-system capability. It does not authorize enabling any filesystem, command, process, desktop, Git, or secret capability. The existing default-deny approval channel remains in force.

Non-goals:
- Treating ChatGPT connection, tunnel connection, reconnect, or MCP discovery as owner consent.
- Treating a command-line flag, environment variable, PID/parent PID, pipe name, or caller-supplied principal as sufficient proof of owner activation.
- Granting access outside the active allowlists, Windows user permissions, Security Engine policy, and capability release gates.
- Replacing the owner's approved minimal Allow interaction with a mandatory detailed operation-review window.
- Making system-secret access part of any blanket authorization mode.

## 2. Owner-approved authorization model (ZM-012)

After verified local interactive PowerShell activation, the owner chooses one of three independent modes:

1. **Persistent full authorization** — all operations permitted by the active policy and allowlists remain authorized across server and ChatGPT restarts until explicit local revocation or security-relevant policy/configuration invalidation.
2. **Full authorization for this session** — policy-permitted operations are authorized for the current authorization session only. A new authorization session requires a fresh local mode choice.
3. **Restricted per-operation authorization** — each protected operation requires a separate local Allow/deny decision. Each approval is one-use and internally bound to the exact operation.

The mode choice must be explicit. There is no silent fallback between modes. Full authorization is not unrestricted computer access. All modes remain subordinate to deny-by-default policy, configured allowlists, Windows permissions, Security Engine enforcement, and capability release gates.

System secrets, credential export/display, and separately classified high-risk actions remain excluded from blanket consent and require their own future owner decision and release gate.

## 3. Trust boundaries and components

### 3.1 Components

- **PowerShell activation launcher**: a reviewed, versioned local entry point invoked by the owner in an interactive PowerShell session. It requests activation; it does not itself grant permissions.
- **Zone MCP host**: the exact MCP server process receiving ChatGPT requests. It owns the authorization-session state and is the only component allowed to ask the Security Engine for an authorization decision.
- **Local Activation Broker**: a narrowly scoped local IPC endpoint, preferably hosted by the Zone MCP host or a dedicated local agent. It authenticates the launcher handoff, validates the one-time challenge, and changes authorization state only after successful verification.
- **Minimal local approval surface**: used for mode selection and, in restricted mode, a simple Allow/deny interaction. It is not controlled by MCP request arguments or model-generated text.
- **Security Engine**: remains the final policy enforcement point. It validates principal, action, resource, policy version, capability profile, and any required exact-scope proof before execution.
- **Tunnel/client transport**: carries MCP messages only. It is not an authorization authority.

### 3.2 Trust boundaries

1. ChatGPT/MCP request data is untrusted.
2. Tunnel authentication proves transport connectivity, not local owner intent.
3. PowerShell launcher-to-broker IPC is a separate local trust boundary.
4. Broker-to-Security-Engine state transition is internal and must not be callable through an MCP tool.
5. The Windows OS remains authoritative for user identity, ACLs, process access, and actual permissions.

## 4. Required runtime states

The implementation should expose explicit states rather than a single ambiguous active boolean:

| State | Meaning | Protected operations |
|---|---|---|
| HOST_UNACTIVATED | Host is running/reachable but no verified local activation exists | Deny |
| HANDOFF_PENDING | A fresh local activation challenge is outstanding | Deny |
| MODE_SELECTION_PENDING | Local handoff verified; owner has not selected a mode | Deny |
| ACTIVE_PERSISTENT | Persistent consent verified and current policy fingerprint matches | Policy evaluation still required |
| ACTIVE_SESSION | Session-only consent active for this authorization session | Policy evaluation still required |
| ACTIVE_RESTRICTED | Restricted mode active; protected operation requires local one-time approval | Deny until exact approval |
| REVOKING | Revocation is being applied; new operations are blocked | Deny |
| REVOKED | Consent removed/invalidated | Deny |
| FAULTED | Authentication, IPC, audit, persistence, or state-integrity failure | Deny |

Startup always begins in HOST_UNACTIVATED, even if a persistent consent record exists. A valid persistent record may be loaded only after a fresh local activation handoff and verification. This preserves the owner's requirement that remote-only connectivity cannot activate the host.

## 5. PowerShell activation handoff

### 5.1 Owner flow

1. The owner opens an interactive local PowerShell session on Home-PC.
2. The owner invokes the documented, versioned launcher entry point, proposed name: Start-ZoneMcp.ps1.
3. The launcher discovers the intended local Zone MCP host through a protected rendezvous mechanism. It must not choose an arbitrary process based only on a PID or command line.
4. The launcher and host perform a fresh challenge-response handoff over the local IPC channel.
5. The host verifies the Windows principal and logon/session context, channel security, challenge freshness, launcher identity/integrity evidence, and that this activation is bound to this exact host instance.
6. Only after successful handoff does the owner choose one of the three ZM-012 modes.
7. The host records the activation event and changes from MODE_SELECTION_PENDING to the selected active state.
8. ChatGPT may continue using its existing MCP connection only if that connection terminates at the same host instance whose activation was verified.

The launcher must show the selected host identity (installation identity and process instance) before activation. It must not silently activate every running Zone MCP process.

### 5.2 Already-connected host

The target use case is an MCP host that ChatGPT has already connected to, but which is still unactivated. The local launcher should attach to that exact host and activate it without requiring a ChatGPT reconnect, if the transport architecture supports this safely.

If the current host cannot be securely identified or cannot accept a local activation handoff, the launcher must not guess or activate a different process. It must report that the host cannot be safely attached.

The current Stage 1 implementation uses stdio. A stdio server process is normally owned by its MCP client/transport lifecycle and is not automatically discoverable/attachable by a separate PowerShell launcher. The future Secure MCP Tunnel topology is expected to use a supervised long-running host behind a local endpoint. The implementation must therefore settle the supported deployment topology before promising seamless activation of an already-connected host.

### 5.3 Start-new-host behavior

If no eligible host exists, a future launcher may offer to start one under the current Windows user. The new host must remain unactivated until the same verified handoff and explicit mode selection complete. The tunnel/client must connect to that exact host instance. A second host must never inherit the first host's consent.

## 6. IPC protocol design

### 6.1 Candidate transport

Windows Named Pipes are the preferred candidate for local IPC, subject to security review and Windows 10/11 tests. The pipe should:
- be local-only and use a non-predictable per-instance name;
- use an explicit restrictive DACL, limited to the intended Windows SID and required service/agent identity;
- reject remote clients and unexpected pipe instances;
- verify the connecting client's Windows token, SID, logon/session identity, and process identity using OS-provided APIs;
- obtain the client PID from the pipe/OS API, not from a message field;
- apply bounded message sizes, strict schemas, timeouts, and one-request/one-challenge semantics;
- use a versioned protocol and reject unknown fields/versions.

A pipe name, DACL, PID, or parent process check alone is not sufficient authentication.

### 6.2 Handshake

Proposed logical exchange:

1. **HELLO** — launcher sends protocol version, launcher build identity, and a fresh client nonce. These fields are claims until independently verified.
2. **CHALLENGE** — host returns a cryptographically random, single-use challenge, host instance ID, policy fingerprint, protocol version, and short expiry.
3. **PROOF** — launcher returns a proof bound to the challenge, host instance, launcher identity, Windows principal/session context, and protocol version.
4. **VERIFICATION** — host validates proof, OS-observed peer identity, challenge freshness, one-time use, expected installation identity, and interactive-launch requirements.
5. **ACTIVATION_REQUEST** — launcher asks to enter mode selection; it cannot set a mode through an untrusted MCP argument.
6. **MODE_CHOICE** — owner selects one of the three modes through the local trusted interaction.
7. **ACTIVATION_RESULT** — host returns a receipt containing activation/session ID, selected mode, host instance ID, policy fingerprint, and result. Do not expose reusable secrets in this receipt.

The cryptographic proof mechanism and key lifecycle must be selected during implementation review. A shared secret embedded in a script, a static token in an environment variable, or a token stored in a readable project file is prohibited.

### 6.3 Interactive owner-presence evidence

The requirement is an explicit local interactive PowerShell launch, not merely the existence of a PowerShell process. Implementation must verify the interactive logon/session and use an explicit local user action to select the mode. Parent PID and command-line inspection are supporting telemetry only, not the sole proof.

A same-user malicious process is a distinct threat from a remote MCP caller. The implementation review must state whether same-user malware is in scope and what Windows mechanism protects the approval surface against spoofing or UI automation. Do not claim that a same-user named-pipe ACL alone proves human intent.

## 7. Authorization mode lifecycle

### 7.1 Persistent full authorization

- Store only the owner consent record, never reusable per-operation approval tokens.
- DPAPI CurrentUser is the preferred protection candidate, combined with restrictive Windows ACLs.
- Bind the record to Windows SID, Zone MCP installation identity, schema version, and canonical security-relevant policy/configuration fingerprint.
- The record must not activate a host on startup by itself; a fresh local PowerShell handoff is still mandatory.
- Any expansion of capabilities, allowlists, operation rights, or security-relevant policy invalidates the record and requires a fresh explicit owner choice.
- Corrupt, unreadable, stale, mismatched, or unverifiable data means deny.
- Provide local status and revoke commands. Revocation blocks new operations immediately, clears in-memory grants and pending approvals, and invalidates the persistent record.

### 7.2 Full authorization for the current session

- Store consent in memory only.
- Bind it to host instance ID, authorization-session ID, authenticated Windows SID/logon session, and policy fingerprint.
- End it on host shutdown/restart, explicit deactivation/revocation, principal change, policy change, or session invalidation.
- Tunnel reconnect alone must not extend or recreate it.
- Session boundaries must not be equated automatically with TCP connections or guessed ChatGPT conversation IDs.

### 7.3 Restricted per-operation authorization

- Each protected operation requires a local Allow/deny interaction.
- The interaction should be minimal, consistent with the owner's explicit preference; do not require a detailed operation-review screen.
- Internally, the pending request and resulting approval remain bound to exact operation ID, authenticated principal, action, resource fingerprint, normalized arguments/plan hash, policy version, and authorization-session ID.
- The Allow signal must come only from the authenticated local approval channel. MCP arguments cannot supply it.
- Each grant is one-use, short-lived, and invalidated by any scope/policy/session change.
- Denial, timeout, UI closure, IPC loss, audit failure, cancellation, or uncertainty means deny.

## 8. Revocation, expiry, and failure handling

Revocation must be an atomic security transition:
1. Set state to REVOKING and reject new protected operations.
2. Cancel or mark pending approval challenges invalid.
3. Revoke broker grants and in-memory session consent.
4. Remove/invalidate persistent consent where applicable.
5. Write an audit event; if audit cannot record revocation, remain denied and surface the failure.
6. Transition to REVOKED.

The implementation must define behavior for in-flight operations. At minimum, no new operation may start after revocation begins. For long-running operations, the task coordinator must receive cancellation/revocation and stop where safely possible; it must not claim rollback of already completed side effects.

All of the following fail closed: IPC disconnect, host crash, launcher crash before completed activation, challenge replay/expiry, wrong SID/session, wrong host instance, policy mismatch, corrupt consent, DPAPI failure, UI closure, audit failure, malformed messages, unknown protocol version, and ambiguous process discovery.

## 9. Session identity and transport reconnect

An authorization session is a server-side security lifecycle, not a TCP connection and not automatically a ChatGPT conversation. The implementation must define and test how MCP initialize/session creation, multiple clients, transport reconnects, tunnel reconnects, host restart, and local activation map to authorization-session IDs.

Requirements:
- Authorization is scoped to one host instance and one authenticated local principal.
- A second MCP client cannot inherit another client's authorization context unless an explicit owner-approved multi-client policy is later defined.
- Reconnect cannot create, upgrade, or extend authorization.
- A reconnect may resume an existing authorization session only if the server can prove continuity using authenticated protocol/session state; otherwise it creates an unactivated session and denies protected operations.
- Persistent mode survives transport restarts only as a stored consent preference; it still requires fresh local activation after host restart.

## 10. Audit events

Record at least:
- local activation requested, accepted, rejected;
- launcher/host identity verification result;
- mode selected (never store secret proof material);
- activation/session ID and host instance ID;
- persistent consent created, loaded, invalidated, revoked;
- restricted approval requested, allowed, denied, expired, replayed;
- policy fingerprint change;
- activation/IPC failure and fail-closed transition.

Redact challenge proofs, nonces where they could aid replay, DPAPI payloads, tokens, and all secret-bearing data. Audit entries should include correlation IDs and result codes, not reusable authentication material.

## 11. Threat model and mitigations

| Threat | Required mitigation |
|---|---|
| Remote ChatGPT request attempts activation | No activation API exposed through MCP; local IPC only |
| Already-connected but unactivated host | Explicit host state remains HOST_UNACTIVATED; protected calls deny |
| Wrong Zone MCP instance activated | Host instance ID bound into handshake and authorization state |
| Pipe squatting/spoofing | Secure pipe creation, OS-observed server/client identity, challenge-response |
| Replay of old activation | Fresh nonce/challenge, short expiry, one-time consumption |
| Same-user process imitates launcher | Authenticated launcher identity/integrity and explicit owner-presence UX; residual risk documented |
| Persistent-consent theft/copy | DPAPI CurrentUser, SID/install/policy binding, ACL verification |
| Policy expanded after consent | Policy fingerprint invalidation and fresh owner choice |
| Tunnel reconnect used to revive grants | Separate transport and authorization lifecycles |
| Approval prompt spoofing | Trusted local approval surface, authenticated IPC, no MCP-controlled UI content |
| Concurrent requests race with revocation | Atomic state transition, serialized authorization changes, recheck immediately before execution |
| Audit unavailable | Fail closed for protected operations and activation transitions |

## 12. Implementation sequence (documentation design plan)

1. **D1 — Contract and threat model**: freeze state machine, supported host topology, principal/session definitions, and same-user threat assumptions.
2. **D2 — Local launcher/host identity**: choose how to identify and attach to the exact host; document signed/versioned launcher distribution and installation identity.
3. **D3 — IPC security prototype**: implement only an isolated handshake test harness, with no OS operation adapters and no authorization bypass.
4. **D4 — Activation state machine**: implement host-side activation state and deny-by-default integration tests while all capabilities remain disabled.
5. **D5 — Consent persistence/revocation**: DPAPI/ACL implementation and restart/corruption/revocation tests.
6. **D6 — Minimal restricted approval surface**: local Allow/deny UI and exact-scope broker integration.
7. **D7 — Security review and Windows matrix**: Windows 10 development host plus Windows 11 validation, replay/race/spoofing/multi-client tests.
8. Only after all gates pass may the owner review a separate capability-release proposal. This design does not pre-authorize that release.

## 13. Open decisions before implementation

- **OD-ACT-01**: CLOSED AT TARGET-ARCHITECTURE LEVEL. See docs/architecture/LONG_LIVED_HOST_TOPOLOGY.md. Implementation still requires official tunnel-client HTTP endpoint feasibility verification.
- **OD-ACT-02**: Exact authorization-session boundary for MCP clients and transport/tunnel reconnects.
- **OD-ACT-03**: Launcher authenticity and human-presence assurance, including whether same-user malware is in scope.
- **OD-ACT-04**: Exact Named Pipe security APIs, DACL, peer-token verification, challenge proof/key lifecycle, and protocol framing.
- **OD-ACT-05**: Mode-selection interaction and restricted-mode minimal Allow/deny UI technology.
- **OD-ACT-06**: DPAPI consent record schema, ACL setup, policy fingerprint fields, backup/recovery and revocation semantics.
- **OD-ACT-07**: Multi-client behavior and whether authorization is per host, per MCP session, or per authenticated client principal.
- **OD-ACT-08**: In-flight task behavior during revocation and host shutdown.

These are design gates. No implementation detail should be silently treated as owner-approved merely because it appears as a candidate in this document.

## 14. Current verified baseline and implementation boundary

At the inspected repository baseline:
- branch: main;
- HEAD: ba5ff101b4da6a30d524253a6bdcd31997bc4a6a;
- working tree was clean and synchronized with origin/main;
- MCP server registers only system_info;
- Stage 2 Security Engine is a preflight library; it is not wired to OS executors;
- ApprovalBroker defaults to DenyingApprovalChannel;
- all OS capabilities remain disabled and default allowlists are empty.

This design document does not change those facts or authorize code that would change them.
