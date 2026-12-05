# Zone MCP - first successful ChatGPT tunnel connection

Date: 2026-12-05
Repository: `berkcoff/zone-mcp`
Branch/base before documentation update: `main` / `3e0f4f321fab694c284c421fd3a96450bf402cac`
Scope: documentation record of the first end-to-end diagnostic call. No production code or capability changes.

## Result

**PASS - ChatGPT to local Zone MCP over OpenAI Secure MCP Tunnel, limited to `system_info`.**

The owner created a Platform tunnel and supplied the following identifiers:

- Tunnel ID: `tunnel_6b13f9ae3e6081919836cb8abe06efea`
- Workspace identifier displayed in Platform UI: `0c335af7-89a9-4154-bb9a-402fdfb83772` (recorded exactly as supplied; association was not independently audited in this pass)
- Tunnel name observed in tunnel-client metadata: `zonemcp`

The official Windows x64 tunnel-client v0.0.22 was extracted to the user's temporary directory, not installed globally. Version reported by the process: `0.0.22+a6b1820911559da47f763c0b5e3651eb63702288`.

The local profile is outside the repository:

`%USERPROFILE%\.config\tunnel-client\zone-mcp-local.yaml`

It binds the tunnel ID to the existing stdio MCP process:

`node C:/Users/evgeny/zone-mcp/dist/index.js`

The profile references the runtime credential as `env:CONTROL_PLANE_API_KEY`; no secret value is present in this document or the repository.

## Observed evidence

1. `tunnel-client` fetched metadata for the expected tunnel ID and name `zonemcp`.
2. `tunnel-client` logged that the process started and that readiness/control-plane polling are reported separately.
3. Local health checks, executed from a second PowerShell window:
   - `/healthz`: HTTP 200, body `live`.
   - `/readyz`: HTTP 200, body `ready`.
4. Owner confirmed that `mcp_zone` appeared connected in ChatGPT.
5. The assistant invoked the actual `mcp_zone` `system_info` tool. The returned payload was:

```json
{
  "status": "ok",
  "service": "zone-mcp",
  "version": "0.1.0",
  "capabilities": {
    "filesystem": false,
    "commands": false,
    "secrets": false,
    "processes": false,
    "desktop": false,
    "git": false
  },
  "note": "Stage 2 security foundations are implemented; only the diagnostic MCP tool is registered and all operating-system capabilities remain disabled."
}
```

This is the end-to-end evidence for the diagnostic stdio path. It does not demonstrate any access to Windows resources.

## Authentication and credential caveats

- ChatGPT connection Authentication was set to `No authentication` for this diagnostic-only first proof. This is not a production authentication decision.
- The Runtime API key was created with `All` permissions because narrower options were unavailable in the UI. This is a least-privilege deviation and a follow-up risk. Replace it with a restricted Runtime API key granting only `Tunnels Read + Use`; verify the replacement; then revoke the broad key. Do not record, transmit, screenshot, or commit key material.
- The Runtime API key authenticates `tunnel-client` to OpenAI Control Plane. It does not cryptographically identify the human ChatGPT user to Zone MCP.
- No OAuth Resource Server, human identity propagation, or local user identity proof was tested.

## Scope and repository safety

- No source code, package metadata, dependency lock, tests, build output, OS capability, Windows service, PATH, or repository-local tunnel profile was changed as part of this validation.
- No additional MCP tool was registered. `system_info` remains the only registered tool.
- The unauthenticated development HTTP endpoint was not used or exposed.
- The tunnel-client profile and binary remain outside the repository.
- Existing untracked `experiments/d3-named-pipe-prototype/`, `experiments/t3-host-supervisor-prototype/`, and `references/` artifacts were preserved and not staged or modified.
- No disconnect/restart, timeout, cancellation, crash recovery, or multi-instance test was performed.

## Next stage: G6 controlled hardening and lifecycle validation (planned)

**Stage objective:** turn the one-time diagnostic success into a repeatable, least-privilege, recoverable diagnostic connection without enabling any Windows capability.

