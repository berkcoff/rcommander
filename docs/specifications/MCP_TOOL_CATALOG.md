# MCP Tool Catalog ? current implementation contract

**Architecture authority:** Owner-approved ZM-017 in `docs/DECISION_LOG.md`. Zone MCP executes locally as the Windows account that launched the Host. Windows permissions are the access boundary. No local consent/Allow-Deny flow, artificial principal, OAuth layer, Security Engine authorization or configured filesystem-root allowlist is used in the MCP execution path.

## Registered tools

| Tool | Status | Contract |
|---|---|---|
| `system_info` | Implemented / live verified | Non-sensitive service/version/capability status. |
| `fs_list` | Implemented / tested | Absolute directory path; bounded offset/limit; metadata only; no recursion; skips symbolic links. |
| `fs_search` | Implemented / tested | Absolute root and literal case-insensitive name substring; bounded depth/visits/results/time; no content search; skips symbolic links. |
| `powershell_execute` | Implemented / tested | PowerShell script under Host account; bounded script/output/deadline; no elevation; mutation timeout may be `OUTCOME_UNKNOWN`. |
| `fs_read` | Implemented / live stdio verified | Bounded UTF-8 text read; rejects invalid UTF-8, symlinks and files above the requested byte limit. |
| `fs_write` | Implemented / live stdio verified | Bounded UTF-8 write; create-new by default; explicit overwrite; temporary-file cleanup and unknown-outcome reporting. |
| `fs_stat` | Implemented / live stdio verified | Basic metadata for one path; no contents or security descriptor dump; rejects symbolic links. |
| `fs_move` | Implemented / live stdio verified | Moves one exact path; destination must not exist; interruption after mutation begins may report OUTCOME_UNKNOWN. |
| `fs_delete` | Implemented / live stdio verified | Deletes one exact path; non-empty directory requires recursive=true; interruption after mutation begins may report OUTCOME_UNKNOWN. |
| `fs_hash` | Implemented / live stdio verified | Streaming SHA-256; maximum 64 MiB; returns digest and byte count, never contents. |
| `process_list` | Implemented / live tunnel verified | Bounded process inventory; PID, parent PID, name, executable path and creation-time identity; omits command lines. |
| `process_details` | Implemented / live tunnel verified | Exact PID inspection; executable metadata, creation time, working-set memory and CPU time. |
| `process_start` | Implemented / live tunnel verified | Launches an absolute `.exe` with an argument array and no shell; no environment override or elevation. |
| `process_wait` | Implemented / live tunnel verified | Bounded wait (maximum 25 seconds) for exact PID + creation-time identity; no durable task. |
| `process_terminate` | Implemented / live tunnel verified | Targets exact PID + creation time; graceful by default, force only when explicitly requested; protects Host and direct parent Tunnel Client. |

## Current acceptance evidence

All fifteen registered tools were discovered in the refreshed ChatGPT connection and invoked through the live Secure MCP Tunnel on 2026-12-06. Filesystem acceptance used a disposable temporary file and checked create/read/stat/hash/move/delete plus absence after deletion. PowerShell acceptance checked command execution and exit-code propagation. Process acceptance listed and inspected processes, launched a disposable child Node process, terminated it by PID + creation time, waited for exit, and verified caller-process protection. The Host remained healthy throughout. Local `npm test` passed 128 tests with 2 skipped; typecheck, build and SDK stdio smoke also passed.

## Later dedicated interfaces

Process/application tools are implemented: `process_list`, `process_details`, `process_start`, `process_wait` and `process_terminate`. No durable queue or automatic replay exists. Stage 4 (in progress): Windows resource tools for CPU, memory, storage/free space, network interfaces/connections, services and environment/system configuration. Development tools: Git status/diff/log/branches and project checks. PowerShell remains the universal interface for operations not yet covered by dedicated tools.

## Common behavior

- Strict Zod schemas; reject unknown fields and malformed paths/arguments.
- Run as the Host process account; respect Windows ACL/UAC; never silently elevate.
- Bound request size, output size, file I/O and elapsed time.
- Mutations must distinguish confirmed completion from unknown outcome. No automatic replay after timeout/disconnect.
- No raw file contents, scripts, secrets or complete request payloads in logs.
- Never use implicit add-all or destructive Git operations as a default workflow.
- Tool descriptions are not authorization gates; ChatGPT plugin settings are the capability-category controls.
