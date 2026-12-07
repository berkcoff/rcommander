> **SUPERSEDED — HISTORICAL RESEARCH ONLY (2026-12-05).** RCommander does not use a Zone-operated cloud Relay, hosted backend, Remote Device enrollment service, RCommander account namespace or cloud job queue. The current baseline is `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`: ChatGPT connects directly to the local Windows RCommander installation through the OpenAI Secure MCP Tunnel transport. The D1-D3 account/identity-provider/multi-Device decisions in this document are no longer applicable. D4 remains independently valid. Do not use this document as an implementation specification or current product direction.

# RCommander Remote Device Architecture Contract v1

Date: 2026-12-05
Status: **DOCUMENTATION BASELINE / D1-D4 OWNER-APPROVED; D5-D6, provider vendor and local topology remain open; no production implementation authorization**
Supersedes: none. This document refines `REMOTE_DEVICE_AND_RELAY_ARCHITECTURE.md`; it does not authorize implementation.

## 1. Purpose and decision discipline

This contract turns the approved Remote Device + Relay direction into concrete protocol boundaries, recommended defaults, and an implementation plan. It deliberately separates:

- **OWNER_APPROVED constraints** already established in the project;
- **PROPOSED defaults** recommended here for owner ratification;
- **BLOCKED items** that cannot be represented as settled facts or implemented until resolved.

The owner has authorized this documentation stage only. No production OAuth, relay, token storage, account creation, public deployment, Windows capability, ChatGPT production connection, npm publication, commit or push is authorized by this document.

## 2. Existing owner-approved constraints

1. The local MCP executor runs with the Windows account/token of the user who launched it.
2. A Remote Device authenticates outbound to the RCommander Relay; the Relay routes requests to that running local process.
3. The connected AI/MCP client is trusted within ordinary application guardrails. RCommander does not prove that a human personally initiated each call or detect prompt injection / a compromised client.
4. Capability settings belong in ChatGPT, not in a duplicate Windows selector or local consent flow.
5. All three local ZM-012 modes are cancelled. D3/D4 Named Pipe owner handoff and the former Activation Broker are excluded. The old T3 protected rendezvous is not a dependency.
6. No RCommander proprietary usage metering or arbitrary daily/monthly/per-user/per-device operation quotas. Reliability and resource safeguards remain required.
7. Do not claim a sandbox or protection against malicious same-user software.
8. D1 explicitly supersedes the earlier requirement to verify/display the actual ChatGPT account during pairing. The UI identifies the RCommander account and linked Devices/Connectors only; it must not claim ChatGPT human-account identity verification.

## 3. Owner decisions and remaining open dispositions

D1-D4 below are owner-approved decisions. D5-D6 remain recommendations, not decisions silently taken on the owner's behalf.

### D1. Account model and actual ChatGPT identity

**Status: OWNER_APPROVED вЂ” option A, Desktop Commander-style account linking (2026-12-05).** The owner explicitly chose to verify common ownership of the RCommander account, Remote Device and ChatGPT Connector rather than require proof of the human ChatGPT account identity.

**Approved contract:**

- RCommander maintains its own account as the common ownership namespace.
- Remote Device is enrolled into that account through a browser/device authorization flow.
- ChatGPT Connector independently authenticates to the RCommander Relay and is linked to the same RCommander account.
- Relay authorizes routing only when the authenticated ChatGPT Connector principal and target Device resolve to the same RCommander account and the Device is active/not revoked.
- UI identifies the RCommander account and its connected Devices/AI connectors. It must not label this as вЂњChatGPT account verifiedвЂќ or imply proof of a user's ChatGPT identity.
- Device and ChatGPT Connector credentials remain separate, with separate audiences/scopes and independent revocation.

This explicitly supersedes the earlier owner requirement to verify and display the actual ChatGPT account during pairing. It does not remove OAuth authentication of the ChatGPT-to-Relay connection, device authorization, account-linking checks or local Security Engine safeguards.

### D2. OAuth providers and flows

