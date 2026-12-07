# MCP Server Manager

**Status:** LOCAL IMPLEMENTATION AND FULL REGRESSION ACCEPTED. Sequential Thinking, Context7 and Serena passed actual local MCP proxy discovery/invocation/stop checks. stdio and Streamable HTTP fixture tests pass; HTTP connections pin the validated DNS address set to prevent DNS-rebinding between validation and connection. Protected storage uses a read-only missing-root fast path, one-process known-folder/parent-ACL validation, batched ACL application and verification, and bounded atomic writes. The full local check passed (183 tests passed / 6 skipped), and the 83-tool MCP SDK smoke passed. Refreshed Secure MCP Tunnel registry acceptance remains pending. Third-party packages are not installed automatically.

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
| mcp_<serverId>__<toolName> | Dynamic namespaced proxy for each discovered upstream tool |

Limits: 8 configured servers, 64 tools per server, 256 KiB configuration, 15-second upstream connection timeout, 30-second tool-call timeout. Configuration changes are atomic and stored under the protected RCommander user-data root.

## Configuration contract

mcp.json has a version 1 root with an mcpServers object. Each entry uses one of these forms:

- stdio: transport=stdio, enabled, absolute executable command, args array, optional absolute cwd, non-secret env overrides and server-scoped secretRefs.
- Streamable HTTP: transport=streamable-http, enabled, URL, non-secret headers and server-scoped headerSecretRefs.

New entries default to disabled. The implementation accepts only absolute .exe executables (or a bare command resolved with where.exe to an .exe), direct argument arrays and absolute working directories. It does not execute .cmd shims or concatenate shell commands.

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
- Host shutdown runs registered cleanup hooks before closing the MCP transport; active upstream stdio children are closed and their identities checked within the Host's bounded shutdown grace.
- A disconnected upstream does not block unrelated native RCommander tools. Calls are not automatically replayed.

## Security and trust boundary

Third-party MCP servers are executable code, not sandboxed plugins. They run under the Windows account and permissions of the RCommander Host. Process separation is operational isolation, not a security sandbox.

- No implicit package install, update, auto-start, service, scheduled task or startup persistence.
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
7. Typecheck, build, full regression (183 passed / 6 skipped), npm audit (0 vulnerabilities) and 83-tool MCP SDK smoke pass locally; refreshed live Secure MCP Tunnel acceptance remains pending.

## Explicit non-goals

- Cursor configuration import/export.
- Running third-party servers in a Windows security sandbox.
- Arbitrary shell command execution from configuration.
- Automatic package installation or silent server activation.
- Automatic replay of upstream tool calls.
- Cloud-hosted aggregation infrastructure.
