# Owner Authorization Modes

Status: **OWNER APPROVED MODEL; IMPLEMENTATION NOT AUTHORIZED BY THIS DOCUMENT ALONE.**
Decision: ZM-012
Date: 2026-12-04

## 1. Owner-approved model

Zone MCP must offer three distinct authorization modes through its local owner-control flow. A fresh explicit owner choice is required when no valid persistent-consent recovery applies:

1. **Persistent full authorization** — the owner grants all operations permitted by the active Security Policy and configured allowlists. The consent survives Zone MCP and ChatGPT session restarts until the owner revokes it or a security-relevant policy/configuration change invalidates it.
2. **Full authorization for this session** — the owner grants all operations permitted by the active Security Policy and configured allowlists for the current Zone MCP authorization session only. A new authorization session requires a new owner choice.
3. **Restricted per-operation authorization** — each protected operation requires a separate owner approval in the current authorization session. Approval is one-time and bound internally to the exact operation scope.

These modes are independent choices, not a graduated fallback that silently changes modes.

## 2. Mandatory local-launch gate

- A remote MCP connection, successful tunnel connection, ChatGPT request, reconnect, or an already-running MCP process is not sufficient to activate owner authorization.
- A fresh owner-consent handoff is initiated by the normal local invocation of the installed Zone MCP npm module/CLI; no separate installed Native Launcher or standalone PowerShell activation application is required.
- After Host restart, a previously selected persistent mode may be restored without a new interactive handoff only when every protected OD-ACT-02/07 binding verifies. Otherwise protected operations remain denied pending fresh authentication and local owner consent.
- Remote MCP requests must never create, renew, or upgrade local owner consent. Tunnel connectivity alone is not consent.
- Background startup, a service, scheduled task, tunnel reconnect, IDE launch, or another remote process cannot manufacture a fresh owner-consent handoff.
- The activation must be bound to the local Windows user/session and the specific Zone MCP process/session. A caller-supplied flag, MCP argument, environment variable alone, or self-asserted principal is not sufficient proof.
- A fresh owner-consent handoff must use the verifiable local npm-module/CLI-to-Host channel defined by OD-ACT-04. Parent PID or command-line inspection alone must not be treated as sufficient authentication.

OD-ACT-03 approves the npm-module/CLI owner-intent boundary; OD-ACT-04 approves the Win32 Named Pipe transport and handshake contract. Production Broker/Host integration and remaining dependent gates are still open.

## 3. Mode semantics

### 3.1 Persistent full authorization

- Store owner consent using Windows-protected storage appropriate to the current user (DPAPI CurrentUser is the preferred candidate, subject to implementation review).
- Restrict stored consent to the owner's Windows SID and the Zone MCP installation identity.
- Bind consent to a versioned authorization record and the security-relevant policy/configuration fingerprint.
- Any expansion of capabilities, allowlists, operation rights, or other security-relevant policy invalidates the stored consent and requires a fresh local owner choice.
- After Host restart, persistent consent may be restored only when the protected record and all OD-ACT-02/07 bindings (installation, Host generation, Windows owner SID, exact verified OAuth Resource principal and policy/config fingerprint) verify. This is restoration of existing consent, not a new or extended grant.
- Provide an explicit local revocation path. Revocation must prevent new protected operations immediately and invalidate any derived session grants.
- Corrupt, unreadable, expired, or unverifiable consent means deny.

### 3.2 Full authorization for this session

- Keep consent in memory only; do not persist it across process or authorization-session restarts.
- Bind it to the verified local activation, authenticated Windows principal, MCP authorization session, and policy fingerprint.
- End it on session termination, server restart, local deactivation, owner revocation, principal change, or policy change.
- A tunnel transport reconnect must not silently create a new grant or extend a terminated authorization session.

### 3.3 Restricted per-operation authorization

- Require a separate approval for every protected operation.
- Approval is short-lived, single-use, and bound internally to the exact principal, action, resource fingerprint, normalized arguments/plan hash, policy version, and authorization session.
- Any change to the requested operation invalidates the approval.
- Denial, timeout, lost connection, audit failure, or inability to verify the owner response means deny.
- The approved interaction preference is minimal: a simple local **Allow** action, not a mandatory detailed operation-review window. This UX preference does not weaken internal scope binding, policy evaluation, or audit requirements.

## 4. Rules common to all modes

- All modes remain subordinate to deny-by-default policy, explicit allowlists, capability profiles, Windows permissions, and Security Engine enforcement.
- Full authorization means full authorization only within the configured and enabled policy scope; it never means unrestricted access to the computer.
- Secret access, credential display/export, and other separately classified high-risk actions remain excluded from blanket authorization unless a future explicit owner decision defines a narrower dedicated consent model.
- No mode may enable a capability that has not passed its implementation, negative-test, OS-boundary, and release gates.
- The server must expose a local way to inspect the active mode and revoke authorization.
- On uncertainty, crash, invalid state, failed authentication, audit failure where required, or policy mismatch, fail closed.
- The tunnel authenticates transport/connectivity only; it does not grant application authorization.

## 5. Session definition

For implementation, an authorization session is a server-side security lifecycle, not merely a TCP connection or tunnel transport. It must be associated with an authenticated MCP client principal and the verified local activation.

OD-ACT-02/07 now define the approved mapping boundary: one logical ChatGPT connection and one verified Resource principal per Host, with Host-owned authorization generation and recovery rules. The production implementation must still prove the exact authenticated principal and lifecycle bindings; do not assume a ChatGPT conversation ID is available or trustworthy.

## 6. Security implications and required review

