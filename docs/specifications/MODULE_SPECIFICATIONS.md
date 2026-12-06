# Module Specifications ? current direction

## 1. MCP Host / server adapter
Owns MCP SDK initialization, typed tool registration, stdio transport lifecycle and request cancellation/deadlines. Tool handlers call domain modules directly. The Host runs under the launching Windows account. The Security Engine is not an authorization dependency in the MCP call path.

## 2. Filesystem
Current: all eight filesystem tools are implemented and registered: fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash. Read-only enumeration/search are bounded and skip symbolic links. Text reads/writes are UTF-8 and bounded; writes create by default and only overwrite explicitly. Moves never overwrite implicitly. Non-empty directory deletion requires recursive=true. Hashing is streaming SHA-256 with a 64 MiB maximum. Mutations use safe temporary-file cleanup and report unknown outcomes when interrupted after a side effect may have started. All operations execute under the Host Windows account and respect OS permissions; no configured root allowlist or local consent prompt.

## 3. PowerShell / command execution
Current: `powershell_execute` in `src/powershell.ts`; executes through `powershell.exe` under the Host account, bounded script length/output and 90-second maximum. It is the universal route for Windows functionality not yet covered by dedicated tools. No elevation or separate command authorization layer.

## 4. Process management — implemented
`src/processes.ts` provides `process_list`, `process_details`, `process_start`, `process_wait` and `process_terminate`. Process identity is PID plus Windows creation time; list output is capped at 200 and omits command lines; details include executable path, working-set memory and CPU time. Launch requires an absolute existing `.exe`, passes an argument array directly to `spawn` with `shell:false`, and does not elevate or replace the inherited environment. Wait is bounded to 25 seconds and is request-scoped (no durable task queue). Termination requires the matching creation-time token, is graceful by default, and only uses force when explicitly requested. The Host PID, its direct parent Tunnel Client PID, and a process named `tunnel-client.exe` are protected. All calls use operation deadlines/cancellation and report unknown outcomes after an interrupted mutation. Windows ACL/UAC remain authoritative.

## 5. Windows resources — Stage 4 in progress
Stage 4 scope and acceptance contract: docs/specifications/STAGE4_WINDOWS_RESOURCES.md. Implemented locally: CPU/memory telemetry; physical/logical storage and free space; network interfaces and active connections; Windows service discovery/inspection and exact-service start/stop/restart; process/user/machine environment inventory, redacted lookup, set and delete; non-sensitive system configuration snapshot. All operations run as the Host Windows account, respect ACL/UAC, use bounded inputs/outputs/deadlines and accurate outcome reporting. All 13 new schemas passed Windows resource tests and 28-tool stdio smoke; live ChatGPT tunnel acceptance is pending. No local consent layer, elevation bypass, service installation, scheduled task, startup persistence or external Tunnel Client lifecycle changes.

## 6. Development workflows ? planned
Git status/diff/log/branches and project check execution. Preserve user changes and untracked artifacts. Stage exact paths only; no implicit add-all, hard reset, force push or cleanup of untracked files.

## 7. Lifecycle and operations
Host operation lifecycle provides deadlines, cooperative cancellation, bounded shutdown and unknown-outcome semantics. No durable background queue, automatic replay, service installation, scheduled task or startup persistence in v1 without separate approval.

## 8. Security Engine ? legacy / not in MCP path
Existing Security Engine source may remain for historical or independent use, but it must not be wired into MCP tool authorization. It does not supply a server principal, local consent prompts, root allowlists or a second capability toggle.

## 9. Installation and operations ? planned
Unified Windows Launcher, dependency preflight, setup/diagnostics, tunnel-client health/lifecycle and safe upgrade/uninstall. Preserve user data and external tunnel-client artifacts; do not silently remove credentials or install persistence.
