# OD-ACT-02 and OD-ACT-07 — Authorization Session and Multi-Client Model

Date: 2026-12-05
Status: **OWNER_APPROVED — ratified 2026-12-05, including the owner's single-connection and automatic-recovery clarifications.**
Scope: architecture and security contract only. No Host, OAuth, IPC, Launcher, Tunnel or capability implementation.

## 1. Purpose and relationship

OD-ACT-02 defines the identity and lifetime of an authorization session. OD-ACT-07 defines which clients may use that session and whether they share it. They must be decided together: a session boundary without an ingress/client policy can accidentally share grants, while a client policy without a stable session identity cannot enforce isolation.

The model preserves all three ZM-012 consent modes. The owner approved exactly one logical ChatGPT MCP connection per Zone MCP Host and automatic reconnection after transport loss, tunnel-client restart, or full Host process restart. A Host restart does not by itself require another interactive local npm-module/CLI owner-consent handoff when protected persistent consent and every binding below verify. Reconnection never creates or expands authority. If verification fails, automatic restoration is prohibited and the connection enters REAUTHENTICATION_REQUIRED. ChatGPT/tunnel connectivity and OAuth login alone never establish Windows owner consent.

## 2. Terms

- **Installation**: one Zone MCP installation in one Windows user profile.
- **Windows owner principal**: the OS-observed Windows SID under which the installation and Host run.
- **Host instance**: one process incarnation of the authoritative long-lived Host, with a cryptographically random instance ID and a fresh activation generation. A restart always creates a new instance/generation.
- **Resource principal**: the verified OAuth identity for a request, represented by the exact `(issuer, subject)` pair after full token validation. Email, display name, client ID, tunnel ID, IP address and user-agent are not principal identifiers.
- **Transport connection**: an HTTP connection, MCP transport stream, or tunnel path. It is not an authorization identity.
- **MCP protocol session**: protocol-level session state, if used by the selected SDK/transport. It is not by itself a grant or owner-consent boundary.
- **Authorization session**: Host-owned server-side security state created only after successful local owner activation and bound to the exact Host instance, activation generation, Windows owner SID and one approved Resource principal.
- **Operation approval**: a single-use authorization decision bound to one exact protected operation and its canonical scope/fingerprint; it is never a general session grant.

## 3. OD-ACT-02 — proposed decision: authorization-session identity and lifetime

### 3.1 Canonical identity

An authorization session is bound to the tuple:

`(installation_id, host_instance_id, activation_generation, windows_owner_sid, resource_issuer, resource_subject, authorization_mode)`

The Host creates and owns the session ID using a cryptographically secure random generator. The session record is never accepted from an MCP tool argument, model-generated text, HTTP header, tunnel metadata, client-supplied MCP session ID, or local journal checkpoint.

Every protected request must independently pass:

1. OAuth token validation for the exact MCP resource (ZM-013), including signature/introspection, issuer, audience/resource, expiry/not-before, token type and required scopes.
2. Local endpoint peer authentication (separate gate; candidate mTLS, not yet approved/implemented).
3. Resolution of the verified Resource principal to the single principal bound to the current Host authorization session.
4. Current Host instance/generation and activation-state check.
5. Security Engine policy and operation-scope check.

A valid token is necessary but never sufficient for local activation or capability access.

### 3.2 Transport and automatic recovery semantics

- One Host has exactly one configured logical ChatGPT MCP connection and one bound Resource principal. HTTP requests/streams required by MCP for that same logical connection are not separate client connections and do not create additional principals or authorization sessions.
- The server must not use a client-supplied session identifier as the source of authority. MCP session IDs may be used only for protocol continuity and must be integrity-bound/validated by the SDK; they do not create or extend grants.
- Reconnect of HTTP, MCP transport or Secure MCP Tunnel does not create, upgrade, renew or extend authorization and does not reset expiry.
- After temporary network/transport interruption or tunnel-client restart, the same logical connection is restored automatically after the Resource token, local peer, installation, Windows SID, principal, consent record and Security Engine configuration are revalidated. No new owner activation is required solely because transport was interrupted.
- After a full Host process restart, the supervisor/tunnel integration automatically reconnects the same logical ChatGPT connection. The new Host process creates a fresh runtime session/generation and may restore the prior authorization context only after verifying the protected persistent-consent record and all durable bindings: installation identity, Windows owner SID, exact Resource principal (issuer, subject), consent mode/version, and Security Engine policy/configuration fingerprint. The prior in-memory session or MCP session ID is never resumed as authority.
- Successful restoration reconstructs the same approved authorization context; it must not change principal, consent mode, policy, scopes, capabilities, expiry or approval state, and must not extend consent lifetime.
- Automatic restoration is prohibited if any binding is missing, changed, ambiguous, expired, malformed, or fails integrity/ACL/DPAPI/audit verification. The connection enters REAUTHENTICATION_REQUIRED; protected operations remain denied until the required fresh authentication/owner-consent flow succeeds. No account fallback or weaker authentication is permitted.
- A new OAuth token for the same `(issuer, subject)` may be accepted only after independent validation and only while the existing session remains valid. Token refresh does not renew local owner consent.
- A token for a different `(issuer, subject)` is a different principal, even if email/display name matches.

