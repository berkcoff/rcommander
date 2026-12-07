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
RCommander server
```

## Design constraints

- The tunnel is an external transport, not a RCommander-operated service. The exact local authentication/context available to the MCP server must be verified before production connection; do not infer a user identity from tunnel credentials or IDs. The local Security Engine evaluates every tool call.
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

## Historical ZM-014 Sign in with ChatGPT callback research — not a current requirement

The following is retained as historical research only; the direct-local architecture has not approved a separate RCommander account-pairing feature. OpenAI's documented open-source/local Sign in with ChatGPT flow uses a temporary HTTP loopback callback on `127.0.0.1` (fixed path, per-attempt port allowed after registration). It does not require a static public IP, public DNS, external HTTPS callback, inbound router port or a public listener on Home-PC. The local app must start the callback listener before launching the system browser and use the exact callback URI for that authorization attempt. This callback is separate from the MCP HTTP endpoint and must never be exposed through Secure MCP Tunnel.

The local app still requires outbound HTTPS to OpenAI authorization/token/JWKS services. Separately, tunnel-client requires outbound HTTPS to `api.openai.com:443` (or `mtls.api.openai.com:443` with control-plane mTLS) and local reachability to the private MCP endpoint. See `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`.

Project eligibility and identity-only scope availability remain open; the documented protocol is not proof that this private repository has been approved for the integration. No callback or identity code is implemented.

## ChatGPT access caveat

Custom MCP availability and write-capability depend on the ChatGPT plan/workspace and current product support. The local RCommander server remains useful with other MCP clients even if ChatGPT Free cannot attach full write-capable custom servers. Do not make ChatGPT integration a blocker for core server development.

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


## Current direct-local topology — 2026-12-05

The current product direction is direct ChatGPT-to-local RCommander connectivity through OpenAI Secure MCP Tunnel. RCommander does not operate a cloud Relay, hosted backend, Remote Device enrollment service, account namespace, cloud queue or cloud database. The user's Windows PC runs the RCommander Host and the local tunnel-client makes the outbound connection.

The production MCP binding (loopback Streamable HTTP versus stdio child process), local Host lifecycle, tunnel-client supervision and exact authentication/context propagation remain OPEN for technical review. The previous STDIO candidate is historical and reopened for reassessment under the direct-local model. The current HTTP endpoint remains unauthenticated and is NOT tunnel-ready. Do not connect a live ChatGPT tunnel until the transport-specific authentication and local process trust gates are closed.

The local ZM-012 persistent/current-session/per-operation consent modes, local category selector, Activation Broker and Named Pipe owner-handoff are cancelled. Do not reintroduce them. D4 ChatGPT-native capability settings remain valid. See `DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` for current boundaries and D5/D6 scope.

**External quota boundary:** RCommander does not add a Zone-operated cloud usage-metering or operation-quota service. OpenAI Secure MCP Tunnel remains an external transport and retains its own service limits; local safety/resource bounds remain separate from product usage quotas.
