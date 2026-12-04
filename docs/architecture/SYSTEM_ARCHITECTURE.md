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
Zone MCP Host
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
5. **OS boundary:** Windows ACL/UAC and user permissions remain authoritative. Zone MCP cannot grant itself OS rights.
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

Target deployment uses one long-lived Zone MCP Host with a loopback-only Streamable HTTP MCP endpoint. Secure MCP Tunnel client runs separately and forwards to that endpoint. The interactive PowerShell Launcher attaches to the exact running Host through a local Activation Broker; it starts the canonical Host only if none exists. The Host remains unactivated until the owner completes the local handoff and selects a ZM-012 authorization mode. ChatGPT connectivity, tunnel reconnect and MCP discovery do not activate it. Current stdio remains a local-test transport and is not independently attachable. Full topology and fail-closed rules: LONG_LIVED_HOST_TOPOLOGY.md. Official tunnel-client HTTP endpoint support must be verified before implementation.