### 3.3 Session creation, expiry and invalidation

An authorization session is created only after the local Launcher/Activation Broker has completed the approved interactive owner handoff to the exact current Host instance and the Host has verified all bindings.

The session becomes invalid on any of:

- Host process exit/restart invalidates the old in-memory runtime session and activation generation. A new runtime session may be reconstructed only through the explicit automatic-recovery checks in §3.2; otherwise enter REAUTHENTICATION_REQUIRED;
- local owner revoke or transition to REVOKING;
- Windows owner SID or installation identity mismatch;
- Resource principal mismatch;
- security-relevant policy/configuration fingerprint change requiring renewed consent;
- persistent-consent record corruption, failed integrity/ACL/DPAPI verification, or audit/activation-state failure;
- explicit session expiry or a fail-closed security transition.

Persistent ZM-012 mode may support automatic restoration after Host restart only through a separately protected, integrity-verified consent record and all §3.2 binding checks. It persists owner consent, not a live process session. Current-session mode is not silently converted to persistent consent; if its session ends on Host restart, fresh authentication/activation is required. Restricted mode issues only exact, single-use operation approvals and does not create a broad full-access grant; unused approvals are not carried across restart unless a separately approved design explicitly permits safe recovery.

### 3.4 Local owner activation versus ChatGPT identity

The Windows owner SID is established from the OS at the local Host/Launcher boundary, never from an OAuth claim. The Resource principal is established from a validated OAuth access token. ZM-014 ChatGPT account pairing is a separate verified identity record.

Do not assume the ZM-013 `(issuer, subject)` is the ZM-014 OpenAI `sub`. Bind them as the same human/account only if a supported cryptographic account-linking proof establishes that relation. Email equality, matching names, browser cookies, tunnel identity and user assertion are insufficient. Until that relation is proven, the system may authenticate a Resource principal for MCP access but must not label it as the verified ChatGPT account.

## 4. OD-ACT-07 — owner-approved single-connection policy

### 4.1 Exactly one logical ChatGPT connection per Host

- One Zone MCP installation/Host has exactly one configured logical ChatGPT MCP connection and one Resource principal (issuer, subject) at a time.
- One Host activation generation may authorize only one Resource principal `(issuer, subject)`.
- The one logical connection shares one Host-owned authorization context; reconnecting it does not multiply, elevate or renew grants.
- A request from a different principal is denied, audited as `PRINCIPAL_MISMATCH`, and must not disturb or replace the active owner's session.
- There is no implicit multi-user, family, team, shared-workspace or multi-account authorization.
- Changing or replacing the logical ChatGPT connection or its Resource principal requires explicit local owner action, revocation of the previous binding, and a fresh authentication/activation flow. It is not performed by the first remote request from a new account.

### 4.2 Tunnel and ingress identity

- The tunnel runtime key authenticates tunnel-client to OpenAI control plane only; it is not the Resource principal and is not owner consent.
- Local endpoint authentication (for example mTLS if separately approved) identifies the local tunnel-client peer. It does not identify the ChatGPT end user.
- If multiple tunnel-client instances, local MCP clients or endpoint peers are configured, each must have an explicit local peer identity/allowlist and must be denied by default until separately approved. The current proposed product baseline is one configured tunnel-client peer per installation.
- Network source address, loopback origin, Host/Origin header, user-agent, connection reuse and tunnel name/ID are not sufficient client identity.
- Do not let one authenticated local tunnel peer forward a different OAuth principal into another principal's authorization context.

### 4.3 Concurrency and operation isolation

