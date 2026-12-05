# Zone MCP Direct Local Tunnel Architecture

Date: 2026-12-05
Status: **OWNER-CONFIRMED PRODUCT CONSTRAINT / DIRECT LOCAL ARCHITECTURE; TRANSPORT DETAILS OPEN; NO IMPLEMENTATION AUTHORIZATION**

## 1. Governing correction

Zone MCP is a local Windows MCP server/plugin integration. The Zone MCP product does **not** operate a cloud backend, hosted Relay, account service, device registry, remote job queue, or cloud database. The ChatGPT plugin connects directly to the user's local Zone MCP installation through the OpenAI Secure MCP Tunnel transport. The tunnel is an external OpenAI transport; it is not a Zone MCP-operated Relay and does not create a Zone MCP cloud architecture.

This document is the current architecture baseline. It supersedes the proposed Zone MCP Remote Device + Relay architecture and its D1-D3 account/device decisions. Those documents remain in the repository as historical records only; their account, identity-provider, broker, multi-Device, relay, cloud-storage and deployment proposals are not current requirements.

The following distinction is mandatory:

- **Zone MCP local application:** runs on the user's Windows PC and performs all supported local operations under the launching Windows user's security context.
- **OpenAI Secure MCP Tunnel:** external transport used for the ChatGPT connection; it forwards traffic to the local MCP endpoint/process. Zone MCP does not operate or own this transport service.
- **No Zone MCP cloud:** no Zone-operated Relay, public MCP service, hosted identity provider, account namespace, remote Device enrollment service, cloud queue/database, cloud backups or cloud telemetry service.

## 2. Direct connection topology

```text
User
  |
ChatGPT / Zone MCP plugin connection
  |
OpenAI Secure MCP Tunnel (external transport)
  |
local tunnel-client on the user's Windows PC
  |
local Zone MCP Host / MCP server
  |
local Security Engine and application safeguards
  |
Windows APIs and local resources, under the launching user's account
```

No Zone MCP Relay or remote Device hop exists between ChatGPT and the local Host. No inbound router port forwarding, public Home-PC listener, public DNS name or static public IP is part of the target design. The local machine makes the required outbound tunnel connection.

## 3. Transport binding remains an explicit open item

The project has an existing loopback Streamable HTTP adapter and a separately evaluated stdio + Secure MCP Tunnel candidate. Neither is currently approved as production-ready:

- **HTTP:** `src/http.ts` is loopback-only and currently unauthenticated. It lacks a complete tunnel-client-to-Host trust/authentication contract and must not be connected to a live ChatGPT tunnel until that gate is closed.
- **STDIO:** the prior candidate review identified a missing documented per-request authenticated-principal channel for stdio under the then-current OAuth principal model. That review must be reassessed against the direct local architecture; its old Zone-account/Relay assumptions are obsolete. Do not infer identity from a tunnel ID, runtime key, process identity, MCP arguments or arbitrary metadata.

R1 documentation/research must compare the currently supported Secure MCP Tunnel HTTP and stdio modes, determine the actual authentication/context available to the local MCP server, and select the simplest safe direct topology. Do not silently weaken authentication or invent a principal propagation mechanism.

Current OpenAI documentation now confirms that OAuth discovery can pass through Secure MCP Tunnel while the MCP server remains private. It also states that the authorization server is not automatically tunneled and must remain reachable by the OAuth flow. This updates the earlier assumption that private MCP reachability alone prevents OAuth; it does not prove that stdio forwards a per-request Bearer header. See docs/architecture/D6_C_AND_PRODUCTION_AUTH_FINDINGS_2026-12-05.md for the supported auth contract and decision boundary.

## 4. Local execution and trust boundary

