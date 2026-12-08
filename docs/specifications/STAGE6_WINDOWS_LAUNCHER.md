# Stage 6 — Windows Launcher

**Status:** IMPLEMENTED / LIVE ACCEPTED (2026-12-06). Global npm installation/launcher, official release verification, two-version rollback, data preservation, full regression and live tunnel acceptance passed.

## Goal

Provide one supported, version-independent installation and lifecycle entry point for RCommander on Windows. The npm package owns application code; the per-user data root owns configuration, state, logs and managed external runtime components.

## Approved scope

- Private npm package installation and update; retain `private: true` until publication is separately approved.
- Canonical per-user root: `%USERPROFILE%\.RCommander`.
- Explicit installation, integrity verification and stable placement of the official Windows Tunnel Client executable.
- RCommander CLI operations: `start`, `stop`, `restart`, `status`, `doctor`.
- Preserve configuration, credentials, prompts, skills, logs and other user data across npm package upgrades/reinstalls.
- Create a per-user PowerShell launcher script (`.ps1`) during package installation.
- Replace the dated `%TEMP%\rcommander-tunnel-client-...\extract-verified\tunnel-client.exe` runtime dependency with an application-managed stable path.
- Provide bounded diagnostics and explicit recovery behavior.

## Data layout

The canonical root is `%USERPROFILE%\.RCommander\`:

```text
RCommander/
  config/
    rcommander.json
    mcp.json
    tunnel-client/
      zone-mcp-local.yaml
  components/
    tunnel-client/
      current.json
      <version>/
        windows-amd64/
          tunnel-client.exe
          cloudflared.exe
          zone-mcp-install-manifest.json
  prompts/
  skills/
  state/
  logs/
  cache/
