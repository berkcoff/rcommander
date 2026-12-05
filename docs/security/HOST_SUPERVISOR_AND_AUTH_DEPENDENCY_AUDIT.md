# Host Supervisor, Local Activation and Authentication Dependency Audit

Date: 2026-12-05
Repository: `berkcoff/zone-mcp`
Branch: `main`
Inspected HEAD: `0e3773550e11241c3be1a21ea41c6a11666c0f9b`
Status: **TECHNICAL AUDIT ONLY — no Host, IPC, OAuth, Tunnel, Launcher, activation or Windows capability implementation authorized or performed by this audit.**

## 1. Executive result

The approved long-lived Host topology is technically plausible, but the repository is not yet ready to run a production Host, attach the PowerShell Launcher, or forward ChatGPT traffic through Secure MCP Tunnel.

The main blockers are independent and must not be collapsed into one authentication mechanism:

1. Host lifecycle and exact-instance identity (OD-ACT-01 target topology approved; supervisor not implemented).
2. Local tunnel-client-to-Host endpoint authentication (not implemented; candidate mechanisms exist in current tunnel-client documentation).
3. ChatGPT-to-Zone-MCP OAuth Resource Server authentication (ZM-013 protocol direction approved; provider unresolved under OD-AUTH-01).
4. Local Windows owner activation (ZM-012 modes approved; OD-ACT-02 through OD-ACT-08 unresolved; no Launcher/Broker/IPC).
5. Security Engine policy and capability release (all six capabilities remain disabled; no OS executor is connected).

**Recommendation:** do not begin an integrated Host/activation implementation yet. First close the contracts and feasibility questions listed in Sections 5–7. A narrowly isolated, non-privileged authentication feasibility prototype may be proposed separately; it must not expose the current endpoint through Tunnel or enable OS access.

## 2. Verified implementation baseline

### 2.1 Host and MCP surface

- `src/http.ts` binds the development HTTP endpoint to `127.0.0.1`, validates Host and Origin, limits request size/time, and serves `/mcp`.
- The HTTP endpoint has no local client authentication and no OAuth Resource Server token verification. Host/Origin checks and loopback binding are not client authentication.
- `src/mcp-server.ts` registers only `system_info`.
- `src/health.ts` reports filesystem, commands, secrets, processes, desktop and git capabilities as `false`.
- The HTTP entry point is explicitly a development endpoint. It must not be connected to Secure MCP Tunnel or exposed through a non-loopback listener in its current form.

### 2.2 CLI-3 and persistent state

- CLI-3 setup wizard and safe configuration bootstrap are implemented locally and recorded as such in `docs/DECISION_LOG.md`.
- Historical initial CLI-3 snapshot: setup created a strict deny-by-default configuration and a separate non-secret `setup-preferences.json`. The latter was removed in the later CLI-3 reconciliation because ChatGPT plugin settings are the sole capability-category selector.
- Setup journal checkpoints (`HOST_READY`, `TUNNEL_READY`, `IDENTITY_READY`, `OWNER_ACTIVATION_READY`) are progress records only. A journal checkpoint must never be treated as proof that a process, tunnel, identity, or activation is currently valid; each condition must be freshly verified.
- At the time of this audit, the generated configuration was a bootstrap template not consumed by a production Host and used stdio transport. The later CLI-3 reconciliation changed the template to loopback HTTP to match OD-ACT-01; it remains unconsumed by the production Host. Its relative `audit.directory` is not approved for Host deployment; audit storage must be resolved to a protected absolute per-user location before the Host can rely on it.
- Recorded validation at the time of the audit: Windows 10 Pro, 62/62 tests, typecheck, build and MCP smoke handshake passed. The later category-picker removal was revalidated at 61/61 tests; see the reconciliation validation record. The real `%LOCALAPPDATA%\ZoneMCP` directory was not initialized. No commit or push was made.

### 2.3 Missing components confirmed by source inspection

No implementation was found for:

- canonical Host supervisor or singleton lifecycle;
- protected Host rendezvous record or Host-instance identity verification;
- local HTTP endpoint authentication;
- Activation Broker or Named Pipe IPC;
- PowerShell Launcher;
- Host activation state machine or consent persistence/revocation;
- OAuth Resource Server routes, metadata, challenge or access-token verification;
- Sign in with ChatGPT callback/account pairing;
- Tunnel-client profile or runtime integration.

