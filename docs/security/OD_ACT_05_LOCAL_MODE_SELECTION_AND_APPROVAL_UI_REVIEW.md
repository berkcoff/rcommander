# OD-ACT-05 - Local authorization mode selection and Allow/Deny interaction

Status: **TECHNICAL REVIEW / PROPOSED LOCAL UX CONTRACT; ZM-012 MODES RECONFIRMED OWNER_APPROVED (2026-12-05).**
Implementation authorization: the owner has separately authorized D3-D6, OD-ACT-05 and their local integration. This document records the design boundary and the current proposal; it does not authorize capabilities outside that scope or resolve OD-ACT-06, OD-ACT-08, or OD-AUTH-01 by implication.
Platform: **Windows 10 on the owner's local PC only** for v1 prototype and validation.

## 1. Purpose

Define how the local owner selects one of the three already-approved ZM-012 authorization modes and how restricted per-operation approval is presented. This review does not reopen or simplify the three modes.

## 2. Reconfirmed owner-approved authorization modes

The owner explicitly reconfirmed all three modes on 2026-12-05:

1. **Persistent full authorization** - policy- and allowlist-permitted operations remain authorized across permitted restarts until explicit local revocation or security-relevant policy/configuration invalidation.
2. **Full authorization for the current authorization session** - policy- and allowlist-permitted operations are authorized only for the current verified authorization session. It is not silently upgraded to persistent consent.
3. **Restricted per-operation authorization** - each protected operation requires a separate local **Allow / Deny** decision. Each Allow is exact-scope, one-use and non-reusable.

These are three authorization lifetimes, not three login providers, ChatGPT accounts, MCP connections, product tiers or usage quotas. No silent fallback or mode upgrade is permitted.

## 3. Evidence from the Desktop Commander reference package

Reference examined: `references/desktop-commander`, package `@wonderwhy-er/desktop-commander` version `0.3.1`. The supplied copy contains the published `dist` output, `node_modules`, `vendor`, package metadata, README and license; a project `src` directory was not present in the inspected tree.

Verified observations from the shipped implementation:

- `remote` starts a long-lived local Node.js device process and keeps the terminal open; the package documents Ctrl+C as the local disconnect action.
- `DeviceAuthenticator` uses a browser Device Authorization flow with PKCE and polls for the remote service to authorize the device.
- The remote device persists its service session/device configuration under the user's home directory and refreshes the remote session.
- Incoming remote tool calls are dispatched to a local `DesktopCommanderIntegration`, which runs/maintains a local MCP child over stdio and proxies tool calls to it.
- The remote channel has reconnect, heartbeat, token refresh and duplicate-call suppression logic.
- The inspected remote-device path does not implement a local owner Allow/Deny approval gate for every tool call. Local MCP tool execution is proxied after remote dispatch.

What Zone MCP may learn from this: npm CLI lifecycle, a foreground local process, explicit local disconnect, local MCP child supervision, stdio proxying, reconnect and duplicate-delivery handling.

What Zone MCP must not copy as its authorization model: Desktop Commander's cloud/device identity flow, service token persistence, remote service as the authority for Windows access, or execution of incoming tool calls without Zone MCP's own local Security Engine decision. The reference package is evidence, not a dependency or a source-code import target.

## 4. Local owner interface - proposal

### 4.1 Trust boundary

Mode selection and per-operation decisions must be presented by a local Windows process/terminal controlled by the installed Zone MCP npm module. They must not be presented as an Apps SDK/MCP Apps iframe, a ChatGPT message, an MCP tool argument, a browser page controlled by a remote service, or model-generated UI content.

The normal local launch of the installed npm module remains the owner-intent signal approved by OD-ACT-03. No separate Native Launcher installation, Windows Hello, password re-entry, biometric or other human-presence ceremony is introduced. OD-ACT-04's OS-observed Windows context and protected IPC checks remain mandatory and internal.

### 4.2 Mode selection

After the OD-ACT-04 local handoff is verified, the local interface presents three explicit choices with short plain-language descriptions. There is no preselected default. The owner must actively choose one; Enter, empty input, EOF, timeout, cancellation, UI failure or IPC failure must not select persistent mode or activate protected access.

