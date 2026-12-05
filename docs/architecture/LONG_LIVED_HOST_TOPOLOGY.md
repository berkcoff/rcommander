# OD-ACT-01 — Long-Lived MCP Host and Exact-Instance Activation Topology

Status: **OWNER-AUTHORIZED ARCHITECTURE DESIGN; DOCUMENTATION ONLY**
Decision scope: close OD-ACT-01 at target-architecture level
Baseline inspected: 57224092e086db24e114671b0282d1690643f05e
Date: 2026-12-04

## 1. Decision

Adopt a **single long-lived Zone MCP Host using a loopback Streamable HTTP MCP endpoint**, with the Secure MCP Tunnel client operating as a separate transport process that forwards the remote ChatGPT connection to that endpoint.

The normal local invocation of the installed Zone MCP npm module/CLI is the owner-control entry point, as required by OD-ACT-03. The CLI acts as the local controller: it discovers and authenticates to the authoritative Host through the local Activation Broker, starts the Host only when none is running, and presents the approved ZM-012 interaction. No separate installed Native Launcher or standalone PowerShell activation application is required. It must not create a second active Host when one already exists.

The Host may be running and ChatGPT may already be connected while its authorization state is unactivated or awaiting persistent-consent recovery. A remote connection, tunnel connection, MCP initialize, tool discovery, reconnect, or health check never activates it. The owner's normal local invocation of the installed Zone MCP npm module/CLI is the approved intent signal; internal Windows-context/IPC checks remain mandatory. A fresh mode selection is required only when no valid persistent-consent recovery applies.

This remains the owner-approved target transport topology. OD-ACT-03 subsequently defines the installed npm module/CLI as the local owner-control entry point; references below to the PowerShell Launcher are superseded by that requirement. This document does not implement or authorize the Host supervisor, HTTP authentication, tunnel, local CLI-to-Host integration, IPC production code, activation state machine, approval UI, persistent consent, or any OS capability.

## 2. Why this topology

The current server entry point calls `serveStdio(createServer)`. In stdio mode, the MCP client typically owns the server process and its stdin/stdout pipes. A separate PowerShell process cannot safely attach to those streams or assume ownership of that server instance.

A supervised long-lived Host with a local HTTP endpoint separates:
- Host process lifetime;
- MCP request transport;
- Secure MCP Tunnel connectivity;
- local owner control and authorization.

The installed npm module/CLI uses the local Activation Broker as a stable control plane to the exact process that handles MCP requests. It also avoids starting a duplicate server merely to establish or inspect local owner consent for an existing ChatGPT connection.

## 3. Target process topology

```text
                      ChatGPT
                         |
                OpenAI Secure MCP Tunnel
                         |
                 tunnel-client process
                         |
              outbound tunnel connection
                         |
            local Streamable HTTP endpoint
                    127.0.0.1
                         |
              +----------------------+
              |  Zone MCP Host      |
              |  single instance    |
              |                      |
              | MCP HTTP adapter     |
              | Request/session ctx  |
              | Activation Broker    |
              | Security Engine      |
              | Audit                |
              +----------------------+
                         ^
                         | authenticated local IPC
                         |
              installed npm module / CLI
                 local interactive mode
                         |
             owner consent when required
```

The diagram is logical. The tunnel-client must be configured to forward only to the intended loopback endpoint. No public inbound listener, router port forwarding, or externally reachable local HTTP bind is allowed.

## 4. Process roles and ownership

### 4.1 Zone MCP Host

- One authoritative Host instance per installation/user profile by default.
- Owns the MCP HTTP endpoint, MCP sessions, Activation Broker, Security Engine, audit writer and authorization state.
- Runs under the standard Windows user account; no service/admin elevation by default.
- Binds only to IPv4 loopback (127.0.0.1) or an explicitly reviewed loopback equivalent.
- Starts in `HOST_UNACTIVATED`, regardless of tunnel/client connectivity.
- Remains the only process allowed to execute future domain adapters after separate capability-release approval.
- Does not expose activation or mode-selection methods as MCP tools.

### 4.2 Host Supervisor

A future small supervisor/launcher process may own Host lifecycle, restart policy and health monitoring. It is not an authorization authority and cannot activate the Host. It must:
- enforce one Host instance per installation/user profile;
- create and hold the single-instance lock;
- start the Host with a private control channel;
- monitor process exit and perform safe shutdown;
- never interpret tunnel connectivity as owner consent.

