# Local Owner-Control Handoff and IPC Design

Status: **DESIGN BASELINE вЂ” DOCUMENTATION ONLY; IMPLEMENTATION NOT AUTHORIZED BY THIS DOCUMENT**
Owner decision: ZM-012
Date: 2026-12-04
Repository baseline inspected: ba5ff101b4da6a30d524253a6bdcd31997bc4a6a

## 1. Purpose and non-goals

This document translates ZM-012 into a local owner-control architecture. The approved user-facing intent signal is the normal local invocation of the installed Zone MCP npm module/CLI, which can attach to the exact Zone MCP Host already connected to ChatGPT or start the canonical Host when none exists. A verified persistent-consent recovery after Host restart follows OD-ACT-02/07 and does not require a new interactive mode selection.

This is a design/contract document. It does not itself implement the production CLI-to-Host integration, IPC server, named pipe, UI, persistent consent store, MCP transport or operating-system capability. Later owner authorization for the isolated D3-D6 work is recorded separately in `DECISION_LOG.md`. It does not authorize enabling any filesystem, command, process, desktop, Git, or secret capability. The existing default-deny approval channel remains in force.

Non-goals:
- Treating ChatGPT connection, tunnel connection, reconnect, or MCP discovery as owner consent.
- Treating a command-line flag, environment variable, PID/parent PID, pipe name, or caller-supplied principal as sufficient proof of owner activation.
- Granting access outside the active allowlists, Windows user permissions, Security Engine policy, and capability release gates.
- Replacing the owner's approved minimal Allow interaction with a mandatory detailed operation-review window.
- Making system-secret access part of any blanket authorization mode.

## 2. Owner-approved authorization model (ZM-012)

The owner chooses one of three independent modes through the local npm-module/CLI owner-control flow when a fresh choice is required. After Host restart, a previously selected persistent mode may be restored automatically only through the verified OD-ACT-02/07 recovery checks:

1. **Persistent full authorization** вЂ” all operations permitted by the active policy and allowlists remain authorized across server and ChatGPT restarts until explicit local revocation or security-relevant policy/configuration invalidation.
2. **Full authorization for this session** вЂ” policy-permitted operations are authorized for the current authorization session only. A new authorization session requires a fresh local mode choice.
3. **Restricted per-operation authorization** вЂ” each protected operation requires a separate local Allow/deny decision. Each approval is one-use and internally bound to the exact operation.

The mode choice must be explicit. There is no silent fallback between modes. Full authorization is not unrestricted computer access. All modes remain subordinate to deny-by-default policy, configured allowlists, Windows permissions, Security Engine enforcement, and capability release gates.

System secrets, credential export/display, and separately classified high-risk actions remain excluded from blanket consent and require their own future owner decision and release gate.

## 3. Trust boundaries and components

### 3.1 Components

- **Installed npm-module/CLI controller**: the normal local entry point invoked by the owner. It requests owner control/consent through the protected local IPC channel; it does not itself grant permissions.
- **Zone MCP host**: the exact MCP server process receiving ChatGPT requests. It owns the authorization-session state and is the only component allowed to ask the Security Engine for an authorization decision.
- **Local Activation Broker**: a narrowly scoped local IPC endpoint, preferably hosted by the Zone MCP Host or a dedicated local agent. It authenticates the npm-module/CLI controller handoff, validates the one-time challenge, and changes authorization state only after successful verification.
- **Minimal local approval surface**: used for mode selection and, in restricted mode, a simple Allow/deny interaction. It is not controlled by MCP request arguments or model-generated text.
- **Security Engine**: remains the final policy enforcement point. It validates principal, action, resource, policy version, capability profile, and any required exact-scope proof before execution.
- **Tunnel/client transport**: carries MCP messages only. It is not an authorization authority.

### 3.2 Trust boundaries

1. ChatGPT/MCP request data is untrusted.
2. Tunnel authentication proves transport connectivity, not local owner intent.
3. Installed npm-module/CLI-to-Broker IPC is a separate local trust boundary.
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

Startup begins in an unactivated/recovery-pending state and denies protected operations until authorization is established. Under OD-ACT-02/07, a protected persistent-consent record may be restored automatically after Host restart only when every durable binding (installation, Host generation, Windows owner SID, exact verified OAuth Resource principal, consent mode and policy/config fingerprint) verifies. If any check fails, enter REAUTHENTICATION_REQUIRED and require fresh authentication plus local owner consent through the installed npm module/CLI. Tunnel connectivity alone never activates or restores authorization.

## 5. Local npm-module/CLI owner-control handoff

### 5.1 Owner flow

1. The owner invokes the installed Zone MCP npm module/CLI locally. The owner-facing mode-selection path requires an interactive local terminal.
2. The CLI discovers the intended local Zone MCP Host through protected rendezvous metadata. It must not choose an arbitrary process based only on PID or command line.
3. The CLI and Host perform a fresh challenge-response handoff over the local IPC channel when a fresh owner handoff is required.
4. The Host verifies the Windows principal and logon/session context, channel security, challenge freshness, client process identity and exact Host-instance binding.
5. Only after successful handoff does the owner choose one of the three ZM-012 modes. A previously verified persistent-consent recovery under OD-ACT-02/07 does not require a new interactive mode selection.
6. The Host records the owner-control event and updates its authorization state only after the required verification/consent checks.
7. ChatGPT may continue using its existing MCP connection only if that connection terminates at the same authoritative Host and the exact verified principal remains bound.

