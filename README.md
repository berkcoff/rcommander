# Zone MCP

## Latest integration validation - 2026-12-05

The first controlled OpenAI Secure MCP Tunnel connection is now verified end to end for the existing stdio `system_info` tool only: local tunnel-client v0.0.22 reports `/healthz` live and `/readyz` ready, ChatGPT shows `mcp_zone` connected, and a real ChatGPT-side `system_info` invocation returned `status: ok`, service `zone-mcp`, version `0.1.0`. All reported Windows capability flags remain disabled (`filesystem`, `commands`, `secrets`, `processes`, `desktop`, `git` = `false`). This is a diagnostic connectivity proof, not production readiness or authorization to expose Windows resources. The test used ChatGPT `No authentication`; human identity propagation and production authentication remain unresolved.

**Credential caution:** the initial broad Runtime API key created with `All` permissions was subsequently revoked. A replacement runtime key was created and stored only in Windows Credential Manager under the exact target `ZoneMCP-OpenAI-Tunnel-RuntimeKey`. Never put key material in this repository, chat, screenshots or logs.

Zone MCP is a local Windows MCP server and ChatGPT plugin integration project. The repository and npm package are private, unpublished, and under staged development.

## Current product direction

- **Direct local connection:** ChatGPT connects directly to the Zone MCP installation on the user's Windows PC through OpenAI Secure MCP Tunnel. The local tunnel-client connects outbound to the local Zone MCP Host.
- **No Zone MCP cloud:** Zone MCP does not operate a hosted Relay, public MCP backend, remote Device enrollment service, account service, cloud database, cloud job queue or cloud telemetry service. OpenAI Secure MCP Tunnel is an external transport, not Zone MCP infrastructure.
- **Local execution:** the MCP process runs with the Windows account privileges of the user who launched it, subject to ordinary application safeguards.
- **Capability settings:** categories are enabled or disabled exclusively in the connected Zone MCP plugin settings in ChatGPT. The local setup wizard does not duplicate that selector or persist category preferences.
- **Trust model:** the connected AI client is trusted within configured application guardrails. Zone MCP does not prove that each request was personally initiated by the human owner or distinguish normal requests from prompt injection or a compromised client.
- **D1-D3 correction:** the former Zone MCP account linking, managed Identity Provider/OAuth broker and multiple Remote Devices per account decisions were specific to the now-superseded Relay architecture. They are no longer applicable. D4 (ChatGPT-native capability settings) remains OWNER_APPROVED.
- **D5/D6:** D5-A/B/C/D local audit, storage, retention and guarded uninstall/reset controls are implemented and Windows-tested. D6-A/B deadlines and unknown-outcome semantics are implemented; D6-C stdio shutdown is locally implemented and smoke-tested. External tunnel-client exit/reconnect behavior remains unverified.
- **Usage model:** no Zone MCP proprietary cloud metering, per-user/device/session quotas or arbitrary operation-count limits. External ChatGPT/OpenAI platform limits remain outside Zone MCP control. Local size, timeout, concurrency and resource bounds are security/reliability safeguards, not usage quotas.

Current architecture contract: `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`.
Historical Relay documents are retained with explicit supersession notices and are not current implementation specifications.

## Current development baseline

- Windows 10 local PC is the only validated target.
- Node.js/npm manage the local package and runtime.
- The current MCP server registers only the diagnostic `system_info` tool; all operating-system capabilities remain disabled.
- The development HTTP endpoint is loopback-only at `http://127.0.0.1:32145/mcp`. It is not authenticated and is **not tunnel-ready**. Do not connect it to a live ChatGPT tunnel until transport-specific authentication and local process trust gates are implemented and verified.
- The stdio path is verified end to end for `system_info` only. Local stdio Host shutdown now has a tested 10-second bound. Production authentication/identity and external tunnel-client supervision/reconnect behavior remain OPEN. The unauthenticated development HTTP endpoint remains a separate, unapproved candidate and is not tunnel-ready.
- The CLI provides help/version, read-only diagnostics, protected per-user storage inspection/initialization and a first-run wizard that writes only a deny-by-default HTTP Host bootstrap configuration. That bootstrap configuration is not yet consumed by a production Host.

## CLI

- `zone-mcp --help`
- `zone-mcp --version`
- `zone-mcp doctor`
- `zone-mcp status`
- `zone-mcp storage init`
- `zone-mcp storage status`
- `zone-mcp setup`
- `zone-mcp host start` (diagnostic-only; local loopback endpoint)
- `zone-mcp host status` (diagnostic supervisor status)
- `zone-mcp host stop` (diagnostic Host shutdown)
- `zone-mcp uninstall` (dry-run inventory; `--confirm` required for product-data deletion)
- `zone-mcp reset` (same guarded data cleanup; retains installed package files)
- Uninstall/reset includes only the exact ZoneMCP launcher and `zone-mcp-local.yaml` profile files; it blocks while `tunnel-client.exe` is running and preserves all other tunnel-client files
- `--delete-runtime-credential` is a separate opt-in and requires `--confirm`; it targets only the exact ZoneMCP runtime credential

Setup creates no capability-category preferences and grants no OS access. ChatGPT plugin settings are the only category selector; local Security Engine safeguards independently validate operations.

## Security and release boundary

Ordinary safeguards include strict schemas, default-deny policy, application allowlists/guardrails, path and command validation, safe process spawning, bounded I/O/output, timeouts, audit/redaction and fail-closed behavior. These are not a Windows sandbox and do not prove human intent.

The former three ZM-012 local consent modes and their local selection/approval UI are cancelled. Do not implement persistent/current-session/per-operation consent or the former Named Pipe owner-activation flow. Historical D3 experiments and the former Activation Broker are not current architecture.

This repository is not a production-ready public plugin or published npm package. Do not publish it. Production authentication/identity, external tunnel-client lifecycle/recovery and protected OS capability execution remain separate design and implementation gates. The D5/D6 local lifecycle work does not authorize exposing Windows resources or activating OS capabilities.

## Binding owner decision ZM-015 — 2026-12-05

The owner has explicitly approved OpenAI Secure MCP Tunnel as OpenAI-operated external transport for the direct-local topology. Zone MCP remains a local Windows product and will not operate its own cloud infrastructure. The first controlled compatibility test was the existing stdio Host and `system_info` only. A later controlled connection proof is recorded at the top of this README; production authentication/identity remain unresolved.

**Account eligibility is an open blocker:** current OpenAI Help Center documentation lists full custom MCP for Business and Enterprise/Edu, and read/fetch-only custom MCP for Pro; Free is not listed. Confirm the actual account/workspace UI before planning an end-to-end ChatGPT test. See `docs/architecture/OWNER_DECISION_DIRECT_LOCAL_OPENAI_TUNNEL_2026-12-05.md`.
