# RCommander Desktop Chat — Implementation Plan and Acceptance Matrix

- Plan ID: RCD-PLAN-001
- Parent ADR: RCD-ADR-001
- Status: OWNER-APPROVED PLAN; G0 PARTIALLY CLOSED FOR NONCOMMERCIAL SCOPE ONLY; G1 PARTIALLY COMPLETE / NOT CLOSED
- Approval date: 2026-12-10
- Implementation status: NOT STARTED by this document

## 1. Objective

Deliver one TypeScript RCommander platform with two independent user-facing clients: the existing ChatGPT MCP Plugin over OpenAI Secure MCP Tunnel and a new native Windows RCommander Desktop Chat.

The Desktop Chat owns its own conversations and calls the Responses API. It reuses existing local MCP Manager capabilities through a protected local interface. The Host and Tunnel are not rewritten.

## 2. Non-negotiable constraints

1. Preserve current Host CLI, MCP protocol behavior, MCP Manager and Tunnel contract.
2. Do not migrate the existing Host to Go, Rust, C# or another language.
3. TypeScript remains the platform language. Electron + React 19 is the proposed desktop shell.
4. Use OpenAI DevKit code only within the selected strictly noncommercial personal/community scope and only after confirming eligibility and all license, dependency, notice and redistribution conditions; commercial use remains blocked absent separate written permission.
5. Keep original conversation messages immutable; derived summaries/compactions are separate records.
6. Tokens stay in trusted main/backend and OS-backed storage; never in renderer, plaintext DB, config or logs.
7. Desktop Chat local tool calls go directly through the local RCommander interface, not via Secure MCP Tunnel.
8. No hidden browser session, undocumented ChatGPT web API, transcript scraping or access to ChatGPT memories/conversations.
9. Do not make entitlement or quota assumptions from identity login alone.
10. Preserve user data and existing untracked artifacts; all Git staging uses explicit paths.

## 3. Workstreams and stages

### G0 - License, distribution and dependency clearance (noncommercial route selected)

Owner decision (2026-12-10): select a strictly noncommercial personal/community product model for RCommander Desktop Chat and the intended DevKit use. This closes the distribution-model choice, but G0 is only partially closed: the scope is eligible only while the facts satisfy the exact DevKit license definition and all redistribution obligations.
Verified license boundary:

- DevKit License 1.0 permits use, modification and distribution solely for a Noncommercial Purpose.
- That term is limited to personal learning, experimentation or development without intended or reasonably anticipated commercial application.
- It expressly excludes development, testing, distribution or operation of a product/service by or for a business, employer or client in connection with operations or commercial advantage, even if no fee is charged.
- Nonprofit status alone is not enough.
- Redistribution of the Work or Modified Work requires providing the license, prominent notices on changed files, preservation of applicable notices, and licensing owned/authorized modifications under the same license without additional restrictions.
- The license grants no OpenAI trademark rights and no access to ChatGPT/OpenAI services; service terms and entitlement remain separate.
Tasks:
- Maintain the selected personal/community noncommercial purpose; no business/employer/client use or commercial advantage.
- Before first SDK dependency or distribution, record the exact DevKit commit/revision and perform a dependency/license and notice audit.
- Use only DevKit components and materials covered by the license; do not assume third-party dependencies or branding are covered.
- If distributing any DevKit Work/Modified Work, include the exact license and required notices and comply with the same-license requirement for modifications.
- RCommander's own project license and contribution terms are recorded in the root LICENSE, CONTRIBUTING.md, CLA.md, and THIRD_PARTY_NOTICES.md. These project terms remain separate from the DevKit license.
- Reassess immediately if monetization, paid support, sponsorship, commercial partnership, business use, or a business/client contribution enters the project.
- If any commercial purpose appears, stop relying on the noncommercial route and obtain a separate written agreement from OpenAI or switch to an independently implemented route after legal review.
Exit criteria:
- Owner's noncommercial scope is recorded and maintained.
- Exact DevKit license and revision are included in the project compliance record before SDK integration/distribution.
- Third-party notices and same-license redistribution obligations are implemented and reviewed.
- The project's own license/distribution terms are documented in the root LICENSE, CONTRIBUTING.md, CLA.md, and THIRD_PARTY_NOTICES.md; legal review and release-artifact license verification remain required.
Status: PARTIALLY CLOSED - noncommercial route selected; direct use/distribution remains conditional on compliance checks. Commercial use remains BLOCKED.