```

The exact filenames and subdirectory schema may be versioned, but all RCommander-owned persistent settings and data must remain under this root. Windows Credential Manager remains the secret store; configuration stores credential references, never raw runtime keys. Temporary download/extraction work may use a bounded temporary directory, but the active executable and durable configuration must not depend on `%TEMP%`.

The npm package directory is separate and disposable. npm update/reinstall must not overwrite or delete the data root. The current install manifest records the release provenance result and SHA-256 hashes for both `tunnel-client.exe` and `cloudflared.exe`; every lifecycle command verifies those hashes before using the binary.

## Tunnel Client installation and integrity

- Download only an explicitly selected official release asset for the detected Windows architecture.
- Verify the release asset against the official SHA-256 manifest and verify the manifest/release provenance using the official published verification process before installation. A local archive hash matching a locally downloaded manifest alone is not sufficient proof of provenance.
- Extract into a version-specific staging directory under the data root; validate the expected executable and version; atomically promote the completed version directory.
- Keep the previous working version available for rollback until the new version passes diagnostics.
- Never execute an incomplete download or partially extracted binary.
- Do not silently download or launch Tunnel Client from npm `postinstall`. Installation is an explicit CLI/setup action.
- Initial live installation `0.0.22` is present at the stable data-root path. The archive SHA-256 was checked against the release checksum manifest, official provenance was verified, and the installed executables now have protected per-file SHA-256 entries. Automated download/update/rollback from the official release is still pending.
- Do not modify or stop the currently running external Tunnel Client during development or installation without a separately authorized lifecycle operation.

## Launcher script

As part of a successful per-user npm package installation (or an explicit setup repair), create:

`%USERPROFILE%\RCommander\Start-RCommander.ps1`

The npm install hook may perform this bounded local file-creation step only; it must not download Tunnel Client, launch the runtime, contact the network, or create persistence mechanisms. It must first verify that the installed CLI advertises the production `start` command; until that command exists, launcher creation is deliberately skipped so installation cannot leave a non-functional launcher.

The script is a user-level entry point, not a second configuration store. It must:
- locate the installed RCommander CLI without depending on the current working directory or a versioned npm package path;
- invoke the supported `rcommander start` command and propagate its exit code;
- avoid embedding credentials, tokens or mutable configuration;
- avoid elevation, service creation, scheduled tasks, registry Run keys or automatic logon/startup persistence;
- be safely regenerated on package upgrade without overwriting a user-modified script silently (detect ownership/content drift and preserve the modified copy or report a conflict);
- be removed only by an explicit RCommander uninstall operation, not by ordinary npm package update/reinstall.

The script is a PowerShell launcher (`.ps1`), not a Windows shortcut (`.lnk`). No desktop shortcut is implied by this requirement.

## CLI contract

Required top-level operations:
- `rcommander start`: start the production Tunnel Client + RCommander stdio Host using the managed profile and protected runtime credential reference; return a bounded startup result.
- `rcommander stop`: stop only the exact RCommander-owned Tunnel Client/Host process tree after validating process identity; never terminate an unrelated process or the protected Tunnel Client instance owned by another workflow.
- `rcommander restart`: perform a controlled stop/start sequence with clear partial/unknown outcome reporting.
- `rcommander status`: report the concise package, storage and local readiness summary without exposing secrets.
- `rcommander tunnel status`: report the managed Tunnel Client version, PID, creation-time identity and executable/profile match.
- `rcommander doctor`: read-only local diagnostics by default; identify missing dependencies, invalid config, integrity problems and credential-reference failures. Live control-plane connectivity is checked separately by `rcommander tunnel doctor` and a real ChatGPT tool call.

The implemented Tunnel Client subcommands are `rcommander tunnel install`, `rcommander tunnel doctor`, `rcommander tunnel status` and `rcommander tunnel rollback`. `install` requires GitHub CLI and a stopped Tunnel Client; it verifies official release attestations and SHA-256 before atomically selecting a version. `rollback` switches to the previous verified version. npm remains responsible for RCommander package install/update/removal; the CLI must not silently self-update the npm package.

## Lifecycle and safety

- Manage only processes whose executable path, command identity where available, parent/child relationship and creation-time identity match the RCommander installation record.
- Use bounded waits, graceful shutdown first, and fail closed on ambiguous identity. No blind PID termination.
- Serialize `start`/`stop`/`restart` with a per-user named mutex. Graceful stop uses a targeted Ctrl+Break to the verified process group; force fallback is bounded and occurs only after revalidating the same PID, creation time and executable path.
- Do not create Windows services, scheduled tasks, OS startup persistence or OS-login auto-start behavior. This is separate from ZM-025: once RCommander Host is launched, it auto-starts only MCP upstream entries explicitly marked enabled in mcp.json.
- Do not bypass Windows ACL/UAC, elevate, change account permissions or alter unrelated environment variables.
- Keep the Tunnel Client API key in Windows Credential Manager. Pass it to the Tunnel Client through the documented environment-variable reference and clear the launcher process environment immediately after process creation. The MCP Host entrypoints scrub `CONTROL_PLANE_API_KEY` before registering tools so child processes launched by MCP tools cannot inherit it. Do not claim immutable .NET strings are securely zeroed.
- Never log credential values or raw configuration secrets.

## Upgrade and uninstall behavior

- npm package update replaces package-managed code only.
- Existing `%USERPROFILE%\.RCommander` configuration/state and the user's prompts/skills survive updates.
- Tunnel Client version changes are explicit, verified and rollback-capable.
- npm uninstall removes npm package files only. RCommander data deletion is a separate dry-run-first, explicitly confirmed operation. Credential deletion is a separate explicit choice.
- The per-user launcher script is RCommander-owned and is removed only by the explicit product uninstall flow, with modified-file detection.

## Acceptance gates

1. Package installs locally through npm and the CLI shim works from a different working directory.
2. Installation creates the per-user `.ps1` launcher at the documented path; it invokes the same CLI and does not contain secrets.
3. Tunnel Client download, provenance/checksum verification, version detection and stable placement pass using a disposable installation fixture and then an explicitly approved live install.
4. start/stop/restart/status/doctor pass isolated lifecycle tests with PID + creation-time identity and negative tests for unrelated/protected processes.
5. The production stdio Host is reached through the managed Tunnel Client; health/readiness and a real ChatGPT tunnel call pass.
6. npm package update/reinstall preserves all user data and does not replace modified user launcher content silently.
7. npm uninstall is proven separate from product-data deletion.
8. No service, scheduled task, registry startup entry, elevation or OS-login background auto-start is created. Enabled upstream MCP entries are managed by the already-running RCommander Host under ZM-025.
9. Typecheck, full regression suite, build, SDK smoke and live tunnel acceptance pass.

## Explicit non-goals

- npm `postinstall` network download or silent runtime launch.
- npm package self-update.
- Windows service, scheduled task, Run-key or other automatic startup persistence.
- MSI/EXE installer.
- Import/export of Cursor configuration.
- Automatic modification or termination of the currently active Tunnel Client during implementation.


## Implementation progress — 2026-12-06

**IMPLEMENTED / LIVE ACCEPTED (2026-12-06).**

- %USERPROFILE%\.RCommander initialized; managed config, components, state, logs, cache, prompts and skills directories created and Windows ACLs verified.
- Tunnel Client 0.0.22 is installed at the stable components/tunnel-client/0.0.22/windows-amd64/ path. Official archive SHA-256 and Sigstore provenance were verified. The protected manifest records SHA-256 for tunnel-client.exe and cloudflared.exe; lifecycle commands verify both.
- Explicit tunnel install/rollback commands are included in the final global npm package. The installer uses GitHub CLI to download the latest official Windows AMD64 release, verify attestations for archive/SBOM/licenses/checksum manifest, verify archive SHA-256 and embedded SPDX, and atomically select a version. The final global CLI install command downloaded and verified v0.0.22 and correctly reported it already installed/current. Install refuses while Tunnel Client is running or another lifecycle operation holds the mutex.
- Rollback switches current.json to previous.json while retaining version directories. Live rollback was verified with two official provenance-verified versions (0.0.22 → 0.0.21 → 0.0.22).
- start/stop/restart/status/doctor are implemented. PID, creation time, executable path and profile identity are checked; start/stop/restart/install/rollback are serialized by a per-user mutex. Stop sends targeted Ctrl+Break and uses only a bounded, identity-revalidated force fallback.
- Final global npm package installation succeeded. It created/preserved %USERPROFILE%\RCommander\Start-RCommander.ps1. The launcher was invoked successfully from %TEMP%, resolving the global CLI rather than the repository.
- npm uninstall preserved the launcher, data root, Tunnel Client profile, binary and Credential Manager entry. Reinstall was idempotent. A user-modified launcher was preserved across another uninstall/reinstall.
- Four user-data hashes (profile, current pointer, install manifest and setup journal) remained unchanged across npm uninstall/install.
- Product uninstall dry-run now includes the generated launcher. Exact generated content is recognized; a modified launcher is marked BLOCKED and preserved. The test mutation was restored afterward.
- Live Remote Commander tests: managed start/status/stop/restart PASS; Tunnel Client and Host child exited on stop and state/PID files were cleaned. Final global tunnel install and doctor PASS.
- Live ChatGPT tunnel acceptance: system_info and powershell_execute succeeded; 58 tools registered. The MCP Host initially inherited CONTROL_PLANE_API_KEY; both production Host entrypoints now scrub it before tool registration. Final global package live call confirmed CONTROL_PLANE_API_KEY=ABSENT.
- npm postinstall creates the user PowerShell launcher only for global installs and only when CLI help exposes start. Local installs are no-ops; unmanaged and user-modified files are preserved. No network access or Tunnel Client launch/download occurs in postinstall. On the final npm 12.2.3 acceptance install, npm blocked postinstall despite the documented allow-scripts flag/config; the packaged install-user-launcher.mjs was run explicitly after install. The user-level allowScripts setting was removed afterward, and the existing user-modified launcher remained preserved.
- Full regression before the final uninstall-integrity helper: 25 files passed, 2 skipped; 162 tests passed, 3 skipped. After the helper change: typecheck/build PASS and focused uninstall tests 13/13 PASS. MCP SDK smoke passed in the full regression.

**Final acceptance evidence (2026-12-06):** a second official release v0.0.21 was downloaded from `openai/tunnel-client`; GitHub CLI provenance attestations for the archive, SBOM, licenses and checksum manifest were verified; archive SHA-256 matched the signed manifest; embedded SPDX matched the signed SBOM; executable hashes were recorded in the protected manifest. Live rollback switched 0.0.22 → 0.0.21 and back to 0.0.22; `tunnel status` confirmed each selected version was STOPPED and verified. RCommander was then restarted on v0.0.22. `tunnel doctor` now passes in both states: when stopped it runs the upstream diagnostic; when running it verifies the managed process identity and confirms that the configured health listener is owned exclusively by that exact PID, avoiding a false bind-conflict failure. Final regression: 25 files passed, 2 skipped; 163 tests passed, 3 skipped, 0 failed. `npm run typecheck`, `npm run build`, `npm run smoke` (58 tools) and `git diff --check` passed. A live ChatGPT `system_info` call succeeded after restart. npm global install/uninstall/reinstall, per-user launcher invocation, user-data preservation and modified-launcher preservation remain verified. npm 12.2.3's lifecycle-script block requires the explicit packaged launcher-installer fallback documented in PRIVATE_NPM_PACKAGE_INSTALLATION.md. npm package self-update, services and startup persistence remain explicit non-goals.


**Post-acceptance doctor hardening (2026-12-06):** a live check found that upstream Tunnel Client doctor reports a bind conflict if invoked while the managed client already owns 127.0.0.1:8080. The RCommander wrapper now detects a verified RUNNING state and validates that the listener belongs exclusively to the recorded managed PID; it invokes the upstream doctor only when stopped. Both branches were exercised: stopped-state upstream doctor returned RESULT ok, and running-state managed listener verification returned RESULT ok.