The exact packaging boundary (Host self-supervision versus separate supervisor process) remains an implementation detail. The externally visible invariant is one authoritative Host instance and one authoritative local endpoint.

### 4.3 Secure MCP Tunnel client

- Runs separately from the Host.
- Connects outbound to the supported Secure MCP Tunnel service.
- Forwards MCP traffic only to the configured loopback HTTP endpoint.
- Does not own or modify authorization state.
- Cannot call local activation methods through MCP.
- On endpoint loss, remote calls fail; it must not start a parallel Host with inherited authorization.
- Tunnel credentials are stored outside repository files and logs.

### 4.4 Installed npm module / local CLI controller

The documented owner entry point is the normal local invocation of the installed Zone MCP npm module. There is no separate installed Native Launcher or standalone PowerShell activation application. The local CLI/controller:
1. Requires an interactive local terminal for the owner-facing ZM-012 mode selection; non-interactive/background invocation cannot silently select a mode.
2. Discovers the installation's Host using protected local rendezvous metadata.
3. If exactly one valid Host is running, authenticates to that instance's Activation Broker.
4. If no Host is running, starts the canonical Host through the approved lifecycle owner, waits for readiness, then authenticates to that newly started instance.
5. If more than one candidate or an identity mismatch exists, stops and fails closed; it never guesses.
6. Displays a concise identity/status for the exact Host and asks the owner to choose one of the three approved ZM-012 modes when a fresh choice is required.
7. Sends the authenticated activation/control request over the local Named Pipe channel.
8. Verifies that any activation receipt reports the same Host instance ID and policy fingerprint.

The CLI must not launch a second Host when a healthy authoritative Host already exists. It must not expose a flag such as `--allow-all` or accept mode selection from untrusted environment variables or remote MCP arguments. OD-ACT-02/07 recovery rules apply: a verified persistent-consent recovery after Host restart does not require a new interactive mode selection; failed verification requires reauthentication and fresh owner consent.

## 5. Exact-instance discovery and single-instance enforcement

### 5.1 Protected rendezvous record

A per-user installation may publish a local rendezvous record containing:
- protocol/schema version;
- installation ID;
- Host instance ID (fresh random identifier per process start);
- loopback endpoint and port;
- process ID as informational locator;
- process start time or OS process creation identity;
- endpoint authentication key reference/credential handle, not a plaintext reusable secret;
- record generation and integrity metadata.

The record is a discovery hint, not proof of identity. The Launcher must authenticate the endpoint and verify OS process identity before activation.

### 5.2 Single-instance lock

The supervisor/Host must acquire a Windows named mutex or equivalent OS-backed single-instance primitive scoped to the installation and Windows user SID. The lock:
- is created with an explicit restrictive security descriptor;
- is held for the Host lifetime;
- is not considered authorization;
- is released by OS process termination;
- prevents normal duplicate starts and endpoint races.

If a stale rendezvous record exists without a live lock/valid Host, it may be safely replaced only after process/endpoint verification. If a live lock exists but the corresponding Host cannot be authenticated, Launcher fails closed and reports an instance-integrity conflict.

A mutex name alone is not secret and does not authenticate the Host.

### 5.3 Endpoint authentication

Loopback is not a trust boundary by itself. The HTTP endpoint must require local client authentication using a short-lived, per-Host credential provisioned through a protected local mechanism. Do not put a reusable bearer token in command-line arguments, environment variables, repository config, or logs.

The Host must additionally validate loopback binding, HTTP Host/Origin expectations as appropriate to the MCP transport, request size/time limits, and reject non-local peers. The exact credential mechanism and local ACL design remain implementation/security review gates.

T2's current development endpoint deliberately has no client authentication because it exposes only the harmless `system_info` tool and binds to loopback. This is not a production or tunnel-ready endpoint; do not configure `tunnel-client` to reach it.

The Activation Broker should use a separate local IPC channel (Named Pipes remain the preferred candidate) rather than reusing the MCP HTTP endpoint. Activation protocol messages must never be exposed to ChatGPT.

## 6. Startup, activation, and reconnect lifecycle

### 6.1 Host starts before owner activation

