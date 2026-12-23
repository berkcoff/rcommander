# RCommander Operations Runbook

## Release 0.3.3 - 2026-12-23

- Preserved PATHEXT in the explicitly allowlisted environment passed to the detached Watchdog daemon. Windows PowerShell can now resolve executable extensions while running the managed Tunnel Client status script.
- Added regression coverage proving PATHEXT is inherited while API-key-like environment variables remain excluded.
- Production Watchdog is enabled on the primary Windows PC; the daemon remained HEALTHY across two consecutive monitoring checks after release 0.3.3 installation. Tunnel Client health and listener ownership doctor checks passed. No forced failure or restart was injected; the automatic recovery action itself remains untested.

## Release 0.3.2 - 2026-12-23

- Fixed Windows Watchdog parsing of rcommander-tunnel.ps1 status output; process state and PID now parse correctly, and non-zero PowerShell exit codes fail closed as UNKNOWN.
- Added dedicated Windows adapter parser regression tests for RUNNING/PID, STOPPED, UNMANAGED, malformed output and non-zero exit status.
- Watchdog remains disabled until the production daemon is explicitly enabled and reports HEALTHY on the live machine.

## Current RCommander runtime snapshot - 2026-12-08

- Product/service identity: RCommander / rcommander@0.3.1; global CLI: rcommander.
- GitHub repository: berkcoff/rcommander; local checkout: C:\Users\evgeny\rcommander.
- Managed user-data root: %USERPROFILE%\.RCommander; MCP configuration: %USERPROFILE%\.RCommander\config\mcp.json.
- Managed Tunnel Client profile: %USERPROFILE%\.RCommander\config\tunnel-client\zone-mcp-local.yaml. The profile filename is a retained compatibility identifier, not the product brand.
- User launcher: %USERPROFILE%\RCommander\Start-RCommander.ps1.
- Official Tunnel Client 0.0.22 is installed under the managed RCommander components directory. rcommander tunnel doctor passed and rcommander tunnel status reported RUNNING; local health listener: 127.0.0.1:8080.
- Windows Credential Manager target ZoneMCP-OpenAI-Tunnel-RuntimeKey is retained as a compatibility identifier. Never read or expose its secret value in diagnostics or documentation.
- The former %LOCALAPPDATA%\ZoneMCP root remains untouched as a rollback backup from the original copy migration (historical full SHA-256 manifest and per-entry ACL read-back remain NOT VERIFIED). Do not delete it until the owner explicitly authorizes cleanup.
- The live ChatGPT connection returns service=rcommander, version=0.3.1. The user confirmed that the ChatGPT App is displayed as RCommander.
- The seven enabled MCP servers observed after Host restart were context7, playwright, sequential-thinking, chrome-devtools, memory, serena and serena-zone-stalker (the two Serena entries use separate project contexts); mcp_server_list is the source of truth for the complete live inventory. Host startup automatically starts every enabled entry from mcp.json; disabled entries are skipped. A failed upstream does not block healthy entries. Host shutdown closes managed upstreams; ordinary RCommander restart starts enabled entries again. Enabling a server while Host is already running requires mcp_server_start for immediate launch.
- Release note: owner authorized publication as 0.3.1 under ZM-026. Historical source/destination SHA-256 and per-entry ACL read-back evidence for the original storage migration remains NOT VERIFIED; current storage health and later Tunnel Client restart do not retroactively prove that migration evidence.


## Historical state - 2026-12-06 (superseded by the managed RCommander runtime)
The OpenAI Secure MCP Tunnel stdio connection is live and verified. The official tunnel-client and local Host were restarted; `/healthz` and `/readyz` returned HTTP 200 and ChatGPT successfully invoked `system_info` afterward. Registered tools: `system_info`, `fs_list`, `fs_search`, `powershell_execute`, `fs_read`, `fs_write`, `fs_stat`, `fs_move`, `fs_delete`, `fs_hash`. The Host executes under the launching Windows account in accordance with owner-approved ZM-017. No Windows service, scheduled task, startup persistence or privilege escalation was installed. The loopback HTTP adapter remains for development/tests, not the live tunnel route.

## Development startup (future)
1. Open PowerShell 7 in project root.
2. Run `npm ci`.
3. Run lint, typecheck and unit tests.
4. Start local server in development stdio mode or loopback HTTP mode.
5. Connect MCP Inspector / official SDK client.
6. Verify `system_info`, discover the registered tools and exercise filesystem operations only on the intended paths. The Host runs with the launching account permissions; no separate local root configuration is used.

## Safe shutdown (future)
- Stop accepting new tasks.
- Request cancellation for cancellable tasks.
- Wait for bounded graceful shutdown.
- Persist task metadata and audit events.
- Stop tunnel-client after MCP server has shut down.
- Never kill arbitrary processes as a generic shutdown method.

