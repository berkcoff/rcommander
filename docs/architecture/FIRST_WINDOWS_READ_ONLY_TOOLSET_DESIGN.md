> **SUPERSEDED BY OWNER-APPROVED ZM-017 ? 2026-12-06.** This document is historical only. Its read-only-only boundary, manually configured filesystem roots, Security Engine enforcement, server principal and OAuth/consent-related implementation gates are not current requirements. Do not implement from the historical R0-R5 plan. Current authority: `docs/DECISION_LOG.md` (ZM-017), `docs/ROADMAP.md` (Current architecture and execution baseline), and `docs/specifications/MCP_TOOL_CATALOG.md`. RCommander runs as the launching Windows account; ordinary Windows permissions and bounded reliability safeguards apply.

> **SUPERSEDED OWNER DIRECTION - 2026-12-06:** The Security Engine authorization layer, fixed server principal, local path-policy enforcement through that engine, and R0-R5 package labels below are no longer the approved implementation direction. The owner has directed that launching RCommander and connecting the trusted ChatGPT client is sufficient trust; do not wire Security Engine into MCP calls or add another identity/consent layer. This document remains historical design context only where it conflicts with this update. The first toolset remains read-only and bounded; no filesystem tools or roots are enabled by this notice.
# First Windows read-only toolset: trust boundary, design and delivery plan

Date: 2026-12-05
Status: **OWNER_APPROVED TRUST BOUNDARY; DESIGN / IMPLEMENTATION PLAN ONLY; NO OS TOOL IMPLEMENTED OR ENABLED**

## 1. Binding owner decision

For the first group of Windows read-only MCP tools, the owner approves the direct-local trust boundary:

`ChatGPT connector access -> OpenAI Secure MCP Tunnel -> local tunnel-client -> local RCommander Host -> local Windows read-only adapter`.

No separate end-user OAuth/OIDC authentication is required for this first read-only group. This is a scoped product decision, not a claim that the Runtime API key identifies a human ChatGPT user. The Runtime API key authenticates tunnel-client to OpenAI. RCommander does not assert verified human identity, ChatGPT account identity, or per-request personal presence.

The trust boundary is the configured ChatGPT connector/tunnel/workspace access and the local Host process boundary. The local process runs with the launching Windows user's permissions. Local safeguards remain mandatory and are not an OS sandbox; they do not protect against malicious software running as the same Windows user or a compromised trusted client.

This decision applies only to the initial read-only filesystem tool group described below. It does not approve OAuth bypass for future write, command, secret, process, desktop, Git, network or other privileged tools. Each future tool class needs its own explicit policy decision and release gate.

## 2. First release tool surface

Keep the existing `system_info` tool and add only these typed, read-only filesystem operations:

| Tool | Purpose | Input boundary | Output boundary |
|---|---|---|---|
| `fs_list` | List one directory | Absolute directory path; `offset` and `limit` (1-200) | Names, entry type and safe metadata; no file contents |
| `fs_search` | Search names within an approved root | Literal case-insensitive substring; no glob or regex; bounded depth, results and elapsed time | Matching relative paths and minimal metadata; no content snippets |
| `fs_stat` | Inspect one file or directory | One absolute path | Type, size, timestamps and safe attributes; no owner/security descriptor dump |
| `fs_read` | Read a bounded text file | One absolute path, byte range/limit; text formats only in v1 | Decoded text plus encoding/size/truncation metadata; reject binary/unsupported encodings |
| `fs_hash` | Calculate a content digest | One absolute file path; strict maximum bytes | SHA-256, byte count and stable file identity metadata; never return file contents |

All operations are synchronous MCP calls. No background tasks, durable task state, automatic retries or replay. `system_info` remains available. Do not expose generic filesystem APIs, arbitrary path globbing, arbitrary command execution, PowerShell, scripts, process handles, registry, environment-variable dumps, credential stores, desktop/UI automation or Git operations in this group.

`fs_compare` is deliberately deferred from the first cut. A later comparison tool must define whether it compares metadata or bytes, how it handles two independently authorized paths, and how it bounds aggregate I/O. It is not required to deliver the initial read-only value.

## 3. Authorization model