**Status: OWNER_APPROVED вЂ” option A, managed Identity Provider plus RCommander OAuth broker (2026-12-05).** The managed provider owns account authentication and foundational user sessions. RCommander owns its OAuth broker/resource-server integration, ChatGPT compatibility profile, account-to-Device/Connector linking, token audience/scope separation, routing authorization, Device lifecycle and revocation. The broker is not a second identity provider and must not duplicate credential/password storage.

**Desktop Commander reference finding (source audit, not a provider endorsement):** its public `src/remote-device/device-authenticator.ts` implements a custom browser/device flow against `/device/start` and `/device/poll`. The request uses client ID `mcp-device`, scope `mcp:tools`, device name/type, and PKCE S256 challenge; the terminal displays a verification URL and user code, polls for `authorization_pending` / `slow_down`, and receives access/refresh tokens plus a device ID. Its Remote Device README documents a persistent local session and names Supabase project endpoints as part of the backend/session binding. This is a useful implementation pattern, but it is not proof that the public repository contains the server-side authorization implementation.

**Important evidence limit:** Desktop Commander's public repository does not expose the complete Remote MCP backend or its ChatGPT-side OAuth authorization server. Therefore we can verify the Device-side protocol client, but cannot independently establish from this repository which exact OAuth server/provider issues the ChatGPT connector token or how the server internally links that OAuth principal to its account. Do not copy a guessed provider choice from this evidence.

**Approved RCommander split:** use the managed Identity Provider as the account authority and a RCommander OAuth broker as the policy/protocol boundary. Maintain two separate grants and token audiences: (1) ChatGPT Authorization Code + PKCE S256 to the Relay resource; (2) Device Authorization Grant (RFC 8628) to enroll a local Device. The broker links both grants to the same RCommander account, enforces audience/scope separation, and supports independent revocation. Keep provider vendor selection OPEN until an interoperability spike proves discovery, ChatGPT OAuth compatibility, Device enrollment, refresh rotation and revocation.

**Provider acceptance gate:** a candidate must pass a disposable-tenant interoperability test for discovery, CIMD/DCR selection, `resource` echo/audience, PKCE S256, refresh rotation, revocation and separate device scopes. No vendor is selected by this document.
### D3. One Device or multiple Devices

**Status: OWNER_APPROVED — option A, multiple Devices per RCommander account (2026-12-05).**

**Approved contract:**

- One RCommander account may own multiple active enrolled Remote Devices from the first release; no one-device product restriction.
- Every Device has its own immutable `deviceId`, credential family, lifecycle/status, last-seen information, revocation state and display name.
- A Device can be revoked independently. Revoking one Device must not revoke or disconnect other Devices or the account's ChatGPT Connector.
- Every routed operation targets exactly one authorized `deviceId`. Relay must not broadcast a call to all Devices or choose a Device randomly.
- The model cannot override account/device authorization by supplying an arbitrary ID. Relay resolves the authenticated Connector principal to its RCommander account and then to an explicitly configured/authorized target Device.
- Multi-Device support does not imply simultaneous execution of one operation on multiple machines.
- Device count is not an operation quota or a paid-tier limit.
### D4. ChatGPT settings UX and capability categories

**Status: OWNER_APPROVED - option A, Desktop Commander-style model (2026-12-05).** Capability categories are logical groups for organizing and describing MCP tools; they are not independent category-level switches.

**Approved contract:**

- Group related MCP tools into stable, clearly named capability categories, with consistent tool names and descriptions.
- Do not build a custom RCommander category-settings UI in MCP Apps for the first release.
- Do not add a duplicate local category selector to the Windows wizard or local configuration.
- Use ChatGPT's native app permission controls. Personal ChatGPT app permissions are app-level permission modes; do not claim that every user can independently toggle each tool. Enterprise/Edu workspace administrators may configure individual actions where that feature is available.
- Treat ChatGPT UI permissions as availability controls, not as the security boundary. Relay authorization and the local Security Engine must independently enforce their own rules on every invocation.
- A category name or grouping must never be represented as a single on/off switch unless the actual supported ChatGPT surface later provides that capability and a separate owner decision authorizes it.

This decision follows the verified Desktop Commander-style model and closes D4. It does not imply implementation authorization.
### D5. Relay hosting, durable jobs and retention

**Status: OPEN / RESEARCH COMPLETE; recommendation and owner choices below are PROPOSED, not approved.**

