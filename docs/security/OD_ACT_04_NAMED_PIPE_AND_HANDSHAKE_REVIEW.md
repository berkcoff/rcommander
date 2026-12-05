# OD-ACT-04 вЂ” Named Pipe security and activation handshake review

Status: **OWNER_APPROVED / DESIGN-REQUIREMENTS GATE CLOSED; D3 ISOLATED PROTOTYPE SEPARATELY AUTHORIZED ON 2026-12-05; PRODUCTION IPC REMAINS UNAUTHORIZED.**
Date: 2026-12-05
Scope: original review was documentation-only. A later owner authorization separately permits the isolated D3 prototype under experiments/d3-named-pipe-prototype. No production pipe, Broker, Host lifecycle, Launcher, activation state machine, UI, consent store, or capability integration is authorized by OD-ACT-04 alone.

## 1. Purpose and strict scope

OD-ACT-04 selects the Windows local IPC security contract used by the already-approved npm-module launch flow. It covers the Windows IPC transport/API, pipe DACL, OS-observed peer identity, challenge/replay semantics, and ephemeral material lifecycle.

It does not implement the Broker or Host supervisor. The D3 isolated prototype was subsequently authorized by the separate owner authorization recorded in docs/DECISION_LOG.md on 2026-12-05. Production IPC and Host/Broker integration remain outside this prototype authorization.

## 2. Verified project position

- Project stage: **Stage 2 вЂ” Security foundation**. Security Engine primitives are implemented, but Stage 2 is not closed.
- Host topology: OD-ACT-01 target architecture is approved. T2 loopback Streamable HTTP endpoint is implemented and remains development-only. T3 Host supervisor/singleton, T4 local HTTP endpoint authentication, and T5 Activation Broker IPC are not implemented.
- The current MCP surface exposes only `system_info`; all six OS capability flags remain false.
- CLI-0..3, protected per-user storage and setup journal/config bootstrap exist locally, but the bootstrap config is not consumed by a production Host. The real `%LOCALAPPDATA%\ZoneMCP` root was not initialized.
- No Activation Broker, Named Pipe, local activation state machine, rendezvous record, OAuth Resource Server, or production Launcher exists.
- Existing `src/storage/windows.ts` already uses a fixed Windows PowerShell executable for narrow .NET/Windows API operations. This is an existing implementation pattern, not evidence that an IPC helper has been built or validated.

## 3. Owner-approved constraints that OD-ACT-04 must preserve

- OD-ACT-03: normal local launch of the installed Zone MCP npm module is the user-facing intent signal. No separate Native Launcher installation, second desktop application, Windows Hello, password re-entry, biometric check, or additional human-presence ceremony.
- OD-ACT-03: same-user malware/UI automation is an explicitly accepted v1 residual risk. Do not claim that a same-user pipe ACL proves a human or prevents same-user malware.
- OD-ACT-02/07: one Host/installation has one logical ChatGPT MCP connection and one verified Resource principal. Runtime Host instance/generation changes on process restart. A verified persistent-consent recovery follows the separately approved durable-binding rules; an old IPC challenge is never reused across restart.
- ZM-012 modes remain unchanged. OD-ACT-04 verifies the local handoff only; it must not select or grant a mode. Mode selection/restricted Allow-deny UX belongs to OD-ACT-05.
- ChatGPT, MCP, Tunnel, reconnect, health checks and remote requests cannot call the local activation IPC path.

## 4. Technical findings

### 4.1 Named Pipes are the appropriate Windows transport

Windows Named Pipes are the preferred local IPC mechanism already identified by the architecture. They provide a Windows securable object with a DACL, local/remote client controls, a kernel-observed client PID/session, and client-token impersonation APIs.

Node's public `node:net` API supports Windows named-pipe paths and stream connections, but its documented surface does not expose the security descriptor, client-token impersonation, or the required Win32 peer-identity APIs. Therefore `net.createServer()` alone is not an acceptable Activation Broker security boundary.

