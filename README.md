# Zone MCP

Zone MCP is a local Windows MCP agent and ChatGPT plugin integration project. The repository and npm package are private, unpublished, and under staged development.

## Current product direction

- Local MCP process runs with the Windows account privileges of the user who launched it, subject to ordinary application safeguards.
- Capability categories are enabled or disabled exclusively in the connected Zone MCP plugin settings in ChatGPT. The local setup wizard does not duplicate that selector or persist category preferences.
- The connected AI client is trusted within the configured application guardrails. Zone MCP does not attempt to prove that each request was personally initiated by the human owner or distinguish normal requests from prompt injection or a compromised client.
- The proposed Remote Device/Relay topology and detailed contract are documented in `docs/architecture/REMOTE_DEVICE_AND_RELAY_ARCHITECTURE.md` and `docs/architecture/REMOTE_DEVICE_ARCHITECTURE_CONTRACT_V1.md`. D1-D4 are OWNER_APPROVED: Zone MCP account linking (not ChatGPT human-account identity proof), managed Identity Provider plus Zone MCP OAuth broker, multiple Devices per account, and logical tool categories using native ChatGPT permission controls without custom category switches. D5-D6, identity-provider vendor and local process topology remain open. No Device enrollment, relay, OAuth or credential storage is implemented.
- No Zone MCP proprietary cloud usage metering, per-user/device/session quotas or arbitrary operation-count limits. External ChatGPT/platform limits remain outside Zone MCP control. Local size, timeout, concurrency and resource bounds remain security/reliability safeguards, not usage quotas.

## Current development baseline

- Windows 10 local PC is the only validated target.
- Node.js/npm manage the local package and runtime.
- The current MCP server registers only the diagnostic `system_info` tool; all operating-system capabilities remain disabled. The current CLI Host supervisor path is a diagnostic prototype and is not approved as the final Remote Device lifecycle design.
- The development HTTP endpoint is loopback-only at `http://127.0.0.1:32145/mcp`. It is not authenticated and must not be exposed through any relay or tunnel. Host start/status/stop commands are diagnostic only; their current supervisor implementation and rendezvous lifecycle must be reviewed/replaced for the simplified Remote Device architecture.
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

Setup creates no capability-category preferences and grants no OS access. ChatGPT plugin settings are the only category selector; local Security Engine safeguards independently validate operations.

## Security and release boundary

Ordinary safeguards include strict schemas, default-deny policy, application allowlists/guardrails, path and command validation, safe process spawning, bounded I/O/output, timeouts, audit/redaction and fail-closed behavior. These are not a Windows sandbox and do not prove human intent.

The former three ZM-012 local consent modes and their local selection/approval UI are cancelled. Do not implement persistent/current-session/per-operation consent or the former Named Pipe owner-activation flow. D3 experiments are historical only; D4 must not start for that design. Any future process supervisor must be redesigned for the simplified local-agent/relay topology.

This repository is not a production-ready public plugin or published npm package. Do not publish it. Remote Device OAuth/enrollment, ChatGPT-to-relay authentication, relay API/service deployment, protected credential storage, local HTTP endpoint authentication, Host lifecycle and protected OS capability execution require separate design and implementation gates.