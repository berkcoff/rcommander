# D5-A audit event contract and data-flow inventory

**Status:** IMPLEMENTED IN SOURCE / VERIFIED (`npm run check` passed; see `docs/ROADMAP.md`)
**Scope:** D5-A only. This document does not implement or authorize D5-B, D5-C, D5-D or any D6 package.

## 1. Binding data-minimization contract

The owner-approved D5 policy permits only minimized audit metadata: timestamp, tool/action identifier, policy decision, outcome, error code and duration where applicable. The persisted audit record additionally contains structural chain metadata needed by the existing integrity mechanism: schema version, event identifier, previous hash and record hash.

### Schema version 2 allowlist

| Field | Required | Validation / meaning |
|---|---:|---|
| `schemaVersion` | yes | Literal `2`; identifies the strict minimized record schema |
| `eventId` | yes | Internally generated UUID; not caller-supplied |
| `timestamp` | yes | Canonical UTC ISO-8601 timestamp; generated when omitted |
| `toolName` | yes | Exact internal allowlist: `security-engine`, `approval-broker` |
| `action` | yes | Existing `ActionSchema` enum only |
| `decision` | yes | `allow`, `deny`, `require_approval` |
| `outcome` | yes | `success`, `denied`, `approval_required`, `approval_granted`, `approval_denied` |
| `errorCode` | conditional | Fixed enum of policy/approval result codes; required for denied/approval-required outcomes and absent for successful outcomes |
| `durationMs` | no | Integer from 0 through 90,000; no current call site supplies it |
| `previousHash` | yes | 64-character lowercase SHA-256 chain link |
| `hash` | yes | 64-character lowercase SHA-256 record hash |

Decision/outcome combinations are checked as a single invariant: `allow` pairs with `success` or `approval_granted`; `deny` pairs with `denied` or `approval_denied`; `require_approval` pairs only with `approval_required`. Error-code presence must agree with the outcome.

The `toolName` allowlist is intentionally closed to the two current internal call sites. Adding a new producer requires a reviewed schema change; arbitrary caller-defined tool labels are not accepted. The `action` field is constrained to the existing action enum, not free-form text.

### Explicitly excluded fields

The writer no longer accepts or persists `principal`, `operationId`, `correlationId`, `policyVersion`, `resourceFingerprint`, arbitrary `metadata`, resource paths, command arguments, request/result payloads, file contents, secrets or free-form messages. These fields may still exist in the in-memory authorization flow where required for policy decisions; they are not copied into the audit event.

The previous generic recursive redaction step is not treated as an audit schema. D5-A uses a strict Zod allowlist with `.strict()` and rejects unknown properties. Validation happens before any directory creation or file read/write. Rejection errors are generic and do not echo the rejected value or validator input.

## 2. Producer-to-sink data flow

| Producer / source | Data in memory | Persisted or emitted sink | D5-A treatment |
|---|---|---|---|
| `SecurityEngine.finish` in `src/security/engine.ts` | Principal, operation ID, action, policy decision, policy version, resource fingerprint and authorization context | `FileAuditWriter` JSONL | Only action, decision, normalized outcome and allowlisted error code cross the audit boundary; principal, operation ID, policy version and fingerprint are omitted |
| `SecurityEngine.requestApproval` in `src/security/engine.ts` | Approval scope, operation ID, resource fingerprint, policy version and broker result | `FileAuditWriter` JSONL | Only `approval-broker`, action, allow/deny decision, approval outcome and fixed error code cross the boundary |
| `FileAuditWriter` in `src/security/audit.ts` | Strict parsed event plus generated event ID/timestamp and chain state | Configured `security-audit.jsonl` append-only JSONL file | Schema v2 validation before filesystem access; serialized keys are limited to the schema fields above |
| `src/storage/secure-json.ts` and `src/storage/journal.ts` | Product configuration and setup journal state | Protected configuration/journal JSON and atomic temporary replacement | These are product setup/configuration stores, not audit sinks; raw MCP request/result payloads are not part of their defined schemas |
| `src/cli.ts`, `src/setup/terminal.ts` | CLI status and setup prompts/errors | Interactive stdout/stderr | Terminal output is not an application-managed persistent audit store. Shell/terminal capture may persist it externally; D5-A does not claim control over such capture |
| `src/http.ts` | HTTP adapter status and selected error information | `console.log` / `console.error` (stdout/stderr) | No Zone MCP-managed file sink is defined here. External process managers may capture streams; error-message minimization is a separate diagnostics review, not claimed complete by D5-A |
| `src/smoke-client.ts` | Static smoke-test status | stdout | Test-only terminal output; no application audit persistence |
| `src/index.ts` stdio MCP transport | MCP protocol messages | stdout protocol stream | Protocol transport, not an audit or diagnostic log sink; do not write diagnostics to stdout |
| OpenAI `tunnel-client` | External transport/runtime state | External component's own logs/configuration | Outside Zone MCP's writer and retention control; do not claim its internal logging or retention is governed by D5-A |

