# Zone MCP

Local, policy-governed Model Context Protocol (MCP) server for Windows. Zone MCP runs under the Windows account that launches it and exposes only the capabilities registered and enabled by the connected ChatGPT plugin settings, subject to local validation and safety limits.

> **Development status:** public GitHub repository; private, unpublished npm package. Version 0.2.0. Windows 10/11 and Node.js 20+ are the intended runtime baseline. Stage 6 implementation is in progress; the current live validation was performed on the project owner's Windows environment.

## Install model

Zone MCP is distributed as a Node.js package. During this private development phase, install it from a local checkout or a private package source when one is configured. It is not published to the public npm registry.

From a local checkout:

```powershell
npm install
npm run build
npm pack --pack-destination $env:TEMP
$package = Join-Path $env:TEMP 'zone-mcp-0.2.0.tgz'
npm install --global --allow-scripts=file:$package $package
zone-mcp.cmd --help
zone-mcp.cmd tunnel doctor
```

To remove the globally linked local package:

```powershell
npm uninstall --global zone-mcp
```

The global package command is registered by the `bin` entry in `package.json`. A global install runs a bounded `postinstall` step that creates `%USERPROFILE%\ZoneMCP\Start-ZoneMCP.ps1`; local installs do not create user files. The launcher is created only when the installed CLI exposes the production `start` command, and existing or user-modified files are never overwritten. The hook performs no network access and does not download Tunnel Client. On npm versions that gate lifecycle scripts, explicitly allow only this package's install script (for a local tarball, use `--allow-scripts=file:<exact-tarball-path>`). Node.js 20 or newer is required. The package is Windows-specific and depends on Windows APIs for desktop and system operations.

The package metadata deliberately retains `"private": true`. Do not run `npm publish`; public or private-registry publication is not currently authorized. The local package can still be installed from a directory using npm.

## Quick start

```powershell
zone-mcp.cmd --help
zone-mcp.cmd --version
zone-mcp.cmd storage status
zone-mcp.cmd tunnel install
zone-mcp.cmd tunnel doctor
zone-mcp.cmd start
zone-mcp.cmd tunnel status
```

- In PowerShell, use the `zone-mcp.cmd` shim for CLI commands; the generated npm `zone-mcp.ps1` shim may exit the current PowerShell session. The user launcher calls the `.cmd` shim safely.
- `doctor` performs read-only environment and readiness diagnostics.
- `storage init` creates the protected per-user data root and managed directories. `storage status` verifies them.
- `tunnel doctor` validates the managed Tunnel Client binary, profile and Credential Manager reference.
- `start`, `stop` and `restart` control the production stdio Host through the managed Tunnel Client.
- `tunnel status` verifies the managed process identity; top-level `status` shows overall readiness.
- `setup` remains an optional wizard for the separate diagnostic HTTP Host; it is not required for the production stdio tunnel.
- Capability categories are configured only in the connected ChatGPT plugin settings. Local setup does not duplicate that selector or grant Windows permissions.

## Complete CLI reference

### General

| Command | Purpose | Changes state |
|---|---|---|
| `zone-mcp --help` or `zone-mcp help` | Print complete command reference | No |
| `zone-mcp --version` or `zone-mcp version` | Print package version | No |
| `zone-mcp doctor` | Full readiness diagnostics | No |
| `zone-mcp doctor --json` | Versioned JSON diagnostics | No |
| `zone-mcp status` | Concise readiness summary | No |
| `zone-mcp status --json` | Versioned JSON status | No |
| `zone-mcp start` | Start the production stdio tunnel and MCP Host | Yes |
| `zone-mcp stop` | Gracefully stop the managed Tunnel Client and MCP Host | Yes |
| `zone-mcp restart` | Restart the production stdio tunnel | Yes |
| `zone-mcp tunnel install` | Download and verify the latest official Tunnel Client release | Yes; requires GitHub CLI and a stopped Tunnel Client |
| `zone-mcp tunnel doctor` | Validate Tunnel Client binary, profile and protected credential | No |
| `zone-mcp tunnel status` | Verify managed Tunnel Client PID and process identity | No |
| `zone-mcp tunnel rollback` | Switch to the previous verified Tunnel Client version | Yes; requires a stopped Tunnel Client |
| `zone-mcp setup` | Configure the separate diagnostic HTTP Host | Yes, diagnostic setup data |

### Protected storage

| Command | Purpose | Changes state |
|---|---|---|
| `zone-mcp storage init` | Initialize protected per-user data root and setup journal | Yes |
| `zone-mcp storage status` | Verify storage, ACL and setup journal | No |