1. ChatGPT plugin settings remain the only user-facing capability-category enable/disable control (D4). Do not add a local category picker, local activation ceremony, local owner-consent modes, or per-operation Allow/Deny UI.
2. Local path rules remain a separate technical allowlist. Every filesystem operation is denied unless its exact operation is allowed for an explicitly configured local root. A read grant never implies write/delete/execute permission.
3. No default roots are granted. Do not silently allow the whole user profile, Desktop, Documents, Downloads, drive roots, network shares or the repository. The owner must select exact roots in a separately authorized configuration step.
4. MCP tool arguments must not contain `principal`, capability flags, policy IDs, approval proofs or other authorization claims. The server assigns one fixed internal principal for the trusted connected-client boundary. It is an internal policy label, not a cryptographic human identity claim.
5. The Security Engine must be invoked by the actual MCP tool adapter for every operation. Missing/invalid config, unavailable audit, failed path checks or uncertain file identity means deny. The current Security Engine library alone is not enforcement until wired into the runtime.
6. No caller-supplied boolean, tool text, file content or prompt instruction can widen policy. File names and contents are untrusted data and cannot modify policy.
7. Do not return full absolute paths by default where a root-relative path is sufficient. Do not include sensitive path material in audit events or generic errors.

## 4. Filesystem boundary and safe I/O requirements

The existing `authorizePath()` is a preflight lexical/realpath check and explicitly does not eliminate TOCTOU races. It is insufficient as the final security boundary for a file open. The current path-operation schema also lacks `inspect`, so `fs_stat` needs a separately named metadata-read action rather than being silently mapped to a broader permission.

Before enabling any filesystem tool, the Windows adapter must:

- Reject relative paths, traversal, device paths, UNC paths, alternate data streams, reserved names and unsupported path forms.
- Canonicalize the configured root and candidate, reject reparse points/junction/symlink escapes, and enforce containment using Windows-native handle/final-path identity at the moment of access.
- Open the target without following an unapproved reparse point; verify the opened handle's final path and file identity against the approved root before reading. Do not rely on a prior `realpath()` result alone.
- For directory enumeration/search, apply the same containment and reparse-point policy to every descended directory and entry; do not recurse through reparse points in v1.
- Prevent a path swap between authorization and open. If the implementation cannot verify handle identity and reparse behavior on supported Windows versions, fail closed and do not expose that operation.
- Open read-only, share safely, and never create, truncate, modify attributes, change ACLs, rename or delete a target.
- Reject device/special files and directories where a regular file is required. Handle access-denied, disappeared, locked and concurrently changed files as bounded errors without leaking raw OS details.

## 5. Bounded resource contract

Initial conservative defaults for implementation/testing (not owner-configured roots):

- `fs_list`: maximum 200 entries per response; `offset` is bounded to 10,000; deterministic case-insensitive ordinal ordering with ordinal tie-break; no recursive listing. Pages are fresh enumerations, not a snapshot, so concurrent directory changes may shift later offsets. If more entries exist, return `truncated=true`.
- `fs_search`: literal case-insensitive substring matching on entry names (ordinal comparison); no wildcard, glob, regex or content search. Maximum depth 8, maximum 1,000 visited entries, maximum 100 matches, maximum 10 seconds per call; stop on deadline or cancellation and return explicit truncation metadata.
- `fs_stat`: one target per call.
- `fs_read`: maximum 256 KiB returned per call; default 64 KiB; no automatic continuation or hidden repeated reads.
- `fs_hash`: maximum 10 MiB per file; stream in bounded chunks; no whole-file buffering.
- All tools: maximum 30-second default operation deadline and absolute 90-second D6 ceiling; tool-specific shorter limits apply. Concurrency must be bounded and integrated with the runtime, not left as unused primitives.
- All tool outputs must have a strict byte ceiling below the MCP response limit, with deterministic truncation/error behavior. Never return partial content as if complete.

These are initial engineering limits proposed for this read-only group. They may be reduced during implementation based on measured behavior; increasing them requires a documented reason and review. They do not authorize any OS root or runtime setting.

## 6. Data handling and audit