**Desktop Commander public-repository findings (reviewed 2026-12-05):**

- The current public `src/remote-device/README.md` documents the service endpoint under `desktopcommander.app`, with the Remote Device connecting outbound. It allowlists three Supabase HTTPS project endpoints for session/backend binding and documents that the server-side logout revokes AWS MQTT certificates and the device session. This indicates a split architecture involving the Desktop Commander service, Supabase-backed persistence/auth-related endpoints and AWS MQTT device transport/certificates. The repository does not disclose the full backend implementation, deployment manifests or infrastructure account configuration; do not infer exact hosting products beyond what the client documentation names.
- The Remote Device README states that tool arguments and results are temporarily stored in the `mcp_remote_calls` table so calls can be routed and completed. Terminal rows are swept shortly after completion: eligible for deletion after one minute, with a one-hour creation-time backstop. This is a transient durable queue, not a long-term server-side call-history store. The public README does not specify backup expiry or prove physical erasure from backups.
- The same documentation separates server-side transient call rows from local tool-call history. Local history remains on the user's computer and has its own size-based rotation/trimming policy; server-side queue cleanup does not delete the local audit/history.
- Root `PRIVACY.md` describes a separate optional telemetry system: opt-out (enabled by default), pseudonymous client UUID, app/client/platform/setup and summarized operation metrics, sent to Google Analytics; stated retention is 14 months. It says telemetry excludes file contents, full paths and command arguments. This 14-month telemetry policy must not be confused with the `mcp_remote_calls` queue retention and is not a suitable default for RCommander.
- The public sources do not establish the Relay database's physical region, the exact production hosting provider, encryption-at-rest configuration, backup/replica retention, deletion propagation to backups, full subprocessor list for the remote-call plane, or a verified end-to-end deletion SLA. The source code available in this repository is primarily the Device/client side; the complete service backend is not public.
- A separate public repository, `desktop-commander/remote-desktop-commander`, now documents the hosted service as a beta product at `mcp.desktopcommander.app` and explicitly says its service implementation is proprietary/not open source. Its diagram confirms the AI app → hosted MCP service → paired Device → local execution/result path. This corroborates the managed-relay model, but still does not reveal the hosting/database vendor, deployment topology, physical region or backup behavior.
- The hosted service Terms of Service (last updated 2026-08-01) contain two distinct retention statements: general Content may be retained up to 30 days after account closure (section 1.2), while Remote tool execution data (arguments/results) is said to be deleted immediately after completion (section 1.7). This is not fully aligned with the technical Remote Device README, which describes asynchronous cleanup eligibility after one minute and a one-hour creation-time backstop. Treat the README as an implementation cleanup description and the Terms as a contractual statement; the public sources do not establish the actual deletion latency, backup/replica expiry or independently verified erasure. The dedicated Remote Privacy Policy is linked but its content was not retrievable in this review.
- The root `PRIVACY.md` belongs to the open-source local MCP component and covers its optional Google Analytics telemetry; it is not the complete privacy policy for the hosted Remote service. Its 14-month telemetry retention is a separate data flow and must not be conflated with remote tool payload retention.

**PROPOSED RCommander baseline (not owner-approved):**

1. Run a RCommander-managed Relay on a managed cloud platform; keep the provider and deployment topology replaceable. Select and document a primary data region before beta. Prefer EU/EEA hosting if the product's initial customer/data-residency scope supports it; confirm provider, subprocessors and legal transfer mechanisms before making a residency promise.
2. Use managed PostgreSQL as the authoritative account/device registry and durable job queue. A job row is transient delivery state, not an audit archive. Use atomic claims/leases and a scheduled sweeper. Add a broker/cache only when measured need justifies it; it must not become the source of truth.
3. Persist only the minimum fields required for routing and completion. Do not retain tool arguments/results after completion beyond a short retrieval grace period. Do not send payloads, command text/output, file contents or credentials to analytics or ordinary application logs.
4. Initial retention proposal: pending/unclaimed job payload expires after 15 minutes; completed result payload is deleted no later than 1 hour after terminal completion (with a shorter target such as 1 minute where result delivery has been acknowledged); minimal redacted operational/security metadata may be retained 30 days. These values require owner approval and validation against actual MCP response/retry semantics.
5. Backups and replicas must have explicit encrypted storage, access controls, documented maximum expiry and deletion behavior. A deletion request should immediately tombstone/block access to the primary record and enqueue deletion; physical expiry from immutable backups may occur only at the documented backup-window boundary. Do not promise immediate physical deletion from backups unless the selected provider can prove it.
6. Provide account/device deletion and revocation semantics; distinguish deleting account data from revoking credentials. Document data categories, purposes, region, subprocessors, retention, backup expiry, legal holds and incident response before public beta.
7. Keep any optional product telemetry separate, minimized, transparent and disabled by default for the first release unless a separate owner decision explicitly approves a collection specification. Never collect raw MCP arguments/results as telemetry.