1. Supervisor starts the single Host (or Host is already running).
2. Host binds its loopback endpoint and publishes protected rendezvous metadata.
3. Tunnel-client connects to that endpoint; ChatGPT may send MCP initialize/discovery requests and discover harmless tools. The current SDK v2.4.0 protocol path is stateless per request; do not assume a persistent MCP session ID.
4. Host begins in an unactivated/recovery-pending state; no protected operation is allowed until authorization is established.
5. The Host may restore persistent consent only after every OD-ACT-02/07 binding is verified; otherwise it remains `REAUTHENTICATION_REQUIRED` and protected operations are denied.
6. If the owner needs to inspect/control the Host or a fresh consent choice is required, the owner invokes the installed Zone MCP npm module/CLI locally.
7. The CLI attaches to the exact existing Host over the approved Named Pipe protocol; this local handoff is not required for an already verified persistent-consent recovery.
8. If no valid persistent-consent recovery applies, the owner selects persistent full, current-session full, or restricted per-operation mode.
9. The Host transitions its authorization state; the already-established ChatGPT MCP connection continues to target the same process.

No ChatGPT reconnect is required merely because the owner activates the Host, provided tunnel requests continue reaching the same Host endpoint. Under the current stateless SDK protocol path, each HTTP request is handled separately while Host-owned authorization state persists in the process. If a tunnel implementation requires reconnect, it must reconnect to the same Host endpoint; reconnect does not itself activate or extend consent.

### 6.2 No Host running

1. Owner invokes the installed Zone MCP npm module/CLI locally.
2. The CLI asks the approved lifecycle owner to start the canonical Host.
3. Host becomes ready but remains unactivated until a valid consent state is established.
4. The CLI authenticates to that exact Host and presents mode selection if no verified persistent-consent recovery applies.
5. Tunnel-client may connect to the endpoint, or an already configured tunnel-client may reconnect.
6. ChatGPT connects to that Host.

The Host is not considered authorized merely because the local CLI started it or the tunnel connected. A verified persistent-consent recovery or a completed local owner-consent handoff is still required.

### 6.3 Host restart

- A new Host process receives a fresh Host instance ID and generation; no old in-memory session ID or one-time proof is resumed.
- Session-only consent and restricted one-time grants do not survive Host restart.
- Persistent consent may be restored automatically only when the protected record and every OD-ACT-02/07 binding verify: installation, Host generation, Windows owner SID, exact verified OAuth Resource principal, consent mode and policy/config fingerprint. Recovery must not extend consent lifetime or weaken scope.
- If any binding is missing, corrupt, stale or unverifiable, automatic restoration is forbidden; enter `REAUTHENTICATION_REQUIRED`, deny protected operations, and require fresh authentication plus local owner consent through the npm module/CLI.
- The supervisor must not copy in-memory authorization or one-time proofs into a replacement process.
- Tunnel reconnection alone never restores authorization; only the separately verified persistent-consent recovery path may do so.

### 6.4 Tunnel/client reconnect

- Reconnect is transport lifecycle only; it cannot create, upgrade, or extend consent.
- For a transport loss or tunnel-client restart while the same Host remains alive, the one configured logical connection may recover without a new interactive mode selection only while the existing Host-owned authorization binding remains valid.
- After a full Host restart, persistent mode may be restored only through the protected OD-ACT-02/07 verification path described above. Current-session mode is not silently upgraded or extended; if continuity cannot be proven, fresh authentication and owner consent are required. One-time grants are never replayed.
- Under the current stateless SDK protocol path, reconnect does not resume a protocol session ID. Each request must be bound to the exact verified OAuth principal and current Host authorization generation.
- A tunnel-client must never silently spawn a parallel Host as a fallback.

## 7. MCP session and authorization-session mapping

The Host is process-singleton, but authorization still needs a precise principal/session scope. The pinned MCP TypeScript SDK v2.4.0 exposes a stateless per-request handler for the current 2026-07-28 protocol revision; that revision does not use `Mcp-Session-Id`. The Node Host process remains long-lived, but `createMcpHandler` builds a fresh MCP server instance for each HTTP request.

