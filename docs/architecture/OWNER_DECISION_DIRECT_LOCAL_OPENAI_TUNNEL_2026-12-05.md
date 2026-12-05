# Owner Decision — Direct Local ChatGPT Integration via OpenAI Secure MCP Tunnel

- Date: 2026-12-05
- Decision ID: ZM-015
- Status: **OWNER_APPROVED**
- Authority: explicit owner acceptance in the project conversation on 2026-12-05
- Scope: product topology and external transport selection; not production deployment authorization

## 1. Decision

The owner accepts **OpenAI Secure MCP Tunnel as the external transport infrastructure operated by OpenAI** for connecting ChatGPT to the locally running Zone MCP installation.

The approved topology is:

```text
ChatGPT (Custom MCP Server / Plugin)
        |
        v
OpenAI Secure MCP Tunnel
(OpenAI-operated external transport)
        |
        v
tunnel-client on the user's Windows PC
        |
        v
Zone MCP Host
        |
        v
Local Security Engine and Windows resources
```

Zone MCP itself remains a local Windows product. It will not operate its own cloud infrastructure.

## 2. Binding product constraints

1. **No Zone MCP cloud:** no Zone MCP-operated Relay, public MCP backend, hosted proxy, hosted queue, cloud database, cloud identity service, account service, remote Device registry, cloud backups or hosted telemetry.
2. **Local execution:** MCP tool execution and access to Windows resources happen on the user's computer, under the Windows security context of the process that the user launched.
3. **External transport:** OpenAI Secure MCP Tunnel is an OpenAI-operated dependency. It uses an OpenAI-hosted endpoint and outbound HTTPS from the local tunnel-client. It is not a Zone MCP service and must not be described as "no cloud infrastructure whatsoever".
4. **No inbound exposure:** the local MCP server must not require a public listener, router port forwarding or an inbound firewall rule for this tunnel topology.
5. **Security remains local:** default-deny policy, allowlists where applicable, path and command validation, safe process execution, bounded I/O/output, timeouts, audit/redaction, resource limits and fail-closed behavior remain required. These safeguards are not a Windows OS sandbox.
6. **Capability categories:** enabling/disabling logical capability categories remains exclusively in ChatGPT plugin/app settings. Zone MCP must not add a duplicate local category selector.
7. **Local consent cancellation remains binding:** do not reintroduce the three cancelled local owner-consent modes, a local Allow/Deny UI, or the cancelled Activation Broker/Named Pipe owner-activation flow.
8. **No capability expansion:** this decision does not authorize implementation or activation of filesystem, command, process, desktop, secret or other Windows capabilities. The first integration proof is limited to the existing harmless `system_info` tool.

## 3. Existing work retained

The following work remains relevant and must not be discarded merely because the former Relay direction was cancelled:

- Local MCP Host and official MCP SDK integration.
- Local Security Engine foundations and ordinary application safeguards.
- Windows path and command validation foundations.
- Audit, redaction, bounded I/O, timeouts and fail-closed primitives.
- Local CLI, diagnostics, setup and storage foundations, subject to the actual implementation gates.
- Existing stdio server entry point and the diagnostic-only `system_info` tool.
- Loopback HTTP implementation as a development candidate only; it is not currently authenticated or tunnel-ready.

The repository is not thereby declared production-ready. Existing code and security gates still require verification.

## 4. Former architecture decisions and artifacts

The following Relay-era product architecture is superseded and must not drive current implementation:

- Zone MCP-operated Relay and cloud queue.
- Zone MCP account namespace and Remote Device registry.
- Zone MCP-managed Identity Provider and OAuth broker.
- Remote Device account pairing and multi-device account model.
- Local owner-consent modes and local activation ceremony previously cancelled by the owner.

Historical documents and experiments may remain in the repository for audit/history. Their presence does not make them current requirements. Do not delete historical or untracked artifacts as part of this decision.

OAuth/authentication must not be guessed away: the exact authentication mode required by the ChatGPT custom MCP connection and the tunnel binding must be checked against current OpenAI documentation and the actual supported client flow. No Zone MCP-hosted identity provider or broker may be introduced as a workaround.

## 5. Technical feasibility findings recorded on 2026-12-05

### 5.1 Secure MCP Tunnel

The current OpenAI Secure MCP Tunnel guide documents:

