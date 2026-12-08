# MCP Tool Catalog - current implementation contract

**Architecture authority:** Owner-approved ZM-017 in `docs/DECISION_LOG.md`. RCommander executes locally as the Windows account that launched the Host. Windows permissions are the access boundary. No local consent/Allow-Deny flow, artificial principal, OAuth layer, Security Engine authorization or configured filesystem-root allowlist is used in the MCP execution path.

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
| `resource_cpu` | Implemented / live tunnel verified | Processor metadata, core/logical counts and load snapshot. |
| `resource_memory` | Implemented / live tunnel verified | Physical and virtual memory totals, availability and utilization. |
| `resource_storage` | Implemented / live tunnel verified | Physical disks and volumes; capacity, free space and health metadata. |
| `resource_network_interfaces` | Implemented / live tunnel verified | Bounded adapter inventory with IP/DNS configuration. |
| `resource_network_connections` | Implemented / live tunnel verified | Bounded TCP/UDP endpoint inventory with owning process IDs. |
| `service_list` | Implemented / live tunnel verified | Bounded service inventory and state/start mode. |
| `service_details` | Implemented / live tunnel verified | Exact service inspection and dependencies. |
| `service_control` | Live tunnel verified; Stop/Restart transition pending | No-op start and protected-service guard passed; real state transitions await a disposable service fixture. |
| `environment_list` | Implemented / live tunnel verified | Process/user/machine variables; secret-like names redacted. |
| `environment_get` | Implemented / live tunnel verified | Exact variable lookup; secret-like names redacted. |
| `environment_set` | Implemented / live tunnel verified | Exact variable set in process/user/machine scope; value never echoed. |
| `environment_delete` | Implemented / live tunnel verified | Exact variable deletion in process/user/machine scope. |
| `system_config` | Implemented / live tunnel verified | Non-sensitive OS, hardware, uptime, time-zone and account snapshot. |

## Current acceptance evidence

All original fifteen tools were discovered in the refreshed ChatGPT connection and invoked through the live Secure MCP Tunnel on 2026-12-06. Stage 4 adds thirteen resource tools; all schemas were refreshed and all thirteen tools were invoked through the live ChatGPT Secure MCP Tunnel connection. Filesystem acceptance used a disposable temporary file and checked create/read/stat/hash/move/delete plus absence after deletion. PowerShell acceptance checked command execution and exit-code propagation. Process acceptance listed and inspected processes, launched a disposable child Node process, terminated it by PID + creation time, waited for exit, and verified caller-process protection. The Host remained healthy throughout. After Stage 4 additions, full `npm test` passed 133 tests with 2 skipped (20 files passed, 2 skipped); typecheck, build and 28-tool SDK stdio smoke also passed.

## Later dedicated interfaces

Process/application tools are implemented: `process_list`, `process_details`, `process_start`, `process_wait` and `process_terminate`. No durable queue or automatic replay exists. Stage 4 is implemented and live accepted with thirteen typed resource tools. Stage 5 base Git/development tools are implemented and live accepted. Installed Tools Discovery remains a separate extension deferred until after Package & Module Management. PowerShell remains the universal interface for other Windows operations. Development tools: Git status/diff/log/branches and project checks. PowerShell remains the universal interface for operations not yet covered by dedicated tools.

## Common behavior

- Strict Zod schemas; reject unknown fields and malformed paths/arguments.
- Run as the Host process account; respect Windows ACL/UAC; never silently elevate.
- Bound request size, output size, file I/O and elapsed time.
- Mutations must distinguish confirmed completion from unknown outcome. No automatic replay after timeout/disconnect.
- No raw file contents, scripts, secrets or complete request payloads in logs.
- Never use implicit add-all or destructive Git operations as a default workflow.
- Tool descriptions are not authorization gates; ChatGPT plugin settings are the capability-category controls.


## Stage 4 live acceptance update (2026-12-06)