- Keep file contents and request/result payloads in memory only for the active synchronous call; do not persist or cache them.
- Do not persist search indexes, file snapshots, content hashes as a long-lived inventory, task checkpoints or user file metadata databases.
- Audit only the D5-approved minimized fields: timestamp, tool/action identifier, policy decision, outcome, fixed error code and duration where applicable. Do not audit file contents, search terms, raw arguments, full paths, filenames or returned data.
- Audit write/integrity failure blocks the filesystem operation. Do not silently bypass audit.
- Do not add persistent verbose logging or send filesystem data to a RCommander cloud service; no such service exists.

## 7. Implementation readiness gaps found in current source

These are concrete blockers, not a general audit checklist:

1. `src/mcp-server.ts` currently registers only `system_info`; no filesystem MCP tool exists.
2. `src/security/engine.ts` accepts a `principal` field in its internal request schema. The future MCP adapter must supply a server-owned fixed value; it must never forward a client argument as principal.
3. `SecurityEngine` is not currently wired into the MCP tool adapter. Each new tool must authorize through it and fail closed.
4. `src/security/path-guard.ts` documents that its preflight check does not eliminate TOCTOU races. A Windows handle-safe adapter is a prerequisite.
5. Existing concurrency/rate-limit primitives must be integrated into the read-only runtime path with bounded limits.
6. D5 audit writer is implemented, but actual tool-to-audit wiring and event semantics must be tested end to end before exposure.
7. Existing example configuration has empty profiles/path rules. No roots are selected or authorized by this design.
8. The current path-operation enum has no `inspect` value, while `fs_stat` needs an independently allowlisted metadata-read action. Add it explicitly and update strict schema bounds/tests.
9. The D5 audit schema currently permits only `security-engine` and `approval-broker` as `toolName`; it cannot identify individual MCP read tools. Add a fixed tool identifier field or versioned fixed tool-name set, with strict schema/version handling that preserves verifiable continuity for existing records. Never replace the allowlist with arbitrary caller text.

## 8. Delivery packages and dependencies

| Package | Scope | Exit criteria |
|---|---|---|
| R0 - runtime authorization integration | Fixed server-owned principal; MCP adapter calls SecurityEngine; fail-closed audit; strict per-tool schemas; explicit `inspect` path action; versioned audit tool identity for the five fixed MCP tools; no capability activation | Negative tests prove missing config, wrong principal source, invalid policy and audit failure deny; legacy audit-chain continuity is verified; no client-supplied auth fields |
| R1 - Windows safe filesystem primitive | Handle-safe open, final-path/identity verification, reparse-point policy, read-only handles | Windows tests prove traversal, junction/symlink swaps, root escape, device paths and TOCTOU races are denied; no writes occur |
| R2 - list/stat | `fs_list`, `fs_stat`, pagination/output bounds | Root-bound tests, deterministic output, no recursion for list, strict metadata minimization |
| R3 - bounded read/hash | `fs_read`, `fs_hash` | Encoding/binary/size tests, streaming hash, output ceilings, file-change and cancellation behavior |
| R4 - bounded search | `fs_search` | Depth/entry/result/deadline limits, reparse skip/deny, cancellation and truncation tests |
| R5 - connected-client validation | Controlled ChatGPT + tunnel test with one disposable approved test root and harmless fixture files | All five tools return only fixture data within root; out-of-root and adversarial paths denied; no other capability enabled |

Packages are separately scoped implementation stages. This document does not authorize source changes, tests, configuration edits, root selection, OS capability activation, deployment or a live tunnel restart. Each implementation package requires separate explicit owner authorization. R5 requires a separately agreed test root and controlled validation window; do not inspect arbitrary personal folders as a smoke test.

## 9. Acceptance gate for the first read-only group

The group is eligible for a controlled release only when:

- All five tools have strict schemas and documented output semantics.
- The fixed internal principal is assigned server-side; no human identity claim is made.
- Every call passes the actual Security Engine and path policy; no alternate direct path reaches filesystem I/O.
- Windows handle-level containment/reparse protection passes adversarial tests on supported Windows versions.
- All reads are strictly bounded, cancellable, synchronous and no-replay.
- Audit is minimized and fail-closed; no payload/content/path leakage appears in audit, logs or errors.
- Tests demonstrate no writes, deletes, process launches, network access, secret access or desktop actions.
- A controlled ChatGPT tunnel test uses only an owner-selected disposable fixture root. All six capability flags remain false except the minimum filesystem read-only category when explicitly enabled in ChatGPT settings.
- The owner separately approves the final exact root(s), tool list and capability enablement before any real user data is accessible.

