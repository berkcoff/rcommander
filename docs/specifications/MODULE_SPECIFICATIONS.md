# Module Specifications ? current direction

## 1. MCP Host / server adapter
Owns MCP SDK initialization, typed tool registration, stdio transport lifecycle and request cancellation/deadlines. Tool handlers call domain modules directly. The Host runs under the launching Windows account. The Security Engine is not an authorization dependency in the MCP call path.

## 2. Filesystem
Current: all eight filesystem tools are implemented and registered: fs_list, fs_search, fs_read, fs_write, fs_stat, fs_move, fs_delete, fs_hash. Read-only enumeration/search are bounded and skip symbolic links. Text reads/writes are UTF-8 and bounded; writes create by default and only overwrite explicitly. Moves never overwrite implicitly. Non-empty directory deletion requires recursive=true. Hashing is streaming SHA-256 with a 64 MiB maximum. Mutations use safe temporary-file cleanup and report unknown outcomes when interrupted after a side effect may have started. All operations execute under the Host Windows account and respect OS permissions; no configured root allowlist or local consent prompt.

## 3. PowerShell / command execution
Current: `powershell_execute` in `src/powershell.ts`; executes through `powershell.exe` under the Host account, bounded script length/output and 90-second maximum. It is the universal route for Windows functionality not yet covered by dedicated tools. No elevation or separate command authorization layer.

## 4. Process management ? planned
Dedicated process listing/details, launch and termination. Identify targets robustly (PID plus creation time where available); bound output and deadlines; do not imply durable task management. Termination must target an exact process and must not silently terminate the Zone MCP Host or tunnel client as a side effect.

## 5. Windows resources ? planned
Read and manage CPU/memory/storage/network/service/environment/system settings using available Windows APIs or PowerShell. Every operation remains subject to the Host account's Windows permissions and bounded execution.

## 6. Development workflows ? planned
Git status/diff/log/branches and project check execution. Preserve user changes and untracked artifacts. Stage exact paths only; no implicit add-all, hard reset, force push or cleanup of untracked files.

## 7. Lifecycle and operations
Host operation lifecycle provides deadlines, cooperative cancellation, bounded shutdown and unknown-outcome semantics. No durable background queue, automatic replay, service installation, scheduled task or startup persistence in v1 without separate approval.

## 8. Security Engine ? legacy / not in MCP path
Existing Security Engine source may remain for historical or independent use, but it must not be wired into MCP tool authorization. It does not supply a server principal, local consent prompts, root allowlists or a second capability toggle.

## 9. Installation and operations ? planned
Unified Windows Launcher, dependency preflight, setup/diagnostics, tunnel-client health/lifecycle and safe upgrade/uninstall. Preserve user data and external tunnel-client artifacts; do not silently remove credentials or install persistence.