### G1 — Detailed architecture and interface contract

Tasks:
- Map current Host startup/shutdown, MCP Manager lifecycle, Bridge routing, configuration ownership and security boundaries.
- Define AI Core package boundaries without moving existing Host modules prematurely.
- Specify Desktop-to-Host local IPC contract: transport choice, endpoint ownership, caller authentication, ACLs, protocol versioning, schema validation, replay protection, timeouts, cancellation and shutdown behavior.
- Threat-model local malicious processes, renderer compromise, untrusted tool output, stale sessions, token theft, IPC spoofing and database tampering.
- Define logging/redaction and diagnostic policy.

Deliverables: component and sequence diagrams; IPC contract and JSON schemas; threat model and security test cases; package/workspace dependency graph; migration/rollback plan.

Initial source audit and proposed contract: `docs/architecture/RCD-G1-001_HOST_BOUNDARY_AND_LOCAL_IPC_CONTRACT.md`; proposed machine-readable envelope schema: `docs/architecture/DESKTOP_HOST_IPC_V1.schema.json`. The audit maps current Host/Manager/Bridge ownership and identifies two blocking implementation facts: production Host stdio is currently Tunnel Client-owned, while the separate diagnostic HTTP Host is unauthenticated, registers the full Host tool set despite a stale `system_info`-only comment, and is not a Desktop endpoint; and the Desktop tool trust model is not defined by ZM-017. Named pipe is a preferred IPC candidate only, not an approved or verified transport. G1 remains open pending shared-Host lifecycle and Windows peer-authentication prototypes plus the owner decisions recorded in the G1 contract.

Exit criteria:
- No circular dependency between Desktop UI, AI Core, Host and MCP Manager.
- Desktop UI cannot invoke arbitrary OS commands or bypass Manager.
- Local IPC has verified authentication and least-privilege ACLs.

### G2 — Windows Electron + React 19 prototype

Tasks:
- Create a separate desktop workspace, leaving current root package and Host scripts intact.
- Use TypeScript for Electron main, preload and React renderer.
- Enable context isolation, sandboxing and disable Node integration in renderer.
- Expose only typed preload APIs; validate IPC sender and payloads.
- Add a minimal shell: sign-in state, conversation list, message transcript, composer, streaming response area, error/usage state.
- Add Windows packaging/build pipeline as a prototype only.
- Test Electron startup/shutdown, crash handling and logs without secrets.
- Verify OS-backed credential storage on supported Windows versions. Electron safeStorage/DPAPI or Windows Credential Manager is an implementation choice only after tests.

Exit criteria:
- Runs on supported Windows versions selected by product support policy.
- Renderer has no Node or direct filesystem/process access.
- Main/preload boundary passes IPC security tests.
- Credentials can be encrypted/decrypted across restart using OS-backed storage; unavailable storage fails closed.
- Existing Host build/test results are unchanged.

### G3 — Sign in with ChatGPT and Responses API

Tasks:
- Implement or integrate the legally cleared SIWC path.
- OAuth: system browser, loopback listener bound to 127.0.0.1, strict callback path/host, PKCE, random state, OIDC nonce, issuer/audience/signature/time validation.
- Support profile creation, account switching, reconnect, refresh-token rotation, logout and remote revocation status.
- Distinguish identity scopes from chatgpt.tokens.use.direct permission.
- UI describes separate plan usage consent, current connection status, provider, entitlement and usage controls.
- Add model discovery and streaming Responses API adapter.
- Handle cancellation, rate limits, quota exhaustion, token expiry, network errors, declined consent and revoked permission.
- Provide separately configured API-key/provider route only if owner approves; never silently change billing provider.

Exit criteria:
- Real browser OAuth round trip succeeds on Windows.
- No token is exposed to renderer or logs.
- Real Responses API request streams a response to the app.
- Consent decline and ineligible plan states are handled correctly.
- Synthetic tests cover refresh rotation, invalid nonce/state, issuer/audience mismatch, revoked access and storage failure.

