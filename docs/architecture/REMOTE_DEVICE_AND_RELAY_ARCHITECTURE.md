> **SUPERSEDED — HISTORICAL RESEARCH ONLY (2026-12-05).** RCommander does not use a Zone-operated cloud Relay, hosted backend, Remote Device enrollment service, RCommander account namespace or cloud job queue. The current baseline is `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`: ChatGPT connects directly to the local Windows RCommander installation through the OpenAI Secure MCP Tunnel transport. The D1-D3 account/identity-provider/multi-Device decisions in this document are no longer applicable. D4 remains independently valid. Do not use this document as an implementation specification or current product direction.

# RCommander Remote Device and Relay Architecture

Date: 2026-12-05
Status: **TECHNICAL DESIGN / PROPOSED BASELINE; OWNER DIRECTION APPROVED, DETAILED CONTRACT NOT YET RATIFIED; NO IMPLEMENTATION AUTHORIZATION**

## 1. Purpose and governing owner direction

This document translates the approved Desktop Commander-style direction into a RCommander architecture proposal. It is not a copy of Desktop Commander's backend or a claim that its security model is a sandbox.

Owner-approved constraints:

- The local MCP process executes supported operations under the Windows account/token of the user who launched it.
- In remote mode, a local Remote Device authenticates outbound to the RCommander relay/service using OAuth.
- The relay forwards requests to the already-running local device process; local execution remains on the Windows PC.
- The connected AI/MCP client is trusted within ordinary application guardrails. RCommander does not try to prove that each request was personally initiated by the human owner or distinguish prompt injection from a compromised client.
- Capability categories are configured only in ChatGPT plugin settings. There is no second local category selector or local owner-consent ceremony.
- No RCommander proprietary usage metering, arbitrary operation-count quotas, or daily/monthly/per-user/per-device quotas. Local reliability/resource safeguards remain permitted.
- Windows 10 on the user's local PC is the only currently validated local target.

The cancelled ZM-012 modes, D3/D4 Named Pipe owner handoff, and former Activation Broker are not dependencies and must not be reintroduced.

## 2. Executive architecture proposal

Use two independently authenticated sides converging at one relay:

1. **ChatGPT MCP client -> RCommander Relay (HTTPS / Streamable HTTP).** ChatGPT authenticates as an OAuth client to the RCommander authorization server. The relay is the public MCP Resource Server and validates the access token on every request.
2. **RCommander Remote Device -> RCommander Relay (outbound TLS connection).** The local Device uses a separate device-oriented OAuth authorization flow and maintains an outbound persistent connection. No inbound port forwarding to the user's PC is required.
3. **Relay -> Device -> Local MCP executor.** The relay routes a validated tool call to the bound device. The Device invokes the local RCommander tool executor under the launching Windows user's privileges and returns the result through the relay.

The two OAuth identities are different:

- ChatGPT-side access token: identifies the account/principal authorized to call the RCommander remote resource.
- Device-side access token: identifies one enrolled Remote Device to the relay.

Neither token proves that a human personally initiated a particular tool call. A ChatGPT client certificate, if used, identifies the OpenAI-managed client transport and is not an end-user identity assertion.

### 2.1 Preferred local execution boundary (proposal)

Prefer a local Remote Device process that owns a child RCommander executor over stdio:

- `rcommander remote start` starts the Device runtime.
- The Device starts the local MCP executor as a child process using the existing stdio MCP transport.
- The Device dispatches validated remote calls to that child through MCP `tools/call` and returns structured results.
- Both processes run under the same Windows user token; no elevation, impersonation, local TCP listener, Named Pipe owner activation, or public local endpoint is needed.
- Device shutdown closes the remote channel, drains/cancels pending work according to the call-state contract, and terminates the child cleanly.

This is the preferred design because it preserves the existing stdio server and avoids exposing the current unauthenticated loopback HTTP endpoint. Validate whether a single-process in-process dispatcher is materially simpler before implementation; do not introduce a local HTTP endpoint merely to make the relay work.