- Persistent full authorization has the largest blast radius and requires protected storage, policy-fingerprint invalidation, reliable revocation, and recovery tests.
- Session full authorization reduces persistence risk but still allows all operations inside the configured policy scope without per-operation prompts.
- Restricted authorization reduces standing privilege but creates approval fatigue. The simple Allow-only interaction is an owner-approved UX preference; implementation review must assess accidental approval and prompt-injection risks without silently replacing the approved interaction model.
- The three modes must be tested for replay, session confusion, reconnect, process restart, principal switching, policy changes, concurrent requests, revocation races, and compromised remote-client scenarios.

## 7. Implementation boundary

This decision approves the authorization model and the design work needed to implement it. It does **not** authorize enabling filesystem, command, process, desktop, Git, or secret capabilities; creating broad local allowlists; weakening existing policy checks; or closing Stage 2 security gates.

The default approval channel remains deny-only until the local activation and owner-approval mechanisms are implemented, reviewed, and tested.

## 8. Proposed implementation architecture (design candidate)

This section is a technical proposal for the next design review, not a claim that the mechanism is implemented or finally selected.

### 8.1 Installed npm-module / local CLI entry point

- Provide one documented local entry point: normal invocation of the installed Zone MCP npm module/CLI. No separate installed Native Launcher or standalone PowerShell activation application is required.
- The entry point is the supported way to create a fresh owner-consent handoff. Tunnel startup, ChatGPT, MCP tool calls, background services, and reconnect handlers cannot call the activation path. Verified persistent-consent recovery after Host restart follows OD-ACT-02/07 and does not require a new interactive handoff.
- The CLI/Host handoff uses the owner-approved OS-protected local Named Pipe channel and one-time challenge contract. Do not treat command-line flags, environment variables, a parent PID, or a named-pipe name by themselves as proof.
- The host must verify the connecting local process identity (Windows SID, logon/session identity, process identity and channel possession) before accepting activation.
- If a remotely connected MCP Host is already running without valid owner consent, the local npm-module/CLI entry point attaches to that exact Host over the protected local channel; it must not create a second ambiguous authorization state. If no Host exists, the approved lifecycle owner may start the canonical Host.

### 8.2 Local mode selection and approval

- At local activation, offer the three ZM-012 modes explicitly. Never silently choose persistent full authorization.
- Persistent mode requires a distinct explicit choice and a clear local revocation command/action.
- Session mode stores the grant only in memory and binds it to the authorization-session lifecycle.
- Restricted mode presents a minimal local Allow action for each protected operation. The owner has rejected a mandatory detailed operation-review window; do not silently reintroduce one.
- The approval broker still receives and validates the exact operation scope internally. The UI response is only a signal from the authenticated local owner channel; it cannot change the operation, resource, arguments, plan hash, or policy.

### 8.3 Persistent consent and revocation

- Store only the owner mode consent record, never reusable per-operation approval tokens.
- Protect the record with DPAPI CurrentUser and restrictive Windows ACLs, subject to Windows 10 and Windows 11 verification.
- Bind the record to the owner SID, installation identity, schema version, and a canonical security-policy/configuration fingerprint.
- Provide local revoke and status commands. Revocation must invalidate in-memory session grants and pending approvals as well as the persistent record.
- Any invalid, corrupt, stale, or mismatched record means deny and require a new local choice.

### 8.4 Session and reconnect behavior

- Keep transport connection state separate from authorization state.
- A tunnel reconnect must not create, upgrade, or extend authorization.
- A new authorization session requires a fresh mode choice for session and restricted modes. Persistent mode may be reloaded only after local activation and successful record verification.
- Define and test how MCP session creation, transport reconnects, ChatGPT client lifecycle, server restart, and local activation map to authorization-session boundaries before implementing session mode.

### 8.5 Required security tests

- Remote-only connection cannot activate or upgrade authorization.
- An already-connected but unactivated server denies all protected operations.
- Local activation succeeds only for the intended Windows user and interactive logon session.
- Spoofed arguments, environment variables, parent PID, pipe names, replayed challenges, and another local process cannot activate the host.
- Persistent consent survives permitted restarts, but fails closed after revocation, owner SID change, installation identity change, policy expansion, corruption, or DPAPI failure.
- Session consent is lost on the defined session boundary and cannot be revived by tunnel reconnect.
- Restricted approval is one-use, exact-scope, expires, and cannot authorize a modified or replayed operation.
- Concurrent approvals, cancellation, UI closure, audit failure, process crash, and revocation races all fail closed.

### 8.6 Open design decisions

1. Whether the PowerShell entry point starts the MCP host or attaches to an already-running unactivated host.
2. Exact definition of an authorization session relative to MCP protocol sessions and ChatGPT client lifecycle.
3. Concrete local approval surface and IPC implementation, including Windows ACL/peer authentication and local-context checks; no additional human-presence proof is required under the approved OD-ACT-03 boundary.
4. Persistent-consent record schema, DPAPI wrapper, ACL setup and recovery behavior.
5. Whether high-risk destructive actions need additional safeguards beyond the approved minimal Allow interaction; system secrets remain separately gated.

## Status reconciliation notice - 2026-12-05

The owner approved a simplified Desktop Commander-style trust model after this document's original approval. Whether ZM-012's three local consent modes remain in the product is explicitly unresolved; this document is historical pending that clarification. Do not implement the three-mode local consent UI/persistence as an active requirement until the owner resolves it. See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.

## Supersession notice - 2026-12-05

This document is SUPERSEDED by the owner decision recorded in `docs/DECISION_LOG.md` and `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`. The owner cancelled all three ZM-012 modes in full. Do not implement this document's persistent/current-session/per-operation consent model, local mode-selection UI, or associated activation flow. Capability categories are configured only in ChatGPT plugin settings; local Windows execution uses the launching account privileges and ordinary application safeguards.