The Security Engine is still not wired to an OS executor. The MCP surface remains diagnostic-only.

## 3. Authentication boundaries — three separate credentials/identities

| Boundary | What it proves | What it does not prove | Current state |
|---|---|---|---|
| Tunnel-client → OpenAI control plane | Tunnel runtime is allowed to poll/use the configured tunnel | ChatGPT end-user identity; Windows owner consent | External runtime key required; not configured |
| ChatGPT → Zone MCP Resource Server | Caller presents an access token valid for this MCP resource, issuer, audience and scopes | Local Windows owner presence or activation | ZM-013 protocol approved; provider and verifier absent |
| Tunnel-client → local Zone MCP endpoint | The local forwarding client is an approved peer of this Host | ChatGPT end-user identity; local owner consent | No endpoint authentication implemented |
| PowerShell Launcher → Activation Broker | Local interactive owner handoff to the exact Host instance | ChatGPT identity by itself; Security Engine capability grant | ZM-012 modes approved; OD-ACT-02..08 open; no implementation |

Do not reuse the tunnel runtime API key as an MCP user token or local owner proof. Do not treat a local mTLS certificate/static backend header as the ChatGPT principal. Do not treat a valid OAuth token as local owner activation.

## 4. Secure MCP Tunnel local-auth feasibility finding

Current official `openai/tunnel-client` documentation describes two mechanisms for authenticating the final HTTP MCP hop:

1. **MCP-side mTLS.** `tunnel-client` supports a client certificate and private key for `http-streamable` MCP. The private key remains on the customer machine and the certificate is presented to the configured MCP origin. This is separate from control-plane authentication. It is the preferred candidate for the local tunnel-client-to-Host boundary, subject to a Windows prototype and certificate lifecycle review.
2. **Static MCP extra headers.** `MCP_EXTRA_HEADERS` supports `env:` and `file:` secret references and is injected only toward the configured MCP server origin. It is static, not per-request or short-lived. Connector-forwarded headers are applied after static headers and can override them case-insensitively. If this option is considered, use a dedicated non-Authorization header, reject duplicate/ambiguous values, protect the backing file, and test header precedence. Do not place a reusable credential in argv, checked-in YAML, or logs.

Important limits:

- Secure MCP Tunnel is not strict-local-auth: MCP payloads and applicable authorization artifacts traverse OpenAI infrastructure. The tunnel runtime API key is sent to OpenAI control plane and is not forwarded as the MCP user's identity.
- The tunnel forwards inbound `Authorization` to the configured MCP origin and supports OAuth discovery forwarding. This is compatible in principle with a separate Resource Server bearer-token verifier.
- mTLS authenticates the local tunnel-client process/credential, not the ChatGPT account. OAuth remains mandatory for end-user identity.
- The current `src/http.ts` uses plain HTTP and has no TLS client-certificate verification. mTLS therefore requires a separately reviewed HTTPS endpoint/transport change and certificate trust configuration; it is not a switch that can be enabled in the current adapter.
- No live tunnel, certificate, credential, or local authentication test was performed during this audit.

Sources checked 2026-12-05: OpenAI Secure MCP Tunnel guide; official `openai/tunnel-client` configuration and architecture documentation. The documented behavior should be rechecked against the exact pinned tunnel-client release before implementation.

## 5. Host lifecycle and OD-ACT dependency audit

**Historical OD-ACT-01 snapshot at audit time:** one authoritative long-lived Host, loopback Streamable HTTP endpoint, separate tunnel-client and an originally proposed PowerShell Launcher. The launcher wording was later superseded by OD-ACT-03's installed npm-module/CLI owner-control requirement. OD-ACT-01's HTTP transport target remains approved. This does not close implementation/security gates.

The table below records gate status **at the time of this audit**, before the later owner decisions listed in the subsequent update section.

