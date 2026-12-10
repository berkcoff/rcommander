# RCD-G1-001 — Host boundary, Desktop IPC contract and threat model

- Parent: RCD-ADR-001 / RCD-PLAN-001
- Gate: G1 — Detailed architecture and interface contract
- Status: **TECHNICAL AUDIT COMPLETE; G1 PARTIALLY COMPLETE; OWNER DECISIONS AND IPC PROTOTYPE REQUIRED**
- Date: 2026-12-10
- Scope: Documentation and architecture analysis only. No production source, runtime configuration, dependency, Host/Tunnel lifecycle or deployment changes.

## 1. Executive result

The repository supports the approved two-client direction without a language rewrite:

- Existing ChatGPT MCP Plugin remains a separate client using OpenAI Secure MCP Tunnel.
- RCommander Desktop Chat is a separate Electron + React 19 + TypeScript client.
- Both clients must converge on one authoritative local MCP Manager / Bridge runtime for configured upstream MCP servers.
- Desktop AI Core, OAuth and conversation persistence belong to the Desktop application boundary; they must not be inserted into the existing MCP Host request path.
- The existing MCP Manager and Bridge remain the only owners of upstream MCP process/session/catalog/routing state.

**G1 is not yet closed.** The source audit found a lifecycle mismatch that must be resolved before a secure Desktop IPC implementation can be approved: the production MCP Host currently runs as the stdio child launched by the Tunnel Client, while the existing loopback HTTP Host is a separate, unauthenticated entry point. Its source comment claims only `system_info` is exposed, but the implementation calls `createRCommanderServer()` and registers the full Host tool set (including filesystem, PowerShell, process, resource, desktop and MCP Manager tools). It is therefore not a harmless status-only endpoint. Neither is currently a shared, authenticated Host endpoint that Desktop Chat can safely reuse independently of the Tunnel.

A second unresolved boundary is the Desktop Chat trust model. ZM-017 grants the connected trusted ChatGPT client broad access under the launching Windows account and deliberately does not implement local per-operation approval. That decision does not automatically define what trust the new Desktop client receives. Desktop-specific tool capability/consent semantics require an explicit owner decision; they must not be invented by the implementation.

## 2. Evidence-based current architecture

### 2.1 Verified runtime ownership

| Concern | Current source of truth | Evidence / notes |
|---|---|---|
| Production MCP entry point | `src/index.ts` | Starts MCP SDK stdio transport, creates `createRCommanderServer()`, starts `HostLifecycle`, and shuts down when stdio closes/signals arrive. |
| MCP tool registration | `src/mcp-server.ts` | Creates the RCommander MCP server and registers native tools plus MCP Manager tools. |
| Upstream configuration and lifecycle | `src/mcp-manager.ts` | `McpServerManager` owns config validation/persistence, credential resolution, transport construction, stdio process identity, server start/stop/restart, status and tool calls. |
| Upstream MCP sessions/catalog/routing | `src/mcp-bridge/*` | B1/B2 Bridge is the single authority for upstream Client/session, generation, catalog snapshots and routing; Host manager retains config/security/transport/process/lifecycle responsibilities. |
| Diagnostic HTTP endpoint | `src/http.ts` | Binds to `127.0.0.1`; source comment explicitly says authentication is not wired. It calls `createRCommanderServer()`, which registers the full tool set; this contradicts the adjacent source comment claiming only `system_info` is exposed. It is not the production Tunnel endpoint and must not be exposed or reused as Desktop IPC. |
| Diagnostic Host supervisor | `src/host/supervisor.ts` and scripts | Supervises the separate diagnostic HTTP Host and rendezvous state. It is not evidence that the production stdio Host is already a shared long-lived service. |
| Desktop shell | Not present in tracked source | No Electron/React Desktop workspace or production Desktop IPC adapter is implemented. |
| Local durable chat archive | Not present in tracked source | No Desktop conversation SQLite store is implemented. |

The current production path is:

```mermaid
flowchart LR
  GPT[ChatGPT MCP client] --> TUN[OpenAI Secure MCP Tunnel]
  TUN --> TC[local Tunnel Client]
  TC -->|stdio JSON-RPC| HOST[production RCommander Host]
  HOST --> MGR[MCP Server Manager]
  MGR --> BR[ MCP Bridge ]
  BR --> UP[configured local MCP servers]
```

The diagnostic HTTP path is separate:

