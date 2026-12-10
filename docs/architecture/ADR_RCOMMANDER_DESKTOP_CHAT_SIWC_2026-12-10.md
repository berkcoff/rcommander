# ADR: RCommander Desktop Chat and Sign in with ChatGPT

- ADR ID: RCD-ADR-001
- Status: ACCEPTED; G0 PARTIALLY CLOSED FOR NONCOMMERCIAL SCOPE ONLY
- Decision date: 2026-12-10
- Owner approval: Approved by the project owner in the conversation dated 2026-12-10.
- Scope: Architectural extension to ZM-018 and the existing RCommander platform. This ADR does not authorize implementation until the gates below are met.

## 1. Context and goals

RCommander currently provides a local Windows MCP Host and managed MCP servers, with ChatGPT connectivity through OpenAI Secure MCP Tunnel. The owner approved adding a native RCommander Desktop Chat that authenticates, maintains its own conversations, calls the Responses API, and uses local managed MCP tools.

The target is one product/platform with two independent user-facing entry points:

1. ChatGPT MCP Plugin — existing route: ChatGPT -> OpenAI Secure MCP Tunnel -> local tunnel-client -> RCommander Host -> managed local MCP servers.
2. RCommander Desktop Chat — standalone Windows desktop application that owns its UI and conversation lifecycle and reuses local platform services through a protected local interface.

Desktop Chat is not a browser wrapper, does not automate the ChatGPT website, and does not read ChatGPT conversations or hidden account context.

## 2. Decision

Adopt a shared TypeScript platform with two independent clients. Preserve the existing Host, MCP Manager, Bridge and Tunnel architecture. Add a separate Desktop Chat application and shared AI Core services without rewriting the existing Host.

### 2.1 Language and runtime

- Keep TypeScript + Node.js as the primary language and runtime.
- Keep the existing Host in its current TypeScript/Node.js implementation. No language migration and no wholesale refactor.
- Build the Desktop Chat shell with Electron + React 19 + TypeScript.
- Treat Electron main as the trusted desktop backend; renderer is an untrusted presentation layer.
- Use explicit workspace/package boundaries. Do not force a global TypeScript or Node upgrade merely to match the DevKit sample.
- The DevKit root declares Node >=22.12; its local SDK declares Node >=22. Current RCommander declares Node >=20. A Desktop Chat workspace may establish Node >=22.12 after runtime and packaging tests, while the existing Host baseline remains unchanged unless separately approved.
- React 19 is compatible with the DevKit React package's declared peer range (^19.0.0). This does not establish Windows packaging compatibility.

### 2.2 Sign in with ChatGPT

Use the official Sign in with ChatGPT flow within the noncommercial scope selected in RCD-G0-001 and only while every condition of the DevKit Noncommercial License 1.0 is met. This is not permission for business, employer, client, revenue-generating or other commercial use. Distinguish OpenID Connect identity sign-in from the separately consented chatgpt.tokens.use.direct plan-usage capability and from any alternative provider/API-key billing path.

The app must explain separate consent, entitlement and usage limits. Identity sign-in alone does not grant model inference. Never represent a Free or otherwise ineligible account as entitled to ChatGPT-plan inference.

The DevKit is an integration reference and candidate SDK, not an unconditional dependency approval. Its OpenAI-authored code and documentation are under the Sign-in with ChatGPT DevKit Noncommercial License 1.0. It does not grant commercial use; commercial use requires a separate written agreement with OpenAI. RCommander must not copy, vendor, modify, bundle, redistribute or depend on DevKit packages for a commercial product until written permission or another clearly applicable license is obtained and reviewed. If permission is not obtained, evaluate a clean-room implementation against public protocol documentation and its own legal review; do not copy DevKit source or documentation beyond permitted factual references.

### 2.3 AI Core

Introduce provider-neutral application services:
- Conversation Core: conversation, message, response, branch and run lifecycle.
- Context Manager: context assembly, token budgeting, truncation/compaction policy and provenance.
- Provider Adapter: Responses API first; provider-specific authentication and request/response mapping behind an interface.
- Tool Orchestrator: typed tool discovery, invocation, approval boundaries, cancellation and result normalization.
- Auth/Profile Manager: account profiles, consent status, token refresh/revocation lifecycle and provider separation.

AI Core must not become a second implementation of Windows operations or MCP server lifecycle. It consumes existing Host/Manager capabilities through a narrow local contract.

### 2.4 Conversation persistence and context

- SQLite is the local durable archive for conversations, messages, runs, branches, context snapshots, compaction generations and usage records.
- Preserve original messages immutably. Compaction creates a derived snapshot; it never destructively replaces source messages.
- Support restore, re-compaction and branch/fork semantics as specified by ZM-018/019/020.
- Track actual usage values returned by Responses API; distinguish known provider usage from estimates.
- Treat provider-side compaction as provider-managed context, not as a substitute for the local reversible archive or human-readable summaries.
- Decide between manual history, Responses API Conversations and previous_response_id per documented trade-off; provider state must not be the only copy of user history.