The CLI must show the selected Host identity (installation identity and process instance) before a fresh owner handoff. It must not silently activate every running Zone MCP process.

### 5.2 Already-connected host

The target use case is an MCP Host that ChatGPT has already connected to. The installed npm-module/CLI controller attaches to that exact Host without requiring a ChatGPT reconnect, provided the Host and local IPC identity checks succeed. A verified persistent-consent recovery under OD-ACT-02/07 may be completed automatically after Host restart; otherwise the owner must complete a fresh local consent handoff.

If the current Host cannot be securely identified or cannot accept the required local control handoff, the CLI must not guess or activate a different process. It must report that the Host cannot be safely attached.

The current Stage 1 implementation uses stdio. A stdio server process is normally owned by its MCP client/transport lifecycle and is not automatically attachable through a separate local control channel. The production target remains the supervised long-running Host behind the loopback HTTP endpoint. Direct stdio Tunnel was separately evaluated and not accepted because the documented path lacks the per-request Authorization header hop required for verified principal binding; see `docs/architecture/STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`.

### 5.3 Start-new-host behavior

If no eligible Host exists, the installed npm-module/CLI controller may start the canonical Host under the current Windows user. The new Host remains unactivated/recovery-pending until either a valid persistent-consent recovery passes every OD-ACT-02/07 binding check or the owner completes a fresh verified local handoff and explicit mode selection. The tunnel/client must connect to that exact Host instance. A second Host must never inherit another Host's in-memory consent or one-time proofs.

## 6. IPC protocol design

### 6.1 Candidate transport

Windows Named Pipes using Win32 CreateNamedPipeW/CreateFileW are the OWNER_APPROVED local activation transport. v1 support and validation target only the user local Windows 10 PC; Windows 11, other Windows versions, remote PCs and cross-machine compatibility are outside current scope. The pipe must:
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

1. **HELLO** вЂ” the installed npm module sends protocol version, a fresh 256-bit client nonce, installation ID and fixed request BEGIN_OWNER_ACTIVATION. Client-supplied PID/SID/session fields are never authoritative.
2. **CHALLENGE** вЂ” after OS peer verification, Host returns a fresh 256-bit challenge bound to installation ID, Host instance ID, activation generation, protocol version and observed peer tuple; challenge lifetime is 10 seconds on a monotonic clock.
3. **CHALLENGE_RESPONSE** вЂ” client echoes the challenge and bound IDs/nonces over the same live pipe connection. Host verifies the same observed peer tuple and atomically consumes the challenge before emitting a verified-handoff event.
4. **VERIFICATION** вЂ” Host rejects expired, duplicate, replayed, cross-Host, cross-generation, cross-installation or mismatched-context requests. Disconnect, timeout, restart, parse or token errors invalidate the challenge.
5. A successful handoff only allows the Host to proceed to the separately gated OD-ACT-05 mode-selection flow; the handshake itself does not select a ZM-012 mode or grant a capability.
6. **MODE_CHOICE** вЂ” owner selects one of the three modes through the local trusted interaction.
7. **ACTIVATION_RESULT** вЂ” host returns a receipt containing activation/session ID, selected mode, host instance ID, policy fingerprint, and result. Do not expose reusable secrets in this receipt.

The cryptographic proof mechanism and key lifecycle must be selected during implementation review. A shared secret embedded in a script, a static token in an environment variable, or a token stored in a readable project file is prohibited.

### 6.3 Normal module launch as owner intent

The owner-approved user intent signal is the normal local launch of the installed Zone MCP npm module through its documented CLI workflow. No separate Native Launcher installation, standalone PowerShell activation application, or additional human identity/physical-presence ceremony is required. The user selects one of the three approved ZM-012 modes in the normal Zone MCP flow. The Host/Broker must still verify the actual local IPC peer and Windows security context internally; exact OS-observed peer-token acquisition and IPC protections belong to OD-ACT-04.

A malicious process already running with the same Windows user privileges is an explicitly accepted v1 residual risk. This is not a requirement for a second Launcher or Windows Hello. Remote activation, other Windows users, wrong installation/Host context, stale/replayed requests and unauthorized background activation must still be rejected.

## 7. Authorization mode lifecycle

### 7.1 Persistent full authorization

- Store only the owner consent record, never reusable per-operation approval tokens.
- DPAPI CurrentUser is the preferred protection candidate, combined with restrictive Windows ACLs.
- Bind the record to Windows SID, Zone MCP installation identity, schema version, and canonical security-relevant policy/configuration fingerprint.
- A record is never trusted merely because it exists. After Host restart it may support automatic persistent-consent recovery only after all OD-ACT-02/07 durable bindings and integrity checks succeed; otherwise fresh authentication and local npm-module/CLI owner consent are required.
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
- Persistent mode may be restored after Host restart only through the protected OD-ACT-02/07 recovery checks; it does not require a new interactive mode selection when every binding verifies. If continuity or any binding cannot be proven, fresh authentication and local owner consent are required.

