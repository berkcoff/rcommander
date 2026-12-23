# First-run setup guide — design and acceptance criteria

Status: implementation in progress on `main`.
Scope: local, offline onboarding for the production RCommander CLI and managed stdio tunnel. This guide does not configure credentials or change MCP capabilities.

## User journey

1. On the first `rcommander start`, RCommander attempts to open the bundled `docs/setup/index.html` in the platform default browser.
2. The guide is opened before the production tunnel start check so a new installation can see setup instructions even when protected storage has not yet been initialized.
3. When protected user-data diagnostics report `READY` and the `state` directory exists, successful guide launch is recorded in `state/first-run-guide-shown.json`. The marker is created exclusively and is never overwritten.
4. Later `rcommander start` calls skip automatic guide opening when the marker is valid.
5. The user can open the guide at any time with `rcommander guide`.
6. Failure to open or record the guide is non-fatal to the production start path; the CLI prints a safe warning and continues.

If storage has not yet been initialized, the guide still opens but no marker is written. This avoids creating an unmanaged data directory or weakening storage ACL guarantees; the guide can appear again on a later start.

## Boundaries

- The guide is static HTML/CSS and works offline; it contains no scripts, telemetry, forms, or credential fields.
- No API key, Windows password, tunnel secret, or other credential is requested, read, copied, or stored by the guide.
- RCommander runs under the Windows account that launches the Host. It does not need the Windows username/password entered into its own settings.
- Runtime API key setup is documented as a local credential-management task. Tunnel profiles must reference `env:CONTROL_PLANE_API_KEY`; literal secrets must not be stored in repository files or profiles.
- The existing `rcommander setup` wizard configures the separate diagnostic loopback HTTP Host. It is not conflated with production stdio tunnel configuration.
- The guide clearly labels Linux as unsupported by this `main` implementation until the Linux storage, credential, tunnel and lifecycle adapters are complete.

## Platform behavior

- Windows: open with `rundll32.exe url.dll,FileProtocolHandler`.
- macOS: open with `open`.
- Linux: open with `xdg-open`.
- The current `main` runtime and storage implementation remain Windows-specific. A portable browser opener does not constitute Linux platform support.

## Acceptance criteria

1. `rcommander guide` opens the bundled local HTML file and reports its path.
2. First `rcommander start` opens the guide when no valid marker exists.
3. A valid marker suppresses subsequent automatic openings.
4. Missing state storage does not prevent guide opening and does not create an unmanaged marker directory.
5. Invalid marker content or an unsafe marker path is preserved; no overwrite is attempted.
6. Guide-open failure does not block the production start attempt.
7. HTML contains no credential form or secret values and can be opened without network access.
8. The package file allowlist includes the guide assets so the installed CLI can resolve them.
9. Windows typecheck, unit tests, build and smoke checks pass.
10. Linux runtime regression remains blocked until the main branch has a supported Linux storage and credential implementation; this is reported explicitly rather than inferred from TypeScript compilation.

## Current implementation notes

- The automatic trigger is the explicit CLI production start command, not the MCP stdio Host bootstrap. This avoids launching a browser from a background/headless MCP process.
- The marker is an onboarding display preference, not evidence that setup or diagnostics passed.
- Readiness continues to be established by `rcommander doctor`, `rcommander storage status` and `rcommander tunnel doctor`.
