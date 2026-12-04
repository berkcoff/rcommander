# Decision Log

| ID | Decision | Status |
|---|---|---|
| ZM-001 | Full-featured local Windows MCP agent | OWNER APPROVED |
| ZM-002 | ChatGPT is primary target client; server remains MCP-client independent | OWNER APPROVED |
| ZM-003 | Windows 11 x64 is target OS; current dev-host is Windows 10 Pro build 19045 | OWNER APPROVED / HOST FACT |
| ZM-004 | TypeScript + Node.js | OWNER APPROVED |
| ZM-005 | Official MCP TypeScript SDK v2 packages: server + client | OWNER APPROVED |
| ZM-006 | Allowlist security model; deny by default | OWNER APPROVED |
| ZM-007 | Secure MCP Tunnel (Option A) | OWNER APPROVED |
| ZM-008 | Background tasks and batch operations | OWNER APPROVED |
| ZM-009 | System-secret access only after separate user agreement and explicit permission | OWNER APPROVED |
| ZM-010 | Modular architecture, least privilege, audit, testing gates and separate repository | OWNER APPROVED |
| ZM-011 | Trusted approval cannot be inferred from tool arguments/model text; separate owner-verifiable channel required | SECURITY REQUIREMENT |
| ZM-012 | Three owner authorization modes: persistent full, full for current session, and restricted per-operation; protected operations require a verified local interactive PowerShell activation first | OWNER APPROVED |
| ZM-013 | OAuth 2.1 Authorization Code + PKCE S256 for ChatGPT MCP user authentication; Zone MCP is a Resource Server and relies on an external Authorization Server | OWNER APPROVED (PROTOCOL; PROVIDER OPEN) |

## ZM-012 — approved authorization model

- The owner approved three independent modes: persistent full authorization (until revoked or invalidated by a security-relevant policy change), full authorization for the current authorization session, and restricted one-time approval per protected operation.
- The owner requires explicit local interactive PowerShell launch/activation before protected operations are available. Remote MCP connectivity, tunnel reconnects, and an already-running remotely connected server do not satisfy this gate.
- The restricted mode uses a minimal local Allow interaction rather than a mandatory detailed operation-review window; exact operation scope must still be bound internally and enforced by policy.
- Full authorization remains limited to configured allowlists and enabled capabilities. It does not authorize secrets or capabilities that have not passed their release gates.
- See `docs/security/OWNER_AUTHORIZATION_MODES.md`. This decision approves the model and design work, not capability activation or production approval-channel code.

## ZM-013 — OAuth protocol direction

- The owner approved OAuth 2.1 Authorization Code with PKCE S256 as the standard user-authentication direction for the ChatGPT custom MCP connection.
- Zone MCP acts only as the OAuth Resource Server: it publishes resource metadata, challenges unauthenticated requests and validates access tokens. It does not issue authorization codes, access tokens or refresh tokens.
- An external Authorization Server / identity provider issues tokens. The provider has not been selected; see OD-AUTH-01.
- Secure MCP Tunnel remains transport only and does not establish a verified end-user identity.
- The local PowerShell Launcher and ZM-012 owner authorization remain separate mandatory gates. OAuth login never activates Windows access.
- Official Sign in with ChatGPT identity is not assumed to be available: current OpenAI developer documentation limits identity-only integration to selected commercial partners. The open-source ChatGPT plan-usage integration is separate and is not a generic identity provider.
- Decision record: `docs/security/OAUTH_AUTHORIZATION.md`.
- This approves the protocol direction only. No OAuth provider, callback, authorization/token endpoint, browser page or token verifier is implemented yet.

## Verified environment facts

- Home-PC reports Windows 10 Pro, version 10.0.19045, x64.
- Node.js v26.13.1; npm 12.2.3.
- PowerShell 7.6.10; Windows PowerShell 5.1.19041.6456.
- Git 2.56.1.windows.2.
- npm registry reports `@modelcontextprotocol/server` 2.4.0 and `@modelcontextprotocol/client` 2.4.0.
- `@modelcontextprotocol/node` 2.1.2 is pinned as the official Node.js HTTP adapter; its peer dependency accepts server `^2.4.0`.
- npm registry reports TypeScript 6.0.3, tsx 4.23.15, Zod 4.6.7, Vitest 5.1.2 and @types/node 26.6.11 at verification time.

## Clarifications / implementation decisions still open

- Whether Windows 11 becomes available as a separate test host before desktop automation release.
- Exact allowlisted roots and operation rights for each root.
- Whether the server and Windows Agent begin in one process or separate local process.
- Implementation details for the local activation handoff and minimal Allow interaction; dedicated secret/high-risk consent remains separately gated.
- Secret provider(s) to support first (Credential Manager, DPAPI, environment injection, other).
- Exact command profiles; no arbitrary shell until a separate reviewed decision.
- Desktop automation library/API and packaging model.
- Task persistence store and recovery guarantees.
- Audit retention period and privacy profile.
- ChatGPT custom MCP eligibility and Platform tunnel permissions at integration time.

