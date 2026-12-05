> **CURRENT-DIRECTION NOTICE (2026-12-05).** This document contains design material from an earlier local Activation Broker and/or Remote Device/Relay proposal. Those parts are historical and superseded. Current product direction is direct ChatGPT-to-local Zone MCP connectivity through OpenAI Secure MCP Tunnel, with no Zone MCP-operated cloud Relay or hosted backend. Local ZM-012 consent modes and the former Activation Broker/Named Pipe owner handoff are cancelled. Do not implement old Relay, account, identity-provider, device-enrollment or consent requirements from this document. Use `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` for current boundaries; local Host lifecycle and HTTP-versus-stdio binding remain open.

# Owner decision: Desktop Commander-style local execution and trust boundary

Date: 2026-12-05
Status: OWNER_APPROVED / SIMPLIFIED TRUST MODEL; IMPLEMENTATION PLAN NOT YET AUTHORIZED BY THIS RECORD

## 1. Approved direction

Zone MCP is to use the simpler local-agent trust model demonstrated by Desktop Commander rather than the previously designed additional Windows owner-authentication and per-request IPC security ceremony.

- The local MCP process executes supported operations under the Windows account and security token of the user who launched that process. It does not impersonate a separate user or elevate privileges as part of normal operation.
- In remote mode, the Remote Device authenticates to its remote relay/service using OAuth before establishing its remote connection.
- The relay/service forwards requests to the already-running local device process; local execution remains on that device under the launching Windows user's privileges.
- The connected AI/MCP client is treated as trusted within the product's configured capability and operation boundaries. Zone MCP does not attempt to prove that each request was personally initiated by the human owner, nor to classify whether a request originated from prompt injection or a compromised AI client.
- Zone MCP must not describe OAuth device/service authentication as proof that an individual tool request was personally approved by the Windows owner.

## 2. Superseded security direction

This decision supersedes the earlier OWNER_APPROVED OD-ACT-03/OD-ACT-04 requirements insofar as they required a separate owner-presence handoff, Windows Logon SID / AuthenticationId verification, Named Pipe peer impersonation, or a Host-bound one-time challenge as the production trust boundary. Those mechanisms are not to be carried forward into the simplified production architecture.

The D3 Named Pipe prototype and T3 supervisor/rendezvous work are no longer prerequisites for the selected simplified model. Do not continue D3 negative testing, start D4, or implement production T3 for the superseded architecture. Existing experiment files and historical decision records are retained for traceability; they are not production requirements.

## 3. What remains distinct

- Local process privilege is the launching Windows user's privilege. Zone MCP does not claim that allowlists or command/path checks form an OS sandbox or protect against a malicious process already running as that same user.
- Ordinary product safeguards may remain: strict argument schemas, path validation, command allowlists, bounded I/O, output limits, timeouts, audit/redaction, safe process spawning and explicit exclusions for particularly sensitive operations. These are application guardrails and reliability controls, not proof of human intent or a separate Windows identity boundary.
- Capability categories remain configured in the connected Zone MCP plugin settings on the ChatGPT side, per the prior owner-approved clarification. Those settings are not a Windows OS privilege boundary.
- The existing product constraint against Zone MCP proprietary usage metering and arbitrary daily/monthly/per-user/per-device/per-operation quotas remains unchanged. Technical stability limits are not usage quotas.

## 4. Remote transport target

The target remote architecture follows the Desktop Commander Remote Device pattern: the local Zone MCP device process establishes an authenticated outbound connection to a Zone MCP relay/service using OAuth; the relay forwards requests to the already-running local process. The local process remains the executor under the launching Windows user's privileges. The previously selected OpenAI Secure MCP Tunnel is superseded as the intended product remote transport; it may remain useful for development or evaluation but is no longer the target architecture.

This decision fixes the architectural direction, not the detailed protocol. The exact OAuth grant/device enrollment, relay API, ChatGPT-to-relay authentication, connection lifecycle, reconnect behavior, credential storage, service deployment/ownership and abuse controls require a separate technical design before implementation. Device-to-relay OAuth must not be misrepresented as proof of the ChatGPT account or human approval of individual tool calls.