| Gate | Open question / dependency | Required evidence before implementation |
|---|---|---|
| OD-ACT-02 | Authorization-session identity across stateless per-request MCP handling, multiple callers and reconnects | Written principal/session model; no reliance on ChatGPT conversation IDs, tunnel IDs or `Mcp-Session-Id` where protocol does not provide it; concurrency/reconnect tests |
| OD-ACT-03 | Normal npm-module launch intent; internal local IPC/Windows-context verification; replay protection; same-user malware residual risk | OWNER_APPROVED at requirements level. Exact IPC peer verification and challenge protocol remain OD-ACT-04; no separate Native Launcher or human-presence ceremony |
| OD-ACT-04 | Named Pipe APIs, DACL, peer identity, challenge/proof and key lifecycle | Selected Windows APIs; OS-observed PID/token/session verification; replay-resistant handshake; local Windows 10 PC negative tests (later approved scope) |
| OD-ACT-05 | Local mode selection and restricted per-operation Allow/deny UI | Preserve three already-approved modes and minimal Allow/deny UX; define trusted local UI/channel and cancellation semantics |
| OD-ACT-06 | Persistent consent storage, binding, invalidation and revoke | DPAPI/ACL record contract; bind SID, installation, Host/policy identity; corruption, policy-change and revoke tests; no startup auto-activation |
| OD-ACT-07 | Multi-client and tunnel-ingress semantics | Define whether consent is per Host, authenticated principal or client; prove how ingress is distinguished; deny ambiguous/additional clients |
| OD-ACT-08 | In-flight operation behavior during revoke/shutdown | Atomic revoke transition, no new work after REVOKING, cancellation contract and honest treatment of completed side effects |

Historical wording at audit time: ZM-012's three modes and a fresh local PowerShell handoff were treated as mandatory after Host restart. OD-ACT-02/07 later approved automatic persistent-consent recovery when every durable binding verifies; current-session and one-time modes still do not survive Host restart. See the subsequent owner-decision section below.

## 6. OAuth and endpoint-auth dependency audit

### 6.1 ZM-013 — ChatGPT-to-MCP Resource Server

Owner-approved direction: OAuth 2.1 Authorization Code + PKCE S256; Zone MCP is a Resource Server; an external Authorization Server issues access tokens. Zone MCP must publish RFC 9728 Protected Resource Metadata, return a standards-compliant Bearer challenge, validate signature/introspection, issuer, exact audience/resource, expiry/not-before, algorithms, token type and required scopes, and redact all OAuth artifacts.

Still unresolved under OD-AUTH-01:

- provider/token issuer selection;
- provider compatibility with ChatGPT custom MCP OAuth discovery/PKCE/refresh behavior;
- JWT/JWKS versus opaque-token introspection and revocation semantics;
- exact resource/audience and scope contract;
- provider availability and lifecycle for a personal/local product.

No Resource Server route or token verifier exists. A browser login or a decoded JWT payload is not verification.

### 6.2 ZM-014 — actual ChatGPT account pairing

This is a separate local identity-pairing flow. The owner-approved requirement remains: display the actual ChatGPT account based on an official OpenAI-issued, cryptographically validated identity token; do not substitute another identity provider. The previous controlled registration attempt returned `invalid_client`; eligibility and identity-only scopes remain unverified. Do not request plan-usage scopes as a workaround. Keep the Sign in with ChatGPT ID token separate from ZM-013 access tokens.

### 6.3 Local endpoint authentication

This is a third mechanism, distinct from ZM-013 and ZM-014. A local endpoint credential must authenticate only the intended tunnel-client to the exact Host and must not grant activation or OS rights. mTLS is the strongest documented candidate found for the supported HTTP tunnel path, but certificate enrollment, local trust root, private-key ACL/storage, rotation/revocation, wrong-client denial and HTTPS loopback binding require a separate design/prototype.

## 7. Additional Host deployment blockers

1. **Audit destination:** current Security Engine default is relative (`./logs`). The Host must not write audit data relative to npm cache, arbitrary working directory or a user-controlled project path. Resolve a protected absolute location and verify cross-process locking, retention, integrity and fail-closed behavior.
2. **Configuration consumption:** CLI-3 config is currently a bootstrap template, not a production Host runtime config. Define strict Host config loading and transport-specific schema before supervisor launch. Do not silently reinterpret stdio settings as HTTP settings.
3. **Supervisor boundary:** whether the Host self-supervises or a separate supervisor process owns it remains open as an implementation detail. Whichever design is selected must own one installation/user-scoped singleton lock, process identity, protected rendezvous, controlled start/stop, health/readiness and safe shutdown.
4. **Readiness:** separate process alive, endpoint authenticated, MCP protocol ready, OAuth ready, tunnel connected, owner activated and effective policy ready. A single `healthy=true` or setup-journal checkpoint is insufficient.
5. **Session state:** current SDK HTTP handler builds a fresh MCP server instance per request. Any activation generation, consent, audit coordination and authorization state must live in a Host-owned shared service, not in a per-request server instance. Any client-carried continuation state must be integrity-protected and bound to the verified principal and operation.