**D5 remains blocked on owner choices:** hosting model/provider and primary region; whether transient completed payloads need a retrieval grace period and its duration; metadata retention; backup expiry; telemetry policy. Provider vendor selection for identity remains a separate D2 interoperability decision. No provider, region, retention promise or deployment is selected by this research note.
### D6. Synchronous versus asynchronous operations

**Recommendation:** hybrid contract, synchronous by default and asynchronous only when explicitly negotiated and supported.

- Short operations: keep the original MCP `tools/call` request open and return the final result synchronously, subject to a per-tool deadline and bounded payload/output.
- If the Device is offline before dispatch or the deadline cannot be met, return a stable typed error; do not silently enqueue a potentially stale Windows action for later execution.
- Long-running operations: use the official MCP Tasks capability/extension only after confirming that the actual ChatGPT client version used by the product advertises and interoperates with it. Tasks are documented as experimental in the 2025-11-25 MCP specification; do not assume client support. Bind every task and result to the original OAuth authorization context and account/device.
- Until client support is verified, do not invent a hidden polling protocol or promise background completion. A future explicit `operation_status` tool/resource is possible only as a separately tested compatibility design.

For all paths, use call IDs, atomic claim leases, deadlines, cancellation state and explicit `OUTCOME_UNKNOWN` when a crash occurs after a possible side effect. Exactly-once OS side effects are not promised.

## 4. Normative service boundaries and protocol outline

### 4.1 ChatGPT-facing Relay

- HTTPS Streamable HTTP MCP endpoint; no public endpoint on the user's PC.
- Protected Resource Metadata at the RFC 9728 well-known location.
- Authorization server metadata via RFC 8414 or OIDC Discovery.
- ChatGPT Authorization Code + PKCE S256; resource/audience-bound tokens.
- Per-request authorization and per-tool scopes/security schemes.
- The Relay is the only public MCP Resource Server. The local executor is not directly reachable from ChatGPT.

### 4.2 Device-facing Relay

- Device makes outbound TLS connections only; no router port forwarding.
- Device authenticates with its own device-scoped token, distinct from ChatGPT's access token.
- A persistent WebSocket (or another reviewed bidirectional TLS channel) is a notification/availability channel, not an authority for job payloads.
- Device fetches/claims authoritative job details through an authenticated Relay API. Claim is atomic and lease-bound.
- Long-lived refresh credentials are never sent on the channel after initial authentication; use short-lived channel credentials/tickets if needed.

### 4.3 Local Device and executor

Preferred baseline: Remote Device starts the existing local MCP executor as a child process over stdio. Both run under the launching Windows user's token. No local HTTP listener, Named Pipe owner handoff, elevation, impersonation or Activation Broker. The Device owns child readiness, graceful shutdown, crash detection and bounded restart/backoff. A same-process dispatcher may replace the child only if R1 proves it materially simpler without weakening isolation or maintainability.

### 4.4 Minimum API/resource inventory (logical contracts; exact JSON schemas belong to R1)