### 2.5 MCP integration and process boundaries

- Desktop Chat calls local MCP capabilities through an authenticated, loopback-only IPC/HTTP or named-pipe interface owned by RCommander. Select the transport only after threat modelling and prototype verification.
- Reuse the existing MCP Manager and Bridge. Do not start duplicate unmanaged copies of configured MCP servers from the Desktop UI.
- Keep Desktop Chat's local tool path independent of Secure MCP Tunnel. Tunnel remains the ChatGPT plugin transport. A Desktop Chat tool call must not be routed through ChatGPT merely to reach the same local MCP server.
- Reuse existing server lifecycle, configuration, schemas and tool invocation behavior. Enforce Windows account ACLs and least privilege; a loopback listener alone is not authentication.

### 2.6 Secret handling

- OAuth authorization runs in the trusted local main/backend process using system browser, loopback callback, PKCE, state and nonce validation.
- Validate OIDC issuer, audience, nonce, signature and token lifecycle using a supported implementation.
- Access/refresh/ID tokens never enter React renderer state, SQLite plaintext, mcp.json, command-line arguments, logs, telemetry or crash reports.
- Use Windows OS-backed protected storage (Credential Manager/DPAPI-backed adapter or Electron's verified OS-backed safeStorage implementation) only after runtime tests establish behavior on supported Windows versions.
- If protected storage is unavailable or cannot decrypt a profile, fail closed and preserve recoverable data. No plaintext fallback.
- Renderer IPC must validate sender/frame/origin and expose narrow typed methods only.

## 3. System boundaries

ChatGPT MCP Client -> Secure MCP Tunnel -> local tunnel-client -> RCommander Host -> MCP Manager/Bridge -> configured local MCP servers.
Desktop Chat (Electron/React) -> local AI Core -> authenticated local Host interface -> existing MCP Manager/Bridge.
Desktop Chat -> Auth/Profile Manager -> Responses API.
Desktop Chat -> Conversation Core -> SQLite archive.

The two clients are separate entry points. They may share local domain services and MCP Manager, but neither client owns the other's conversation state or authentication session.

## 4. Licensing and distribution decision

### 4.1 Facts verified on 2026-12-10

- DevKit repository: https://github.com/openai/sign-in-with-chatgpt-devkit
- License: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE
- License title: SIGN-IN WITH CHATGPT DEVKIT NONCOMMERCIAL LICENSE, Version 1.0.
- The grant is limited to Noncommercial Purposes. Commercial use of OpenAI Contributions requires a separate written agreement with OpenAI.
- Redistribution of the Work/Modified Work is also limited to Noncommercial Purposes and requires the license, change notices and preservation of notices.
- The repository contains @siwc/local and @siwc/react; both package manifests say SEE LICENSE IN LICENSE. They are not permissively licensed independent packages.
- @siwc/local requires Node >=22; DevKit root requires Node >=22.12.
- @siwc/react declares React/React DOM peer dependencies ^19.0.0.
- Paste Perfect is macOS-focused and does not establish a production-ready Windows Electron implementation.
- DevKit security guidance requires an application-supplied OS-backed credential encryption provider and keeping decrypted credentials outside renderer/logging/telemetry.

### 4.2 Gate and approved distribution posture

GATE STATUS: PARTIALLY CLOSED for the owner-selected noncommercial scope only. No individual written exception from OpenAI has been obtained or is claimed. The published DevKit license itself grants limited noncommercial rights, subject to strict conditions. Any commercial purpose or use by/for a business, employer or client is outside this decision and remains blocked pending a separate written agreement with OpenAI.

For the selected noncommercial scope, use of the unmodified DevKit may proceed only after a compliance review confirms that the actual activity is personal learning, experimentation or development without intended or reasonably anticipated commercial application, and that all redistribution conditions are satisfied. If RCommander is developed, tested, distributed or operated by or for a business, employer or client in connection with its operations or commercial advantage, this noncommercial grant does not apply, even if RCommander is free. Any such use requires a separate written agreement with OpenAI.

Noncommercial operating conditions:
- RCommander Desktop Chat and the DevKit integration are maintained and distributed only for personal/community noncommercial purposes, with no intended or reasonably anticipated commercial application;
- no development, testing, distribution or operation by or for a business, employer or client for its operations or commercial advantage;
- no fees, paid support, commercial sponsorship, monetized distribution or other commercial exploitation of the DevKit Work or Modified Work;
- when distributing the Work or a Modified Work, provide the exact DevKit license, mark changed files with prominent notices, preserve required notices, and license modifications owned/controlled by the distributor under the same DevKit license without additional restrictions;
- separately audit all third-party dependencies and branded assets; the DevKit license grants no OpenAI trademark rights or access to OpenAI services;
- keep a copy of the exact license text and record the DevKit revision used;
- stop distribution/use under this route if the project purpose or circumstances become commercial, and obtain a separate written agreement first.
The selected route permits only the scope described above. A clean-room implementation remains an alternative if these conditions cannot be maintained.

RCommander itself is governed by the root RCommander Noncommercial Community License 1.0 for RCommander-owned material, with external contribution terms in CONTRIBUTING.md and CLA.md and third-party inventory in THIRD_PARTY_NOTICES.md. Those project terms do not replace or modify the separate DevKit license. Selecting a noncommercial product model does not itself create or grant rights to third-party material.

## 5. Alternatives considered

| Option | Decision | Reason |
|---|---|---|
| Rewrite existing Host in another language | Rejected | No demonstrated technical benefit; creates migration and regression risk. |
| Keep only ChatGPT MCP Plugin | Rejected as sole UX | Does not provide a native RCommander-owned conversation UI/history. |
| Desktop Chat as browser wrapper/ChatGPT website automation | Rejected | Relies on unsupported/private browser behavior. |
| Electron + React 19 + TypeScript | Accepted | Reuses existing language ecosystem and DevKit UI direction; Windows security/packaging still needs proof. |
| DevKit packages immediately as dependencies | Blocked | Noncommercial license and unapproved commercial distribution. |
| Clean-room SIWC implementation | Conditional alternative | Public-protocol review and legal review required; no copying DevKit implementation. |
| Replace Node/TypeScript with Go/Rust/C# | Rejected for current scope | No evidence justifies rewriting a working TypeScript Host; native helpers may be considered later. |

## 6. Consequences

Positive:
- One language, type system and test ecosystem across Host, AI Core and Desktop boundaries.
- Existing MCP Host and Tunnel remain stable.
- Desktop Chat gets independent local history and provider lifecycle.
- Context history and compaction can be reversible and auditable.

Costs/risks:
- Electron increases package size, attack surface and update/signing requirements.
- OAuth and credential storage require security review and Windows-specific integration tests.
- DevKit license may prevent direct SDK reuse for the intended distribution model.
- SQLite schema, migrations, backup and corruption recovery become product responsibilities.
- The local Host interface becomes a security-sensitive boundary requiring authentication, ACLs, replay protection and strict schemas.

## 7. Implementation gates

1. G0 Licensing: written permission or a reviewed clean-room decision. No DevKit code integration before closure.
2. G1 Architecture contract: freeze Host/AI Core boundary, local IPC contract, data ownership and threat model.
3. G2 Windows shell: Electron + React 19 + TypeScript prototype; verify packaging, secure IPC and OS credential protection.
4. G3 Authentication and inference: SIWC OAuth and real Responses API calls with explicit consent/entitlement handling.
5. G4 AI Core and persistence: SQLite archive, immutable messages, usage and migrations.
6. G5 MCP integration: reuse existing Manager via authenticated local interface.
7. G6 Context lifecycle: token budget, compaction generations, restore and branching.
8. G7 Release validation: independent and combined regression, security, recovery, upgrade and distribution tests.

No later gate is complete merely because an earlier prototype compiles.

## 8. Acceptance criteria

- Existing Host behavior and CLI contract remain backward compatible.
- ChatGPT MCP Plugin continues to work through the current Tunnel route.
- Desktop Chat starts and operates independently of ChatGPT's website/session.
- OAuth uses system browser, PKCE, state/nonce and verified OIDC tokens.
- Separate plan-use consent is visible and revocable; entitlement failures do not silently fall back.
- No OAuth secrets are accessible to renderer, logs, SQLite plaintext or config files.
- SQLite preserves all original messages and supports schema migrations, backup and recovery.
- Responses API usage is stored with source and exactness metadata.
- Local MCP calls use existing Manager and do not bypass its schemas/lifecycle/security.
- Context compaction is non-destructive; restore and branch/fork tests pass.
- Existing Host regression suite and Desktop Chat suite pass separately and in a combined Windows test.
- License and third-party notices are complete for source and packaged binaries before distribution.

## 9. References

- OpenAI DevKit repository: https://github.com/openai/sign-in-with-chatgpt-devkit
- DevKit license: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE
- DevKit README: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/README.md
- DevKit security guidance: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/docs/security.md
- OpenAI SIWC Cookbook: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- Existing RCommander architecture: DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md, CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md, ZONE_CHAT_ARCHITECTURE.md.
- Existing context decisions: ZM-018, ZM-019 and ZM-020 in docs/DECISION_LOG.md.

## 10. Change control

This ADR is the owner-approved architectural direction as of 2026-12-10. Changes to the two-client topology, language strategy, Host reuse, conversation immutability, credential boundary or licensing gate require a new owner-approved ADR or explicit amendment. Implementation details may evolve within these constraints.