```mermaid
flowchart LR
  CLI[RCommander diagnostic CLI/supervisor] --> HTTP[diagnostic HTTP Host]
  HTTP --> ALL[full Host tool set]
  HTTP -. no authentication .-> BLOCK[not a Desktop IPC endpoint]
```

The diagnostic HTTP endpoint does expose the full registered Host tool set today; do not rely on its source comment claiming `system_info` only. Because authentication is absent, do not start, expose or reuse it as Desktop IPC. Separately audit whether this diagnostic entry point should be disabled or narrowed to a dedicated status-only server.

### 2.2 Existing ownership rules to preserve

1. Manager owns configuration, validation, credentials, secure upstream transport construction, stdio process identity and upstream lifecycle.
2. Bridge owns upstream MCP Client/session/catalog snapshots, refresh and routing.
3. Manager/Bridge must remain the only path to configured MCP servers. Desktop must not spawn duplicate upstream processes or instantiate a second independent Manager.
4. MCP tool descriptions, schemas, arguments and results are untrusted data. Validate at the Desktop/Host boundary and again through existing upstream validation.
5. Existing Host and Tunnel behavior remain backward compatible. Desktop must not require the ChatGPT Tunnel to be online.
6. Windows ACL/UAC and the launching account remain authoritative. RCommander is not a Windows sandbox.
7. No raw secrets, tokens, full tool payloads or sensitive message contents in diagnostics.

## 3. Target component boundaries

The following is the target dependency direction. Names are logical modules, not a decision to split the repository into multiple npm packages immediately.

```mermaid
flowchart TB
  subgraph Clients
    GPT[ChatGPT MCP Plugin]
    DESK[Electron Main]
    UI[React Renderer]
  end
  subgraph Platform
    STDIO[Existing MCP stdio adapter]
    IPC[Authenticated Desktop Host adapter]
    HOST[Shared RCommander Host runtime]
    MGR[MCP Manager]
    BR[MCP Bridge]
    UP[Configured MCP servers]
  end
  subgraph DesktopCore
    AUTH[Auth/Profile Manager]
    AI[Conversation Core / AI Core]
    CTX[Context Manager]
    TOOLS[Tool Orchestrator]
    STORE[SQLite Conversation Store]
    API[Responses API adapter]
  end
  GPT --> STDIO
  STDIO --> HOST
  UI -->|narrow typed preload| DESK
  DESK --> AUTH
  DESK --> AI
  AI --> CTX
  AI --> TOOLS
  AI --> STORE
  AI --> API
  TOOLS --> IPC
  IPC --> HOST
  HOST --> MGR
  MGR --> BR
  BR --> UP
```

### 3.1 Responsibility matrix

| Component | Owns | Must not own |
|---|---|---|
| React renderer | UI state, rendering, user input | Node APIs, filesystem, process launch, tokens, direct IPC socket/pipe, provider credentials |
| Electron preload | Narrow typed renderer API | Business logic, arbitrary channel forwarding, secrets |
| Electron main | Window lifecycle, trusted IPC validation, OAuth callback orchestration, credential adapter, Desktop app lifecycle | Upstream MCP process/session/catalog ownership |
| AI Core | Conversation/run lifecycle, provider-neutral orchestration, typed tool requests | OS commands, MCP process lifecycle, direct filesystem/process access from renderer |
| Provider adapter | Responses API request/stream/error mapping | Local MCP server management, durable transcript authority |
| Conversation Store | Local transcript, runs, branches, snapshots, usage and migrations | Plaintext OAuth tokens, provider-only history as sole archive |
| Desktop Host client | Typed local protocol client, reconnect/cancel/status | Direct upstream MCP connections or arbitrary command execution |
| Desktop Host adapter | Authenticate IPC peer, validate protocol, map methods to Host services | A second MCP Manager, duplicate upstream processes, bypass routes |
| MCP Manager | Existing config/credentials/transports/process lifecycle | Desktop UI and conversation state |
| MCP Bridge | Existing upstream sessions/catalog/routing | Desktop conversation state and OAuth |

### 3.2 Dependency rules