## 3. Request flow

```mermaid
sequenceDiagram
    participant U as User
    participant C as ChatGPT MCP client
    participant AS as RCommander Authorization Server
    participant R as RCommander Relay / MCP Resource Server
    participant D as Local Remote Device
    participant L as Local RCommander executor (stdio)

    U->>C: Invoke an enabled RCommander tool
    C->>R: HTTPS MCP request + OAuth access token
    R->>AS: Validate token metadata/signature or introspection
    AS-->>R: Valid principal, audience, scopes, expiry
    R->>R: Resolve principal -> enrolled device and tool policy
    R->>D: Deliver/notify pending call over outbound authenticated channel
    D->>R: Claim call by ID over authenticated channel/HTTPS
    R-->>D: Bounded tool name, arguments, call ID, deadline
    D->>L: MCP tools/call over stdio
    L-->>D: Structured result/error
    D->>R: Complete call with result and execution state
    R-->>C: MCP result over original request stream
    C-->>U: Display result
```

The relay must not trust a WebSocket/realtime notification as the authoritative job payload. Preferred pattern: notification is a doorbell; Device fetches/claims the authoritative job over an authenticated request, with a unique call ID, bounded payload and lease. This makes reconnect and duplicate delivery easier to reason about.

## 4. Authentication contracts

### 4.1 ChatGPT -> Relay

**Proposed baseline:** implement the current MCP OAuth authorization contract at the relay boundary:

- Relay exposes HTTPS MCP endpoint and OAuth 2.0 Protected Resource Metadata (RFC 9728).
- Authorization server exposes OAuth metadata (RFC 8414 or OIDC Discovery) and supports Authorization Code + PKCE S256.
- Echo and validate the `resource` parameter throughout the flow; access token audience must be the exact RCommander MCP resource.
- Validate issuer, audience, expiry, scopes, token status/revocation and the authenticated principal on every MCP request.
- Use CIMD, DCR or a predefined client only after verifying the current ChatGPT integration requirements. Prefer the stable ChatGPT CIMD route when the issuer requirements are met; do not assume a client secret is available to ChatGPT.
- Use per-tool `securitySchemes` and return proper OAuth challenges. Never rely on ChatGPT UI visibility alone as authorization.

OpenAI's current plugin authentication documentation describes ChatGPT as an OAuth authorization-code + PKCE client, supports CIMD/DCR, requires resource metadata and per-request token validation, and documents an OpenAI-managed client certificate for transport-level client identification. That certificate is not proof of the human user's ChatGPT account. Source: https://developers.openai.com/plugins/build/auth

**Identity question remains open:** the earlier ZM-014 requirement to verify the actual ChatGPT account must be reassessed against this transport. A RCommander account login, external IdP login, OAuth `sub`, or OpenAI-managed mTLS certificate must not be labelled a verified ChatGPT account unless there is a supported cryptographic linkage. The new trust model may not need this identity claim at all; do not silently revive the old Sign in with ChatGPT flow.

### 4.2 Remote Device -> Relay

**Proposed baseline:** OAuth Device Authorization Grant (RFC 8628). Add a PKCE S256 device-binding extension only if the selected authorization server explicitly supports and documents it; do not describe PKCE as a mandatory RFC 8628 parameter:

1. Device generates a high-entropy verifier/challenge and requests a short-lived device authorization transaction.
2. Device displays a verification URI and user code; browser authentication/approval is performed against the RCommander authorization service.
3. Device polls only within the server-provided interval and expiry; handle `authorization_pending`, `slow_down`, denial and expiry as distinct states.
4. Token is issued for the RCommander device-relay audience and narrow device scopes; no ChatGPT resource scopes are reused.
5. Device opens an outbound TLS channel. Prefer a short-lived channel ticket or access token for channel establishment; never send a long-lived refresh token in a URL or log.
6. Refresh token rotation, replay detection, device revocation and logout are explicit server-side contracts.