**Recommendation:** use the Win32 Named Pipe API as the security boundary. A small managed Windows IPC adapter may be bundled inside the npm package and invoked internally by the Host/CLI; it is not a separately installed application or a user-facing Native Launcher. Reuse of the existing fixed PowerShell/.NET helper pattern is the lowest-dependency candidate. Validate that packaging/runtime choice in a later isolated prototype; do not silently fall back to an unsecured Node pipe if it fails.

### 4.2 Default pipe security is prohibited

Microsoft documents that a NULL/default named-pipe security descriptor grants broad access, including read access to Everyone and anonymous users. The Broker must create the pipe with an explicit protected DACL from the first instruction; creating a default pipe and tightening its DACL afterward creates an avoidable exposure window.

Microsoft also documents that `FILE_GENERIC_WRITE` includes `FILE_APPEND_DATA`, which aliases `FILE_CREATE_PIPE_INSTANCE`. The client must not receive the right to create another server instance. Use explicit data rights rather than a broad generic-write ACE/access mask.

### 4.3 Logon SID is a better DACL boundary than account SID alone

Microsoft recommends using the logon SID in a named-pipe DACL to prevent access from remote users and users in other Terminal Services sessions. The proposed DACL therefore grants the active Windows logon SID, not a broad group such as Everyone, Authenticated Users, or BUILTIN Users. The server additionally checks the actual user SID, logon SID, session ID and logon authentication ID from the connected client's OS token/API.

This limits access to the same Windows logon session. It does not protect against a malicious process in that same session; that limitation is explicitly accepted by OD-ACT-03.

### 4.4 Client identity must come from the connected pipe, not its message

The server obtains the peer PID and session ID from the connected pipe handle using `GetNamedPipeClientProcessId` and `GetNamedPipeClientSessionId`. It then impersonates the client using `ImpersonateNamedPipeClient`, opens the thread impersonation token, and reads `TokenUser`, `TokenGroups` (including the logon SID), `TokenSessionId`, and `TokenStatistics.AuthenticationId` using `GetTokenInformation`.

The Broker compares the observed user SID, logon SID, session ID and logon authentication ID with the Host's own startup security context. PID is OS-observed correlation/audit data, not authentication by itself. The client also obtains the server PID with `GetNamedPipeServerProcessId` and compares it with the Broker PID/process-creation identity in the Host-owned protected rendezvous record; the Host-owned record and process lifecycle are T3 dependencies. A PID, parent PID, executable path, command line, environment variable, JSON field, or client-supplied SID is never sufficient proof.

`ImpersonateNamedPipeClient` failure is an unconditional rejection. The server must always call `RevertToSelf` in a `finally` path; failure to revert faults and terminates the Broker rather than allowing later requests to execute under an unintended token.

### 4.5 No reusable shared secret is needed for this handshake

The Windows DACL and OS-observed impersonation token are the peer-authentication mechanism. A static secret embedded in the npm package, a script, an environment variable, command-line argument, or readable config file would add no independent trust boundary and is prohibited.

Use CSPRNG-generated per-Host identifiers and per-attempt nonces. The challenge is short-lived, bound to the current pipe connection and Host generation, stored only in memory, and consumed once. The challenge response is a liveness/replay check over the OS-authenticated pipe; it is not a second cryptographic identity proof. No HMAC key or persistent IPC key is required for v1. Persistent-consent protection/key handling remains OD-ACT-06.

## 5. Owner-approved OD-ACT-04 technical contract

**Platform scope (OWNER_APPROVED, 2026-12-05): v1 development and compatibility target is only the user local Windows 10 PC. Windows 11, other Windows versions, remote PCs and cross-machine compatibility are outside the current support claim and are not considered tested. This scope limitation does not weaken any security requirement below.**

**OD-ACT-04-A вЂ” Transport/API (OWNER_APPROVED).** Select Windows Named Pipes using the Win32 API (`CreateNamedPipeW`/`CreateFileW`) as the local activation transport. Use a single local duplex pipe instance. Do not use loopback HTTP, MCP tools, TCP, or Node `net` alone for activation.