- OpenAI-hosted tunnel endpoint and customer-run `tunnel-client`.
- Outbound HTTPS from the local client to `api.openai.com:443` (or the documented mTLS endpoint when configured).
- Local MCP server binding through either stdio (`--mcp.command`) or Streamable HTTP (`--mcp.server-url`).
- A private MCP server that does not need a public listener.
- A Platform `tunnel_id` and runtime API key for the tunnel-client.
- Separate Platform tunnel permissions: Read + Manage to create/edit; Read + Use to run/select a tunnel.
- A ChatGPT custom MCP server connection configured with Connection: Tunnel.

Official source: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels

### 5.2 Windows and stdio

The official `openai/tunnel-client` releases publish Windows amd64 and arm64 ZIP bundles. The configuration guide documents stdio MCP child processes through `--mcp.command` / `MCP_COMMAND`.

For stdio bindings, only one active `tunnel-client` instance may use a given tunnel ID; overlapping instances during restart are unsupported. The client supervises the MCP child. Unexpected child failure may restart the child, while in-flight requests can fail and are not guaranteed to be replayed.

Official sources:
- https://github.com/openai/tunnel-client
- https://github.com/openai/tunnel-client/blob/master/docs/configuration.md
- https://github.com/openai/tunnel-client/releases

The repository already has a stdio entry point (`src/index.ts`) and a built package entry point, but actual Windows tunnel-client execution and end-to-end forwarding have **not** yet been verified. This is a technical validation task, not a claim of success.

### 5.3 ChatGPT plan/workspace availability

The current OpenAI Help Center article "Connecting custom MCP servers in ChatGPT" states:

- Full custom MCP server connections and full MCP support are available for ChatGPT Business and Enterprise/Edu on web.
- Pro users can connect custom MCP servers with read/fetch permissions; full MCP is not available to Pro.
- Free is not listed among supported plans in the availability section or the Pro/Business/Enterprise FAQ.

Official source: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt

The project context currently indicates that the owner's ChatGPT plan is Free. Therefore, **ChatGPT custom MCP connection creation is an unresolved product-eligibility blocker and must not be represented as available on the current account**. The actual Plugins UI/workspace entitlement has not been inspected in this work. Do not change plans, workspaces or billing. A local/API tunnel test may validate the transport mechanics but cannot substitute for an actual ChatGPT integration test.

## 6. Implementation/test sequence — approved scope

This sequence is authorized as a controlled verification workflow. It does not authorize enabling additional OS capabilities or provisioning external account resources without the owner's explicit interaction.

| Gate | Action | Allowed scope | Completion evidence |
|---|---|---|---|
| G0 | Reconcile repository decisions and docs | Documentation only | No contradictory current architecture statements |
| G1 | Verify repo and existing local implementation | Read-only inspection | Git state, entry points, current tool list, build/test baseline |
| G2 | Verify official Windows tunnel-client artifact | Download to isolated temporary directory only if checksum/provenance can be verified; no global installation | Windows architecture match, verified checksum/signature, CLI help |
| G3 | Local stdio compatibility test | Existing `system_info` only; no Platform credentials | tunnel-client launches existing Host child and completes local MCP discovery/call where supported by the client |
| G4 | ChatGPT account/workspace eligibility | Inspect current UI/documentation only | Actual ability or inability to add a custom MCP server is recorded |
| G5 | OpenAI tunnel provisioning and ChatGPT connection | Requires owner interaction in OpenAI Platform/ChatGPT; no secrets pasted into chat | Tunnel association, permissions, running client readiness and successful ChatGPT `system_info` invocation |
| G6 | Disconnect/restart/timeout behavior | Diagnostic-only `system_info` | Observed failure/recovery behavior; no claim of exactly-once execution |

Do not create a tunnel, generate or store a runtime key, alter account/workspace settings, install a background service, publish an npm package, or connect an unauthenticated HTTP endpoint without the required owner interaction/authorization.

## 7. Current implementation facts and known blockers

- The repository's stdio entry point is `src/index.ts`, which calls `serveStdio(createZoneMcpServer)`.
- The current MCP server registers only `system_info`; its description states that it performs no operating-system access.
- `package.json` includes the CLI bin entry and scripts for build/typecheck/test/smoke; it does not include `tunnel-client` as a dependency.
- The HTTP entry point is loopback-only but unauthenticated and is not approved for tunnel exposure.
- No `tunnel-client` binary/profile, tunnel ID or runtime API key was found in the repository root during the initial inspection.
- No live OpenAI tunnel or ChatGPT custom MCP connection was provisioned or tested.
- The ChatGPT plan/workspace eligibility blocker remains open.
- No production code, OS capability, credential, account setting or external resource was changed by this decision record.

