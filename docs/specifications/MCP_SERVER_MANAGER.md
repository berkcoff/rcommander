# MCP Server Manager

**Status:** IMPLEMENTED AND LIVE ACCEPTED. 2026-12-08 lifecycle update: enabled mcp.json entries auto-start independently with Host startup; Host shutdown cancels/settles startup and closes managed upstreams; normal RCommander restart recreates enabled servers. Live stop/start/restart acceptance confirmed all 7 enabled entries running after each start and all prior upstream PIDs absent after stop. Full repository regression: all 36 test files executed successfully; 231 tests passed, 4 skipped, 0 failed (executed in bounded groups). Typecheck and production build pass. Read-only stdio smoke passed with 84 native tools and 128 dynamic upstream tools; protected-storage CRUD and adapter rendering were intentionally skipped in read-only smoke and are covered by the test suite. P1 real ChatGPT-to-upstream invocation is verified through the existing frozen catalog gateway; P2 remote catalog notification/reconnect behavior remains open. Third-party packages are not installed automatically.

## Purpose and approved scope

RCommander manages independently configured MCP servers and aggregates their tools into one RCommander connection. Upstreams remain independent processes or remote endpoints. Approved scope:

- one versioned configuration file at %USERPROFILE%\.RCommander\config\mcp.json;
- stdio and Streamable HTTP transports;
- explicit configure / enable / disable / start / stop / restart / status / refresh / remove operations;
- namespaced upstream tools exposed by the RCommander Host;
- initial compatibility targets: Sequential Thinking, Serena and Context7;
- no Cursor configuration import/export.

## Implemented MCP tools

| Tool | Purpose |
|---|---|
| mcp_server_list | List configured servers, enabled state, transport, connection status and safe metadata |
| mcp_server_configure | Create or replace one stopped server's configuration; new servers default disabled |
| mcp_server_enable / mcp_server_disable | Change explicit activation state; disable requires the server to be stopped |
| mcp_server_start | Start one enabled server and discover tools |
| mcp_server_stop | Close one managed upstream and wait for an owned stdio process to exit |
| mcp_server_restart | Stop and explicitly restart one server |
| mcp_server_status | Check transport health and exact stdio process identity |
| mcp_server_refresh | Re-discover and atomically replace proxy registrations |
| mcp_server_tools_list | List upstream tool names, schemas and proxy names |
| mcp_server_tool_call | Direct static gateway for MCP clients that expose this native tool; frozen ChatGPT catalogs use the existing powershell_execute envelope instead |
| mcp_<serverId>__<toolName> | Dynamic namespaced proxy for each discovered upstream tool |

For ChatGPT connectors that retain a frozen tool-definition snapshot, mcp_server_tools_list returns live upstream schemas and the invocation template. The caller submits the template through the already-published powershell_execute tool using the # RCOMMANDER-MCP-CALL envelope. Host recognizes the reserved prefix and dispatches directly through McpServerManager.callTool and the existing Bridge session; it does not execute the envelope as PowerShell. This keeps the ChatGPT-visible tool set stable across local server/tool additions and removals. Dynamically registered mcp_<serverId>__<toolName> tools remain available to MCP clients that support dynamic catalog discovery.

Limits: 8 configured servers, 64 tools per server, 256 KiB configuration, 15-second upstream connection timeout, 30-second tool-call timeout. Configuration changes are atomic and stored under the protected RCommander user-data root.

## Configuration contract

mcp.json has a version 1 root with an mcpServers object. Each entry uses one of these forms:

- stdio: transport=stdio, enabled, absolute executable command, args array, optional absolute cwd, non-secret env overrides and server-scoped secretRefs.
- Streamable HTTP: transport=streamable-http, enabled, URL, non-secret headers and server-scoped headerSecretRefs.

New entries default to disabled. At Host startup, every entry with enabled=true is started automatically; entries with enabled=false are skipped. An enabled entry can also be started or stopped explicitly while the Host is running. Host shutdown closes all upstreams started by that Host. Restarting RCommander is an ordinary Host/Tunnel Client restart: the new Host instance starts the enabled entries from mcp.json without a separate per-server restart workflow. The implementation accepts only absolute .exe executables (or a bare command resolved with where.exe to an .exe), direct argument arrays and absolute working directories. It does not execute .cmd shims or concatenate shell commands.

For stdio:
- env accepts bounded non-secret environment overrides only. Secret-like and host-reserved names are rejected.
- secretRefs maps child environment variable names to exact server-scoped Windows Credential Manager targets of the form RCommander-MCP-<serverId>-<ENV_NAME>.
- Child environments are constructed from a small OS allowlist plus explicit overrides and credential references; known host runtime credentials are scrubbed.
- stdout is reserved for MCP framing; stderr is captured only in a bounded in-memory tail and never returned with secret values.

For Streamable HTTP:
- remote endpoints require HTTPS; HTTP is allowed only for loopback development endpoints;
- URL userinfo, query strings and fragments are rejected;
- plain secret-bearing headers are rejected; use server-scoped Credential Manager references;
- redirects are disabled; DNS answers containing private/special-use addresses are rejected and each transport pins connections to the validated address set to prevent DNS-rebinding between validation and connection. The pinned Undici Agent is closed with the transport.

## Aggregation and lifecycle