### G6.1 - credential least privilege

1. In OpenAI Platform, create a new restricted Runtime API key for the existing tunnel with only `Tunnels Read` and `Tunnels Use`.
2. Enter it locally through a hidden PowerShell prompt/environment injection; never send it to ChatGPT or write it to the repository/profile as a literal.
3. Run `tunnel-client doctor` and verify `/healthz`, `/readyz`, and one `system_info` call.
4. Only after the new key is proven, revoke the original `All`-permission key.

### G6.2 - controlled lifecycle

1. Record the current client PID/process identity and confirm exactly one active client for the tunnel ID.
2. Perform a planned stop and restart; do not overlap two stdio clients for the same tunnel ID.
3. Verify readiness returns and ChatGPT can call `system_info` again.
4. Record any failed in-flight call as an observed failure; do not claim exactly-once delivery or automatic replay.

### G6.3 - architecture/security closure

1. Document that the tested stdio path has no HTTP Authorization-header hop and that the Runtime API key is not a human identity token.
2. Decide the supported production authentication/trust boundary before adding any sensitive tool. `No authentication` remains limited to the harmless diagnostic test.
3. Reassess local Host lifecycle, tunnel-client supervision, restart/update behavior and safe shutdown. No service/auto-start installation is authorized.
4. Complete D5 local storage, log/audit, transient data, credential deletion and uninstall/retention matrix.
5. Complete D6 synchronous response, timeout, cancellation, shutdown, crash and unknown-outcome semantics.

### G6 exit criteria

- Restricted Runtime API key works and the broad key is revoked.
- A single-client stop/start/recovery cycle is observed and recorded.
- `system_info` succeeds after recovery; all capability flags remain false.
- Authentication/identity boundary and local lifecycle design are documented.
- D5/D6 have owner-reviewed decisions or explicit unresolved blockers.

**Not in G6 scope:** filesystem, command, process, desktop, Git, secret or any other Windows capability implementation/activation; HTTP tunnel exposure; npm publication; Windows service/automatic startup; cloud/Relay/identity-provider architecture.

## G6.1 credential correction - 2026-12-05

The owner confirms the successful `system_info` call documented above was performed using the second Runtime API key, whose exact permissions are `Read` + `Use` (correcting the earlier mistaken description `Use` + `Write`). This closes replacement-key validation for the diagnostic path. The original `All`-permission key remains unconfirmed as revoked, so G6.1 is not fully closed until revocation is confirmed. No key values are included in this evidence record.


## G6.1/G6.2 completion evidence - 2026-12-05

**G6.1:** the owner reports that the original Runtime API key with `All` permissions has been revoked. The replacement key with exact permissions `Read` + `Use` had already been proven by the successful diagnostic `system_info` invocation. Revocation is owner-confirmed, not independently checked in Platform.

**G6.2:** the owner created Windows Credential Manager Generic Credential target `ZoneMCP-OpenAI-Tunnel-RuntimeKey`. A local Win32 `CredReadW` check confirmed `CRED_TYPE_GENERIC` and a non-empty credential blob without displaying or exporting the secret. The local launcher `%USERPROFILE%\\.config\\tunnel-client\\Start-ZoneMcpTunnel.ps1` retrieves the key at runtime and supplies it to the child process via `CONTROL_PLANE_API_KEY`. Its `doctor` mode passed against an isolated temporary profile using port 18081. The owner stopped old tunnel-client PID 14820; launcher start produced PID 7888. The normal profile then returned `/healthz` HTTP 200 and `/readyz` HTTP 200. A fresh ChatGPT `system_info` call returned `status=ok`, service `zone-mcp`, version `0.1.0`, and all six OS capability flags `false`.

This confirms one planned stop/start/recovery cycle for the diagnostic stdio path and removes the need to re-enter the runtime key on each manual restart. The credential and launcher are local and outside the repository. No secret value is documented. No Windows service, scheduled task, automatic startup, PATH modification, extra MCP tool, or OS capability was added. D5 and D6 remain OPEN; production authentication and human identity propagation remain unverified.