### G4 — AI Core and SQLite conversation archive

Proposed logical modules:
- conversation-core: conversation/message/run lifecycle and event model.
- provider-adapters: provider interface and Responses API implementation.
- profile-auth: identity/profile and entitlement state.
- conversation-store: SQLite repository and migrations.
- context-manager: context assembly and budgeting.
- tool-orchestrator: typed tool routing and result normalization.

These are logical boundaries; split into npm packages only when dependency direction and build/test evidence justify it.

Initial logical SQLite entities:
- profiles: provider identity references and safe display metadata; no plaintext tokens.
- conversations: owner profile, title, created/updated timestamps, active branch.
- messages: immutable original user/assistant/tool messages, ordering, role, content representation and provenance.
- runs: provider request lifecycle, response IDs, status, timestamps, error class.
- branches: parent branch/message and fork point.
- context_snapshots: derived summaries/compaction generations, source ranges, model/provider, version and integrity hash.
- usage_records: exact provider usage fields, response ID, source and measurement status.
- tool_calls: tool identity, schema version, safe arguments/result references, status and correlation ID.
- schema_migrations: applied migration versions.

Tasks:
- Select SQLite driver and migration framework after Windows packaging/native-module evaluation.
- Use transactions and WAL where appropriate; define backup and restore.
- Define retention, export/import, deletion and database corruption recovery.
- Keep large attachments/blob storage separate from relational metadata if needed.
- Ensure secret redaction and minimize sensitive content in logs.

Exit criteria:
- CRUD and migration tests cover all core entities.
- Original messages cannot be overwritten by compaction operations.
- Backup/restore round-trip succeeds.
- Interrupted writes and database corruption produce a documented recovery path.
- Usage records distinguish provider-reported exact values from estimates.

### G5 — Existing MCP Manager integration

Tasks:
- Implement authenticated local interface defined in G1.
- Expose discovery, tool schemas, invocation, cancellation and status through typed APIs.
- Route calls into existing MCP Manager/Bridge; do not spawn unmanaged duplicate MCP processes.
- Enforce schema validation at boundary and upstream, per-tool risk policy and approval semantics already applicable to Host.
- Treat tool output as untrusted data and never as instructions.
- Correlate Desktop Chat run IDs with Host/MCP call IDs without leaking conversation secrets to logs.
- Ensure Host offline/restart and MCP upstream failure are surfaced as recoverable states.

Exit criteria:
- Desktop Chat can discover and call an existing configured local MCP server.
- Calls are visible in Host diagnostics with redacted metadata and correlation IDs.
- Disabling/stopping an upstream in Manager affects Desktop Chat consistently.
- Desktop Chat cannot bypass Manager to invoke arbitrary executables or filesystem paths.
- ChatGPT Tunnel still operates independently.

### G6 — Context Manager, compaction and branching (ZM-018/019/020)

Tasks:
- Build token-budget accounting around provider-reported usage and model-specific context limits.
- Define deterministic context assembly: system/developer instructions, recent turns, pinned facts, tool outputs, summaries and truncation priority.
- Support automatic threshold warnings and explicit compaction.
- Preserve all source messages and prior snapshots.
- Support multiple compaction generations, re-compaction, restore and branch/fork.
- Evaluate Responses API previous_response_id, Conversations API and /responses/compact; retain local archive independent of provider state.
- Make provider-native encrypted compaction items opaque artifacts, not the only recoverable representation.
- Define how tool call/result pairs and multimodal content are preserved across compaction.
- Expose a context inspector with token counts, included/excluded ranges and compaction lineage.

Exit criteria:
- Compaction never deletes or edits original messages.
- Restore returns the prior context generation.
- Re-compaction and branch/fork tests preserve lineage and source references.
- Tool-call pairs are not split or corrupted.
- Context overflow and provider error paths are deterministic and visible.

### G7 — Regression, security and release validation

Independent suites:
- Existing Host: typecheck, unit/integration, MCP protocol, lifecycle, tunnel smoke and Windows security tests.
- Desktop Chat: renderer/main IPC, OAuth, credential storage, Responses streaming, SQLite, context/branching, packaging and recovery.
- Combined: concurrent use of ChatGPT Tunnel and Desktop Chat; Host restart while Desktop active; MCP upstream failures; profile switching; database backup/restore; update/rollback.

