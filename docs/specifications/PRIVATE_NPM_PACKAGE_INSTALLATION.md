# Private npm package installation contract

**Status:** Stage 6 implementation in progress. Package remains private and unpublished.

## Supported development installation

The package is installed through npm, not through an MSI, standalone EXE installer or custom Windows setup executable.

From the repository root:

```powershell
npm install
npm run build
npm pack --pack-destination $env:TEMP
$package = Join-Path $env:TEMP 'rcommander-0.3.1.tgz'
npm install --global --allow-scripts=file:$package $package
rcommander --help
```

The package's `bin.rcommander` entry maps the command to `dist/cli.js`. npm creates the platform-appropriate command shim. Node.js 20+ is required.

Uninstalling only the npm package:

```powershell
npm uninstall --global rcommander
```

This removes npm-managed package files only. It must not be conflated with `rcommander uninstall`, which is a separately guarded operation for RCommander-owned per-user data and optional credential removal.

## Package boundary

Included in the npm package:
- compiled CLI, MCP Host, tool modules and runtime dependencies;
- runtime PowerShell scripts required by the product;
- README and package-facing documentation.

Kept outside the npm package:
- per-user configuration and setup journal;
- protected audit/state files;
- Windows Credential Manager entries;
- external Tunnel Client executable and its managed version directory;
- user prompts, skills and their metadata;
- the per-user launcher script.

Package update/reinstall must preserve all data outside the npm package directory. The package lifecycle must never silently remove credentials, user data or external Tunnel Client files.

## Canonical user data root

All persistent RCommander-owned settings and data are stored under:

`%USERPROFILE%\.RCommander\`

This includes `config\`, `components\`, `prompts\`, `skills\`, `state\`, `logs\` and `cache\`. The active Tunnel Client executable must not live in a dated `%TEMP%` extraction folder. Windows Credential Manager remains the secret store; configuration contains references only.

## Per-user PowerShell launcher

As part of a successful per-user npm package installation (or an explicit setup repair), create:

`%USERPROFILE%\RCommander\Start-RCommander.ps1`

The npm `postinstall` hook runs only for global installs and performs this bounded local file-creation step only; local installs are no-ops. It does not download Tunnel Client, launch the runtime, contact the network, or create persistence mechanisms. It verifies that the installed CLI advertises the production `start` command before creating the launcher; until then it skips creation rather than leaving a broken entry point. npm 12.2.3 on the acceptance machine blocked the package's postinstall even when invoked with the documented `--allow-scripts=rcommander` and user-level allowScripts setting. The supported fallback is an explicit run of `node <global npm root>/rcommander/scripts/install-user-launcher.mjs` after installation; this was executed successfully and preserves an existing user-modified launcher. No user-level npm allowScripts setting is required or left behind.

This is a user-level PowerShell launcher script (`.ps1`), not a Windows `.lnk` shortcut. It must resolve the installed CLI independently of the current working directory and invoke the supported `rcommander start` command. It must contain no credentials or mutable settings and must not require elevation, services, scheduled tasks, Run-key entries or automatic startup.

Updates may regenerate the script only when it is still the known RCommander-managed version. If the user modified it, preserve the modified file and report the conflict rather than silently overwriting it. Ordinary npm uninstall/update must not remove it. Only explicit RCommander product uninstall may remove it, after ownership/content revalidation.

The script is not a second configuration location; all settings remain under `%USERPROFILE%\.RCommander`.

## Tunnel Client installation

The official Windows Tunnel Client is installed through an explicit CLI/setup action, not an implicit npm `postinstall` network download. The installer must select the correct official release asset, verify the published checksum and provenance, stage and validate the executable, and promote it into a stable version-specific directory under the canonical data root. A prior working version remains available for rollback until the new version passes diagnostics.

A checksum match against a locally downloaded checksum manifest alone is not sufficient provenance verification. The official manifest/release authenticity must also be verified.

## Private status

`package.json` must retain `private: true` while the package is private. This prevents accidental `npm publish`. Local directory installation remains supported. A private registry, package scope, access policy, provenance/signing and release automation are not configured by this preparation task.

## Implementation status

Implemented locally:
- production Tunnel Client `start`, `stop`, `restart`, `tunnel status` and `tunnel doctor`;
- per-user `.ps1` launcher creation for global npm installs, with local-install no-op, idempotency and preservation of user-modified/unmanaged files;
- stable Tunnel Client `0.0.22` placement under the canonical data root, manual official-release checksum/provenance verification and per-file executable hash checks;
- process identity checks using PID, creation time, executable path and profile, plus serialized lifecycle operations.

Live verification completed for the managed Tunnel Client lifecycle and ChatGPT tunnel calls. The latest npm 12.2.3 global install blocked postinstall by default; the packaged launcher installer was run explicitly after install. The package remains usable and the existing user launcher was preserved. Global npm install created the real per-user launcher; npm uninstall preserved the launcher, data root, profile, binary and Credential Manager entry. Reinstall was idempotent, and a user-modified launcher was preserved. The final package containing install/rollback commands was globally reinstalled and live-verified. Product-uninstall dry-run recognizes the exact generated launcher and blocks deletion when it has been modified.

Implemented explicitly (never from npm postinstall):
- `rcommander tunnel install` downloads the latest official Windows AMD64 release through GitHub CLI, verifies release attestations, archive SHA-256 and embedded SPDX, records executable hashes and atomically selects the version;
- `rcommander tunnel rollback` switches to the previous verified version while retaining both version directories.

Not yet implemented:
- integrated npm package self-update;
- any service, scheduled task or startup persistence.

Use npm itself for RCommander package installation and update operations. `npm postinstall` must never download or launch Tunnel Client.

## References

- Detailed implementation and acceptance contract: `docs/specifications/STAGE6_WINDOWS_LAUNCHER.md`.
- Third-party MCP server management: `docs/specifications/MCP_SERVER_MANAGER.md`.
- Global prompt and skill library: `docs/specifications/GLOBAL_PROMPTS_SKILLS.md`.


## RCommander migration from the previous package identity

For an existing RCommander installation, stop the active Tunnel Client and Host before migration. Install the updated rcommander package, then run rcommander storage init. The active data source is %LOCALAPPDATA%\RCommander and the canonical destination is %USERPROFILE%\.RCommander. If the active source is absent, %LOCALAPPDATA%\ZoneMCP remains a backward-compatibility source. Initialization validates source ACLs and managed layout and confirms that runtime state and writer locks are absent. It first attempts an atomic same-volume rename. If Windows blocks that rename with an expected sharing or permission error, RCommander copies the validated tree with Robocopy into a newly protected root, reapplies strict per-user ACLs, verifies the complete directory/file manifest and every file SHA-256, and leaves the source untouched as a rollback backup. An existing destination or any failed safety/content/ACL check blocks migration; no merge, overwrite or source deletion occurs.

The persisted Tunnel Client profile filename zone-mcp-local.yaml, install manifest filename zone-mcp-install-manifest.json and Credential Manager target ZoneMCP-OpenAI-Tunnel-RuntimeKey are intentionally retained as compatibility identifiers. The profile validator updates only the old global npm package entrypoint from node_modules/zone-mcp to node_modules/rcommander, preserving the profile's credential reference and ACL.
