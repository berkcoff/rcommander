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
private loopback Streamable HTTP MCP endpoint (stdio remains for local development/tests only)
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

The owner-approved target deployment topology is one supervised long-lived Zone MCP Host exposing a loopback-only Streamable HTTP MCP endpoint, with Secure MCP Tunnel client running as a separate outbound transport process. The installed npm module/CLI is the local owner-control entry point and attaches to the exact Host through its local Activation Broker; no separate installed Native Launcher or standalone PowerShell application is required. Persistent-consent recovery follows OD-ACT-02/07 and may occur after Host restart only when all protected bindings verify. See `LONG_LIVED_HOST_TOPOLOGY.md` for the full contract.

Stdio remains supported for local development/tests and standalone local MCP clients. A direct stdio + Secure MCP Tunnel production alternative was evaluated in `STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md` and was not accepted: current official tunnel-client documentation says connector Authorization has no HTTP-header hop to a stdio child, so the exact OAuth Resource principal required by Zone MCP cannot currently be verified on that path. Do not silently substitute tunnel ID, runtime key, process identity or MCP arguments for the verified principal.

**T1 documentation feasibility: PASSED WITH TRANSPORT-SPECIFIC AUTH LIMITS.** Official Secure MCP Tunnel supports both HTTP and stdio, but only the HTTP path currently documents forwarding connector Authorization to the MCP server origin. The exact Zone MCP HTTP profile and live forwarding remain unverified.

**T2 transport adapter: IMPLEMENTED, NOT TUNNEL-READY.** `src/http.ts` provides a loopback-only Streamable HTTP endpoint at `127.0.0.1:32145/mcp` by default, with Host/Origin validation and bounded request bodies. It exposes only `system_info`; it has no OAuth Resource Server verification or local tunnel-client-to-Host authentication. It must not be connected to Secure MCP Tunnel until those protections and Host trust gates are implemented. All OS capabilities remain disabled.

**External quota boundary:** Zone MCP does not add a proprietary cloud usage-metering or operation-quota service. OpenAI Secure MCP Tunnel retains its own service limits (currently documented request-rate, queue, payload-size and deadline bounds); local safety/resource bounds remain separate from product usage quotas.

## Supersession notice - 2026-12-05

The owner subsequently selected the Desktop Commander-style Remote Device / relay architecture as the Zone MCP remote-transport target. OpenAI Secure MCP Tunnel is no longer the intended product transport (it may remain a development/evaluation option). The detailed Zone MCP device OAuth, relay protocol, ChatGPT-to-relay authentication, lifecycle and deployment design are still required before implementation. See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.