- The local MCP process executes under the Windows account/token of the user who launched it.
- The connected AI/MCP client is trusted within ordinary application safeguards. Zone MCP does not prove that a human personally initiated each individual request or distinguish prompt injection from a compromised client.
- The three local ZM-012 owner-consent modes are cancelled. Do not reintroduce persistent, current-session or per-operation Allow/Deny flows, a local category selector, or the former Activation Broker/Named Pipe owner handoff.
- Local Security Engine safeguards remain mandatory: strict schemas, default-deny where applicable, allowlists, path/command validation, safe process execution, bounded I/O/output, timeouts, audit/redaction, resource limits and fail-closed behavior.
- These safeguards are not an OS sandbox and do not protect against malicious software running as the same Windows user.
- Capability categories/settings remain exclusively in the ChatGPT plugin settings. D4 remains OWNER_APPROVED and is independent of the obsolete Relay design.

## 5. Account, identity and OAuth boundary

The former Relay-specific Zone MCP account namespace, managed Identity Provider, Zone MCP OAuth broker, separate ChatGPT Connector and Remote Device grants, Device registry and per-Device revocation model are not part of the direct local architecture. D1-D3 are superseded/inapplicable as a group.

This does not authorize an assumption that the tunnel API key, tunnel ID, process identity or arbitrary MCP metadata proves the human ChatGPT identity. The direct transport's actual authentication and any required identity propagation must be verified against current OpenAI documentation and a controlled local prototype. Do not add a Zone MCP-hosted identity service or account system as a workaround.

The earlier actual-ChatGPT-account pairing research is historical until a direct-architecture requirement establishes whether a separate local identity-pairing feature is needed. No identity provider or OAuth vendor is selected by this document.

## 6. D5 — local data storage and deletion

D5 is redefined. It is **not** a cloud-hosting or Relay-retention decision. It concerns data that Zone MCP itself stores on the user's Windows PC.

Inventory and specify separate retention/deletion rules for:

1. Local configuration and policy state.
2. Local credentials and tunnel-client secrets (OS-protected storage; never plaintext repository/config/log storage).
3. Security/audit events and redacted diagnostic logs.
4. Transient MCP request arguments and tool results/output.
5. Long-running task state, checkpoints and temporary files, if such features are later implemented.
6. Crash reports and optional diagnostics, if any.

Required principles:

- Keep data local by default. No Zone MCP cloud persistence, cloud backups, hosted telemetry or remote call-history database.
- Do not log file contents, full command output, secrets, access tokens or unnecessary raw tool arguments.
- Define bounded local log/audit growth, rotation, deletion, uninstall behavior and the effect of deleting local state.
- Distinguish security audit records from transient request/result payloads; they need not share one retention period.
- Keep only the minimum state required for recovery and diagnostics. Do not invent retention periods before auditing the actual data inventory and product needs.
- Any data sent through the OpenAI Secure MCP Tunnel is part of the external transport/ChatGPT service data flow, not a Zone MCP cloud database. Its handling is governed by OpenAI's applicable product terms and controls, not by a Zone MCP-selected cloud provider.

**D5 status: OWNER_APPROVED / ARCHITECTURE DECISION CLOSED.** Binding retention, rotation, deletion and secret-handling rules are recorded in section 12 and the D5/D6 owner decision in DECISION_LOG.md; implementation remains separately gated.

### 6.1 Current local-data evidence and unresolved retention controls

The existing repository documents the following local-data design; these are not all implemented production guarantees:

| Data class | Current documented location/handling | D5 finding |
|---|---|---|
| Machine-specific non-secret configuration | `config/local.json` is proposed and Git-ignored; schema validation is specified. CLI setup also has a protected per-user LocalAppData storage/journal design. | Keep non-secret config local; reconcile the two configuration paths before release. |
| Credentials and tunnel secrets | Windows Credential Manager / DPAPI CurrentUser or protected environment injection are specified; no literal secrets in JSON, Git or logs. | No plaintext persistence. Exact credential inventory and rotation/deletion lifecycle remain open. |
| Security audit | Structured JSONL events; redaction and SHA-256 hash chaining exist in the Stage 2 foundation. | Cross-process locking, Windows ACL enforcement, rotation, retention and signed/keyed integrity are not yet release-ready. |
| Diagnostic logs | Sanitized diagnostics only; separate from audit records. | Actual log directory, fields, size bounds, rotation and retention need to be fixed. |
| MCP request arguments and tool results | No cloud queue exists. The data/config contract prohibits raw file contents, secrets and unredacted process output in logs. | Keep request/result payloads transient unless a concrete local task feature requires persistence. Define deletion at request completion/crash. |
| Task state and temporary files | The design describes durable task metadata and safe output, but the current server exposes only `system_info`; no production task executor is present. | Do not create persistent task storage until D6 and task recovery semantics are approved. |
| Backups and uninstall | The runbook mentions owner-selected local backups of non-secret configuration/audit data; no retention or uninstall policy is approved. | Decide whether local backups are supported, where they live, how they are protected and how uninstall/deletion treats them. Never back up secret values in project archives. |

