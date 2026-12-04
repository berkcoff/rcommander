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

## ZM-012 — approved authorization model

- The owner approved three independent modes: persistent full authorization (until revoked or invalidated by a security-relevant policy change), full authorization for the current authorization session, and restricted one-time approval per protected operation.
- The owner requires explicit local interactive PowerShell launch/activation before protected operations are available. Remote MCP connectivity, tunnel reconnects, and an already-running remotely connected server do not satisfy this gate.
- The restricted mode uses a minimal local Allow interaction rather than a mandatory detailed operation-review window; exact operation scope must still be bound internally and enforced by policy.
- Full authorization remains limited to configured allowlists and enabled capabilities. It does not authorize secrets or capabilities that have not passed their release gates.
- See `docs/security/OWNER_AUTHORIZATION_MODES.md`. This decision approves the model and design work, not capability activation or production approval-channel code.

## Verified environment facts

- Home-PC reports Windows 10 Pro, version 10.0.19045, x64.
- Node.js v26.13.1; npm 12.2.3.
- PowerShell 7.6.10; Windows PowerShell 5.1.19041.6456.
- Git 2.56.1.windows.2.
- npm registry reports `@modelcontextprotocol/server` 2.4.0 and `@modelcontextprotocol/client` 2.4.0.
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
- **Not implementation authorization:** HTTP transport, supervisor, IPC, launcher, activation state machine, persistent consent, and all OS capabilities remain unimplemented/disabled. First implementation gate is verifying official Secure MCP Tunnel client support for the proposed local Streamable HTTP endpoint.
- OD-ACT-02 through OD-ACT-08 remain open.
