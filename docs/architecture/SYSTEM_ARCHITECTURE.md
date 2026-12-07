> **HISTORICAL DESIGN ? CURRENT AUTHORITY IS ZM-017 (2026-12-06).** The diagrams and policy/approval/identity pipeline below describe earlier proposals and are not the live MCP execution architecture. Current model: ChatGPT ? OpenAI Secure MCP Tunnel ? local Windows tunnel-client ? local RCommander Host running as the launching Windows account ? Windows APIs/filesystem. No Security Engine authorization, server principal, local consent, OAuth layer or configured filesystem roots are inserted into MCP calls. See `DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`, `ROADMAP.md` and `DECISION_LOG.md`.

> **CURRENT ARCHITECTURE NOTICE (2026-12-05).** The active product direction is a local Windows RCommander Host connected directly to ChatGPT through OpenAI Secure MCP Tunnel. RCommander does not operate a cloud Relay or hosted backend. This file contains older design material, including superseded consent/Activation Broker and Remote Device/Relay assumptions; use `DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` and `TRANSPORT_AND_TUNNEL.md` for current transport boundaries. HTTP versus stdio and transport-specific authentication remain open; the existing unauthenticated HTTP endpoint is not tunnel-ready.

# System Architecture

## 1. Логическая схема

```text
ChatGPT / MCP Client
        |
        | MCP JSON-RPC
        v
OpenAI Secure MCP Tunnel endpoint
        ^
        | outbound HTTPS polling / response
        |
tunnel-client (inside user's trust boundary)
        |
        | localhost / private endpoint
        v
RCommander Host
  ├── MCP Adapter (tools/resources/prompts)
  ├── Request Context + Identity
  ├── Policy Engine
  │    ├── Scope Resolver
  │    ├── Allowlist Evaluator
  │    ├── Approval Broker
  │    ├── Rate/Concurrency Limits
  │    └── Audit Writer
  ├── Task Coordinator
  ├── Domain Modules
  │    ├── Filesystem
  │    ├── Commands
  │    ├── Processes
  │    ├── Windows
  │    ├── Desktop Automation
  │    └── Git
  └── Windows Agent Adapter
          |
          v
Windows 11 APIs / PowerShell 7 / UI Automation
```

## 2. Trust boundaries

1. **Remote client boundary:** MCP input is untrusted. Tool descriptions and schemas do not replace runtime validation.
2. **Tunnel boundary:** transport confidentiality/authentication is separate from application authorization.
3. **MCP host boundary:** every call is authenticated, parsed, schema-validated, assigned a correlation ID and passed through policy.
4. **Windows Agent boundary:** agent accepts only typed, versioned requests from the local host; no arbitrary script payloads.
5. **OS boundary:** Windows ACL/UAC and user permissions remain authoritative. RCommander cannot grant itself OS rights.
6. **Secret boundary:** secret provider is isolated; values are short-lived and redacted from all normal telemetry.

## 3. Runtime topology

- Initial development: local stdio or loopback HTTP for MCP Inspector and automated tests.
- Private ChatGPT integration: Streamable HTTP or supported stdio profile behind Secure MCP Tunnel, according to current tunnel-client capabilities.
- No public listener by default.
- If HTTP is used locally, bind to loopback; validate Host and Origin; reject unexpected remote peers.
- Tunnel process is independently supervised and must not run with broader rights than the MCP host.

## 4. Component responsibilities

### MCP Adapter
Registers tools, resources and prompts. It performs input schema validation and maps requests to application services. It must not contain filesystem or shell logic.

### Policy Engine
Evaluates principal, operation, resource, path, sensitivity, risk level, approval token, limits and policy version. The default result is deny.

### Domain Modules
Implement business-level operations. They request authorization before execution and return structured results, not raw process objects.

### Windows Agent
Provides a narrow OS adapter. It validates operation type and arguments again, runs under the user account, enforces timeouts and reports structured status.

### Task Coordinator
Owns long-running operations, task state, progress events, cancellation, retention and deduplication.

### Audit Writer
Writes append-only structured events with redaction, bounded retention and tamper-evident chaining where practical.

## 5. Request lifecycle

1. Receive MCP request.
2. Validate protocol method and input schema.
3. Establish client/session context and correlation ID.
4. Resolve operation and canonical resource scope.
5. Evaluate allowlist and deny rules.
6. If needed, create a human approval request and stop before execution.
7. Revalidate policy version and resource state after approval.
8. Execute through domain module / agent.
9. Record outcome and safe metadata.
10. Return structured result with warnings and task ID if asynchronous.

## 6. Failure model

- Policy service unavailable: deny.
- Audit writer unavailable: deny for mutating and sensitive operations; read-only fallback only if explicitly configured and documented.
- Tunnel unavailable: local service may continue locally; remote calls fail closed.
- Agent unavailable: return typed unavailable error; do not silently fall back to shell.
- Task host restart: recover durable task metadata; mark non-resumable active tasks interrupted.
- Configuration invalid: refuse startup or start in safe diagnostic mode with all tools disabled.

## 7. Technology baseline

- Node.js LTS/current supported release verified at implementation time.
- TypeScript strict mode, ESM.
- Official MCP TypeScript SDK v2 packages: `@modelcontextprotocol/server`, `@modelcontextprotocol/client`.
- Zod v4 / Standard Schema-compatible validation.
- Streamable HTTP transport; stdio for local testing.
- Windows PowerShell 7 for narrowly scoped OS tasks.
- UI Automation / supported Windows APIs for desktop operations.
- Vitest; lockfile-based npm installs.
- JSON config with schema version; JSONL audit log.


## 8. Long-lived Host and local activation topology (OD-ACT-01)

Target deployment uses one long-lived RCommander Host with a loopback-only Streamable HTTP MCP endpoint. Secure MCP Tunnel client runs separately and forwards to that endpoint. The installed npm module/CLI is the local owner-control entry point and attaches to the exact Host through a local Activation Broker; it starts the canonical Host only if none exists. Host authorization is established either by verified persistent-consent recovery under OD-ACT-02/07 or by a fresh local ZM-012 owner-consent handoff. ChatGPT connectivity, tunnel reconnect and MCP discovery do not themselves activate or restore authorization. Stdio remains for local development/tests; direct stdio Tunnel was evaluated but not accepted because the documented path does not forward the per-request Authorization header needed for verified principal binding. Full topology and fail-closed rules: `LONG_LIVED_HOST_TOPOLOGY.md`; evaluation: `STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`.

## Current architecture correction — 2026-12-05

The Remote Device/Relay target described in the former supersession notice is itself superseded. The owner has confirmed the direct local product model: ChatGPT connects to the local Windows RCommander installation through OpenAI Secure MCP Tunnel. No RCommander cloud Relay, hosted identity provider, account service, remote Device registry, cloud queue or cloud database is part of the target. D1-D3 from the Relay contract are no longer applicable; D4 remains valid. See `DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`.

## Future Node.js module and Visual Studio Code integration target

RCommander is planned to evolve into a reusable Node.js module. Future architecture and package structure must follow Node.js package/module conventions, expose deliberate public entry points and TypeScript declarations, isolate platform/runtime adapters, and keep imports free of startup side effects. A future Visual Studio Code integration is planned as an optional separate extension adapter consuming the same core/security model. The exact in-process versus connected-Host integration mode remains open.

This is a future target requirement, not current functionality. `package.json` remains private and unchanged; no workspace split, public API, npm publication or VS Code extension is implemented. See `docs/architecture/NODE_MODULE_AND_VSCODE_INTEGRATION_TARGET.md`.