Evidence sources: `docs/architecture/DATA_CONFIG_AUDIT.md`, `docs/architecture/CLI_AND_SETUP_IMPLEMENTATION_DESIGN.md`, `docs/operations/OPERATIONS_RUNBOOK.md`, and `docs/security/STAGE2_IMPLEMENTATION.md`. The data inventory is a documentation audit, not a claim that every proposed storage feature exists in the current runtime.

## 7. D6 — direct call completion semantics

D6 is re-scoped to local MCP execution. There is no distributed Relay queue, remote Device claim/lease protocol or cloud job state machine.

Proposed direction for review:

- Return short operations synchronously through the originating MCP request.
- For genuinely long-running operations, use official MCP Tasks only after verifying that the intended ChatGPT client and tunnel path support the required behavior.
- Do not invent hidden polling, a second remote queue or a Zone MCP-hosted job service.
- Define local cancellation, timeout, shutdown and crash semantics. Do not promise exactly-once OS side effects; if a process crashes after an external side effect but before recording completion, report an ambiguous/unknown outcome where appropriate.

**D6 status: OWNER_APPROVED / ARCHITECTURE DECISION CLOSED.** Binding synchronous-call, deadline, cancellation, shutdown and unknown-outcome rules are recorded in section 12 and the D5/D6 owner decision in DECISION_LOG.md; implementation remains separately gated.

## 8. Current decision status

| Item | Current status |
|---|---|
| Direct local Windows execution | OWNER-CONFIRMED PRODUCT CONSTRAINT |
| OpenAI Secure MCP Tunnel as external ChatGPT transport | Existing project direction; direct integration remains subject to transport/authentication verification |
| Zone MCP-owned cloud / Relay / hosted backend | EXCLUDED |
| D1 Zone MCP account linking | SUPERSEDED / NOT APPLICABLE |
| D2 managed Identity Provider + Zone MCP OAuth broker | SUPERSEDED / NOT APPLICABLE |
| D3 multiple Remote Devices per account | SUPERSEDED / NOT APPLICABLE |
| D4 ChatGPT-native capability settings | OWNER_APPROVED / REMAINS VALID |
| D5 local storage and deletion | OWNER_APPROVED / ARCHITECTURE CLOSED; implementation separately gated |
| D6 synchronous/asynchronous local calls | OWNER_APPROVED / ARCHITECTURE CLOSED; implementation separately gated |
| HTTP vs stdio production transport | OPEN / TECHNICAL REVIEW REQUIRED |
| Production connection, OS capabilities and npm publication | NOT AUTHORIZED |

## 9. Next documentation/research gates

1. Reconcile official Secure MCP Tunnel behavior for HTTP and stdio against the current local server and authentication requirements.
2. Define one local Host lifecycle and tunnel-client supervision model; do not revive the cancelled Activation Broker/owner-consent design.
3. Audit actual local storage, credentials, logs, task state and temporary files; produce D5 retention/deletion matrix.
4. Define D6 direct request lifecycle, timeout, cancellation, crash and result semantics.
5. Update README, architecture index and roadmap so no Relay/cloud proposal is presented as current.

This is a documentation and architecture correction only. It does not authorize production tunnel credentials, a production ChatGPT connection, OAuth implementation, credential creation, OS capability activation, npm publication or deployment.

## 10. Binding owner decision ZM-015 — 2026-12-05