All thirteen Stage 4 tools were invoked through the refreshed ChatGPT Secure MCP Tunnel connection. UTF-8 PowerShell output preserves Russian/Unicode adapter, service and OS strings. Process/User/Machine environment round-trips and secret redaction passed; protected-service error mapping is stable. No real service transition was executed. See docs/specifications/STAGE4_WINDOWS_RESOURCES.md for evidence and limitations.

## Stage 5 design baseline

The thirteen Stage 5 Git/development tools are implemented and live accepted. Installed Tools Discovery is a separate extension deferred until after Package & Module Management.











## Stage 5 tool status

| Tool | Status | Contract |
|---|---|---|
| git_status | Implemented / live accepted | Branch and porcelain-v2 working-tree status for one exact repository root. |
| git_diff | Implemented / live accepted | Bounded staged/unstaged diff; no external diff or textconv. |
| git_log | Implemented / live accepted | Bounded commit history. |
| git_branch_list | Implemented / live accepted | Local branch inventory and current branch. |
| git_branch_create | Implemented / live accepted | Create one local branch. |
| git_branch_switch | Implemented / live accepted | Switch without stash or discard. |
| git_branch_delete | Implemented / live accepted | Non-force merged branch deletion only. |
| git_stage | Implemented / live accepted | Explicitly selected repository-relative file paths only. |
| git_unstage | Implemented / live accepted | Unstage explicitly selected paths only. |
| git_commit | Implemented / live accepted | Commit current index only; no implicit staging or push. |
| dev_environment | Implemented / live accepted | Node/npm/Git/PowerShell versions and paths. |
| dev_project_scripts | Implemented / live accepted | Read-only package.json script inventory. |
| dev_run_script | Implemented / live accepted | Exact declared npm script; 90-second bound. |

## Package & Module Management - initial implementation

| Tool | Status | Contract |
|---|---|---|
| package_manager_discover | Implemented locally / live acceptance pending | Detect active Node/npm and installed npm, Chocolatey, winget, scoop, corepack, pnpm and yarn; non-npm/Chocolatey adapters are discovery-only. |
| npm_package_list | Implemented locally / live acceptance pending | Read-only local project or user-global dependency inventory. |
| npm_package_install | Implemented locally / live acceptance pending | Install explicit registry package specs; project/global scope; lifecycle scripts disabled by default. |
| npm_package_remove | Implemented locally / live acceptance pending | Remove explicit packages; lifecycle scripts disabled by default. |
| npm_package_update | Implemented locally / live acceptance pending | Update explicitly named packages only; no update-all. |
| npm_package_outdated | Implemented locally / live acceptance pending | Read-only outdated-package query; may contact configured registry. |
| choco_package_list | Implemented locally / live acceptance pending | Read-only local installed-package inventory. |
| choco_package_install | Implemented locally / live acceptance pending | Install one exact Chocolatey package ID and optional version; no elevation or arbitrary arguments. |
| choco_package_upgrade | Implemented locally / live acceptance pending | Upgrade explicitly named Chocolatey packages only. |
| choco_package_uninstall | Implemented locally / live acceptance pending | Uninstall one exact package; protects Chocolatey and active Node runtime. |

See docs/specifications/PACKAGE_MODULE_MANAGEMENT.md for safety, package-spec validation, lifecycle-script behavior, environment observations and acceptance boundaries. Initial local validation: typecheck, package-management tests and 51-tool SDK smoke passed. Live tunnel acceptance and real Chocolatey mutation transitions remain pending.


## Stage 7 — Desktop Adapter (implementation in progress)

The seven typed desktop tools are implemented locally in `src/desktop.ts`: `desktop_monitors`, `desktop_windows`, `desktop_screenshot`, `desktop_window_focus`, `desktop_window_control`, `desktop_mouse` and `desktop_keyboard`. Native Windows calls are isolated in a request-scoped PowerShell child using Windows Forms and User32. Every operation checks that the Host is in an interactive non-zero session and the current input desktop is `Default`.