## Change control

Owner-approved decisions may be changed only by explicit owner instruction. Proposed implementation details remain PROPOSED until reviewed. A technical limitation must be documented, not silently used to weaken security.

## Stage 2 implementation record (technical status, not capability approval)

- Security primitives are implemented under `src/security/`; see `docs/security/STAGE2_IMPLEMENTATION.md` for exact scope and test evidence.
- `config/default.example.json` remains empty-allowlist and grants no machine access.
- The Security Engine is not connected to MCP OS tools or an OS executor. The MCP server still registers only `system_info`.
- The approval channel remains a deny-only default adapter. The owner-verifiable approval UX has not been selected or implemented.
- Local principal authentication, handle-level TOCTOU enforcement, Windows ACL verification, audit retention/cross-process locking, Windows 11 validation and final security review remain open gates.

## ZM-012 design follow-up — local activation handoff

- The owner authorized detailed design of the local interactive PowerShell activation handoff and IPC, without implementing the channel or enabling OS capabilities.
- Design baseline: docs/security/LOCAL_ACTIVATION_IPC_DESIGN.md.
- The design preserves the mandatory local activation gate even when ChatGPT is already connected to an unactivated MCP host. Activation must bind to that exact host instance; an ambiguous or different process must never be activated as a fallback.
- Windows Named Pipes are documented as a candidate, not a final technology decision. DACL, OS-observed peer identity, challenge-response, launcher authenticity, owner-presence assurance, and same-user threat assumptions remain review gates.
- The current stdio Stage 1 host is not automatically attachable by a separate PowerShell launcher. Supported long-running host/transport topology and session identity remain open design decisions.
- This follow-up authorizes documentation/design only. It does not authorize implementation of launcher, IPC, UI, DPAPI storage, activation state machine, or any OS capability.


## OD-ACT-01 — target long-lived Host topology

- **Status: CLOSED AT TARGET-ARCHITECTURE LEVEL.** The owner approved designing a long-lived single Zone MCP Host with a loopback Streamable HTTP MCP endpoint, a separate Secure MCP Tunnel client, and a local PowerShell Launcher that attaches to the exact Host instance through a local Activation Broker.
- The Host may already be running and connected to ChatGPT while remaining unactivated. Only the owner's interactive local PowerShell handoff and explicit mode selection can activate it.
- The Launcher must attach to the existing authoritative Host; it must not start a duplicate if one is healthy. If identity/attachment is ambiguous, it fails closed. If no Host exists, it may start the canonical Host, which remains unactivated until the owner completes the handoff.
- Current stdio remains the local test transport. It is not the target deployment topology because a separate PowerShell process cannot safely attach to a client's stdio streams.
- Architecture record: docs/architecture/LONG_LIVED_HOST_TOPOLOGY.md.
- **Implementation progress:** T1 passed at documentation-feasibility level: current official Secure MCP Tunnel documentation supports forwarding to a private MCP server over HTTP or stdio. The exact tunnel-client profile and live forwarding have not been configured or verified.
- T2 is implemented: a separate Streamable HTTP entry point binds only to `127.0.0.1`, validates Host and Origin, caps request bodies, and exposes only `system_info`; stdio remains the test path. See `src/http.ts` and `tests/http.test.ts`.
- The HTTP endpoint currently has no OAuth and is a loopback-only development endpoint. It must not be exposed through Secure MCP Tunnel or another network listener until OAuth Resource Server verification and local endpoint security are implemented.
- Supervisor, IPC, Launcher, activation state machine, persistent consent and all OS capabilities remain unimplemented/disabled.
- OD-ACT-02 through OD-ACT-08 remain open. OD-AUTH-01 is added for the external OAuth provider / ChatGPT identity availability.


## OD-AUTH-01 — OAuth provider and ChatGPT identity

- **Status: OPEN.** Select the external Authorization Server / identity provider required by ZM-013.
- If the account shown in the pairing UI must specifically be the user's ChatGPT account, first verify eligibility for the official Sign in with ChatGPT identity integration.
- Do not label an external Microsoft, Google, GitHub or other IdP identity as a ChatGPT identity.
- Verify Authorization Code + PKCE S256, refresh-token/offline-access support, issuer, Zone MCP resource audience, scopes, token format and browser callback behavior.
- Current OpenAI developer documentation limits identity-only Sign in with ChatGPT to selected commercial partners; the open-source ChatGPT plan-usage integration is separate and is not a generic identity provider.
- No OAuth implementation may claim a verified ChatGPT account until the selected provider returns a verifiable identity for that account.
