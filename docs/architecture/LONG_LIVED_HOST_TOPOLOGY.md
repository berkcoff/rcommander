# OD-ACT-01 — Long-Lived MCP Host and Exact-Instance Activation Topology

Status: **OWNER-AUTHORIZED ARCHITECTURE DESIGN; DOCUMENTATION ONLY**
Decision scope: close OD-ACT-01 at target-architecture level
Baseline inspected: 57224092e086db24e114671b0282d1690643f05e
Date: 2026-12-04

## 1. Decision

Adopt a **single long-lived Zone MCP Host using a loopback Streamable HTTP MCP endpoint**, with the Secure MCP Tunnel client operating as a separate transport process that forwards the remote ChatGPT connection to that endpoint.

The PowerShell activation launcher is a local owner-control client. It discovers and authenticates to the already-running Host through its local Activation Broker and activates that exact Host instance. It must not create a second active Host when one already exists.

The Host may be running and ChatGPT may already be connected while its authorization state remains `HOST_UNACTIVATED`. A remote connection, tunnel connection, MCP initialize, tool discovery, reconnect, or health check never activates it. The owner's explicit local invocation of the Zone MCP PowerShell launcher and local mode selection are required.

This is the selected target topology for future implementation. It does not implement or authorize the Host supervisor, HTTP transport, tunnel, Launcher, IPC, activation state machine, approval UI, persistent consent, or any OS capability.

## 2. Why this topology

The current server entry point calls `serveStdio(createServer)`. In stdio mode, the MCP client typically owns the server process and its stdin/stdout pipes. A separate PowerShell process cannot safely attach to those streams or assume ownership of that server instance.

A supervised long-lived host with a local HTTP endpoint separates:
- Host process lifetime;
- MCP request transport;
- Secure MCP Tunnel connectivity;
- local owner activation and authorization.

This gives the PowerShell Launcher a stable, authenticated local control plane to the exact process that handles MCP requests. It also avoids starting a duplicate server merely to activate an existing ChatGPT connection.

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
              Start-ZoneMcp.ps1
              interactive PowerShell
                         |
                  owner selects mode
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

### 4.4 PowerShell activation launcher

The documented owner entry point is `Start-ZoneMcp.ps1`. Its behavior:
1. Verify it is running in an interactive local PowerShell session under the intended Windows user.
2. Discover the installation's registered Host endpoint using protected local rendezvous metadata.
3. If exactly one valid Host is running, authenticate to that instance's Activation Broker.
4. If no Host is running, start the canonical Host through the supervisor, wait for readiness, then authenticate to that newly started instance.
5. If more than one candidate or an identity mismatch exists, stop and fail closed; never guess.
6. Display a concise identity/status for the exact Host and ask the owner to choose one of the three approved modes.
7. Send the authenticated activation request over the local control channel.
8. Verify the activation receipt reports the same Host instance ID and policy fingerprint.

The Launcher must not launch a second Host when a healthy authoritative Host already exists. It must not expose a flag such as `--allow-all` or accept mode selection from untrusted environment variables/remote MCP arguments.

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
4. Host remains `HOST_UNACTIVATED`.
5. Every protected operation is denied by the Security Engine.
6. Owner manually runs `Start-ZoneMcp.ps1` in interactive PowerShell.
7. Launcher attaches to the exact existing Host and completes the authenticated local handoff.
8. Owner selects persistent full, current-session full, or restricted per-operation mode.
9. The Host transitions its authorization state; the already-established ChatGPT MCP connection continues to target the same process.

No ChatGPT reconnect is required merely because the owner activates the Host, provided tunnel requests continue reaching the same Host endpoint. Under the current stateless SDK protocol path, each HTTP request is handled separately while Host-owned authorization state persists in the process. If a tunnel implementation requires reconnect, it must reconnect to the same Host endpoint; reconnect does not itself activate or extend consent.

### 6.2 No Host running

1. Owner invokes `Start-ZoneMcp.ps1`.
2. Launcher asks the supervisor to start the canonical Host.
3. Host becomes ready but remains `HOST_UNACTIVATED`.
4. Launcher authenticates to that exact Host and owner selects a mode.
5. Tunnel-client may connect to the endpoint, or an already configured tunnel-client may reconnect.
6. ChatGPT connects to that Host.

The Host is not considered activated merely because Launcher started it. Mode selection and completed handoff are still required.

### 6.3 Host restart

- A new Host process receives a new Host instance ID and starts `HOST_UNACTIVATED`.
- Session-only and restricted grants are lost.
- Persistent consent may be retained as a protected preference, but must not auto-activate the new Host. Fresh interactive PowerShell handoff is still mandatory.
- The supervisor must not copy in-memory authorization or one-time proofs into a replacement process.
- Tunnel reconnection to the restarted Host cannot restore authorization.

### 6.4 Tunnel/client reconnect

- Reconnect is transport lifecycle only.
- It cannot create, upgrade, resume without proof, or extend an authorization session.
- Under the current stateless SDK protocol path, reconnect establishes transport reachability again; it does not resume a protocol session ID.
- Any authorization state is checked from Host-owned activation generation and verified OAuth principal on each request. A reconnect cannot create, restore or extend authorization.
- A tunnel-client must never silently spawn another Host as a fallback.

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
6. **T6 — PowerShell Launcher attach/start:** attach to the exact Host or start the canonical one; verify Host identity and activation receipt.
7. **T7 — Activation state integration:** only after separate owner review of implementation plan; all OS capability adapters remain disabled.
8. **T8 — Windows 10 and Windows 11 validation:** test duplicate start, stale metadata, process replacement, tunnel restart, host restart, spoofing, wrong-client access and fail-closed behavior.

Every transport/supervisor milestone must preserve the invariant: only `system_info` is registered until a separate capability-release approval.

## 10. Decision boundary and remaining open items

OD-ACT-01 is considered **closed at target-topology level** by this document:
- long-lived single Host;
- loopback Streamable HTTP MCP endpoint;
- separate Secure MCP Tunnel client;
- PowerShell Launcher attaches to exact Host through local Activation Broker;
- one Host instance per installation/user profile;
- no activation from remote connection or reconnect.

Still open and not decided here:
- OD-ACT-02: exact authorization-session boundary and reconnect continuity.
- OD-ACT-03: launcher authenticity, owner-presence assurance and same-user malware threat assumptions.
- OD-ACT-04: final Named Pipe APIs, DACL, peer verification, proof and key lifecycle.
- OD-ACT-05: mode selection and restricted Allow/deny UI implementation.
- OD-ACT-06: DPAPI consent record and revocation implementation details.
- OD-ACT-07: final multi-client/ingress identity semantics.
- OD-ACT-08: in-flight operation behavior during revocation/shutdown.
- T1 documentation feasibility passed; exact tunnel-client profile and live forwarding remain unverified.
- T2 loopback HTTP entry point is implemented, but OAuth and local endpoint authentication are not; do not expose this development endpoint through the tunnel.

This document is an architecture decision record, not implementation authorization. All OS capabilities remain disabled; Stage 2 remains open.