The inspected Desktop Commander package snapshot uses a custom `/device/start` and `/device/poll` flow with PKCE S256 and persists a device ID/session. It then uses a Supabase Realtime channel and server-side device records. This is evidence of one implementation pattern, not a standard OAuth endpoint contract to copy. RCommander should use a documented grant and own its server-side token lifecycle.

### 4.3 Device-to-user/account binding

The relay must establish which authenticated ChatGPT-side principal may address which enrolled Device. Proposed initial model:

- One RCommander account/tenant can enroll one or more named Devices.
- The browser approval flow binds the device to the authenticated RCommander account.
- ChatGPT OAuth authorization produces a principal in the same RCommander account namespace.
- Relay policy maps that principal to an explicitly selected/authorized device. No device ID supplied by the model is trusted as authorization.
- First release may constrain an account to one active Device for simplicity, but this is a product rule to ratify, not an implicit technical quota. It must not be confused with an operation-count quota.

**Open owner decision:** account model and whether one account may connect multiple Devices. The initial prototype may use one Device per account, but must avoid schema choices that make multi-device impossible.

## 5. Relay responsibilities

The relay is a real service boundary, not just a socket forwarder. Minimum responsibilities:

- MCP Streamable HTTP endpoint and OAuth Resource Server validation.
- OAuth authorization service or integration with a selected identity provider.
- Device enrollment, token issuance/rotation/revocation and online status.
- Account/principal-to-device binding and authorization of each routed call.
- Durable pending-call state, atomic claim/lease, completion/failure/cancellation state and bounded result storage.
- Authenticated outbound Device channel and reconnect coordination.
- Tool discovery/metadata for the ChatGPT connection and enforcement of server-side tool availability.
- Operational health, redacted security audit, incident response and data retention controls.

The relay must not execute Windows commands or read local files itself. It forwards structured MCP requests; the local Device is the executor.

## 6. Call delivery, idempotency and failure semantics

A remote tool call is a distributed operation. Exactly-once side effects cannot be guaranteed merely by a WebSocket, queue or retry policy.

Proposed state machine:

`PENDING -> CLAIMED -> EXECUTING -> COMPLETED | FAILED | CANCELLED | OUTCOME_UNKNOWN`

- Every call has an unpredictable/unique call ID, principal, device binding, tool name, validated arguments, creation time, expiry/deadline and correlation ID.
- Relay creates one authoritative record and sends only a notification/doorbell. Device claims atomically with a lease; duplicate notifications cannot create a second claim.
- Device keeps a bounded in-memory dedupe set for the active process and reports call-state transitions to the relay.
- On a reconnect, Device fetches pending/leased calls. An expired unclaimed call may be marked expired. A claimed call whose execution state cannot be proven must not be blindly re-executed.
- If Device crashes after a side effect but before persisting completion, report `OUTCOME_UNKNOWN` and require reconciliation; do not promise exactly-once execution.
- Cancellation before execution prevents dispatch. Cancellation during a non-interruptible OS operation is best-effort; report whether cancellation was confirmed or whether the outcome is unknown.
- A ChatGPT HTTP request may remain open while the relay awaits the Device, subject to client/server deadlines. If asynchronous continuation is needed, design an explicit operation-status tool/resource rather than inventing hidden polling behavior.
- Backpressure and concurrency bounds protect the relay and local PC. They are resource safeguards, not per-user/day/month operation quotas.

## 7. ChatGPT capability settings

Owner-approved product boundary: capability categories are configured only in ChatGPT plugin settings; no local duplicate selector or local consent mode.

Current OpenAI documentation confirms that app settings expose controls to toggle individual tools on/off and refresh tools. It does not establish a generic custom category-toggle API for arbitrary MCP servers. Therefore:

- Model categories as named groups of MCP tools (for example filesystem, commands, processes, desktop, git).
- Expose stable tool names/descriptions and group them clearly in ChatGPT's tool settings. The user's ChatGPT-side tool toggles are the user-facing availability control.
- Do not persist a second category-preference file in the local Device.
- Treat ChatGPT tool visibility as a client UX/configuration layer, not a security boundary: relay and local executor still validate every tool and argument against ordinary application safeguards.
- If a single switch per category is required and ChatGPT does not expose grouped toggles, investigate an MCP Apps settings UI hosted within the ChatGPT plugin. Such UI would store authoritative preferences server-side and must not depend on iframe localStorage for durable state. Do not silently move settings to a Windows wizard.

Sources: https://developers.openai.com/plugins/build/chatgpt-ui (MCP Apps UI and durable state ownership); https://developers.openai.com/plugins/build/mcp-server (server-side authorization and tool exposure); https://developers.openai.com/plugins/build/auth (per-tool security schemes).

## 8. Local Device runtime and Windows boundary

- Device and local MCP executor run as the ordinary launching Windows user. No elevation, impersonation, Windows Logon SID peer checks, Named Pipe owner handoff, or Native Launcher is required by this model.
- Prefer stdio between Device and local executor. Avoid a local HTTP listener unless a future requirement demonstrates it is necessary.
- Device is responsible for child process startup, readiness, graceful shutdown, crash detection, bounded restart/backoff and cleanup. This lifecycle is distinct from the superseded protected T3 rendezvous.
- Local Security Engine/application guardrails remain: strict schemas, path validation, command allowlists, safe process spawning, output/read bounds, timeouts, audit/redaction and fail-closed handling for malformed policy or internal errors.
- These safeguards do not sandbox a malicious same-user process and do not detect prompt injection or prove human intent. The product documentation must say so plainly.
- Local secrets: store device refresh credentials using Windows DPAPI CurrentUser or an equivalent OS-protected credential store; never plaintext JSON, package files, environment dumps, command-line args or logs. Access tokens remain in memory where practical. Define atomic rotation writes and crash-safe logout/revoke.

## 9. Network and operational boundaries

- Local Device makes outbound TLS connections only; no inbound home-router port forwarding, public local endpoint, or user-PC public listener.
- Relay public endpoint is HTTPS for MCP and TLS WebSocket or another reviewed bidirectional transport for Device.
- Authenticate both channels independently. Never accept a device token as a ChatGPT MCP token or vice versa.
- Use strict TLS validation, bounded frames, bounded queues, deadlines, cancellation, connection backoff with jitter and heartbeat/readiness checks.
- Do not send tool arguments, file contents, command output or credentials to analytics/telemetry by default. Audit the minimum required metadata and redact sensitive fields.
- Define hosting, database, backups, retention, region/data residency, incident response, abuse controls and service cost before operating a production relay.
- No RCommander operation-count billing or artificial daily/monthly/per-device quotas. Hosting/capacity protections must be transparent and must not be repackaged as a usage quota.

## 10. Trust and threat model

| Threat | Treatment |
|---|---|
| Stolen ChatGPT/RCommander OAuth token | Short-lived audience-bound access tokens, refresh rotation/revocation, per-request validation, TLS, redaction |
| Stolen Device refresh token | DPAPI-protected local storage, device-specific scopes, rotation/replay detection, server-side device revoke |
| Cross-account/device routing | Principal-to-device binding enforced by relay; never trust model-supplied device IDs |
| Duplicate/replayed delivery | Unique call IDs, atomic claim/lease, dedupe, explicit `OUTCOME_UNKNOWN` after ambiguous crash |
| Relay compromise | Treat relay as trusted control plane for routing; minimize stored payloads, harden service, audit, separate credentials and data access |
| Prompt injection / compromised AI client | Accepted residual risk under owner-approved trusted-client model; tool schemas, allowlists and operation guardrails limit damage but do not detect intent |
| Malicious same-user process | Residual risk; no claim of OS sandbox or protection against same-user malware |
| Device offline/network loss | Device status, reconnect/backoff, bounded pending work, explicit unavailable/unknown outcomes |
| ChatGPT tool toggles changed | UX availability only; relay and local executor enforce their own ordinary policy |