## 10. Audit events

Record at least:
- local owner-control/activation requested, accepted, rejected;
- npm-module/CLI-to-Host identity verification result;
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
| Same-user malware/UI automation | Explicitly accepted v1 residual risk; no claim of protection against same-user malware |
| Persistent-consent theft/copy | DPAPI CurrentUser, SID/install/policy binding, ACL verification |
| Policy expanded after consent | Policy fingerprint invalidation and fresh owner choice |
| Tunnel reconnect used to revive grants | Separate transport and authorization lifecycles |
| Approval prompt spoofing | Trusted local approval surface, authenticated IPC, no MCP-controlled UI content |
| Concurrent requests race with revocation | Atomic state transition, serialized authorization changes, recheck immediately before execution |
| Audit unavailable | Fail closed for protected operations and activation transitions |

## 12. Implementation sequence (documentation design plan)

1. **D1 вЂ” Contract and threat model**: freeze state machine, supported host topology, principal/session definitions, and same-user threat assumptions.
2. **D2 вЂ” Local module/Host identity**: choose how the installed npm module identifies and attaches to the exact authoritative Host; preserve installation identity. No separate signed Native Launcher is required by OD-ACT-03.
3. **D3 вЂ” IPC security prototype**: implement only an isolated handshake test harness, with no OS operation adapters and no authorization bypass.
4. **D4 вЂ” Activation state machine**: implement host-side activation state and deny-by-default integration tests while all capabilities remain disabled.
5. **D5 вЂ” Consent persistence/revocation**: DPAPI/ACL implementation and restart/corruption/revocation tests.
6. **D6 вЂ” Minimal restricted approval surface**: local Allow/deny UI and exact-scope broker integration.
7. **D7 вЂ” Security review and Windows matrix**: Windows 10 on the user local PC only for v1; replay/race/spoofing/multi-client and OS-token/DACL tests. Windows 11 and remote-PC compatibility are out of scope until separately approved.
8. Only after all gates pass may the owner review a separate capability-release proposal. This design does not pre-authorize that release.

## 13. Open decisions before implementation

- **OD-ACT-01**: CLOSED AT TARGET-ARCHITECTURE LEVEL. See docs/architecture/LONG_LIVED_HOST_TOPOLOGY.md. Implementation still requires official tunnel-client HTTP endpoint feasibility verification.
- **OD-ACT-02**: Exact authorization-session boundary for MCP clients and transport/tunnel reconnects.
- **OD-ACT-03**: CLOSED AT REQUIREMENTS LEVEL вЂ” normal npm-module launch intent, internal local-context/IPC verification, replay resistance and accepted same-user malware v1 residual risk. Implementation remains separately gated.
- **OD-ACT-04**: CLOSED AT DESIGN-REQUIREMENTS LEVEL (OWNER_APPROVED 2026-12-05). Win32 Named Pipe transport, DACL/access masks, logon-SID and OS-token verification, one-connection challenge/replay protocol, ephemeral material lifecycle and bundled internal adapter boundary are approved. D3-D6 prototype/implementation scope was later separately OWNER_AUTHORIZED on 2026-12-05; see DECISION_LOG.md. Production release and unresolved dependencies remain gated.
- **OD-ACT-05**: Mode-selection interaction and restricted-mode minimal Allow/deny UI technology.
- **OD-ACT-06**: DPAPI consent record schema, ACL setup, policy fingerprint fields, backup/recovery and revocation semantics.
- **OD-ACT-07**: Multi-client behavior and whether authorization is per host, per MCP session, or per authenticated client principal.
- **OD-ACT-08**: In-flight task behavior during revocation and host shutdown.

OD-ACT-04 is owner-approved at design level only. All other listed gates remain independent. No implementation detail outside the approved OD-ACT-04 contract should be treated as owner-approved merely because it appears as a candidate in this document.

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

## D3 overlapped I/O status update - 2026-12-05

The isolated D3 harness now uses FILE_FLAG_OVERLAPPED on both pipe handles, per-operation OVERLAPPED events for ConnectNamedPipe/ReadFile/WriteFile, a monotonic 3-second handshake deadline, CancelIoEx, and GetOverlappedResult completion draining. Local Windows 10 tests verified cancellation of a stalled post-challenge read and an idle connection wait at approximately 3 seconds. D3 remains partial/not accepted pending T3 rendezvous identity and the remaining negative/failure tests. See experiments/d3-named-pipe-prototype/README.md.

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

## Supersession notice - 2026-12-05

The owner selected the Desktop Commander-style local-agent trust model and cancelled all three ZM-012 local consent modes. This local owner-activation IPC design is historical only and is not a production prerequisite. Do not implement the former Activation Broker, owner-handoff challenge or consent-mode selection flow. The D3 prototype is retained as a historical experiment; D3 is not being accepted as a production requirement and D4 is not to start. Any local IPC needed for future relay/process lifecycle must be designed independently, without importing the cancelled owner-consent protocol.
