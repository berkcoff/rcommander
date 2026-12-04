# Transport and Secure MCP Tunnel

## Decision

Use **Option A — OpenAI Secure MCP Tunnel** for the private ChatGPT path. The MCP server remains inside the user's trust boundary. Do not expose a public inbound listener or configure router port forwarding as part of the default deployment.

## Topology

```text
ChatGPT supported custom MCP surface
          |
OpenAI-hosted tunnel endpoint
          ^
          | outbound HTTPS polling + response
          |
tunnel-client on Home-PC
          |
local stdio command OR private HTTP MCP endpoint
          |
Zone MCP server
```

## Design constraints

- The tunnel is transport, not authorization. Zone MCP must still authenticate/identify sessions and evaluate every tool call.
- Tunnel API key and tunnel ID are not stored in repository files or printed to chat/logs.
- Keep credentials in an OS-protected store or secure environment injection.
- Run tunnel-client under a standard user account.
- The MCP server should bind to loopback when HTTP is used locally.
- Restrict tunnel-client to the local MCP process/endpoint and documented outbound HTTPS destinations.
- Health and readiness checks must distinguish tunnel connected, MCP reachable and application policy ready.
- On tunnel loss, remote operations stop; local server state remains safe.
- Do not run multiple tunnel clients to attempt to multiply service quotas.

## Development and deployment modes

1. **Local test:** MCP Inspector / test client over stdio; no tunnel required.
2. **Private ChatGPT test:** tunnel configured from Platform with correct organization/workspace association and permissions.
3. **Operational mode:** supervised MCP server + tunnel-client; restart policy, health checks and safe shutdown.

## External constraints

Secure MCP Tunnel has service-side limits and account/workspace permission requirements. It does not remove all external quotas. Current official documentation lists request-rate, serialized payload, queue and deadline limits; those are service protections, not guarantees. Verify current values before deployment.

## Local Sign in with ChatGPT callback (ZM-014 research)

OpenAI's documented open-source/local Sign in with ChatGPT flow uses a temporary HTTP loopback callback on `127.0.0.1` (fixed path, per-attempt port allowed after registration). It does not require a static public IP, public DNS, external HTTPS callback, inbound router port or a public listener on Home-PC. The local app must start the callback listener before launching the system browser and use the exact callback URI for that authorization attempt. This callback is separate from the MCP HTTP endpoint and must never be exposed through Secure MCP Tunnel.

The local app still requires outbound HTTPS to OpenAI authorization/token/JWKS services. Separately, tunnel-client requires outbound HTTPS to `api.openai.com:443` (or `mtls.api.openai.com:443` with control-plane mTLS) and local reachability to the private MCP endpoint. See `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`.

Project eligibility and identity-only scope availability remain open; the documented protocol is not proof that this private repository has been approved for the integration. No callback or identity code is implemented.

## ChatGPT access caveat

Custom MCP availability and write-capability depend on the ChatGPT plan/workspace and current product support. The local Zone MCP server remains useful with other MCP clients even if ChatGPT Free cannot attach full write-capable custom servers. Do not make ChatGPT integration a blocker for core server development.

## Setup runbook outline

1. Verify account/workspace and Platform organization permissions.
2. Create or select a tunnel endpoint.
3. Install supported tunnel-client release from official source.
4. Configure profile locally without exposing secrets.
5. Run tunnel-client doctor/readiness checks.
6. Start local MCP server and tunnel-client.
7. Register private custom MCP endpoint in supported ChatGPT workspace.
8. Test harmless read-only tool first.
9. Test approval-required action in a controlled fixture.
10. Verify revocation, tunnel disconnect and audit behavior.


## Target long-lived Host topology (OD-ACT-01)

The target deployment topology is one supervised long-lived Zone MCP Host exposing a loopback-only Streamable HTTP MCP endpoint, with Secure MCP Tunnel client running as a separate outbound transport process. The local PowerShell Launcher attaches to the exact Host through its local Activation Broker. The Host may already be reachable by ChatGPT while still in HOST_UNACTIVATED; only a verified local interactive PowerShell handoff plus explicit owner mode selection activates authorization.

The current stdio entry point remains appropriate for local tests, but a separate PowerShell process cannot safely attach to an MCP server's stdio streams. It is therefore not the target deployment topology. The tunnel-client must not silently spawn duplicate Hosts or treat reconnect as activation. See docs/architecture/LONG_LIVED_HOST_TOPOLOGY.md for singleton, endpoint authentication, rendezvous, lifecycle, failure invariants and implementation gates.

**T1 documentation feasibility: PASSED.** Current official Secure MCP Tunnel documentation explicitly supports a private MCP server reachable over HTTP or stdio and instructs HTTP profiles to use the MCP server URL. The exact tunnel-client profile and live forwarding for Zone MCP have not been configured or verified.

**T2 transport adapter: IMPLEMENTED.** `src/http.ts` provides a loopback-only Streamable HTTP endpoint at `127.0.0.1:32145/mcp` by default, with Host/Origin validation and bounded request bodies. Stdio remains the local test path. The endpoint exposes only `system_info` and has no OAuth; it must not be connected to Secure MCP Tunnel or exposed through another network listener until OAuth Resource Server verification and local endpoint authentication are implemented. All OS capabilities remain disabled.