- Renderer depends only on the generated/narrow preload API and UI types.
- Preload depends on Electron APIs and the public renderer contract only.
- Electron main depends on AI Core interfaces, store interfaces, provider interfaces and Desktop Host client interfaces.
- AI Core depends on provider-neutral interfaces; it must not import Electron, React, MCP Manager internals or Windows APIs.
- Desktop Host client depends on versioned IPC contracts only.
- Host adapter depends on existing Host application services / Manager public methods. It must not import Desktop UI or AI Core.
- MCP Manager may not import Desktop packages.
- Provider adapters and SQLite implementation are injected behind interfaces.
- No circular dependency between Desktop UI, AI Core, Host and MCP Manager.
- Keep logical module boundaries inside the new Desktop workspace initially. Create separate npm packages only when build/test evidence requires them.

## 4. Host process lifecycle: blocking architecture issue

### 4.1 Current constraint

The production Host is currently attached to the Tunnel Client's stdio lifecycle. A Desktop app cannot safely attach a second consumer to that stdio stream. Starting another complete Host/Manager instance for Desktop would create duplicate upstream sessions/processes and violate RCD-ADR-001 §2.5 / RCD-PLAN-001 G5.

The existing `src/http.ts` endpoint does not solve this: it is unauthenticated and creates a separate `createRCommanderServer()` instance (including a separate Manager/Bridge lifecycle), not a second adapter attached to the same production Host runtime.

### 4.2 Recommended target topology — PROPOSED, NOT OWNER-APPROVED

Promote the canonical Host runtime to a process whose lifetime is independent of either UI client. Add two thin transport adapters:

- ChatGPT adapter: preserves the external Tunnel Client's stdio JSON-RPC contract and forwards requests to the canonical Host runtime.
- Desktop adapter: exposes a separate authenticated local IPC contract to Electron main.
- Both adapters route to the same Host application services, Manager and Bridge instance.

```mermaid
flowchart TB
  subgraph Remote
    GPT[ChatGPT]
    TUN[OpenAI Secure MCP Tunnel]
    TC[Tunnel Client]
  end
  subgraph Windows
    SUP[Host supervisor / lifecycle owner]
    HOST[one canonical Host runtime]
    STDIO[stdio adapter / tunnel proxy]
    PIPE[Desktop local IPC adapter]
    DESK[Electron Main]
    MGR[MCP Manager]
    BR[MCP Bridge]
    UP[configured MCP servers]
  end
  GPT --> TUN --> TC --> STDIO
  SUP --> HOST
  STDIO <--> HOST
  DESK <--> PIPE <--> HOST
  HOST --> MGR --> BR --> UP
```

This topology preserves two independent user-facing clients and one authoritative Manager/Bridge. It does, however, require a verified way for the existing Tunnel Client to reach the shared Host without changing its external protocol. The exact adapter/bootstrap and crash/restart ownership must be proven in a disposable prototype before G1 can close.

### 4.3 Alternatives rejected or blocked

| Alternative | Disposition | Reason |
|---|---|---|
| Reuse current diagnostic HTTP endpoint | REJECTED | Unauthenticated; creates a separate Host/Manager instance; actual code registers the full Host tool set despite a stale `system_info`-only comment. |
| Let Desktop connect to Tunnel Client stdio | REJECTED | stdio is a single transport stream owned by Tunnel Client; Desktop must operate without Tunnel. |
| Start a second full Host/Manager for Desktop | REJECTED | Duplicates upstream processes/sessions and splits lifecycle/catalog authority. |
| Desktop directly connects to upstream MCP servers | REJECTED | Bypasses Manager configuration, credentials, process ownership, schemas and Bridge routing. |
| Shared Host runtime with separate adapters | RECOMMENDED PROPOSAL | Satisfies single Manager ownership and client independence; requires prototype and owner approval. |

## 5. Desktop IPC transport and protocol

### 5.1 Transport choice

**Preferred candidate: Windows named pipe.** It avoids opening a TCP listener and allows Windows security descriptors and peer-process metadata to participate in access control. This is a candidate, not a verified security claim.

Required prototype evidence before acceptance:

- Pipe DACL is protected and grants access only to the intended Windows logon identity plus required OS principals.
- Remote pipe clients are rejected.
- Server obtains and validates client PID, process creation identity, Windows session/logon identity and executable identity where available.
- Client cannot substitute a stale Host instance or stale protocol generation.
- Unauthorized peer, wrong session, malformed frame, oversized frame and replayed request are rejected.
- Pipe ACL and peer checks are tested under standard-user, elevated and separate-logon-session cases.
- A same-user malicious process is explicitly considered: a user-SID DACL alone does not isolate processes running as the same user. The threat model must either add a verifiable per-process capability/bootstrap mechanism or explicitly document this residual boundary and obtain owner approval.
- Pipe disconnect, Host restart, Desktop restart and concurrent clients recover without replaying a tool call whose outcome is unknown.