Suggested wording:

- `1 - Persistent` - remember this authorization until I revoke it or a security-relevant policy change invalidates it.
- `2 - This session` - authorize only for the current authorization session; do not retain this consent across an ended session.
- `3 - Ask every time` - ask locally before each protected operation.

The interface must also provide a local status/revoke path. Persistent-mode restoration after a Host restart follows the already approved OD-ACT-02/07 binding and recovery rules; it must not be contradicted by older documents that require a fresh interactive selection on every restart. Current-session and one-time modes retain their separate recovery semantics.

### 4.3 Restricted per-operation prompt

The intended interaction is deliberately small: one concise local prompt with **Allow** and **Deny**. It is not a mandatory detailed operation-review window and it does not offer an `Allow all`, `Always allow`, batch approval or mode-change action.

The prompt may show only a short, policy-generated, sanitized description sufficient to distinguish the action and target (for example, operation category/action and a safe resource label). It must not display file contents, credentials, secrets, untrusted rich HTML, or raw model instructions. The description is informational; the actual operation remains fixed in the Host's immutable pending approval record.

The Security Engine performs policy/allowlist preflight before asking the owner. A prompt cannot override a policy denial, widen the scope, edit arguments, choose a different target, or approve a capability that has not passed its own release gates. The approval is internally bound to the exact authenticated principal, action, resource identity/fingerprint, normalized arguments or plan hash, policy version/fingerprint, authorization session and expiry. It is atomically consumed once before execution.

A denial, timeout, cancellation, terminal closure/EOF, UI or IPC loss, malformed response, stale operation, changed operation fingerprint, audit failure where required, or inability to verify the local owner response means deny. No approval is cached for the next operation.

### 4.4 Concurrency and prompt behavior

- Present at most one owner prompt at a time; do not stack modal prompts or allow responses to be matched ambiguously to concurrent operations.
- Pending requests remain separate and retain their own immutable operation identity. A response to one prompt can never approve another request.
- Use existing protective concurrency and request bounds; these are stability/security controls, not product usage quotas. Do not introduce a daily, monthly, per-user or per-device operation quota.
- A bounded prompt wait/queue policy must fail closed on expiry or overload. Exact timeout and queue sizing are implementation parameters to validate on Windows 10, not new product quotas.
- Ctrl+C, local disconnect, terminal loss, or process shutdown cancels unresolved prompts. No pending one-time approval survives process restart.

### 4.5 High-risk operations

Persistent and current-session full consent never authorizes system-secret access, credential display/export, or another separately classified high-risk action that policy reserves for a dedicated gate. A one-time Allow prompt does not by itself make a blocked capability eligible. Those actions remain unavailable until their own owner decision, implementation and release gates are complete.

## 5. Authorization and lifecycle invariants

- Remote MCP/Tunnel requests cannot start local activation, choose a mode, alter the local prompt, or synthesize an Allow/Deny response.
- ChatGPT account identity, OAuth Resource principal, tunnel-client identity and Windows owner SID remain separate identities. No unverified identity is displayed as a verified ChatGPT account.
- Transport reconnect does not create, extend or upgrade owner consent.
- Persistent recovery follows OD-ACT-02/07: all protected durable bindings and the protected consent record must verify; otherwise enter `REAUTHENTICATION_REQUIRED` and deny protected operations.
- Current-session consent is never silently persisted. It may be restored after Host restart only if the original authorization session is independently proven active under OD-ACT-02/07; otherwise fresh authentication/activation is required.
- Per-operation approvals are exact, single-use and not restored across restart.
- Revocation and shutdown must prevent new protected operations. The exact treatment of already-started side effects remains OD-ACT-08 and must not be guessed here.
- All modes remain bounded by deny-by-default policy, configured allowlists, Windows permissions and capability release gates.

## 6. Implementation sequence authorized by the owner

The owner explicitly authorized the following implementation work on 2026-12-05: D3-D6, OD-ACT-05 and their local integration. Work must remain staged, tested on the owner's local Windows 10 PC, and fail closed. No unrelated capability is enabled by this authorization.