## 8. Required status vocabulary

- **OWNER_APPROVED:** the owner explicitly accepted the product topology and OpenAI-operated Secure MCP Tunnel.
- **FACT:** directly observed repository state or current official documentation.
- **OPEN:** requires additional evidence or a separate owner decision.
- **PROPOSED:** a candidate implementation detail not yet accepted as a production design.
- **NOT AUTHORIZED:** an action outside this decision's scope.

## 9. Change control

This decision supersedes any conflicting Relay-era statement in current-facing documentation. Historical records remain preserved. A change to the no-Zone-MCP-cloud boundary or to the accepted OpenAI tunnel dependency requires a new explicit owner decision.

## Verification log — 2026-12-05 (ZM-015)

### G1 — repository and local Host baseline: PASS

- Repository: branch `main`, starting HEAD `5c8572a`; initial tracked working tree was clean. Existing untracked experiment/reference artifacts were preserved.
- `npm run check`: **PASS**, exit code 0.
  - TypeScript typecheck: PASS.
  - Vitest: **8 test files, 67 tests passed**.
  - TypeScript build: PASS.
  - Real MCP stdio smoke: `MCP handshake: OK`; `system_info` discovered and called successfully; all OS capabilities remain disabled.
- Current `src/index.ts` starts the MCP server through `serveStdio(createZoneMcpServer)`; `src/mcp-server.ts` registers only `system_info`.

### G2 — official Windows tunnel-client artifact: PASS

- Host architecture: Node reports `x64`.
- Official latest release at inspection: `openai/tunnel-client` **v0.0.22**, published 2026-12-02.
- Windows amd64 archive: `tunnel-client-v0.0.22-windows-amd64.zip`.
- SHA-256 verified locally: `20dc25781971fdb99e6fe60fcdd154f1f1b49f4159438f5f63bb0e5e685727b1`; it matches both the GitHub release API asset digest and the release `SHA256SUMS.txt` entry.
- The archive was extracted only into `%TEMP%\zone-mcp-tunnel-client-zm015-20261205\extract-verified`; no global installation, PATH change, service registration or repository dependency was made.
- `tunnel-client.exe help quickstart` and `tunnel-client.exe help run` executed successfully and identified version `0.0.22+a6b1820911559da47f763c0b5e3651eb63702288`.
- `tunnel-client.exe profiles samples show sample_mcp_stdio_local` succeeded. The official sample requires a tunnel ID and stdio command and explicitly states that stdio skips HTTP OAuth discovery because there is no PRMD endpoint. This is evidence for the stdio candidate, not proof that the ChatGPT connector accepts an unauthenticated app configuration.
- The CLI's `version` subcommand is not supported; version is shown in `help run`. Do not rely on a `version` subcommand.

### G3 — local stdio compatibility: PARTIAL

- The Zone MCP stdio Host itself passes the real MCP client handshake and `system_info` call as part of `npm run check`.
- The official tunnel-client Windows binary and stdio sample are verified.
- A tunnel-client-supervised child launch and forwarded request have **not** been run: no OpenAI Platform tunnel ID/runtime key has been provisioned, and no credentials were supplied. No tunnel or account resource was created.

### G4 — ChatGPT eligibility: OPEN / LIKELY BLOCKED ON CURRENT PLAN

- Current OpenAI Help Center: Business and Enterprise/Edu have full custom MCP; Pro has read/fetch-only; Free is not listed.
- Actual Plugins UI/workspace entitlement was not inspected. No plan, workspace or billing change was made.

### Change boundary

- Documentation only in the repository. No production source, package metadata, dependency lock, OS capability, credential, Platform resource, ChatGPT connection or npm publication was changed.
- The temporary verified tunnel-client binary remains outside the repository in the user's temp directory for this verification session.

### G4 follow-up — owner UI confirmation (2026-12-05)

**USER-VERIFIED:** the owner reports that the ChatGPT web UI exposes `Plugins -> Add custom MCP server` in the account/workspace they intend to use. This supersedes the earlier assumption that the current Free plan necessarily blocks access. Do not infer more than the owner confirmed: tunnel selection, custom-server creation, tool discovery and successful end-to-end calls remain unverified until tested.

Next gate: inspect the UI's available connection/authentication choices and whether an OpenAI Secure MCP Tunnel can be selected. Do not create a Platform tunnel, generate a runtime key, submit the form or save a connection until the owner explicitly approves those external account actions. First local tunnel forwarding test remains restricted to `system_info`.
