# MCP Tool Catalog ? current implementation contract

**Architecture authority:** Owner-approved ZM-017 in `docs/DECISION_LOG.md`. Zone MCP executes locally as the Windows account that launched the Host. Windows permissions are the access boundary. No local consent/Allow-Deny flow, artificial principal, OAuth layer, Security Engine authorization or configured filesystem-root allowlist is used in the MCP execution path.

## Registered tools

| Tool | Status | Contract |
|---|---|---|
| `system_info` | Implemented / live verified | Non-sensitive service/version/capability status. |
| `fs_list` | Implemented / tested | Absolute directory path; bounded offset/limit; metadata only; no recursion; skips symbolic links. |
| `fs_search` | Implemented / tested | Absolute root and literal case-insensitive name substring; bounded depth/visits/results/time; no content search; skips symbolic links. |
| `powershell_execute` | Implemented / tested | PowerShell script under Host account; bounded script/output/deadline; no elevation; mutation timeout may be `OUTCOME_UNKNOWN`. |
| `fs_read` | Planned next | Bounded file read; text/encoding and byte limits explicit. |
| `fs_write` | Planned next | UTF-8 write; create-new by default; explicit overwrite option; bounded payload. |
| `fs_stat` | Planned next | File/directory metadata without content or security descriptor dump. |
| `fs_move` | Planned next | Explicit source/destination; no implicit overwrite. |
| `fs_delete` | Planned next | Explicit exact path; directory recursion must be explicit. |
| `fs_hash` | Planned next | Streaming SHA-256; bounded bytes; no content returned. |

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