### Diagnostic HTTP Host

| Command | Purpose | Changes state |
|---|---|---|
| `zone-mcp host start` | Start the separate diagnostic-only loopback HTTP Host | Yes |
| `zone-mcp host status` | Inspect its supervisor and rendezvous state | No |
| `zone-mcp host stop` | Request its protected shutdown | Yes |

**Important:** these `host` commands manage only the separate diagnostic HTTP Host, which exposes `system_info` only. Production lifecycle is managed by the top-level `start`, `stop` and `restart` commands through the installed Tunnel Client. The diagnostic HTTP endpoint is unauthenticated and must not be exposed through a tunnel or relay.

### Reset and uninstall

| Command | Purpose |
|---|---|
| `zone-mcp uninstall` | Dry-run inventory of Zone MCP-owned data; no deletion |
| `zone-mcp uninstall --confirm` | Delete only verified Zone MCP-owned product data, if all safety checks pass |
| `zone-mcp reset` | Dry-run inventory for reset; no deletion |
| `zone-mcp reset --confirm` | Remove verified Zone MCP-owned data while retaining installed npm package files |
| `zone-mcp uninstall --confirm --delete-runtime-credential` | Additionally delete only the exact Zone MCP runtime credential target |
| `zone-mcp reset --confirm --delete-runtime-credential` | Same separate credential opt-in for reset |

Uninstall/reset first perform a dry-run inventory. Without `--confirm`, no product data or credential is deleted. Credential deletion is a separate explicit opt-in and targets only the Zone MCP credential entry; the credential value is never displayed. Operations are blocked if ownership cannot be verified or the external Tunnel Client is running.

### Options and exit codes

- `-h`, `--help`: print help without initializing user state.
- `--version`: print version.
- `--json`: supported only by `doctor` and `status`.
- `--confirm`: explicit deletion confirmation for `uninstall` and `reset` only.
- `--delete-runtime-credential`: separate credential deletion opt-in; requires `--confirm`.

| Exit code | Meaning |
|---:|---|
| `0` | Success |
| `1` | Diagnostics incomplete or user action required |
| `2` | Operation blocked |
| `64` | Invalid command or arguments |
| `70` | Unexpected internal error |

## MCP tool surface

The live native Zone MCP registry currently exposes **83 native tools**. The inventory below is generated from the registered tool descriptions; exact argument types, limits and validation schemas are exposed by the MCP connection and maintained in the detailed specifications.

### System and filesystem

| Tool | Description |
|---|---|
| `system_info` | Return non-sensitive Zone MCP bootstrap status. No operating-system access is performed. |
| `fs_list` | List one local directory accessible to the Zone MCP Windows process account. Read-only metadata; no file contents are returned. |
| `fs_search` | Search directory and file names within a local directory accessible to the Zone MCP Windows process account. Literal case-insensitive substring only; no content search, glob or regex. |
| `powershell_execute` | Execute a PowerShell script as the Windows account running Zone MCP. Full capabilities are bounded by that account and Windows security. Returns exit code and bounded stdout/stderr. |
| `fs_read` | Read a bounded UTF-8 text file (maximum 256 KiB); binary/invalid UTF-8 is rejected. |
| `fs_write` | Create or overwrite a UTF-8 text file (maximum 256 KiB). Existing files are not overwritten unless overwrite=true. |
| `fs_stat` | Return basic metadata for one local file or directory; does not expose contents or ACL descriptors. |
| `fs_move` | Move or rename one local file/directory. Destination must not already exist. |
| `fs_delete` | Delete one exact local file/directory. Non-empty directories require recursive=true. |
| `fs_hash` | Calculate a streaming SHA-256 digest for one file (maximum 64 MiB); never returns file contents. |

### Process management

| Tool | Description |
|---|---|
| `process_list` | List up to 200 Windows processes. Returns PID, parent PID, name, executable path and creation-time identity; command lines are intentionally omitted. |
| `process_details` | Inspect one exact Windows process by PID. Returns executable metadata, creation-time identity, working-set memory and CPU time; does not return command-line arguments. |
| `process_start` | Launch one exact absolute .exe path with an argument array (no shell). Runs under the Host Windows account; returns PID and creation-time identity when still running. |
| `process_wait` | Wait for an exact PID + creation-time identity to exit, for at most 25 seconds. No persistent task is created. |
| `process_terminate` | Request termination of one exact PID + creation-time identity. Graceful taskkill is default; force=true requests forced termination. Zone MCP Host and its direct parent Tunnel Client are protected. |