- Upstream tool names are normalized to mcp_<serverId>__<toolName>; collisions and invalid names fail closed.
- Input/output JSON schemas and descriptions are size/depth/node-bounded; invalid tool names and excessive schema structures are rejected; upstream descriptions are explicitly marked untrusted data.
- Each proxy re-checks that its owning upstream remains the active instance before forwarding.
- Refresh restores the previous proxy set if a replacement fails.
- Stopping unregisters proxies, closes the owned transport and waits for the exact stdio PID + creation-time identity. It does not force-kill an unverified process.
- Host startup reads mcp.json and starts all enabled entries; startup attempts run independently so one unavailable upstream does not block the others. Startup failures are logged by server ID and safe error code; no secret values or arguments are logged.
- Host shutdown aborts in-flight startup/operations, waits for startup settlement, runs registered cleanup hooks before closing the MCP transport, and closes active upstream stdio children with exact PID + creation-time identity checks within the Host's bounded shutdown grace.
- A disconnected upstream does not block unrelated native RCommander tools. Calls are not automatically replayed.

### Upstream catalog synchronization

- Upstreams that establish MCP `tools/list_changed` subscriptions use event-driven catalog refresh.
- If an upstream does not advertise or establish that subscription, Bridge uses an automatic polling fallback (30-second default) instead of treating successful initial discovery as permanently synchronized or requiring manual refresh.
- Polls are serialized/coalesced through the generation-scoped refresh coordinator. Each successful poll validates and commits the complete catalog; changed definitions update the aggregate snapshot and Host proxy projection.
- A polling refresh failure marks synchronization `degraded`, preserves the last known-good catalog, records the error and retries on the next polling interval. A later successful refresh returns synchronization to `running`.
- A lost notification subscription downgrades that upstream to polling fallback. A process that has actually exited or cannot answer `tools/list` remains degraded/disconnected; polling does not disguise upstream failure.
- `mcp_server_status` reports the actual synchronization state, capability, mode (`notifications` or `polling`), polling interval when applicable, last successful refresh time and last error code.
- Poll timers are generation-scoped, do not overlap refreshes, and are cancelled on upstream stop or Host shutdown.

This is automatic bounded-staleness synchronization, not push-notification equivalence: a tool catalog change on a polling-only upstream is detected on the next successful poll.

## Security and trust boundary

Third-party MCP servers are executable code, not sandboxed plugins. They run under the Windows account and permissions of the RCommander Host. Process separation is operational isolation, not a security sandbox.

- No implicit package install/update, OS service, scheduled task or startup persistence. Auto-start applies only to entries explicitly marked enabled in mcp.json and only for the lifetime of the RCommander Host; disabled entries are never auto-started.
- No local per-call Allow/Deny prompt; plugin capability settings remain in ChatGPT.
- Exact process identity, bounded I/O/time, strict schemas, protected data storage, secret references and fail-closed behavior are required.
- A missing read-only catalog returns empty without creating protected storage. The first write resolves the canonical Windows known folder, validates parent ACLs, batch-applies/verifies root and managed-directory ACLs, and atomically writes lock/temp files with ACL verification before and after commit.
- Windows ACL PowerShell calls are bounded at 60 seconds; manager operations and matching SDK smoke-client requests are bounded at 90 seconds.
- Do not expose secret values in configuration, tool schemas, status, logs or process details.
- Cursor configuration import/export is explicitly excluded.

## Initial installed compatibility candidates (machine inventory, 2026-12-06)

- @modelcontextprotocol/server-sequential-thinking 2.1.1 — globally installed npm package; executable entry point is its package dist/index.js, launched through the absolute Node executable.
- @upstash/context7-mcp 4.7.0 — globally installed npm package; executable entry point is its package dist/index.js, launched through the absolute Node executable.
- serena-agent 2.1.0 — installed as a uv tool; serena.exe exposes start-mcp-server, including --project, --context, --transport and dashboard controls.

Actual local integration acceptance (2026-12-06): all three installed servers were started as owned stdio children through McpServerManager, their tool catalogs were discovered, representative namespaced tools were invoked, and each child was stopped and identity-checked. Sequential Thinking returned a successful sequentialthinking result; Context7 resolved React and returned documentation results; Serena ran get_symbols_overview against src/mcp-manager.ts. No packages were installed during this acceptance. Refreshed ChatGPT Secure MCP Tunnel calls remain a separate pending gate because the currently attached ChatGPT registry still exposes the prior 58-tool snapshot.

## Acceptance gates

1. Strict mcp.json schema, disabled-by-default behavior, atomic persistence and secret references pass tests.
2. stdio lifecycle works on Windows with a real child process; Host shutdown closes the exact child.
3. Streamable HTTP connection, proxying, timeouts and SSRF controls pass loopback fixtures.
4. Aggregated tools are namespaced, discoverable and invokable through the MCP protocol.
5. A broken or disabled upstream does not make native RCommander tools unavailable.
6. Sequential Thinking, Serena and Context7 pass local live discovery and representative namespaced tool invocation; refreshed ChatGPT Secure MCP Tunnel calls remain pending.
7. Typecheck, build, full repository regression (all 36 test files executed; 231 passed / 4 skipped / 0 failed) and read-only MCP SDK smoke (84 native tools plus 128 dynamic upstream tools) pass locally. P1 live ChatGPT-to-upstream invocation is verified; P2 remote catalog notification/reconnect behavior remains open.
8. Host startup auto-starts every enabled mcp.json entry, isolates per-server startup failures, and Host shutdown closes each owned upstream; a Host restart recreates enabled upstreams from configuration.

## Explicit non-goals

- Cursor configuration import/export.
- Running third-party servers in a Windows security sandbox.
- Arbitrary shell command execution from configuration.
- Automatic package installation or activation of disabled server entries.
- Automatic replay of upstream tool calls.
- Cloud-hosted aggregation infrastructure.