**OWNER_APPROVED:** the owner accepts OpenAI Secure MCP Tunnel as OpenAI-operated external transport. The target path is ChatGPT Custom MCP Server / Plugin → OpenAI Secure MCP Tunnel → local Windows tunnel-client → local Zone MCP Host → local Security Engine and Windows resources. Zone MCP itself has no cloud infrastructure.

The binding decision, retained work, superseded Relay-era architecture, official Windows/stdio findings, ChatGPT plan gate and controlled test sequence are recorded in `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md`.

This decision supersedes any conflicting status in earlier sections of this document. In particular, OpenAI Secure MCP Tunnel is no longer merely a candidate transport: its use is OWNER_APPROVED. Actual tunnel setup and ChatGPT end-to-end connectivity remain unverified. The first technical candidate is stdio, limited to `system_info`; no live tunnel or additional OS capability is authorized by this document.

The former OD-ACT-01 mandatory HTTP Host + Launcher + Activation Broker topology and its local owner-activation ceremony are not current requirements. The old stdio OAuth-principal blocker is also not automatically binding: authentication requirements must be reassessed against the actual ChatGPT custom MCP Tunnel flow. Do not infer identity or waive authentication without evidence.

**ChatGPT eligibility blocker:** current OpenAI Help Center documentation lists full custom MCP for Business and Enterprise/Edu, and read/fetch-only custom MCP for Pro; Free is not listed. The current project context indicates Free. Confirm actual account/workspace UI eligibility before treating ChatGPT integration as available.

## 11. Verified diagnostic tunnel path - 2026-12-05

The owner completed a real ChatGPT-side `system_info` invocation through the OpenAI Secure MCP Tunnel and local stdio Host. The local tunnel-client v0.0.22 fetched the expected tunnel metadata and started; local `/healthz` returned HTTP 200 `live`, and `/readyz` returned HTTP 200 `ready`. ChatGPT displayed `mcp_zone` as connected. The returned `system_info` result was `status=ok`, `service=zone-mcp`, `version=0.1.0`; all six capability flags (`filesystem`, `commands`, `secrets`, `processes`, `desktop`, `git`) were `false`.

This is evidence that stdio works for the current diagnostic-only tool through this tunnel. It does not settle production authentication, verified ChatGPT human identity, HTTP transport, local Host lifecycle, crash/restart behavior, or any Windows resource access. The first ChatGPT connection used `No authentication` strictly for this limited test.

Historical G5 note: the initial Runtime API key had `All` permissions and was subsequently replaced by a `Read` + `Use` key; the owner later confirmed revocation of the broad key in the G6.1/G6.2 execution record. D5 and D6 were subsequently closed at the architecture-decision level by section 12. See `docs/operations/CHATGPT_TUNNEL_FIRST_CONNECTION_2026-12-05.md` for the execution evidence.

## G6.3 D5/D6 source audit - 2026-12-05 (FACTS vs PROPOSALS)

This addendum records a source-level audit of the current repository. It does not approve numeric retention periods or production task semantics.

### D5 - verified repository facts

- **Protected setup state:** `src/storage/windows.ts` resolves the Windows Known Folder `LocalApplicationData` and uses `%LOCALAPPDATA%\\ZoneMCP` as the product data root. It rejects unsupported/non-canonical paths and reparse points, verifies the parent ACL, and applies/read-backs a protected ACL for the current user SID, SYSTEM and Builtin Administrators.
- **Persisted setup journal:** `setup-journal.json` is versioned, strict-schema, bounded to 64 KiB, and read only after file/ACL checks. Atomic replacement uses a temporary file and an exclusive writer lock. Invalid, unknown or ambiguous entries are preserved and block recovery; they are not silently overwritten.
- **Protected configuration:** the storage allowlist includes `security-config.json`; the setup/config implementation uses the protected per-user root. No credential value is part of the journal/config schema.
- **Audit writer:** `src/security/audit.ts` writes redacted JSONL records with an SHA-256 hash chain. Its serialization queue and previous-hash state are per writer instance only. The current implementation does not provide cross-process locking, rotation, size/time bounds, retention/deletion, ACL creation/read-back, or keyed tamper resistance. A hash chain is not proof against an attacker able to rewrite the whole file.
- **Current MCP runtime:** `src/mcp-server.ts` registers only `system_info`; its handler returns bootstrap status and performs no OS operation. No request arguments, tool results, task checkpoints or temporary task files are deliberately persisted by this tool.
- **Diagnostics and errors:** the HTTP adapter logs an error type, not request payloads, and returns a generic error. The current production-connected path is stdio, not the development HTTP adapter. The tunnel-client is a separate OpenAI component; its profile/log retention is outside the Zone MCP audit writer and still needs a separate inventory.
- **Credentials:** the verified tunnel profile is outside the repository and references `env:CONTROL_PLANE_API_KEY`; the key value is supplied to the tunnel-client process environment. Zone MCP does not currently implement a credential vault or persist this runtime key itself.
- **Backups/uninstall:** no product backup/restore or uninstall/deletion workflow is implemented by the current connected diagnostic Host.