Input is bounded to one action per call. Keyboard names are allowlisted; Windows-key and Ctrl+Alt+Delete chords are rejected; held keys are released in a finally path. Text entry uses SendInput Unicode events. Mouse coordinates are checked against the virtual desktop. Window mutations revalidate HWND, PID, process creation identity and session. Screenshots are explicit-request only, JPEG, at most 1280×720, and are returned as MCP image content without creating files. No hooks, clipboard reads, key capture, background polling, secure-desktop interaction or elevation.

Local typecheck/build and desktop validation unit tests are the first acceptance layer. Live MCP acceptance remains pending until the rebuilt Host registers the seven tools and read-only discovery/screenshot plus disposable-window input tests are invoked through the Secure MCP Tunnel. Stage 7 must be fully accepted before Stage 6 begins.


## MCP Server Manager tools

| Tool | Status | Contract |
|---|---|---|
| mcp_server_list | Implemented locally | List configured servers, enabled state, transport and live connection state; secret values never returned. |
| mcp_server_configure | Implemented locally | Atomic versioned mcp.json update; strict stdio/Streamable HTTP schema; new servers disabled. |
| mcp_server_enable | Implemented locally | Enable one stopped configured server for the next Host startup; does not launch it immediately in an already-running Host. |
| mcp_server_disable | Implemented locally | Disable one stopped server; running server must be stopped first. |
| mcp_server_remove | Implemented locally | Remove one stopped server configuration entry. |
| mcp_server_start | Implemented locally | Explicitly launch one enabled upstream and discover its tools. |
| mcp_server_stop | Implemented locally | Close one managed upstream and wait for exact stdio PID + creation-time identity. |
| mcp_server_restart | Implemented locally | Controlled stop and explicit restart. |
| mcp_server_status | Implemented locally | Transport health and process identity. |
| mcp_server_refresh | Implemented locally | Refresh upstream tool discovery and proxy registrations. |
| mcp_server_tools_list | Implemented locally | List upstream tools, schemas and namespaced proxy names. |
| mcp_server_tool_call | Implemented locally | Stable static gateway to invoke a running upstream tool by server ID, original tool name and JSON arguments. |
| mcp_<serverId>__<toolName> | Dynamic / implementation present | Proxy a discovered upstream tool with per-instance active-state check. |

**Host lifecycle:** new entries default to disabled. On Host startup, all entries with enabled=true are started independently; disabled entries are skipped and one failure does not block other servers. Enabling an entry while Host is already running only persists the flag; use mcp_server_start for immediate launch. Host shutdown closes managed upstreams, and a normal RCommander restart starts enabled entries again from mcp.json. This does not install/update packages or create an OS service, scheduled task or OS startup entry.

## Global Prompts & Skills tools

| Tool | Status | Contract |
|---|---|---|
| prompt_list / prompt_get | Implemented locally | List prompt metadata or read a prompt's Markdown body. |
| prompt_create / prompt_update | Implemented locally | Create/update prompt metadata and bounded Markdown body. |
| prompt_set_enabled | Implemented locally | Enable or disable one prompt; new prompts default disabled. |
| prompt_delete | Implemented locally | Delete exact prompt record and catalog entry. |
| skill_list / skill_get | Implemented locally | List Skill metadata or read SKILL.md body without frontmatter. |
| skill_create / skill_update | Implemented locally | Create/update metadata and SKILL.md with generated YAML frontmatter. |
| skill_set_enabled | Implemented locally | Enable or disable one Skill; new Skills default disabled. |
| skill_delete | Implemented locally | Delete exact Skill manifest, SKILL.md and catalog entry. |
| ai_context_adapter_list | Implemented locally | List OpenAI Responses, Anthropic Messages, Google Gemini and generic MCP adapters. |
| ai_context_render | Implemented locally | Render selected enabled prompts/Skills with source/version metadata. |

Manager and Prompts & Skills tool registration is covered by the expanded MCP SDK smoke. Full live acceptance requires refreshed ChatGPT registry and representative upstream tool calls for Sequential Thinking, Serena and Context7. Cursor configuration import/export remains excluded.