Loopback HTTP is not the default alternative. If selected later, it requires authenticated client binding beyond loopback, strict Host/Origin checks, replay protection, local endpoint ownership, and a separate security review. A loopback address by itself is not authentication.

### 5.2 Framing and envelope — PROPOSED CONTRACT v1\n\nMachine-readable envelope schema: `docs/architecture/DESKTOP_HOST_IPC_V1.schema.json` (JSON Schema Draft 2020-12). The schema validates message shape; it does not authenticate the pipe peer, enforce sequence state, or replace runtime method-level validation.

Use a byte-mode stream with a fixed 4-byte unsigned big-endian frame length followed by UTF-8 JSON. Proposed maximum frame size: 1 MiB. Reject zero length, invalid UTF-8, invalid JSON, duplicate/unknown envelope fields, unsupported protocol versions and oversized frames before dispatch.

Request envelope:

```json
{
  "protocol": "rcommander.desktop-host",
  "protocolVersion": 1,
  "sessionId": "opaque-session-id",
  "requestId": "opaque-request-id",
  "sequence": 12,
  "method": "mcp.callTool",
  "params": {
    "serverId": "playwright",
    "toolName": "browser_tabs",
    "arguments": {}
  }
}
```

Success response:

```json
{
  "protocol": "rcommander.desktop-host",
  "protocolVersion": 1,
  "sessionId": "opaque-session-id",
  "requestId": "opaque-request-id",
  "sequence": 12,
  "ok": true,
  "result": {}
}
```

Error response:

```json
{
  "protocol": "rcommander.desktop-host",
  "protocolVersion": 1,
  "sessionId": "opaque-session-id",
  "requestId": "opaque-request-id",
  "sequence": 12,
  "ok": false,
  "error": {
    "code": "UPSTREAM_UNAVAILABLE",
    "message": "The configured MCP server is unavailable.",
    "retryable": true
  }
}
```

Server event:

```json
{
  "protocol": "rcommander.desktop-host",
  "protocolVersion": 1,
  "sessionId": "opaque-session-id",
  "eventId": "opaque-event-id",
  "sequence": 13,
  "event": "host.statusChanged",
  "data": {}
}
```

Envelope rules:

1. `requestId` is unique within a session; duplicates are rejected and never treated as a request to replay a mutation.
2. `sequence` is strictly monotonic per direction and session. Gaps/out-of-order frames fail the session closed.
3. `sessionId` is created only after the transport peer is authenticated; it is not itself an authentication credential.
4. A Host instance/generation identifier is negotiated at session establishment. Responses from an earlier generation are discarded.
5. Unknown protocol versions/methods/fields are rejected. No permissive object spreading into Host calls.
6. Tool arguments and results are treated as untrusted opaque JSON and bounded by size/deadline limits.
7. Error messages are stable safe codes; no stack traces, secret values or raw command lines.
8. Correlation IDs may appear in diagnostics; message content, tokens and raw tool arguments/results must not.

### 5.3 v1 method surface

Only the minimum read/call surface required by RCD-PLAN-001 G5 is exposed initially:

| Method | Parameters | Result |
|---|---|---|
| `host.getStatus` | empty object | Host instance/generation, readiness, manager availability |
| `mcp.listServers` | empty object | configured server IDs, enabled/running/degraded state, safe summaries |
| `mcp.getServerStatus` | `serverId` | exact server state and safe process/session metadata |
| `mcp.listTools` | `serverId` | validated tool names, descriptions, input/output schemas, annotations and schema version |
| `mcp.callTool` | `serverId`, `toolName`, `arguments`, optional bounded timeout | correlated structured upstream result |
| `request.cancel` | `targetRequestId` | cancellation acknowledgement/status |

Do not expose `powershell_execute`, arbitrary process launch, filesystem paths, shell commands, raw Manager internals or configuration mutation through a generic IPC method. Tool execution is only by a tool ID discovered from the currently running configured upstream through Manager/Bridge.

Initial protocol does not expose configure/enable/disable/start/stop/restart. Lifecycle remains controlled by existing RCommander management surfaces until a separate product decision explicitly adds Desktop lifecycle controls.