- All requests are authorized independently at the operation boundary; no connection-level cached `authorized=true` flag may bypass revalidation.
- The Host owns a shared authorization/session coordinator across all per-request MCP server instances.
- Authorization-state transitions and operation approval consumption are atomic/serialized. Concurrent attempts cannot consume one one-time approval more than once.
- Each audit event records correlation ID, Host instance/generation, session ID, Resource principal key (or privacy-preserving stable digest), operation ID, decision and reason. Never log bearer tokens, raw proofs, private keys or reusable secrets.
- Protocol-level requests/streams belonging to the one configured connection do not create another owner activation or extend expiry. A second independent ChatGPT connection is denied.

## 5. Explicit denials

The following must never grant or inherit protected access:

- another ChatGPT account or OAuth subject;
- another issuer, even with the same `sub` or email;
- another Windows SID;
- a different Host process or activation generation;
- a tunnel reconnect, tunnel ID, tunnel runtime API key or tunnel-client restart;
- an MCP session ID or HTTP connection by itself;
- an email/display-name match between ZM-013 and ZM-014;
- a copied setup journal, persistent-consent record or client-provided authorization/session ID without Host-side integrity and binding checks.

## 6. Required implementation tests after owner approval

1. Exactly one configured logical ChatGPT connection per Host; protocol requests/streams for that connection use one policy/session; a second independent connection is denied.
2. Same logical connection after network/transport/tunnel-client interruption: automatic reconnect after revalidation, without new owner activation or expiry extension.
3. Different OAuth subject, same email: denied.
4. Same subject, different issuer: denied.
5. Different Windows SID or installation: denied.
6. Host restart with copied MCP session ID: the copied ID grants nothing; the supervisor may restore the one logical connection only after all §3.2 durable-state checks pass.
7. Host restart with valid persistent consent record and unchanged bindings: the same logical connection is restored automatically without a new interactive activation; any failed/mismatched integrity or binding check enters REAUTHENTICATION_REQUIRED and denies protected access.
8. Revoke during concurrent requests: no new operation begins after REVOKING; in-flight semantics follow OD-ACT-08.
9. Concurrent use of one-time approval: exactly one operation can consume it.
10. Tunnel runtime credential without valid OAuth Resource token: denied.
11. Valid OAuth token without local owner activation: denied.
12. Valid local mTLS peer without valid OAuth Resource token: denied.
13. Valid ZM-014 ChatGPT ID token without a valid ZM-013 Resource token: denied for MCP protected operations.
14. OAuth Resource principal not cryptographically linked to ZM-014 identity: never displayed as verified ChatGPT identity.

## 7. Dependencies deliberately left open

These proposed decisions do not resolve:

- OD-ACT-03: CLOSED AT REQUIREMENTS LEVEL — normal npm-module launch intent, internal local-context/IPC checks, replay resistance and accepted same-user malware residual risk. Implementation remains separately gated.
- OD-ACT-04: Named Pipe API/DACL/peer verification/challenge protocol.
- OD-ACT-05: local mode-selection and restricted Allow/deny UI.
- OD-ACT-06: DPAPI consent record schema, ACL, policy fingerprint and revocation implementation.
- OD-ACT-08: in-flight operation cancellation/side-effect semantics.
- OD-AUTH-01 / ZM-013: external OAuth provider, token validation strategy and exact scopes/audience.
- OD-AUTH-01 / ZM-014: successful identity-only Sign in with ChatGPT eligibility and cryptographic linkage to the Resource principal.
- Local endpoint authentication: final selection and mTLS feasibility prototype.

## 8. Implementation boundary

This document is a proposed architecture contract only. It does not authorize implementation of Host supervisor, singleton/rendezvous, OAuth, local endpoint authentication, Tunnel, Activation Broker, Named Pipe IPC, Launcher, consent persistence, UI, or Windows capabilities. All OS capabilities remain disabled and default-deny. The current loopback HTTP endpoint remains development-only and must not be forwarded through Secure MCP Tunnel.

## 9. Ratification

The owner ratified OD-ACT-02 and OD-ACT-07 on 2026-12-05: one Host has one logical ChatGPT MCP connection; transport and Host-process recovery are automatic when protected persistent consent and all durable bindings verify; failed verification prohibits automatic restoration and requires fresh authentication. This closes the project-decision gates only. Implementation remains separately gated by OD-ACT-04..06, OD-ACT-08, OD-AUTH-01 and ZM-013/ZM-014. OD-ACT-03 is closed at requirements level only.