### Windows resources, services and environment

| Tool | Description |
|---|---|
| `resource_cpu` | Return bounded Windows CPU metadata and current load telemetry. |
| `resource_memory` | Return physical and virtual memory totals, availability and utilization. |
| `resource_storage` | List physical disks and volumes with capacity, free-space and health metadata; read-only. |
| `resource_network_interfaces` | List Windows network adapters and IP/DNS configuration; read-only and bounded. |
| `resource_network_connections` | List bounded TCP and UDP local/remote endpoints and owning process IDs; read-only. |
| `service_list` | List Windows services with state, start mode and process ID; read-only and bounded. |
| `service_details` | Inspect one exact Windows service by service name; read-only. |
| `environment_list` | List process, user or machine environment variable names and non-sensitive values; secret-like names are redacted. |
| `environment_get` | Read one exact process, user or machine environment variable; secret-like names are redacted. |
| `service_control` | Start, stop or restart one exact Windows service under the Host account; respects Windows service permissions and protects Zone MCP/Tunnel Client. |
| `environment_set` | Set one exact process, user or machine environment variable; value is never returned or logged. |
| `environment_delete` | Delete one exact process, user or machine environment variable. |
| `system_config` | Return non-sensitive Windows OS, hardware, uptime, time-zone and current-account information. |

### Git and development workflows

| Tool | Description |
|---|---|
| `git_status` | Inspect one exact Git repository; returns branch and bounded porcelain-v2 working-tree entries. |
| `git_diff` | Return a bounded Git diff without external diff or textconv; supplied paths are exact repository-relative pathspecs. |
| `git_log` | Read bounded Git commit history with hash, author, date and subject. |
| `git_branch_list` | List local Git branches and identify the current branch. |
| `git_branch_create` | Create one local Git branch without switching to it. |
| `git_branch_switch` | Switch to one local Git branch; fails rather than stashing or discarding local changes. |
| `git_branch_delete` | Delete one merged local branch using non-force Git deletion; refuses the current branch. |
| `git_stage` | Stage only explicitly supplied repository-relative paths. No add-all or implicit staging. |
| `git_unstage` | Unstage only explicitly supplied repository-relative paths; working-tree contents are preserved. |
| `git_commit` | Create a commit from the current Git index only. Does not stage files or push to a remote. |
| `dev_environment` | Return installed Node.js, npm, Git and Windows PowerShell versions and executable paths. |
| `dev_project_scripts` | List exact npm scripts from one project package.json without executing any lifecycle script. |
| `dev_run_script` | Run one exact script name present in project package.json using npm run; bounded to 90 seconds. |

### Package and module management

| Tool | Description |
|---|---|
| `package_manager_discover` | Discover Node.js and installed package managers. Read-only; npm and Chocolatey have management adapters, other detected managers are discovery-only. |
| `npm_package_list` | List dependencies in one project or the user global npm prefix. Read-only; bounded JSON output. |
| `npm_package_install` | Install explicit npm package specs in one project or globally. Lifecycle scripts are disabled by default; allowScripts=true enables package scripts. |
| `npm_package_remove` | Remove explicit npm packages from one project or the user global prefix. Lifecycle scripts are disabled by default. |
| `npm_package_update` | Update only explicitly named npm packages in one project or globally. No update-all operation; lifecycle scripts are disabled by default. |
| `npm_package_outdated` | Check outdated packages in one project or globally. Read-only; may contact the configured npm registry. |
| `choco_package_list` | List locally installed Chocolatey packages. Read-only. |
| `choco_package_install` | Install one exact Chocolatey package ID and optional version. Runs under the Host Windows account; no elevation or arbitrary install arguments. |
| `choco_package_upgrade` | Upgrade only explicitly named Chocolatey package IDs. No upgrade-all operation; runs under the Host Windows account. |
| `choco_package_uninstall` | Uninstall one exact Chocolatey package ID. Protected Chocolatey manager packages and the active Node.js runtime cannot be removed. |

### Windows desktop interaction

| Tool | Description |
|---|---|
| `desktop_monitors` | Enumerate attached displays on the current interactive Windows desktop. |
| `desktop_windows` | Enumerate up to 100 visible top-level windows in the Host session. Includes HWND, PID, process creation identity, title and bounds; no command lines. |
| `desktop_screenshot` | Capture one monitor only on explicit request; returns JPEG up to 1280x720 and creates no files. |
| `desktop_window_focus` | Restore and focus an exact HWND after revalidating PID, process creation identity and session. Windows foreground restrictions apply. |
| `desktop_window_control` | Minimize, maximize, restore or post WM_CLOSE to an exact revalidated window; never force-terminates the process. |
| `desktop_mouse` | Perform one bounded move, click, drag or scroll on the physical virtual desktop. |
| `desktop_keyboard` | Send one allowlisted key, bounded hold, chord or Unicode text to the foreground app. No key capture or persistent key-down state. |