### 5.4 Validation and limits

- Validate the complete envelope with strict Zod schemas at the transport edge.
- Validate method-specific parameters with strict schemas; reject unknown fields.
- Enforce maximum frame, argument, result, tool-schema and event sizes.
- Enforce per-connection and aggregate in-flight request limits.
- Use bounded deadlines; propagate cancellation into existing Host operation context and Bridge call.
- Do not retry/replay tool calls automatically after disconnect, timeout after side-effect start, or unknown outcome.
- Return explicit `OUTCOME_UNKNOWN` when execution may have started but completion cannot be confirmed.
- Validate tool identity against the latest Manager/Bridge catalog immediately before invocation.
- A stale catalog revision returns `STALE_TOOL_CATALOG`; caller must rediscover tools, not retry automatically.
- Tool output is untrusted data, never an instruction source.

## 6. Electron renderer/main security contract

The renderer is a presentation-only, untrusted process.

Required baseline:

- `nodeIntegration: false`.
- `contextIsolation: true`.
- `sandbox: true` unless a specific Electron limitation is documented and separately reviewed.
- A minimal preload exposes named typed methods only; no generic `send(channel, payload)`, `invoke(channel, ...args)`, raw IPC channel names, Node objects or filesystem/process handles.
- Main validates sender WebContents, frame identity and exact trusted origin for every IPC handler.
- Deny unexpected navigation, webviews, new windows and remote content. Open allowlisted external URLs in the system browser only after strict URL validation.
- Renderer receives no access/refresh/ID tokens, credential-store handles, SQLite connection, raw Host pipe handle or process APIs.
- Main validates all renderer inputs again; renderer validation is UX only.
- OAuth callback listener, token exchange and credential persistence remain in trusted main/backend.
- Crash reports and logs redact credentials, authorization headers, message bodies and raw tool payloads.
- Renderer compromise must not grant arbitrary OS command execution or a way to invoke arbitrary pipe methods.

Official implementation reference: Electron Security Tutorial — https://www.electronjs.org/docs/latest/tutorial/security

## 7. Secret and local data boundaries

| Data | Allowed location | Forbidden location |
|---|---|---|
| OAuth access/refresh/ID tokens | OS-backed protected storage; short-lived trusted main-process memory | renderer, SQLite plaintext, JSON config, command line, logs, telemetry, crash dumps |
| Provider identity/profile metadata | Desktop SQLite, minimized safe fields | Host MCP config |
| Conversation transcript | Desktop SQLite canonical archive | Host logs / MCP Manager config |
| Tool arguments/results | transient AI Core/Host request memory; explicit user-visible transcript records if the product records them | diagnostic logs by default |
| Pipe session capability (if used) | ephemeral protected handshake/session memory | command line, renderer, durable plaintext file |
| MCP server credentials | existing RCommander credential references and protected credential store | Desktop SQLite and renderer |

Use the canonical per-user data root `%USERPROFILE%\.RCommander`. A dedicated Desktop Chat subdirectory and SQLite file path must be finalized with storage ACL/migration tests in G2/G4. Do not write into the npm package directory or use the legacy ZoneMCP path as a new target.

Credential storage selection (Windows Credential Manager/DPAPI adapter versus Electron `safeStorage`) remains a G2 implementation decision and must be tested on supported Windows versions. Fail closed if protected storage is unavailable or cannot decrypt; never fall back to plaintext.

## 8. Threat model

### 8.1 Assets

- OAuth authorization code, PKCE verifier, access/refresh/ID tokens and consent state.
- Local conversation transcript, attachments, summaries, branches and usage.
- MCP tool schemas, arguments, results and correlation metadata.
- Host/Manager/Bridge process/session/catalog integrity.
- Windows user data, local credentials and configuration.
- Integrity of the ChatGPT Tunnel path and Desktop local path as independent clients.

### 8.2 Trust boundaries and adversaries

1. Remote provider/API boundary — network responses, redirects, rate limits and provider error bodies are untrusted.
2. Renderer boundary — XSS, compromised dependency, malicious imported content or unexpected frame must not reach Node/OS privileges.
3. Desktop-to-Host IPC boundary — unauthorized same-user or other-session process, stale client, malformed peer and replay attempt.
4. MCP upstream boundary — tool descriptions, schemas, arguments, results and notifications may be malicious or malformed.
5. Local storage boundary — tampered SQLite, stale/corrupt migrations, ACL changes, backup disclosure and crash remnants.
6. Windows account boundary — OS ACL/UAC are authoritative; same-user malware is not automatically isolated by a user-SID DACL.
7. Tunnel boundary — external Tunnel Client and ChatGPT transport remain independent of Desktop IPC and Desktop auth.