| Boundary | Logical operation | Purpose |
|---|---|---|
| OAuth AS | `/.well-known/openid-configuration` / OAuth metadata | Issuer and endpoint discovery |
| OAuth AS | `/authorize`, `/token`, `/device_authorization` | ChatGPT code flow and Device enrollment flow |
| Relay MCP | `/mcp` | ChatGPT MCP initialize, discovery and tools/call |
| Relay metadata | `/.well-known/oauth-protected-resource` | Resource authorization discovery |
| Device API | `POST /v1/device/jobs/claim` | Atomically claim next eligible job |
| Device API | `POST /v1/device/jobs/{jobId}/heartbeat` | Renew lease / report execution state |
| Device API | `POST /v1/device/jobs/{jobId}/complete` | Submit result or typed failure |
| Device API | `POST /v1/device/jobs/{jobId}/cancel-ack` | Report cancellation outcome |
| Device API | `POST /v1/device/session/revoke` | Revoke/logout current Device credential |
| Account API | `GET /v1/devices`, `POST /v1/devices/{deviceId}/revoke` | Device listing and explicit revocation |

These are logical names for design discussion, not frozen public routes. Exact HTTP methods, schemas, pagination, status codes, signing, idempotency headers and versioning are R1 deliverables.

### 4.5 Job state machine and invariants

`PENDING в†’ CLAIMED в†’ EXECUTING в†’ COMPLETED | FAILED | CANCELLED | OUTCOME_UNKNOWN`

Invariants:

- Each call is bound to an authenticated principal, RCommander account and one authorized Device.
- The model cannot select or override account/device authorization by supplying IDs.
- Claim is atomic; only one live lease may own a job.
- Duplicate notifications are harmless; Device fetches the authoritative job after notification.
- Lease expiry before execution may return a job to pending only if execution is provably not started. If a side effect may have occurred, transition to `OUTCOME_UNKNOWN`; never blindly retry.
- Cancellation before execution prevents dispatch. During non-interruptible OS operations it is best effort and must report whether it was confirmed.
- Result retrieval and task operations are authorization-context-bound; an unguessable ID is not a substitute for authorization.

Stable error classes include `AUTH_REQUIRED`, `AUTH_FORBIDDEN`, `DEVICE_OFFLINE`, `DEVICE_SELECTION_REQUIRED`, `DEVICE_REVOKED`, `JOB_EXPIRED`, `JOB_LEASE_LOST`, `CALL_DEADLINE_EXCEEDED`, `CALL_CANCELLED`, `OUTCOME_UNKNOWN`, `INVALID_TOOL_ARGUMENTS`, `POLICY_DENIED` and `RELAY_UNAVAILABLE`. Exact codes and retryability are R1 deliverables.

## 5. Security and privacy invariants

- ChatGPT OAuth tokens and Device OAuth tokens have separate audiences, scopes, issuers/clients where appropriate, storage and validation paths. They are never interchangeable.
- Every public MCP request is authorized at the Relay. Every local operation is validated again by the local Security Engine.
- The Relay never executes Windows commands or reads local files; the Device is the executor.
- No same-user malware sandbox claim; no human-intent/prompt-injection detection claim.
- No credentials in command line, URL, logs, telemetry or plaintext files.
- No default collection of tool arguments, file contents or command output for analytics.
- Bounded payloads, concurrency, output, deadlines and backpressure are stability/security controls, not arbitrary usage quotas.
- Device revocation must invalidate future channel establishment and job claims within a documented bounded propagation interval.

## 6. Proposed implementation plan R1вЂ“R6 (not authorized)

R0 is the present documentation/owner-closure stage. D1-D4 are owner-approved. Remaining owner decisions are D5-D6, provider vendor selection after interoperability testing, and local process topology.

### R1 вЂ” Protocol and contract freeze

Deliver: versioned JSON schemas; OAuth metadata profiles; account/principal/device binding rules; Device enrollment states; channel handshake; claim/lease/heartbeat/complete/cancel APIs; MCP correlation and error taxonomy; task capability negotiation; retention schema; threat model update. Tests use mocked issuers and fake Devices only. No production credentials, public relay or Windows capability tools.

Exit: contract tests pass; account-linking, multi-Device and D4 settings UX rules are ratified; provider interoperability and remaining D5-D6/local-topology decisions are closed or explicitly gated.

### R2 вЂ” Local Remote Device prototype