The existing no-quota product constraint remains: do not introduce Zone MCP daily/monthly/per-user/per-device/per-session/operation-count quotas or usage-metered billing. Reliability, capacity, abuse-prevention and message-size bounds may still be necessary, but must not be used as disguised usage quotas.

## 5. Earlier decisions reconciled by owner clarification (2026-12-05)

- OD-ACT-03 and OD-ACT-04: superseded where they impose the additional local owner-authentication / Named Pipe security ceremony described above.
- D3/D4/T3: stop work on the superseded Named Pipe and protected-rendezvous architecture; retain prototypes as historical experiments only.
- ZM-012 / OD-ACT-05: RESOLVED / SUPERSEDED. The owner explicitly cancelled all three local modes (persistent, current session, per-operation Allow/Deny). Capability-category enable/disable remains exclusively in ChatGPT plugin settings. Windows retains ordinary application safeguards only; no separate local owner-consent/activation ceremony or local category-selection UI.
- OD-ACT-06 and OD-ACT-08: their consent-persistence and in-flight-revocation contracts require reassessment against the simplified model; do not implement their former designs by default.
- OD-AUTH-01 / ZM-013 and ZM-014: reassess only the authentication needed by the selected remote transport. Device-to-relay OAuth is not automatically equivalent to ChatGPT Resource Server authentication or verification of the actual ChatGPT account.

## 6. Implementation boundary

This owner decision approves the simplified trust direction and documentation reconciliation. It does not authorize an unreviewed rewrite, a new relay service, credential handling, publication, or enabling OS capabilities. First reconcile the architecture and identify the minimum required authentication and safeguards for the selected transport. Then present a staged implementation plan. No production code was changed by this decision record.

## 7. Desktop Commander reference limitation

The inspected Desktop Commander documentation states that its remote/local architecture assumes trust in the connected AI client and does not attempt to determine whether a request came from the genuine human user, prompt injection, or a compromised client. This is the adopted trust assumption, not a claim that Desktop Commander provides a security sandbox or prevents prompt injection.

## 8. Owner clarification: cancellation of ZM-012 local consent modes - 2026-12-05

**Status: OWNER_APPROVED / SUPERSEDES THE THREE-MODE ZM-012 MODEL.**

The owner confirmed that all three local ZM-012 modes are cancelled in full: persistent full authorization, full authorization for the current session, and per-operation Allow/Deny. They are not replaced with another local consent ceremony.

Capability categories and their enable/disable settings remain exclusively in the connected Zone MCP plugin settings in ChatGPT. The local Windows component does not duplicate that category-selection UI and does not request a second owner-consent choice for ordinary supported operations.

The local process executes under the Windows account/token of the user who launched it. Ordinary application safeguards remain mandatory, including strict schemas, safe path/command handling, configured application guardrails, bounded I/O/output, timeouts, audit/redaction and fail-closed behavior where appropriate. These safeguards are not a separate user-consent mode, are not a claim of OS sandboxing, and do not attempt to prove that a human personally initiated each AI request.

This clarification supersedes ZM-012 and dependent OD-ACT-05 local mode-selection/approval UX requirements. OD-ACT-06 persistent-consent storage and OD-ACT-08 revocation/in-flight-consent behavior are no longer implementation dependencies in their former form; reassess any remaining lifecycle requirements against the simplified trust model. It also removes the former local activation handoff as a prerequisite for ordinary operations. Transport authentication, device OAuth, relay authentication and credential protection remain separate design concerns and are not cancelled by this decision.

## 9. Upstream Desktop Commander references

The adopted trust assumptions are based on the upstream project documentation:

- `SECURITY.md`: https://github.com/wonderwhy-er/DesktopCommanderMCP/blob/main/SECURITY.md — explicitly states that the connected AI client/account is assumed trusted and uncompromised; it does not determine whether requests came from the genuine user, prompt injection or a compromised account; built-in restrictions are guardrails, not a sandbox.
- Remote Device README: https://github.com/wonderwhy-er/DesktopCommanderMCP/blob/main/src/remote-device/README.md — describes OAuth device authorization, the local Remote Device process, request forwarding through the remote service, and execution under the local user's account.

These references describe the upstream project's model; they do not prove that Zone MCP has implemented an equivalent relay or OAuth flow.