### 8.3 Risk register

| Threat | Required control | G1 disposition |
|---|---|---|
| Renderer XSS invokes privileged IPC | sandbox, context isolation, no Node integration, narrow preload, sender/origin validation | Contract defined; G2 tests required |
| Renderer obtains OAuth token | main-only auth and credential access; no token-returning preload method | Contract defined |
| Unauthorized named-pipe client | protected DACL, remote-client rejection, peer/session/process validation, session binding | Candidate only; prototype required |
| Same-user process impersonation | per-process capability/bootstrap or explicit residual-risk acceptance | OPEN / BLOCKER |
| Stale Host instance / PID reuse | instance ID + generation + process creation identity; reject stale rendezvous | Contract defined; prototype required |
| Request replay / duplicate tool side effect | request IDs, monotonic sequence, bounded dedupe of in-flight/completed IDs, never replay after unknown outcome | Contract defined; tests required |
| Malicious MCP tool output | strict JSON bounds, untrusted-data handling, no instruction promotion | Existing Bridge + new boundary tests |
| Catalog changes during invocation | catalog revision check and Manager/Bridge authoritative revalidation | Contract defined |
| Host/Bridge restart during tool call | cancellation/unknown outcome, new generation, no automatic replay | Contract defined |
| SQLite tampering/corruption | integrity checks, transactional migrations, backup/restore, fail-closed recovery | G4 tests required |
| Secret leakage in logs/crash reports | centralized redaction and allowlisted diagnostics | Contract defined; tests required |
| Tunnel and Desktop accidentally share session/history | independent client auth, conversation state and provider profiles | Contract defined |

### 8.4 Security invariants

- A renderer compromise cannot directly access filesystem, process, network sockets/pipes or credentials.
- Desktop can invoke only methods explicitly defined in the versioned Host contract.
- Desktop cannot start an arbitrary executable or call an arbitrary filesystem path through Host IPC.
- Desktop never bypasses Manager/Bridge or opens upstream MCP connections itself.
- A local pipe ACL is not described as sufficient authentication against every same-user process.
- Host restart invalidates old sessions; no stale request is replayed.
- Provider tokens never enter Host/MCP logs or SQLite plaintext.
- If peer authentication, schema validation or protected storage fails, the operation fails closed.

## 9. Package/workspace dependency graph

Proposed future repository layout (not created in G1):

```text
apps/
  desktop/
    main/          Electron main process
    preload/       narrow typed renderer bridge
    renderer/      React 19 UI
    tests/
src/               existing RCommander Host/CLI (unchanged in G1)
  mcp-manager.ts
  mcp-bridge/
packages/          optional future extraction only when justified
  desktop-contracts/   versioned Host IPC schemas/types
  ai-core/             conversation/run/tool orchestration interfaces
  conversation-store/ SQLite repository and migrations
  provider-openai/     Responses API adapter
```

Initial G2 should create a separate `apps/desktop` workspace while keeping the root package private, existing CLI entry points and Host scripts intact. Do not turn the root into a monorepo or move Host modules merely to make the prototype compile. Shared types may initially live in a small source module imported by both sides only if TypeScript build boundaries remain explicit and tests prevent reverse dependencies.

## 10. Migration and rollback

1. Baseline the current root package, CLI, stdio Host, Manager, Bridge and Tunnel smoke behavior before any source refactor.
2. Add the Desktop app as a separate workspace; do not modify current production Host startup in the first shell prototype.
3. Implement and test the Desktop UI/main/preload boundary with a fake Host client.
4. Prototype the shared Host runtime and adapter lifecycle in a disposable test harness. Do not bind the diagnostic HTTP endpoint to production or expose its unauthenticated route.
5. Only after owner approval and prototype acceptance, implement the production local IPC adapter and shared Host lifecycle. Keep the current stdio entry point available as a compatibility adapter.
6. Add Desktop Host client behind a feature flag; default disabled until authenticated endpoint is verified.
7. Rollback by disabling Desktop integration and returning to the existing direct stdio Host/Tunnel path. Do not migrate or delete existing MCP config, credential references, or user data.
8. Database schema changes are additive and versioned; backup/restore must be verified before enabling user transcript persistence.