Repository search at implementation time found the Zone MCP audit file writer as the only direct audit append sink. Other persistent JSON writes are the configuration/setup journal paths. No generic application logger or second audit writer was found under `src/`. Terminal/HTTP standard-stream output is separately identified above because a surrounding shell or process supervisor can capture it.

## 3. Runtime applicability and limitations

- The currently connected MCP server registers only `system_info`; that handler does not instantiate `SecurityEngine` or persist request/result data. D5-A changes the internal security audit contract, not the currently connected tool surface.
- `FileAuditWriter` still writes to the path selected by its existing caller/configuration (the current `SecurityEngine` fallback remains `./logs/security-audit.jsonl`). D5-A does not relocate it to the protected LocalAppData root.
- The current writer still serializes appends only within one writer instance. Cross-process locking, ACL enforcement, crash-safe append, rotation and retention are explicitly deferred to D5-B/D5-C.
- Existing schema-version 1 records are not silently reinterpreted as schema v2. A v1 record fails schema verification and append is refused. No migration, deletion or truncation is performed by D5-A. A separate compatibility/disposition decision is required before deploying schema v2 where v1 audit files may exist.
- SHA-256 chaining detects accidental/tampered record changes relative to the stored chain; it is not a keyed signature and does not prove resistance to an attacker able to rewrite the complete file.
- `durationMs` is supported and bounded by the schema but is not currently populated by the existing producers. No duration measurement or operation-deadline behavior is introduced in D5-A.

## 4. Verification matrix

D5-A tests cover:

1. Successful minimal record creation and exact serialized-key allowlist.
2. Correct event chaining across sequential appends.
3. Tamper detection for a schema-valid altered record.
4. Rejection of identity, correlation, policy, resource-fingerprint and arbitrary metadata fields before any filesystem access.
5. Rejection of malformed timestamps, negative/non-finite duration, inconsistent decision/outcome pairs, unrecognized tool/action labels and unknown error codes.
6. Legacy schema-v1 rejection without rewrite or truncation.
7. SecurityEngine producer integration proving principal, operation ID and resource path are absent from serialized audit bytes.

All tests use disposable temporary directories and synthetic values. No real user files, Credential Manager entries, runtime credentials or active tunnel configuration are used by the audit tests.

## 5. Deferred work

- **D5-B:** cross-process single-writer lock, protected canonical storage path/ACLs, bounded crash-safe append and partial-write recovery.
- **D5-C:** segment format, cross-segment chain anchors, 5 x 10 MiB rotation, 30-day verified retention and crash-safe pruning.
- **D5-D:** complete owned-data inventory, external tunnel-client log boundary, explicit diagnostics export and uninstall/reset lifecycle.
- **D6-A/B/C:** operation deadlines, cancellation/unknown outcome/no replay and actual stdio Host shutdown lifecycle.

Passing D5-A tests does not establish completion of any deferred package or release readiness.

## D5-C lifecycle addendum - 2026-12-05

The D5-A single-file path description above is a historical snapshot. After D5-B and D5-C, the production audit store is a protected manifest plus up to five fixed-name JSONL segments under %LOCALAPPDATA%\ZoneMCP. D5-C enforces a 10 MiB per-segment limit, a five-segment cap, cross-segment hash continuity and verified 30-day prefix retention. See docs/architecture/D5_C_AUDIT_RETENTION_AND_ROTATION.md. Retention runs when an audit append occurs; there is no background scheduler in this package.