## 8. Recommended dependency order (proposal, not a new Owner Decision)

1. Resolve OD-ACT-02 and OD-ACT-07 together: define authenticated principal, Host activation generation, client/ingress scope and reconnect behavior.
2. Resolve OD-AUTH-01 in two explicit tracks: ZM-013 provider/resource contract and ZM-014 official ChatGPT identity eligibility. Do not conflate them.
3. Complete local endpoint-auth feasibility: prototype mTLS between a disposable local tunnel-client and a harmless HTTPS MCP fixture, or document why it cannot satisfy the threat model. No real Zone MCP endpoint forwarding and no OS tools.
4. Implement the OWNER_APPROVED OD-ACT-03 requirements only after separate implementation authorization; close OD-ACT-04 independently for exact IPC protocol/security contract.
5. Close OD-ACT-05, OD-ACT-06 and OD-ACT-08: local UI, persistence/revoke and in-flight semantics.
6. Specify protected Host config and audit destination; only then implement the supervisor/singleton/rendezvous lifecycle.
7. Implement and test OAuth Resource Server and local endpoint authentication independently; expose no protected capability.
8. Implement Activation Broker and local launch/activation flow against the frozen OD-ACT contracts. Host starts unactivated; after restart, restore authorization only under the OWNER_APPROVED OD-ACT-02/07 protected-consent and durable-binding verification rules; otherwise require fresh authentication/owner consent.
9. Integrate Secure MCP Tunnel only after Host identity, local endpoint authentication, OAuth and readiness gates pass. Begin with `system_info` only.
10. Keep all six OS capabilities disabled until a separate capability-release/security review is approved.

## 9. Explicit non-actions

This audit did not start or install a Host supervisor, create Windows services/tasks, start a tunnel-client, create a Platform tunnel/API key, change firewall/network settings, create certificates or secrets, initialize `%LOCALAPPDATA%\ZoneMCP`, add OAuth routes, change the MCP tool surface, enable capabilities, or commit/push files.

## 10. Decision boundary

This document records technical findings and proposals only. It does not close OD-ACT-02..08 or OD-AUTH-01, select an OAuth provider, approve mTLS as final implementation, authorize Host/Launcher/IPC/OAuth/Tunnel production implementation, or authorize any OS capability.

## Subsequent owner decisions and architecture review - 2026-12-05

This audit is a historical factual snapshot; the following later decisions supersede its earlier open-gate/status wording:

- OD-ACT-02 and OD-ACT-07 are now OWNER_APPROVED. They define one logical ChatGPT connection, exact principal/installation/Host/Windows-owner/policy binding, transport recovery and verified persistent-consent recovery after Host restart.
- OD-ACT-03 is OWNER_APPROVED at requirements level: normal installed npm-module/CLI launch is the owner-intent signal; no separate installed Native Launcher or standalone PowerShell activation application.
- OD-ACT-04 is OWNER_APPROVED as a design contract. The isolated D3/T3 prototype passed its current harness/repeatability checks, but D3 remains OPEN / NOT ACCEPTED pending remaining real environment checks and production T3 lifecycle dependencies.
- OD-ACT-05 has owner-approved ZM-012 mode and capability-settings separation requirements. Capability categories are configured only in ChatGPT plugin settings; local ZM-012 consent is separate.
- OD-ACT-01 remains the approved loopback HTTP target. Direct stdio + Tunnel was evaluated but not accepted because the documented stdio binding has no per-request Authorization header hop for the exact Resource-principal verification required by the project.
- CLI-3's original local category picker and setup-preferences file have been removed. The wizard now creates only a deny-by-default HTTP bootstrap config; it remains unconsumed by the production Host.
- OD-ACT-06, OD-ACT-08, OD-AUTH-01/ZM-013, ZM-014 eligibility, production Host supervisor/IPC, local HTTP endpoint authentication, and all protected capability execution remain unresolved/separately gated.

No production Host, OAuth, Tunnel, Local AppData, owner activation or OS capability was implemented by this update.