### D5 - remaining decisions

Numeric retention/rotation limits, whether audit records are retained indefinitely or for a bounded period, export/backup support, uninstall behavior, and whether deleting setup state resets installation identity remain OPEN for owner review. Do not invent a numeric schedule or implement deletion until those decisions are made. Audit rotation must preserve verifiability across segments and fail closed on corruption; it must not silently truncate the chain.

### D6 - verified runtime facts

- The connected transport is a stdio child process launched by `tunnel-client`; the current MCP server has one short synchronous `system_info` tool.
- No MCP Task API, task registry, durable task state, cancellation token, operation deadline, automatic retry/replay or exactly-once side-effect mechanism is implemented in this Host.
- The separate development HTTP adapter is stateless per request and sets Node HTTP `requestTimeout` to 120 seconds; that setting is not a timeout/cancellation guarantee for the currently connected stdio path.
- The HTTP entry point handles SIGINT/SIGTERM by closing the HTTP host and MCP handler. This does not establish stdio shutdown behavior or tunnel-client supervision behavior.

### D6 - historical proposals (subsequently OWNER-APPROVED in section 12)

1. Keep short operations synchronous on the originating MCP request. Do not introduce MCP Tasks or a second queue until support is verified for the actual ChatGPT + Secure MCP Tunnel path and a task lifecycle is separately designed.
2. Add explicit bounded deadlines for future operations; a transport disconnect or caller timeout must not be interpreted as proof that an operation did not execute.
3. Cancellation is cooperative and best-effort. It may stop work that has not crossed an irreversible side-effect boundary; it cannot promise rollback of already completed external effects.
4. Never automatically replay a mutation after timeout, disconnect, Host restart or crash. If the operation may have taken effect but completion was not durably recorded, return an explicit unknown/ambiguous outcome and require a fresh read/reconciliation before any new mutation.
5. On Host shutdown, stop accepting new requests, allow a bounded grace period for safe work, request cancellation where supported, and then terminate. Do not persist raw request/result payloads merely to support restart.

**Historical audit status at time of audit:** D5 and D6 were OPEN. The source audit remains factual; the owner subsequently approved the binding architecture decisions in section 12. No production source, tests, dependencies or runtime configuration were changed by this audit.

## 12. Binding owner decision: D5 and D6 - 2026-12-05

D5 and D6 are OWNER_APPROVED/CLOSED at the architecture-decision level by the append-only binding record in `docs/DECISION_LOG.md`: **ZM-015 owner decision - D5 local data lifecycle and D6 direct-call semantics - 2026-12-05**. The approved numeric limits are audit retention 30 days; up to 5 audit segments of 10 MiB each; 30-second default operation deadline; 90-second absolute operation ceiling; and 10-second maximum Host shutdown grace period. The complete approved data minimization, rotation/integrity, deletion, secret, timeout, cancellation, unknown-outcome and no-replay rules are binding as written in that decision record.

**Implementation status remains NOT IMPLEMENTED / SEPARATELY GATED.** This decision does not authorize additional MCP tools, Windows-resource access, OS capability activation, background tasks or production changes. The current diagnostic-only `system_info` surface remains the only connected tool. The current source audit findings remain factual and are not changed by this owner decision.
