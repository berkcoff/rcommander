# ChatGPT frozen-catalog gateway

**Status:** Implemented in RCommander Host; live ChatGPT-to-upstream call verified 2026-12-08.

## Purpose

ChatGPT custom MCP apps may expose a frozen tool-definition snapshot. A new upstream server or changed upstream tool must therefore not require a new ChatGPT-visible tool definition.

RCommander uses already-published native tools as a stable control plane:
- `mcp_server_list` identifies configured servers.
- `mcp_server_tools_list` returns the live upstream tool catalog, JSON input schemas and a gateway invocation template.
- `powershell_execute` is the stable invocation transport already present in the ChatGPT catalog.

## Invocation contract

The caller passes the following text as the `script` argument of `powershell_execute`:

```text
# RCOMMANDER-MCP-CALL
{"serverId":"playwright","toolName":"browser_tabs","arguments":{"action":"list"}}
```

The Host recognizes this reserved prefix before starting PowerShell. It validates the JSON envelope and dispatches directly to `McpServerManager.callTool`, which resolves the original upstream tool name from the current Bridge snapshot and invokes it through the existing upstream session.

The envelope is not executed as PowerShell. Requests without the reserved prefix continue through the ordinary PowerShell execution path unchanged.

## Runtime behavior and constraints

- The upstream server must be configured and enabled. Host startup automatically starts enabled entries; if the Host is already running when the server is enabled, call mcp_server_start before using the gateway.
- Server IDs and tool names are validated; unknown servers/tools fail with manager errors.
- Arguments must be a JSON object; extra envelope properties are rejected.
- Envelope payload is bounded to 30,000 characters.
- Gateway calls use the normal bounded operation lifecycle, cancellation signal and 45-second Host timeout.
- The existing Bridge session is reused, preserving upstream state (for example, the Playwright browser session).
- Current tool schemas are obtained from `mcp_server_tools_list` immediately before selecting/calling a tool.
- Dynamic namespaced proxy tools remain available to clients that support live catalog discovery.

## Verification

- Parser tests cover valid requests, ordinary PowerShell pass-through and malformed/invalid envelopes.
- Manager tests cover upstream invocation through the Bridge and the gateway template returned by `toolsList`.
- Live end-to-end test through the existing ChatGPT registry and Secure MCP Tunnel:
  1. `mcp_server_tools_list({serverId:"playwright"})` returned 25 tools and the gateway template.
  2. `powershell_execute({script:"# RCOMMANDER-MCP-CALL\\n{...browser_tabs...}"})` returned the Playwright result: `0: (current) [](about:blank)`.
- No Tunnel Client configuration/profile/source was changed and no ChatGPT app refresh or republication was performed.

This proves basic upstream discovery and invocation through the stable native tool surface. Dynamic catalog notifications, cancellation under real remote interruption, and reconnect behavior remain separate P2 work.