**OD-ACT-04-B вЂ” Creation flags and DACL (OWNER_APPROVED).** Create the first pipe instance with `CreateNamedPipeW` using `PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE`; set `PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS`; set `nMaxInstances = 1`. Use a protected explicit DACL scoped to the current logon SID. The client opens it with `CreateFileW`, `OPEN_EXISTING`, and the narrow desired-access mask `FILE_READ_DATA | FILE_WRITE_DATA | SYNCHRONIZE` (not `GENERIC_WRITE`); the DACL must not grant `FILE_CREATE_PIPE_INSTANCE`/`FILE_APPEND_DATA`, `FILE_GENERIC_WRITE`, Everyone, Authenticated Users, or broad Users access. Set `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION` on the client open so the server receives only the identity-level impersonation needed for token inspection. A pipe-name collision/first-instance failure is a hard failure; never connect to or adopt a pre-existing pipe.

The pipe name may contain a protocol marker, installation ID and cryptographically random Host instance ID. It is a locator, not a secret. Security comes from the DACL, first-instance creation, OS peer verification and Host bindingвЂ”not name obscurity.

**OD-ACT-04-C вЂ” OS-observed peer verification (OWNER_APPROVED).** On each accepted connection, obtain client PID/session from the pipe APIs, impersonate the last-read client message, and query the impersonation token. Require exact match of user SID, logon SID, session ID and logon authentication ID to the Host's expected local context. Reject missing, anonymous, lower-than-identification-level, mismatched, or unverifiable tokens. Do not authorize based on PID/image/parent PID alone. Always revert impersonation; fail closed if either impersonation or revert fails.

**OD-ACT-04-D вЂ” Challenge and replay protocol (OWNER_APPROVED).** Use one connection per activation attempt and strict length-prefixed UTF-8 JSON frames over byte-mode pipe. Proposed maximum frame size: 16 KiB. Proposed connection/handshake timeout: 3 seconds; challenge lifetime: 10 seconds, measured with a monotonic clock. Protocol version is explicit and unknown versions/fields are rejected.

Logical exchange:
1. `HELLO`: client sends protocol version, random 256-bit client nonce, installation ID and the fixed request type `BEGIN_OWNER_ACTIVATION`. Client PID/SID/session fields are not accepted as authority.
2. Server reads the message, obtains the actual pipe PID/session and impersonation token, and verifies the local context. The client independently checks the server PID with `GetNamedPipeServerProcessId` against the protected Host rendezvous record before trusting the challenge.
3. `CHALLENGE`: server returns a CSPRNG-generated 256-bit challenge, installation ID, Host instance ID, activation generation, protocol version and challenge expiry interval.
4. `CHALLENGE_RESPONSE`: client echoes the challenge and the bound IDs/nonces. The server verifies that the response arrived on the same live pipe connection, from the same observed peer tuple, before expiry.
5. The server atomically consumes the challenge before emitting a verified-handoff event to the Host. A challenge is never accepted twice. Disconnect, timeout, Host generation change, policy/installation mismatch, duplicate response or any parse/identity error invalidates it.
6. The Host may proceed to the separately gated mode-selection step (OD-ACT-05). This handshake does not select a ZM-012 mode or grant a Security Engine capability.

No HMAC/shared secret is used in this version. The OS token authenticates the local peer; the nonce provides freshness and one-time replay resistance. Do not describe the nonce echo as cryptographic proof of a human or executable identity.

**OD-ACT-04-E вЂ” Ephemeral material and lifecycle (OWNER_APPROVED).** Installation ID is a stable non-secret identifier. Host instance ID and activation generation are freshly random for each Host process incarnation. Client nonce and challenge are freshly random for each attempt. Pending challenges exist only in Host/Broker memory, are never persisted or logged, and are destroyed on disconnect, expiry, revocation, Broker failure or Host restart. No reusable IPC secret is stored. Persistent-consent records and DPAPI material remain OD-ACT-06.

