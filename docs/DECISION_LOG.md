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
- Owner-verifiable approval UX for secret and destructive operations.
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