### MCP Server Manager

| Tool | Description |
|---|---|
| `mcp_server_list` | List configured MCP servers, transport, enabled state and live connection status. Secret values are never returned. |
| `mcp_server_configure` | Create or update one MCP server entry in protected mcp.json. New entries default to disabled and are never launched by configuration. |
| `mcp_server_enable` | Enable one configured MCP server for explicit start; does not launch a process. |
| `mcp_server_disable` | Disable one stopped MCP server; does not terminate a running process. |
| `mcp_server_remove` | Remove one stopped MCP server configuration entry. Running servers must be stopped first. |
| `mcp_server_start` | Explicitly start one enabled stdio or Streamable HTTP MCP server and aggregate its tools under mcp_<serverId>__<toolName>. No package is installed automatically. |
| `mcp_server_stop` | Stop one running MCP server through its owned MCP transport; verifies stdio PID + creation-time identity and never force-kills an unverified process. |
| `mcp_server_restart` | Gracefully stop and explicitly restart one enabled MCP server. Does not install or update packages. |
| `mcp_server_status` | Return connection state and stdio process identity for one configured MCP server. |
| `mcp_server_refresh` | Refresh the upstream tool catalog and replace its namespaced proxy tools without restarting the server. |
| `mcp_server_tools_list` | List tools exposed by one running MCP server, including namespaced proxy names and upstream JSON Schemas. |

### Global Prompts, Skills and AI context adapters

| Tool | Description |
|---|---|
| `prompt_list` | List global prompt metadata and enabled state. |
| `prompt_get` | Read one global prompt and its Markdown content. |
| `prompt_create` | Create a disabled-by-default global prompt in protected user storage. |
| `prompt_update` | Update global prompt metadata and Markdown content. |
| `prompt_set_enabled` | Enable or disable one global prompt. |
| `prompt_delete` | Delete one global prompt and its content file. |
| `skill_list` | List global Skills metadata and enabled state. |
| `skill_get` | Read one global Skill and its SKILL.md body. |
| `skill_create` | Create a disabled-by-default Skill with SKILL.md frontmatter. |
| `skill_update` | Update Skill metadata and SKILL.md content. |
| `skill_set_enabled` | Enable or disable one global Skill. |
| `skill_delete` | Delete one Skill, its manifest and SKILL.md. |
| `ai_context_adapter_list` | List supported prompt and Skill output adapters. No client configuration is imported or exported. |
| `ai_context_render` | Render enabled global prompts and Skills for OpenAI Responses, Anthropic Messages, Google Gemini or generic MCP consumers. Cursor configuration import/export is not supported. |

### Dynamically discovered upstream tools

When an external MCP server is explicitly configured, enabled and started through MCP Server Manager, its discovered tools are exposed under the namespaced form `mcp_<serverId>__<toolName>`. These are upstream tools proxied by Zone MCP, not part of the 83 native tools. Their schemas are discovered from the upstream server and can be inspected with `mcp_server_tools_list`. Upstream servers are not installed or started automatically.

### Common execution and safety boundaries

- Native tools run under the Windows account running the Zone MCP Host; Windows ACL/UAC permissions remain authoritative. Zone MCP does not silently elevate privileges.
- Each tool enforces its own typed argument schema, path/command constraints, output and time bounds. Read/write or process-control behavior is described above and in the detailed contracts.
- A mutation interrupted after it may have started can have an unknown outcome. Reconcile the resulting state before retrying; tools do not automatically replay mutations.
- Desktop input and screenshots are explicit, bounded calls. No background screen capture, keyboard hooks, keylogging or persistent input queue is provided.
- Tool availability can depend on the Windows runtime, interactive desktop session, enabled capability categories and configured upstream MCP servers.
- Tool descriptions are documentation, not independent authorization gates. Capability-category settings remain in the connected ChatGPT plugin settings.

For detailed contracts and acceptance evidence, see `docs/specifications/MCP_TOOL_CATALOG.md`, `docs/specifications/PACKAGE_MODULE_MANAGEMENT.md`, `docs/specifications/STAGE7_DESKTOP_ADAPTER.md` and the linked stage specifications.