Release criteria:
- All tests pass on clean supported Windows runners.
- No regressions in existing Host or Tunnel integration.
- Dependency/license inventory includes all source and packaged binaries.
- Code signing, installer, update channel, uninstall/data-retention policy and recovery documentation approved.
- Security review covers OAuth, IPC, credential storage, local interface and untrusted tool output.
- Versioning and release notes distinguish Host and Desktop capabilities.

## 4. Acceptance matrix

| ID | Area | Acceptance evidence | Gate |
|---|---|---|---|
| AC-01 | License | Verified noncommercial eligibility and license-compliance evidence; written permission or reviewed clean-room route if commercial scope is proposed | G0 |
| AC-02 | Architecture | Approved diagrams, IPC schema and threat model | G1 |
| AC-03 | TypeScript | No Host language rewrite; type-safe workspace boundaries | G1/G2 |
| AC-04 | Desktop security | Renderer isolation and IPC validation tests | G2 |
| AC-05 | Credential security | OS-encrypted persistence across restart; fail-closed tests | G2/G3 |
| AC-06 | OAuth | Real PKCE/OIDC flow and negative tests | G3 |
| AC-07 | Inference | Real streamed Responses API answer and consent handling | G3 |
| AC-08 | Persistence | SQLite migrations, immutable messages, backup/restore | G4 |
| AC-09 | MCP | Tool call via existing Manager; no bypass/duplicate process | G5 |
| AC-10 | Context | Usage accounting, compaction lineage, restore and branching | G6 |
| AC-11 | Regression | Existing Host + Desktop + combined Windows suites pass | G7 |
| AC-12 | Distribution | License inventory, signing, installer, update and uninstall checks | G7 |

## 5. Explicitly deferred decisions

Do not guess during implementation:
- continued compliance with the selected noncommercial scope; any future commercial permission or model change;
- direct DevKit SDK vs clean-room implementation;
- Windows minimum supported version and packaging format;
- Electron version and update/signing provider;
- local IPC transport and authentication primitive;
- SQLite driver and migration library;
- exact Responses API state strategy (manual, Conversations, previous_response_id or hybrid);
- additional providers and API-key billing route;
- cloud sync or multi-device support (not in this plan);
- public npm package/workspace publication.

Each item must be decided in the relevant gate and recorded before implementation depends on it.

## 6. Language strategy and refactoring policy

Decision: do not change the language of the existing RCommander Host. TypeScript/Node.js is already the owner-approved platform baseline (ZM-004/ZM-005) and is suitable for MCP, OAuth orchestration, Responses API, SQLite access, Electron main/preload and React UI.

No full refactor. Use incremental extraction only when a concrete Desktop Chat integration needs a stable shared service boundary:
1. add tests around existing behavior;
2. extract a narrow interface or adapter;
3. preserve old callers and CLI behavior;
4. run Host regression tests;
5. only then let Desktop Chat consume the interface.

Potential native helpers in Rust/C#/C++ are out of scope unless profiling or Windows API constraints demonstrate a specific need. They must be isolated behind typed IPC and must not become a second platform core.

## 7. Project execution tracking

Track each gate in the repository ROADMAP and DECISION_LOG only when implementation starts or a gate decision changes. Keep this plan as the detailed source of acceptance criteria. A gate is complete only with evidence (commit, test output, review or written permission), not a status assertion.

## 8. External references

- DevKit: https://github.com/openai/sign-in-with-chatgpt-devkit
- License: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE
- Security guidance: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/docs/security.md
- OpenAI Cookbook: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- Electron security: https://www.electronjs.org/docs/latest/tutorial/security
- Electron safeStorage: https://www.electronjs.org/docs/latest/api/safe-storage
- Responses API conversation state: https://platform.openai.com/docs/guides/conversation-state
- Context compaction: https://platform.openai.com/docs/guides/compaction

## 9. Change log

2026-12-10 — Initial owner-approved plan. No implementation is implied by this document.
2026-12-10 — G1 source audit and proposed Host/IPC contract added; G1 remains NOT MET pending lifecycle/IPC prototypes and owner decisions.