## Configuration management
- Back up non-secret policy configuration before edits.
- Validate schema before activation.
- Apply changes atomically and increment policy version.
- Review diff and audit event.
- Roll back to last known-good config if validation or health check fails.

## Incident response
1. Disable remote transport or stop tunnel-client.
2. Disable affected capability profile / revoke approvals.
3. Preserve sanitized audit logs.
4. Identify affected operation IDs and resources.
5. Rotate compromised credentials through their provider; do not paste them into chat.
6. Re-enable only after root cause and regression test.

## Backup and recovery
- Back up configuration and audit logs according to owner-selected retention.
- Never back up secret values in project archive.
- After unexpected restart, mark non-resumable tasks interrupted; do not replay uncertain mutations automatically.
- Verify policy hash/version before accepting new requests.

## Updates
- Review official MCP SDK and tunnel-client release notes.
- Update dependencies in a dedicated change.
- Run full tests and dependency audit.
- Keep previous lockfile/build for rollback.
- Never use `npm audit fix --force` as an automatic repair.

## Verified OpenAI Secure MCP Tunnel diagnostic setup (2026-12-05)

**Observed working configuration (diagnostic-only):**

- Tunnel-client: official Windows x64 v0.0.22 (`0.0.22+a6b1820911559da47f763c0b5e3651eb63702288`), extracted to a user temp directory; not globally installed and not on PATH.
- Profile: `%USERPROFILE%\.config\tunnel-client\zone-mcp-local.yaml`.
- Profile binds tunnel `tunnel_6b13f9ae3e6081919836cb8abe06efea` to `node C:/Users/evgeny/rcommander/dist/index.js` using stdio.
- Runtime key reference: `env:CONTROL_PLANE_API_KEY`; key value is not stored in the profile or repository.
- Local health checks: `http://127.0.0.1:8080/healthz` => HTTP 200 `live`; `/readyz` => HTTP 200 `ready`.
- ChatGPT custom MCP connection: `mcp_zone`, Connection `Tunnel`, Authentication `No authentication` for the diagnostic-only first proof.
- Verified call: ChatGPT successfully invoked `system_info`; no OS capabilities were exposed.

**Important credential deviation:** the first Runtime API key was created with `All` permissions because the UI did not offer narrower choices. This is not the least-privilege steady state. Replace it with a restricted key having only `Tunnels Read + Use`, verify the new key locally, then revoke the broad key. Never paste key values into chat or store them in the repository. The runtime key authenticates the tunnel-client to OpenAI Control Plane; it does not prove the identity of the ChatGPT user.

**Operation:** keep exactly one active tunnel-client process for this tunnel ID when using stdio. Do not start a second instance during restart. The current connection is a diagnostic proof only; do not enable additional tools or route the unauthenticated development HTTP endpoint through the tunnel.

### G6.1 credential status correction (2026-12-05)

The owner confirms the active replacement Runtime API key has the Platform UI permissions `Read` + `Use` (not `Use` + `Write`) and that this exact key was used for the successful `system_info` call above. The successful call therefore validates the replacement key for the diagnostic path. Do not repeat this check merely to reconfirm key selection. The original `All` key is not yet confirmed revoked; G6.1 remains open only for confirmation of that revocation. No key material is recorded.


## Local tunnel-client restart using Windows Credential Manager (verified 2026-12-05)

The runtime key is stored as a Windows Credential Manager **Generic Credential** with target `ZoneMCP-OpenAI-Tunnel-RuntimeKey` and username `tunnel-client`. Do not put its value in this runbook, a profile, script, command line, repository, or log.

Launcher: `%USERPROFILE%\\.config\\tunnel-client\\Start-RCommanderTunnel.ps1` (local user file; not part of the repository).

Start the diagnostic tunnel from PowerShell:

```powershell
& "$env:USERPROFILE\\.config\\tunnel-client\\Start-RCommanderTunnel.ps1" -Mode run
```

Run the configuration/credential preflight without starting a second client only when the health listener is free. If the normal listener on `127.0.0.1:8080` is already occupied by the active client, `doctor` reports the expected bind conflict; the verified isolated preflight used a temporary profile with `127.0.0.1:18081` instead.

After starting, verify `http://127.0.0.1:8080/healthz` and `/readyz` return HTTP 200, then verify the ChatGPT diagnostic `system_info` call. Keep exactly one tunnel-client process active for this tunnel ID. To restart, stop the existing client gracefully first; do not overlap clients. This setup is manual-start only: no Windows service, scheduled task, PATH registration, or automatic startup was installed.