- **D3:** isolated Windows 10 prototype of the OD-ACT-04 Win32 Named Pipe adapter, explicit DACL, OS-observed peer/token checks, challenge freshness and replay rejection. Prototype success is not production readiness.
- **D4:** Host-owned activation/authorization state machine and protected-operation deny gate; preserve exact Host/generation/principal/policy bindings.
- **D5:** protected persistent-consent record, DPAPI CurrentUser integration, restrictive ACL and verification/revocation path, subject to OD-ACT-06 contract and tests.
- **D6 / OD-ACT-05:** local three-mode selection and restricted Allow/Deny interaction, exact-scope single-use proof, cancellation/timeout/concurrency handling.
- **Local integration:** connect the above to the existing Security Engine without registering/enabling new OS capabilities or bypassing existing policy checks.

Implementation must stop at unresolved design boundaries rather than inventing behavior. In particular:

- **OD-ACT-06** remains the detailed owner-decision contract for persistent-consent record schema, DPAPI/ACL lifecycle and revocation semantics; the approved D5 scope does not authorize guessing those details.
- **OD-ACT-08** remains the contract for in-flight operations and side effects during revocation/shutdown; do not claim cancellation of already-started OS effects until tested and ratified.
- **OD-AUTH-01 / ZM-013 / ZM-014** remain separate authentication/identity gates. This authorization does not choose an OAuth provider, assert Sign in with ChatGPT eligibility, or permit exposing the current unauthenticated loopback endpoint through Secure MCP Tunnel.
- No filesystem, process, command, desktop, Git, secret or other OS capability is enabled by completing D3-D6 alone.

## 7. Open implementation details to validate

1. Exact local presentation mechanism (interactive PowerShell terminal versus a small local native dialog) must be selected based on the actual Host/CLI process topology and tested on Windows 10. The trust boundary above is mandatory either way.
2. Prompt timeout and bounded pending-request behavior must be measured and tested; absence of a local interactive response always means deny.
3. The immutable operation summary must be generated from the Host's validated operation plan, not from caller-supplied display text.
4. Local status and revoke commands must use the same protected owner channel and must not be exposed as remotely callable activation controls.

## 8. Review conclusion

The three ZM-012 modes are reconfirmed and are not under reconsideration. The Desktop Commander reference supports a foreground npm-device process and local MCP stdio proxy pattern, but does not supply Zone MCP's required owner-consent mechanism. Zone MCP's local authorization UI must remain local, minimal and subordinate to the Host and Security Engine. The remaining implementation-surface choice is terminal versus native dialog; no browser/ChatGPT iframe fallback is acceptable.

## 9. Owner clarification - ChatGPT capability settings versus local owner consent - 2026-12-05

**Status: OWNER_APPROVED.** The owner confirmed that capability categories and their enable/disable settings belong exclusively in the settings of the user's connected Zone MCP plugin on the ChatGPT side. Zone MCP must not duplicate that category-selection interface in its local Windows approval UI.

The local ZM-012 mechanism remains a separate owner-consent layer governing use of capabilities already enabled in the ChatGPT plugin settings:
- persistent full authorization;
- full authorization for the current authorization session;
- restricted one-time Allow/Deny for each protected operation.

The local Security Engine independently evaluates every operation against local policy and security constraints. A capability being enabled in ChatGPT settings is not, by itself, a Windows authorization, a Security Engine grant, or permission to bypass local policy. ChatGPT settings and local owner consent are complementary controls, not substitutes.

## Supersession / reconciliation notice - 2026-12-05

The owner subsequently approved a simpler Desktop Commander-style trust model; see `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`. This local approval-UI design is not an active implementation requirement pending owner clarification of whether ZM-012's three local consent modes are retained or removed. The prior ChatGPT-only capability-category settings decision remains in force. Do not implement the former local approval UI by default.

## Supersession notice - 2026-12-05

SUPERSEDED BY OWNER DECISION. The owner cancelled all three ZM-012 local authorization modes and the associated local mode-selection / per-operation approval UI. Capability categories are configured exclusively in ChatGPT plugin settings. Do not implement the proposed local consent UX. Retain ordinary local application safeguards only. This supersession does not cancel remote device OAuth, relay authentication or credential-protection requirements.
