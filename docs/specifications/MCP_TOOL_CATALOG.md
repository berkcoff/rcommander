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

## Current acceptance evidence

All ten registered tools were discovered over MCP stdio and invoked against the built Host. Filesystem acceptance uses a disposable temporary directory and checks returned values plus negative cases (duplicate create, destination collision, non-recursive deletion of a non-empty directory, and relative-path rejection). PowerShell acceptance checks stdout and non-zero exit-code propagation. The Host SIGTERM smoke checks clean shutdown and protocol stdout. ChatGPT live tunnel currently exposes system_info in this session; that call confirms the live Host registration list. Other tools were exercised through an MCP SDK stdio client against the same built Host entrypoint.

## Later dedicated interfaces

Process/application tools: list processes, inspect process details, launch and terminate exact processes, and bounded process control. Windows resource tools: CPU, memory, storage, network, services and environment/system configuration. Development tools: Git status/diff/log/branches and project checks. PowerShell remains the universal interface for operations not yet covered by dedicated tools.

## Common behavior

- Strict Zod schemas; reject unknown fields and malformed paths/arguments.
- Run as the Host process account; respect Windows ACL/UAC; never silently elevate.
- Bound request size, output size, file I/O and elapsed time.
- Mutations must distinguish confirmed completion from unknown outcome. No automatic replay after timeout/disconnect.
- No raw file contents, scripts, secrets or complete request payloads in logs.
- Never use implicit add-all or destructive Git operations as a default workflow.
- Tool descriptions are not authorization gates; ChatGPT plugin settings are the capability-category controls.