## 11. Implementation stages proposed after design ratification

These are proposals, not current implementation authorization:

1. **R0 - architecture closure:** owner ratifies identity/account model, device cardinality, OAuth provider/grant, relay ownership/hosting, category UI interpretation, data retention and failure semantics.
2. **R1 - protocol contract:** schemas, OAuth metadata, device enrollment protocol, channel handshake, job state machine, MCP request correlation, cancellation and error taxonomy. Use mocked relay/device tests; no production credentials.
3. **R2 - local Device prototype:** stdio child lifecycle, device OAuth test against a disposable test issuer, DPAPI credential-store prototype, reconnect and logout tests. No real file/process tools enabled.
4. **R3 - relay prototype:** HTTPS MCP endpoint, OAuth Resource Server, device registry, authenticated outbound channel, durable job queue and call-state transitions. No public release.
5. **R4 - end-to-end integration:** ChatGPT test connection, Device pairing, tool toggles in ChatGPT settings, reconnect/restart/revocation, duplicate/cancellation/fault-injection tests.
6. **R5 - capability implementation:** separately authorize each capability family after security and UX review; default deny until then.
7. **R6 - operations and release:** threat review, external security review, monitoring/retention, hosting runbook, package signing/release, rollback and incident response.

## 12. Open decisions and blockers

- RCommander account/identity provider and whether the earlier actual-ChatGPT-account identity requirement remains necessary.
- ChatGPT OAuth client identification mode: CIMD, DCR or predefined client; OpenAI-managed mTLS/IP allowlisting support and availability must be tested on the intended account/workspace.
- Device OAuth issuer and exact standard grant profile; the upstream custom `/device/start`/`poll` endpoint is not a drop-in standard.
- One Device per account vs multiple Devices and how ChatGPT selects the target.
- Whether ChatGPT's individual tool toggles satisfy category-level configuration or whether an in-plugin settings UI is needed.
- Relay hosting/ownership, database, data region, retention, backups and ongoing costs.
- Local executor topology (stdio child vs same-process dispatcher) and restart ownership.
- Whether tool calls wait synchronously for Device completion or use an explicit asynchronous operation resource.
- Token lifetimes, refresh rotation, revocation latency and account recovery.

No production code, relay, OAuth client, credentials, ChatGPT connection, local capability or package publication is authorized by this design document. A separate owner ratification of the detailed contract and implementation authorization are required.

## 13. Reference and standards

- Desktop Commander package snapshot in `references/desktop-commander`: version 0.3.1, MIT license, compiled `dist/` including Remote Device implementation; not a full upstream source checkout. Inspected flow uses device OAuth-style code + PKCE, persisted device/session, Supabase Realtime, device records and forwarding into a local MCP process. Its implementation details and telemetry choices are not automatically adopted.
- OpenAI plugin OAuth: https://developers.openai.com/plugins/build/auth
- OpenAI MCP Apps UI/state: https://developers.openai.com/plugins/build/chatgpt-ui
- OpenAI MCP server/tool security: https://developers.openai.com/plugins/build/mcp-server
- OpenAI custom MCP server connection: https://developers.openai.com/api/docs/guides/custom-mcp-server
- MCP authorization specification: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
- RFC 8628 Device Authorization Grant: https://www.rfc-editor.org/rfc/rfc8628
- RFC 9728 OAuth 2.0 Protected Resource Metadata: https://www.rfc-editor.org/rfc/rfc9728
- RFC 8414 OAuth Authorization Server Metadata: https://www.rfc-editor.org/rfc/rfc8414
## 14. Detailed contract and current status

The proposed decision dispositions, OAuth profiles, logical API inventory, job invariants, retention defaults, identity blocker and draft R1-R6 plan are consolidated in `REMOTE_DEVICE_ARCHITECTURE_CONTRACT_V1.md`. That document is the detailed review baseline. Its recommendations are not owner-ratified decisions, and it does not authorize implementation.