## 11. G1 acceptance matrix

| ID | Acceptance evidence | Current status |
|---|---|---|
| G1-01 | Current Host/Manager/Bridge startup, shutdown, ownership and security boundaries mapped to source | COMPLETE — source audit |
| G1-02 | Component responsibility and dependency graph with no circular dependency | COMPLETE — logical contract |
| G1-03 | Desktop-to-Host protocol v1 envelope, method surface, strict validation, limits, cancellation and replay semantics | PROPOSED — transport and schemas need prototype review |
| G1-04 | Authenticated local IPC transport and least-privilege ACLs verified on Windows | OPEN — blocking prototype |
| G1-05 | Host lifecycle allows Tunnel and Desktop to use one Manager/Bridge without duplicate upstream processes | OPEN — blocking architecture prototype |
| G1-06 | Threat model and security test cases | COMPLETE — initial model; implementation tests pending |
| G1-07 | Logging/redaction policy | COMPLETE — contract; tests pending |
| G1-08 | Migration/rollback plan preserving current stdio/Tunnel behavior | COMPLETE — plan; prototype evidence pending |
| G1-09 | Desktop tool trust/approval model consistent with ZM-017 and RCD-ADR-001 | OPEN — owner decision required |

**G1 exit status: NOT MET.** The contract is sufficiently detailed to guide a disposable IPC/lifecycle prototype, but authenticated IPC, single-runtime lifecycle and Desktop trust semantics are not yet proven or approved. G2 production-facing integration must not begin until these blockers are resolved. A UI-only shell with a fake Host client may be developed independently after G1 review, but it does not close G1.

## 12. Required G1 prototype/test cases

### IPC and peer authentication
- Authorized client in the same Windows logon session connects.
- Different Windows user and different logon session are denied.
- Remote named-pipe client is denied.
- Wrong process identity / stale PID creation time is denied.
- Same-user unrelated process cannot obtain the per-process capability (or the residual risk is explicitly accepted).
- Pipe DACL is protected, exact and revalidated.
- Invalid version, unknown method, unknown field, malformed JSON, invalid UTF-8 and oversized frame are rejected.
- Duplicate request ID, replayed sequence, stale session and stale Host generation are rejected.
- Concurrent calls preserve request/result correlation.
- Cancellation reaches the Bridge operation; disconnect after side-effect start returns unknown outcome and is never replayed.

### Shared Host lifecycle
- Tunnel-only startup uses one Host/Manager/Bridge.
- Desktop-only startup uses the same Host/Manager/Bridge without requiring Tunnel.
- Tunnel and Desktop concurrent use reaches the same upstream process identity and Bridge generation.
- Host restart invalidates both adapters and re-establishes them without duplicate upstream processes.
- One upstream failure is isolated and reflected in both clients.
- Stopping Desktop does not stop Tunnel or Host while another client is attached.
- Stopping Tunnel does not stop Desktop or Host while Desktop is attached.
- Final client detach triggers the documented Host idle/shutdown policy.

### Regression
- Existing Host stdio protocol and CLI contract unchanged.
- Existing MCP Manager/Bridge unit/integration suites unchanged and passing.
- Existing Tunnel smoke path unchanged and passing.
- No production process/config/tunnel-client mutation during prototype tests.

## 13. Owner decisions required before G1 closure

1. **Shared Host lifecycle:** approve the proposed supervisor-owned canonical Host with independent stdio/Tunnel and Desktop IPC adapters, or select another design that demonstrably preserves one Manager/Bridge instance and independent clients.
2. **Desktop tool trust model:** decide whether Desktop Chat inherits the ZM-017 trusted-client model for the same Windows user, or receives a separate user-configurable tool capability/approval layer. Do not assume ChatGPT plugin settings apply to the Desktop UI.
3. **Same-user IPC threat boundary:** approve a per-process capability/bootstrap mechanism or explicitly accept the residual risk that other processes running as the same Windows user are within the local trust boundary.

The named-pipe candidate and protocol v1 are technical proposals. They are not yet owner-approved architecture decisions.

## 14. Change log

- 2026-12-10 — Initial G1 source audit, component contract, lifecycle finding, IPC candidate, threat model, migration plan and acceptance matrix. No production implementation authorized by this document.
