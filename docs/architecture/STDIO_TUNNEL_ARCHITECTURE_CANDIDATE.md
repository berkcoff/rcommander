# STDIO + Secure MCP Tunnel — Architecture Candidate Evaluation

Status: **EVALUATED / NOT ACCEPTED AS THE PRODUCTION TRANSPORT**
Date: 2026-12-05
Scope: compare a direct stdio child-process deployment with the already owner-approved loopback Streamable HTTP topology.
Decision authority: this review does not amend or supersede OD-ACT-01.

## 1. Executive result

The direct stdio topology is technically supported by OpenAI Secure MCP Tunnel and is attractive because it removes the local HTTP listener and its HTTP-specific endpoint-authentication surface.

However, the current Zone MCP authorization model requires every protected MCP request to be bound to a cryptographically verified OAuth Resource principal (issuer + subject). Current official tunnel-client documentation states that connector-forwarded Authorization is applied to an HTTP MCP origin, while stdio has no HTTP-header hop. The documentation does not define an equivalent per-request authenticated-principal channel for stdio.

Therefore, the direct stdio candidate cannot currently satisfy the approved identity and authorization-session contract. Do not select it for production, do not infer a ChatGPT identity from tunnel ID, process environment, MCP arguments, tool metadata, or the fact that tunnel-client launched the child.

**Recommendation:** retain OD-ACT-01's loopback Streamable HTTP MCP endpoint for the private ChatGPT/Tunnel path; retain stdio for local development, tests and standalone local MCP clients. Reconsider stdio only if OpenAI documents and supports a verifiable per-request principal channel for stdio and a prototype proves the full authorization binding without weakening existing requirements.

## 2. Candidate topology

```text
ChatGPT
   |
OpenAI Secure MCP Tunnel
   |
tunnel-client (one active instance per tunnel_id)
   |
supervised stdio child process
   |
Zone MCP Host
```

This candidate would eliminate the Zone MCP HTTP listener and local HTTP Host/Origin checks. It would not eliminate the Secure MCP Tunnel service, OpenAI's external transport limits, local owner consent, the Security Engine, audit, or the need for a separate local control channel.

## 3. Verified advantages

- OpenAI Secure MCP Tunnel officially supports local MCP servers launched as stdio child processes using `--mcp.command` / `MCP_COMMAND`.
- The tunnel-client supervises the stdio child. Its default failure policy restarts a child after unexpected exit, stdout EOF or stdin write failure; in-flight calls may fail and are not guaranteed to be replayed.
- No local MCP HTTP listener is needed for this transport.
- The MCP server must keep stdout exclusively for MCP protocol frames; diagnostics/logging belong on stderr.
- A separate Named Pipe remains necessary for local owner control because the stdio stream is owned by the tunnel-client and must contain only MCP protocol traffic.

## 4. Blocking identity/authentication gap

The official tunnel-client architecture documentation distinguishes HTTP and stdio:

- Connector-forwarded `Authorization` is applied to the configured MCP server origin for HTTP.
- The same documentation explicitly says stdio has no HTTP-header hop.
- HTTP-only `MCP_EXTRA_HEADERS` and MCP-side mTLS do not apply to stdio.
- The current documentation does not define another trusted per-request identity field delivered to a stdio child.

Zone MCP's approved authorization model cannot treat tunnel-client's runtime API key as the ChatGPT user. That key authenticates the tunnel-client to the OpenAI control plane; it is not the end-user Resource principal. Nor can Zone MCP trust a principal supplied in MCP arguments or arbitrary metadata.

This is a hard blocker, not an implementation detail. OD-AUTH-01 / ZM-013 and OD-ACT-02 / OD-ACT-07 require exact verified principal binding. No weaker fallback is approved.

## 5. Lifecycle and deployment constraints

The current official tunnel-client documentation imposes these stdio constraints:

- Only one active tunnel-client instance may use a given tunnel ID with stdio bindings.
- This includes temporary overlap during restart or upgrade.
- Each tunnel-client instance owns a separate stdio child; requests are not pinned to the child that received initialize.
- Stop the old runtime before starting its replacement.
- The default child restart policy can restart the MCP child, but requests in flight may fail. An external supervisor can instead select the `exit` failure policy and restart the entire tunnel-client.
- Do not use multiple tunnel-client instances to multiply service allowances; OpenAI limits are external transport controls.