**OD-ACT-04-F вЂ” Broker runtime boundary (OWNER_APPROVED).** Preferred low-dependency candidate: an internal Windows IPC adapter shipped as part of the npm package and launched/owned by the Zone MCP Host using the existing fixed PowerShell/.NET helper pattern. It is an invisible implementation worker, not a separate installation, desktop app, or user-facing Launcher. The Host remains the sole authorization authority; the helper can only report a verified local handoff over a private Host-owned process channel. The exact adapter packaging must be validated in the isolated prototype. If the required Win32 flags/token checks cannot be implemented and tested reliably in that adapter, stop and return to the owner rather than weaken the contract.

## 6. Failure behavior

All of the following fail closed and produce a bounded audit result without recording secrets: pipe creation collision/squatting; DACL creation or verification failure; remote connection; different user/logon SID/session; token query failure; impersonation/revert failure; missing/invalid PID/session API result; wrong Host/installation/generation; expired, duplicate or replayed challenge; client disconnect; malformed/oversized frame; unknown protocol version/field; timeout; Broker crash; Host/Broker private-channel loss; or audit failure where the activation transition requires audit.

A successful IPC handshake only proves the approved local handoff context for that exact Host generation. It does not by itself enable any capability or bypass Security Engine policy.

## 7. Required negative-test matrix before implementation can be accepted

1. Same user and same logon session: expected client can connect and complete one fresh handshake.
2. Different Windows user: DACL rejects before protocol processing.
3. Same account but different logon SID/session: DACL or OS token/session check rejects.
4. Remote named-pipe client: rejected by `PIPE_REJECT_REMOTE_CLIENTS`.
5. Pre-created/squatted pipe name: Host's `FILE_FLAG_FIRST_PIPE_INSTANCE` fails; Host does not attach to it.
6. Additional pipe instance/client: cannot create or attach a second server instance.
7. Client-supplied PID/SID/session/Host ID lies: ignored; OS-observed values control the decision.
8. Impersonation API failure or wrong token: rejected; no request is processed under Broker identity.
9. Revert-to-self failure: Broker faults/stops; no later request is served.
10. Expired, duplicate, replayed, cross-Host, cross-generation or cross-installation challenge: rejected.
11. Client disconnect, partial frame, malformed UTF-8/JSON, unknown field/version, oversized frame and slow/incomplete request: bounded rejection and resource cleanup.
12. Concurrent requests and pipe reconnect races: one request/one challenge semantics; no duplicate activation event.
13. Host restart: all old challenges fail; new Host instance/generation receives fresh challenge state. Persistent-consent recovery is tested separately under OD-ACT-02/07, not by replaying IPC material.
14. Remote MCP/Tunnel request: cannot create, call or influence the local activation pipe.
15. Windows 10 on the user local PC: verify DACL, peer-token, remote-rejection, first-instance and replay behavior. Windows 11, other Windows versions and remote PCs are outside v1 support and are not part of the current validation matrix.

Use disposable test processes and accounts/VMs. Do not create local Windows accounts, change ACLs on the user's real profile, or modify system security settings as part of a design review.

## 8. Dependencies and explicit non-goals

- **OD-ACT-01/T3:** Host supervisor, singleton, protected rendezvous and exact Host/Broker process ownership are not implemented. The IPC handshake binds to Host instance/generation, but it does not design the full rendezvous/supervisor lifecycle.
- **OD-ACT-03:** owner intent and same-user residual-risk boundary are already approved; this review does not reopen them.
- **OD-ACT-05:** mode-selection and restricted Allow/deny UI remain open. No UI is selected here.
- **OD-ACT-06:** DPAPI consent record, persistent key/record schema, invalidation and revoke remain open. No persistent IPC secret is introduced.
- **OD-ACT-08:** in-flight operation behavior during revoke/shutdown remains open.
- **OD-AUTH-01/ZM-013/ZM-014:** OAuth Resource Server and verified ChatGPT identity remain separate from local Windows IPC.
- No HTTP endpoint authentication, Tunnel, OAuth, Host supervisor, PowerShell launch UX, activation state machine, Security Engine integration, OS tool, or capability is implemented or authorized here.