Consequences for Zone MCP:
- Do not use `Mcp-Session-Id` or a ChatGPT conversation identifier as the authorization-session identity for the current protocol path.
- Any owner activation and authorization-generation state must live in a Host-owned shared service, not in an individual per-request `McpServer` instance.
- After OAuth is implemented, each request must carry a verified principal from the Resource Server boundary. Bind authorization state to the verified issuer + subject and the Host activation generation; do not infer identity from tunnel IDs or MCP arguments.
- Local test clients and any additional tunnel/client ingress remain untrusted/unactivated unless separately enrolled by a future owner decision.
- A policy/consent change increments authorization generation. Requests created under an older generation are rechecked and cannot retain stale grants.
- The exact mapping between verified OAuth principal, configured tunnel ingress and ZM-012 session/full/restricted mode remains OD-ACT-02 / OD-ACT-07 and must be specified before those modes are implemented.

This is a proposed default scope for architecture, not a new owner decision granting multi-client trust. If the tunnel cannot provide a reliable ingress identity, the Host must not treat all loopback clients as ChatGPT. The implementation must use a dedicated tunnel-facing endpoint/credential or keep additional clients denied.

## 8. Failure and safety invariants

The following conditions fail closed:
- multiple Host candidates or lock/record mismatch;
- endpoint responds but cannot prove expected installation and Host instance identity;
- non-loopback bind or unexpected remote peer;
- missing/invalid endpoint credential;
- Activation Broker unavailable or IPC authentication fails;
- stale, replayed or mismatched challenge;
- tunnel attempts to reach a different endpoint;
- Host restart, policy fingerprint change, corrupt persistent consent;
- ambiguous MCP client/ingress identity;
- audit failure or authorization-state race.

No fallback may:
- activate all discovered Zone MCP processes;
- start a second Host to avoid a failed attach;
- inherit consent from the old process into a new one;
- convert transport connectivity into authorization;
- expose a public HTTP port.

## 9. Target implementation sequence

1. **T1 — Transport feasibility spike (documentation gate PASSED):** current official Secure MCP Tunnel documentation supports forwarding to a private MCP server over HTTP or stdio. The exact tunnel-client profile and live forwarding are still unverified; validate them before tunnel setup.
2. **T2 — Host transport adapter (IMPLEMENTED):** `src/http.ts` adds a Streamable HTTP entry point bound only to `127.0.0.1`; stdio remains for local tests. Host/Origin checks and a 64 KiB request-body cap are enabled. Only `system_info` is exposed. The HTTP endpoint has no OAuth and is not yet eligible for Secure MCP Tunnel.
3. **T3 — Host supervisor and singleton:** implement single-instance lifecycle, protected rendezvous record, loopback-only binding and health/readiness separation.
4. **T4 — Local endpoint authentication:** add narrowly scoped tunnel-client-to-Host authentication and negative tests; no activation privileges.
5. **T5 — Activation Broker IPC:** implement separately after OD-ACT-02 through OD-ACT-08 contracts and security review are resolved.
6. **T6 — npm module/CLI controller attach/start:** attach to the exact Host or start the canonical one; verify Host identity and the local control/activation receipt.
7. **T7 — Activation state integration:** only after separate owner review of implementation plan; all OS capability adapters remain disabled.
8. **T8 — Windows 10 local-PC validation:** test duplicate start, stale metadata, process replacement, tunnel restart, Host restart, spoofing, wrong-client access and fail-closed behavior. Windows 11, other Windows versions and remote PCs are outside the approved v1 compatibility scope.

Every transport/supervisor milestone must preserve the invariant: only `system_info` is registered until a separate capability-release approval.

## 10. Decision boundary and remaining open items

OD-ACT-01 is considered **closed at target-topology level** by this document:
- long-lived single Host;
- loopback Streamable HTTP MCP endpoint;
- separate Secure MCP Tunnel client;
- installed npm module/CLI acts as the local owner-control entry point and attaches to the exact Host through the local Activation Broker;
- one Host instance per installation/user profile;
- no activation from remote connection or reconnect.