## Runtime architecture and data ownership

- The npm package contains the CLI, MCP Host entrypoint, compiled runtime and bundled PowerShell scripts; the Tunnel Client binary is installed separately and is not embedded in the npm package.
- All Zone MCP configuration, managed components, process state, cache and logs live under `%LOCALAPPDATA%\ZoneMCP`.
- The active Tunnel Client profile is `%LOCALAPPDATA%\ZoneMCP\config\tunnel-client\zone-mcp-local.yaml`; its API key is a reference to the exact Windows Credential Manager target, never a literal secret.
- The verified Tunnel Client executable is stored under `%LOCALAPPDATA%\ZoneMCP\components\tunnel-client\<version>\windows-amd64\` and selected through `current.json`.
- The per-user launcher is `%USERPROFILE%\ZoneMCP\Start-ZoneMCP.ps1`. Global npm installation creates it idempotently; local project installation does nothing. Existing or user-modified files are preserved.
- npm `postinstall` performs no network access and does not download Tunnel Client. Explicit `zone-mcp tunnel install` uses GitHub CLI to download the latest official Windows AMD64 release, verify Sigstore provenance for the archive/SBOM/licenses/checksum manifest, verify archive SHA-256 and embedded SPDX, then install into the stable versioned directory with per-file hashes. `zone-mcp tunnel rollback` switches to the previous verified version. GitHub CLI is required; the active Tunnel Client must be stopped before install or rollback.
- Updating/reinstalling npm package files must not delete or overwrite the data root, Tunnel Client profile, current version pointer or Windows Credential Manager entry.
- Runtime credentials are read from Windows Credential Manager and passed to the Tunnel Client process environment. The MCP Host immediately removes `CONTROL_PLANE_API_KEY` from its own environment before tools initialize, preventing tool-launched child processes from inheriting it.
- No Zone MCP cloud service or hosted relay is part of the current direct-local architecture.

## Security and operational boundaries

- No Windows service, scheduled task, startup persistence or automatic background launch is installed.
- No privilege elevation or ACL bypass.
- No local owner-consent prompt system; capability category settings belong to ChatGPT plugin settings.
- Strict argument and path validation, allowlists/guardrails, bounded I/O, timeouts, audit minimization and fail-closed behavior are ordinary application safeguards, not a Windows sandbox.
- Screenshots and desktop input are explicit, bounded operations. Keyboard input must target a foreground window whose identity has been verified.
- Never expose the unauthenticated diagnostic HTTP endpoint through the tunnel.
- Do not publish this package. The package is private and under staged development.

## Development

```powershell
npm run typecheck
npm test
npm run build
npm run smoke
npm run check
```

`npm run check` runs typechecking, the test suite, production build and local MCP SDK stdio smoke test.

## Project documentation

- `docs/ROADMAP.md` — stage ordering, status and acceptance evidence.
- `docs/specifications/MCP_TOOL_CATALOG.md` — registered MCP tools.
- `docs/specifications/PACKAGE_MODULE_MANAGEMENT.md` — npm/Chocolatey package tools.
- `docs/specifications/STAGE7_DESKTOP_ADAPTER.md` — Desktop Adapter contract and evidence.
- `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` — direct-local topology.
- `docs/architecture/NODE_MODULE_AND_VSCODE_INTEGRATION_TARGET.md` — reusable Node.js module direction.

## License and publication

The GitHub repository is public. The npm package remains `private: true` and unpublished. Repository visibility does not itself grant a software license; no npm publication or registry distribution is authorized by this change.
## CI and security checks

The repository runs Windows CI checks Node.js 20 runtime compatibility (typecheck/build/smoke/audit) and runs the full test suite on Node.js 22, 24 and 26; Vitest 5 requires Node.js 22.12 or newer. CodeQL scans TypeScript/JavaScript, Dependency Review checks pull requests, and Dependabot updates npm and GitHub Actions dependencies. GitHub Secret Scanning and push protection are enabled. See [SECURITY.md](SECURITY.md) and [the automation specification](docs/SECURITY_AUTOMATION.md).


## MCP Server Manager and Global Prompts & Skills

See docs/specifications/MCP_SERVER_MANAGER.md and docs/specifications/GLOBAL_PROMPTS_SKILLS.md for the full contracts. External MCP servers are explicit opt-in processes; packages are not installed or started automatically. Global prompts and Skills are stored under the protected user data root and are disabled by default. AI-client adapters render provider-specific instruction fragments; they do not call provider APIs or edit client configuration files. Cursor configuration import/export is excluded.