## 9. Review result and decision boundary

The recommended design is Windows Named Pipes with explicit Win32 creation flags and DACL, logon-SID scoping, OS-observed PID/session plus impersonation-token verification, a Host/generation-bound single-use nonce handshake, and no reusable shared secret. A bundled internal PowerShell/.NET adapter is the preferred npm-compatible implementation candidate, subject to a separately authorized prototype.

**Decision: OWNER_APPROVED / OD-ACT-04 CLOSED AT DESIGN-REQUIREMENTS LEVEL ONLY (2026-12-05).** The owner ratified sections 5AвЂ“5F in full, with the explicit v1 platform limitation above. Closing this gate did not itself authorize the isolated IPC prototype, Broker/Host implementation, Security Engine integration, capability enablement, or production implementation. The isolated D3-D6 work was later separately authorized; production implementation and capability enablement remain subject to their own boundaries.

## 10. Microsoft and runtime references

- CreateNamedPipeW, `PIPE_REJECT_REMOTE_CLIENTS`, `FILE_FLAG_FIRST_PIPE_INSTANCE`, and security descriptor: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-createnamedpipew
- Named Pipe Security and Access Rights; default DACL, logon SID, `FILE_GENERIC_WRITE` / `FILE_CREATE_PIPE_INSTANCE`: https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights
- GetNamedPipeClientProcessId: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientprocessid
- GetNamedPipeClientSessionId: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientsessionid
- ImpersonateNamedPipeClient and mandatory failure handling/RevertToSelf: https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-impersonatenamedpipeclient
- Access Tokens / GetTokenInformation: https://learn.microsoft.com/en-us/windows/win32/secauthz/access-tokens
- Node.js `node:net` IPC API: https://nodejs.org/api/net.html
- .NET PipeAccessRights: https://learn.microsoft.com/en-us/dotnet/api/system.io.pipes.pipeaccessrights

## 12. D3 overlapped I/O implementation update - 2026-12-05

The D3 isolated harness now opens both server and client pipe handles with FILE_FLAG_OVERLAPPED. ConnectNamedPipe, ReadFile and WriteFile use per-operation OVERLAPPED structures/events and a monotonic 3-second deadline. Expired pending operations are cancelled with CancelIoEx and their completion is drained with GetOverlappedResult before OVERLAPPED/event storage is released. Immediate completions are checked against the same deadline.

Validated on the local Windows 10 PC:
- normal same-logon handshake, token identity and one-time challenge acceptance;
- duplicate response rejected;
- DACL read-back and first-instance collision rejection;
- stalled client after challenge: server pending read cancelled at approximately 3 seconds;
- idle server waiting for a client: pending ConnectNamedPipe cancelled at approximately 3 seconds.

This closes the earlier missing basic timeout/cancellation behavior in the isolated harness only. D3 remains PARTIAL / NOT ACCEPTED because T3 rendezvous/server process-creation identity and the remaining negative/failure matrix are outstanding. Exact evidence is in experiments/d3-named-pipe-prototype/README.md.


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

This review and the D3 Named Pipe prototype are retained as historical engineering work only. The owner subsequently approved the simpler Desktop Commander-style trust model in `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`. Logon-SID-scoped Named Pipe DACL, per-request impersonation-token verification, AuthenticationId matching and the one-time local IPC challenge are no longer production requirements. D3 is stopped; D4 must not start; production T3 for this design is not required.

## Supersession notice - 2026-12-05

The production requirement for this OD-ACT-04 Named Pipe owner-activation handshake is superseded by the simplified Desktop Commander-style trust model and cancellation of ZM-012 local consent modes. The D3 prototype remains historical evidence only. Do not continue D3 completion testing or start D4 for this former consent channel. This does not preclude a separately designed local IPC mechanism if a future relay/Host lifecycle requirement genuinely needs one.