## 10. Explicit non-goals

No OAuth/OIDC provider, RCommander account, Relay, identity broker, local consent UI, local capability selector, filesystem writes, command execution, secret access, process management, desktop automation, Git tools, background tasks, MCP Tasks, persistent indexing, cloud storage, telemetry or npm publication.

## R2 implementation update - 2026-12-06

**IMPLEMENTED LOCALLY; no commit, push, deployment or live Host/tunnel restart.** Added MCP tools `fs_list` and `fs_search` directly to the local Host without Security Engine authorization, artificial server principal, OAuth or local consent prompts. Both use the existing synchronous bounded-operation lifecycle and strict Zod input schemas.

- `fs_list`: one directory, offset 0-10,000, limit 1-200 (default 100), deterministic case-insensitive ordinal name ordering, metadata only, no recursion.
- `fs_search`: literal case-insensitive substring matching on names only; no glob, regex or content search; max depth 8, 1,000 visited entries, 100 matches and 10-second deadline; relative paths only.
- Both skip symbolic-link entries and return bounded fixed error codes. Tests exercise pagination, metadata minimization, literal recursive search, invalid paths/bounds, and root containment.
- **No filesystem roots are configured** (`CONFIGURED_FILESYSTEM_ROOTS` is an immutable empty list). Therefore every live MCP `fs_list`/`fs_search` call currently returns `FILESYSTEM_ROOTS_NOT_CONFIGURED` before filesystem I/O. No personal folders were inspected and no root was added. The filesystem capability flag remains `false`.
- R2 tool registration and fail-closed behavior are verified through the stdio smoke client; loopback HTTP tests verify the same tool surface and denial behavior. This does not activate filesystem access or prove Windows handle-level TOCTOU/reparse-point safety. Actual root activation remains separate and is not part of R2.
- Validation: typecheck passed; full suite passed (17 files / 120 tests; 2 files / 2 tests skipped); build and stdio smoke passed; `git diff --check` passed.

**R2 scope clarification:** this owner-directed `fs_list` + `fs_search` package supersedes the historical R0-R5 package table above (which placed `fs_stat` in R2 and `fs_search` in R4). Directory enumeration is streamed and bounded: `fs_list` examines at most `offset + limit + 1` names; `total` is `null` when more entries exist beyond the bounded scan. `fs_search` reads no more than the remaining visit budget plus one entry per directory to detect truncation. After this final bounded-enumeration refinement, the focused filesystem suite passed (5/5), typecheck/build/stdio smoke passed, and `git diff --check` passed. The earlier full-suite run passed 120 tests with 2 skipped before this final refinement; a full-suite rerun after the refinement was not recorded as complete.
## Superseding owner decision ZM-017 - 2026-12-06

The earlier first-read-only-toolset/root-allowlist plan below is superseded by owner-approved ZM-017 in `docs/DECISION_LOG.md`. RCommander launch + trusted ChatGPT connection grants the AI full local filesystem, PowerShell/command, process and PC-resource capabilities available to the launching Windows account. No per-directory root configuration, Security Engine authorization, server principal, OAuth or local consent prompt is required. Windows ACL/UAC and the actual process token remain the privilege boundary. Existing R0-R5 package sequencing and any read-only-only or allowlisted-root statements below are historical and must not be treated as current policy. Current code is not yet fully capable: `fs_list` and `fs_search` still use the empty roots list until the filesystem adapter is updated; write tools, PowerShell, process and resource tools remain unimplemented.

## ZM-017 implementation update - 2026-12-06

The current implementation replaces configured filesystem roots with direct absolute-path access under the Host process token for s_list and s_search, and adds powershell_execute using powershell.exe. These tools do not elevate or bypass Windows access controls. PowerShell provides the universal route for file mutations, process control and system-resource tasks; dedicated MCP wrappers may be added later for ergonomics. The historical read-only-toolset name and R0-R5 plan below are superseded by ZM-017.
