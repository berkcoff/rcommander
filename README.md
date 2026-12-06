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

The current Host registers 83 native tools before any dynamically aggregated upstream tools:

- System diagnostics and health.
- Filesystem listing, search, read, write, stat, move, delete and hashing.
- Bounded PowerShell command execution.
- Process listing, details, start, wait and termination.
- Windows CPU, memory, storage, network, service, environment and system-resource inspection/control.
- Git status, diff, log, branch operations, explicit staging/unstaging, commits and project script workflows.
- npm and Chocolatey package/module discovery and guarded package operations.
- Desktop monitor/window inspection, screenshots, foreground focus, bounded window control, mouse and keyboard actions.
- MCP Server Manager: mcp.json, stdio and Streamable HTTP upstream configuration/lifecycle, tool discovery and namespaced tool aggregation.
- Global Prompts & Skills: protected prompt/Skill catalogs, Markdown and SKILL.md, metadata, enable/disable, CRUD and AI-client formatting adapters for OpenAI Responses, Anthropic Messages, Google Gemini and generic MCP.

The authoritative tool schemas and safety contracts are maintained in `docs/specifications/MCP_TOOL_CATALOG.md` and the linked stage specifications.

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
