# Module Specifications — current direction

## 1. MCP Host / server adapter
Owns MCP SDK initialization, typed tool registration, stdio transport lifecycle and request cancellation/deadlines. Tool handlers call domain modules directly. The Host runs under the launching Windows account. The Security Engine is not an authorization dependency in the MCP call path.

## 2. Filesystem
Current: all eight filesystem tools are implemented and registered: fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash. Read-only enumeration/search are bounded and skip symbolic links. Text reads/writes are UTF-8 and bounded; writes create by default and only overwrite explicitly. Moves never overwrite implicitly. Non-empty directory deletion requires recursive=true. Hashing is streaming SHA-256 with a 64 MiB maximum. Mutations use safe temporary-file cleanup and report unknown outcomes when interrupted after a side effect may have started. All operations execute under the Host Windows account and respect OS permissions; no configured root allowlist or local consent prompt.

## 3. PowerShell / command execution
Current: powershell_execute in src/powershell.ts; executes through powershell.exe under the Host account, bounded script length/output and 90-second maximum. It is the universal route for Windows functionality not yet covered by dedicated tools. No elevation or separate command authorization layer.

## 4. Process management — implemented
src/processes.ts provides process_list, process_details, process_start, process_wait and process_terminate. Process identity is PID plus Windows creation time; list output is capped at 200 and omits command lines; details include executable path, working-set memory and CPU time. Launch requires an absolute existing .exe, passes an argument array directly to spawn with shell:false, and does not elevate or replace the inherited environment. Wait is bounded to 25 seconds and is request-scoped (no durable task queue). Termination requires the matching creation-time token, is graceful by default, and only uses force when explicitly requested. The Host PID, its direct parent Tunnel Client PID, and a process named tunnel-client.exe are protected. All calls use operation deadlines/cancellation and report unknown outcomes after an interrupted mutation. Windows ACL/UAC remain authoritative.

## 5. Windows resources — Stage 4 complete / live accepted
src/resources.ts provides the thirteen Stage 4 tools. Scope, evidence and remaining live limitations are documented in docs/specifications/STAGE4_WINDOWS_RESOURCES.md. CPU, memory, storage, network interfaces/connections, services, process/user/machine environment variables and system configuration were invoked through the live ChatGPT Secure MCP Tunnel. PowerShell child output explicitly uses UTF-8; Unicode strings are preserved. Secret-like environment values are redacted. Temporary environment mutation round-trips passed for all three scopes. Service no-op start and protected-service rejection passed; real Stop/Restart transitions remain pending until a disposable service fixture is available. All operations run as the Host account, respect ACL/UAC and use bounded inputs/outputs/deadlines.

## 6. Git and development workflows — Stage 5 in progress
src/development.ts and src/development-tools.ts implement thirteen tools: git_status, git_diff, git_log, git_branch_list, git_branch_create, git_branch_switch, git_branch_delete, git_stage, git_unstage, git_commit, dev_environment, dev_project_scripts and dev_run_script. Repository paths must be absolute repository roots. Git output is bounded; diff disables external diff/textconv. Staging and unstaging require explicit repository-relative file paths; directories and add-all shortcuts are rejected. Commits use only the existing index and never stage implicitly. Branch deletion is non-force and refuses the current/unmerged branch; switching never stashes or discards changes. npm script discovery is read-only; execution is limited to an exact package.json script name and runs through the local npm CLI under the Host account, with a 90-second deadline. Full Stage 5 live acceptance is pending refreshed ChatGPT tool schemas and tunnel invocation.

## 7. Lifecycle and operations
Host operation lifecycle provides deadlines, cooperative cancellation, bounded shutdown and unknown-outcome semantics. No durable background queue, automatic replay, service installation, scheduled task or startup persistence in v1 without separate approval.

## 8. Security Engine — legacy / not in MCP path
Existing Security Engine source may remain for historical or independent use, but it must not be wired into MCP tool authorization. It does not supply a server principal, local consent prompts, root allowlists or a second capability toggle.

## 9. Installation and operations — Stage 6 planned
Unified Windows Launcher, dependency preflight, setup/diagnostics, tunnel-client health/lifecycle and safe upgrade/uninstall. Preserve user data and external tunnel-client artifacts; do not silently remove credentials or install persistence.

## 10. Desktop input automation — Stage 7 owner-requested future direction
Dedicated Windows Desktop Adapter for interactive-session screen/monitor discovery, screenshots, mouse movement/buttons/drag/scroll, keyboard key down/up/chords/text entry and window focus/management. Must not implement hidden keylogging, background surveillance, UAC bypass or lock-screen bypass. Not implemented.