Independent gates and current status (see `DECISION_LOG.md` for the append-only decision history):
- OD-ACT-02 / OD-ACT-07: OWNER_APPROVED. Exact single logical ChatGPT connection, principal/installation/Host/Windows-owner/policy binding, transport recovery and verified persistent-consent recovery are defined in `OD_ACT_02_07_AUTHORIZATION_SESSION_AND_CLIENT_MODEL.md`.
- OD-ACT-03: OWNER_APPROVED at requirements level. Normal installed npm-module launch is the intent signal; internal local IPC/Windows-context and replay protections are required; same-user malware is a v1 residual risk. No separate Native Launcher. See `OD_ACT_03_LAUNCHER_AUTHENTICITY_AND_OWNER_PRESENCE_REVIEW.md`.
- OD-ACT-04: OWNER_APPROVED design contract; isolated D3 prototype validated, but D3 remains OPEN / NOT ACCEPTED pending the remaining real environment/failure checks and production T3 dependencies. See `OD_ACT_04_NAMED_PIPE_AND_HANDSHAKE_REVIEW.md` and the experiment README.
- OD-ACT-05: ZM-012 modes and separation from ChatGPT capability-category settings are OWNER_APPROVED; local interaction implementation details remain in the OD-ACT-05 review.
- OD-ACT-06: DPAPI consent-record schema, ACL setup, policy fingerprint and revocation implementation details remain OPEN.
- OD-ACT-08: in-flight operation behavior during revocation/shutdown remains OPEN.
- OD-AUTH-01 / ZM-013: OAuth Resource Server provider and implementation remain OPEN. The HTTP endpoint has no OAuth and is not tunnel-ready.
- ZM-014: actual ChatGPT-account identity pairing eligibility/implementation remains OPEN; no third-party identity substitution.
- T1: official tunnel documentation supports HTTP and stdio, but the evaluated direct-stdio candidate is not accepted because the documented stdio path has no per-request Authorization header hop required by the approved principal-binding model. See `STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`.
- T2: loopback HTTP adapter is implemented for `system_info` only; OAuth and local endpoint authentication are absent. Do not expose it through Secure MCP Tunnel until those gates are implemented.

This document is an architecture decision record, not implementation authorization. All OS capabilities remain disabled; Stage 2 remains open.

## D3/T3 rendezvous identity prototype update - 2026-12-05

The isolated D3 experiment now prototypes a protected rendezvous record containing installation ID, Host instance ID/generation, Named Pipe locator, PID, process creation FILETIME and image path. The record is protected by a current-account/SYSTEM/Administrators DACL; the client compares the OS-observed Named Pipe server PID with the record and verifies the live process creation identity. This is only an isolated experiment under `experiments/d3-named-pipe-prototype/`; it does not implement the T3 supervisor, singleton mutex, production Local AppData record lifecycle, stale-record recovery, or endpoint authentication. The current client is still a thread in the server harness process, so a separate Launcher-process test remains a prerequisite before D3 can be accepted.

## D3 cross-process rendezvous verification update - 2026-12-05

The D3 positive handshake uses a separate PowerShell client process. The server verifies a distinct OS-observed client PID and impersonation token; the client independently verifies the pipe server PID against the protected rendezvous record and live process creation FILETIME/image path. The expanded harness later added impersonation/token-query/revert failure injections and passed three consecutive complete Windows 10 runs. This validates the isolated D3/T3 process-identity prototype only; actual second-user/logon-session/remote-machine checks, live Host/Broker restart/crash, audit failure, production T3 supervisor/singleton/rendezvous lifecycle and endpoint authentication remain unimplemented or untested. D3 remains OPEN / NOT ACCEPTED; D4 has not started.

## Supersession notice - 2026-12-05

The owner subsequently selected the Desktop Commander-style Remote Device / relay architecture as the Zone MCP remote-transport target. OpenAI Secure MCP Tunnel is no longer the intended product transport (it may remain a development/evaluation option). The detailed Zone MCP device OAuth, relay protocol, ChatGPT-to-relay authentication, lifecycle and deployment design are still required before implementation. See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.

## Owner decision supersession - local consent and D3/T3 dependencies - 2026-12-05

The owner cancelled all three ZM-012 local consent modes and selected the Desktop Commander-style local-agent trust model. The former local owner-activation handoff, OD-ACT-04 Named Pipe challenge, OD-ACT-05 local mode UI, and protected T3 rendezvous as a prerequisite for that handoff are superseded. Do not continue D3/D4 or the former Activation Broker integration.

A local Host supervisor may still be useful to manage one local MCP process and its relay connection, but it must be redesigned around the selected local-agent/relay architecture rather than the cancelled owner-consent state machine. Existing T3 implementation artifacts are uncommitted and must be treated as experimental pending a new architecture review. Remote device OAuth, relay authentication and credential protection remain separate requirements.