Deliver: `remote start/status/stop` lifecycle; stdio child executor; readiness and crash handling; fake relay adapter; DPAPI CurrentUser credential-store prototype using disposable test credentials; rotation/logout/revoke handling; reconnect/backoff and fault-injection tests. Keep all Windows capability tools disabled.

Exit: repeatable Windows 10 tests; no plaintext credential leakage; safe shutdown and no duplicate side effects after ambiguous crashes.

### R3 вЂ” Relay prototype

Deliver: private test deployment; HTTPS MCP resource server; OAuth provider integration in a disposable tenant; Device registry; outbound Device channel; durable DB-backed job state/lease; redacted audit and retention sweeper. No public release and no production customer data.

Exit: negative auth tests, cross-account isolation, revocation, lease races, restart/recovery and retention deletion pass.

### R4 вЂ” ChatGPT test integration and pairing

Deliver: test custom MCP connection; OAuth discovery/CIMD or approved DCR; verified RCommander account linking for ChatGPT Connector and Device; native ChatGPT app permission behavior, including individual action controls only where supported; reconnect, offline, cancellation, timeout, duplicate delivery and result retrieval tests. Verify ChatGPT Tasks support before enabling async tasks.

Exit: intended ChatGPT plan/workspace can connect and invoke test-only tools; no claim about category-level switches unsupported by the native ChatGPT surface or about actual ChatGPT identity verification.

### R5 вЂ” Capability families, separately authorized

Deliver one capability family at a time (for example read-only filesystem, then other families only after their own threat review), with schemas, allowlists, path/process safety, output limits, audit/redaction and negative tests. Default deny. No capability is enabled merely because R1вЂ“R4 passed.

Exit: separate owner authorization for each family and all corresponding security/UX gates pass.

### R6 вЂ” Operations and release readiness

Deliver: hosting/data-region decision; privacy/data-processing review; retention and deletion evidence; backup/restore and incident runbooks; monitoring without content telemetry; cost/capacity plan without arbitrary operation quotas; external security review; signing, npm packaging, staged rollout, rollback and support process.

Exit: separate owner release authorization. No automatic publication.

## 7. Explicit blockers and owner ratification list

**Resolved D1:** owner approved RCommander account linking; actual ChatGPT identity proof is not required and must not be claimed. **Resolved D2:** managed Identity Provider plus thin RCommander OAuth broker; provider vendor remains subject to interoperability testing. **Resolved D3:** multiple Devices per account, independently revocable and explicitly targeted per operation. **Resolved D4:** Desktop Commander-style logical tool categories with native ChatGPT app permissions; no custom category switches or local selector.

2. **D5 — Relay and retention:** approve managed-cloud ownership and proposed 15-minute pending / up-to-1-hour result / 30-day redacted metadata defaults; select region/provider before beta.
3. **D6 — Execution model:** approve synchronous-first with negotiated MCP Tasks only after ChatGPT support is proven.
3. **Local process topology:** retain stdio child as preferred baseline unless R1 evidence supports same-process dispatch.
4. **Identity Provider vendor:** select only after it passes the D2 interoperability gate; no vendor selected yet.

D1-D4 are OWNER_APPROVED. D5-D6 and local process topology remain PROPOSED and require owner decisions; the managed Identity Provider vendor remains OPEN pending the D2 acceptance tests.
## 8. Current references

- OpenAI plugin authentication: https://developers.openai.com/plugins/build/auth вЂ” ChatGPT Authorization Code + PKCE S256, resource parameter/audience validation, CIMD/DCR and per-request token verification; mTLS identifies ChatGPT transport and does not replace end-user OAuth.
- OpenAI custom MCP server: https://developers.openai.com/api/docs/guides/custom-mcp-server вЂ” custom remote MCP connection and supported auth modes.
- MCP authorization specification: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
- RFC 8628 Device Authorization Grant: https://www.rfc-editor.org/rfc/rfc8628
- RFC 9728 OAuth 2.0 Protected Resource Metadata: https://www.rfc-editor.org/rfc/rfc9728
- RFC 8414 OAuth 2.0 Authorization Server Metadata: https://www.rfc-editor.org/rfc/rfc8414
- MCP Tasks (2025-11-25; experimental): https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2025-11-25/basic/utilities/tasks.mdx