These constraints are manageable for one installation/one logical connection, but they make process ownership and restart sequencing explicit requirements.

## 6. Comparison with the approved HTTP topology

| Concern | Direct stdio candidate | Approved loopback HTTP target |
|---|---|---|
| Local MCP listener | No HTTP listener | Loopback-only HTTP listener |
| Connector Authorization | No documented HTTP-header hop to child | Forwarded Authorization reaches configured HTTP MCP origin |
| OAuth Resource principal verification | No documented per-request bearer channel; blocked | Technically compatible, implementation still absent |
| MCP stdout discipline | Strict protocol-only stdout | Not applicable to HTTP process stdout |
| Local owner control | Separate Named Pipe still required | Separate Named Pipe still required |
| Tunnel child supervision | tunnel-client owns/restarts MCP child | tunnel-client connects to separately supervised Host |
| Same tunnel ID concurrency | One active stdio client; no overlap | HTTP can support other topologies, but Zone MCP still requires one logical Host/client by owner decision |
| Local security/consent | Still required | Still required |

HTTP is not production-ready today either. The existing `src/http.ts` endpoint binds to 127.0.0.1 and validates Host/Origin and request bounds, but it has no OAuth Resource Server verification or local tunnel-client-to-Host authentication. It must not be exposed through Secure MCP Tunnel until those protections and Host trust gates are implemented.

## 7. Desktop Commander comparison

Desktop Commander is a useful reference for the local MCP server model, npm/CLI packaging, stdio transport, and separation between its local server and separate Remote Device offering. Its local stdio pattern does not solve Zone MCP's approved ChatGPT-principal verification requirement. Its remote service architecture is not a reason to copy a cloud relay, telemetry service, or quota/metering backend into Zone MCP.

Zone MCP should continue using the official MCP SDK and its own smaller local Security Engine / audit / Windows authorization design. Reuse of upstream code, if ever proposed, requires a separate MIT notice, dependency and security review. No upstream code is copied by this candidate.

## 8. Product quota boundary

Zone MCP does not introduce its own proprietary cloud service to meter operations or impose daily/monthly/per-user/per-device operation quotas. OpenAI Secure MCP Tunnel remains an external transport and retains its own plan, workspace, request-rate, queue, payload-size and deadline constraints. Local message-size, timeout, concurrency and resource bounds remain security/stability controls, not product usage quotas.

## 9. Decision and implementation boundary

- OD-ACT-01 remains **OWNER-APPROVED** for one long-lived Host with a loopback Streamable HTTP MCP endpoint and a separate Secure MCP Tunnel client.
- This candidate is **not accepted** as a production replacement because its documented transport does not deliver the authenticated per-request principal required by the current contract.
- No Owner Decision is silently changed.
- No implementation is authorized by this evaluation.
- Existing stdio support remains for local development/tests.
- D3 remains OPEN / NOT ACCEPTED; D4 has not started.
- OAuth Resource Server, local HTTP endpoint authentication, Host supervisor, production rendezvous lifecycle, Activation Broker integration, OD-ACT-06, OD-ACT-08 and identity-provider eligibility remain separate gates.

## 10. Official references checked 2026-12-05

- OpenAI Secure MCP Tunnel: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- tunnel-client architecture and authentication/data-flow matrix: https://github.com/openai/tunnel-client/blob/master/docs/architecture.md
- tunnel-client stdio bindings, failure policy and deployment limits: https://github.com/openai/tunnel-client/blob/master/docs/configuration.md
- tunnel-client connector behavior: https://github.com/openai/tunnel-client/blob/master/docs/connectors.md
- MCP stdio transport: https://modelcontextprotocol.io/specification/2025-11-25/basic/transports

## Supersession notice - 2026-12-05

The owner subsequently selected the Desktop Commander-style Remote Device / relay architecture as the Zone MCP remote-transport target. OpenAI Secure MCP Tunnel is no longer the intended product transport (it may remain a development/evaluation option). The detailed Zone MCP device OAuth, relay protocol, ChatGPT-to-relay authentication, lifecycle and deployment design are still required before implementation. See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.
