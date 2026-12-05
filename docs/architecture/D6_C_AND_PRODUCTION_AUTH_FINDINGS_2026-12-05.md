# D6-C and production authentication findings

Date: 2026-12-05
Status: **DOCUMENTATION / RESEARCH COMPLETE FOR THE CURRENT DECISION; NO RUNTIME OR CREDENTIAL CHANGES**

## Purpose and scope

This note records only findings that change the next engineering decision: whether a disruptive D6-C live test is justified, and what production authentication choices are actually supported by OpenAI. It is not a general security audit. No tunnel, Host, credential, ChatGPT connection, local profile, or capability was changed.

## D6-C: what is known without interrupting the live tunnel

Verified on the authorized Windows device:

- The currently running `tunnel-client.exe` is PID `7888`, launched from the previously verified v0.0.22 extraction directory.
- Running that exact binary's `help run` reports `--mcp.stdio-failure-policy` with default `restart` and describes it as recovery after an unexpected stdio child loss.
- The current Zone MCP Host implements bounded stdio shutdown: stop accepting calls, abort active operation contexts, drain/close within the 10-second maximum, and keep stdout protocol-clean. Its disposable SIGTERM smoke test passed in the full Windows check.

The official tunnel-client configuration reference documents the `restart` behavior: an unexpected stdio child exit/EOF/write failure starts a replacement child; in-flight calls may fail and are not replayed; the caller must initialize the replacement child before retrying. The v0.0.19 release notes identify stdio child recovery as an introduced feature, so this behavior predates the locally observed v0.0.22 client.

**Practical conclusion:** the transport already has a documented child-recovery path. D6-C local shutdown is implemented. What remains unverified is the exact live ChatGPT sequence after the local Host child exits: replacement child starts, ChatGPT performs a fresh initialization, and a subsequent harmless `system_info` call succeeds. This test would interrupt the active connection and is not required merely to reconfirm the documented default. Defer it until a release or new tool depends on an end-to-end recovery guarantee, then run one controlled test window with only `system_info` enabled. Never retry an interrupted mutation automatically.

## Production authentication: supported facts and actual gap

### Secure MCP Tunnel is transport, not application authentication

OpenAI documents that `tunnel-client` authenticates to the OpenAI tunnel control plane using its Runtime API key. That credential authorizes tunnel use; it does not identify the human ChatGPT user to Zone MCP. The tunnel does not replace the MCP server's own authentication or authorization.

OpenAI's current Secure MCP Tunnel guide explicitly states that OAuth discovery can travel through the tunnel while the MCP server remains private. The authorization server is **not** automatically tunneled: it must be reachable by the OAuth flow (the guide calls out public internet and the tunnel-client host as relevant reachability paths). The guide supports both stdio and HTTP MCP targets, but does not state that stdio itself carries a per-request HTTP Authorization header. Do not infer header forwarding to stdio.

### Standard ChatGPT MCP OAuth

The current OpenAI authentication guide describes OAuth 2.1 / MCP authorization:

- ChatGPT acts as OAuth client and uses Authorization Code + PKCE S256.
- The MCP resource server publishes protected-resource metadata; the authorization server publishes OAuth/OIDC discovery metadata.
- The `resource` value must be propagated into the issued token, normally as `aud`.
- ChatGPT sends `Authorization: Bearer ...` on subsequent MCP requests.
- The MCP server must validate signature, issuer, audience/resource, expiry/not-before and scopes on every request.
- OpenAI recommends an established identity provider rather than a bespoke implementation.

This is a supported general integration pattern for an authenticated MCP server. It authenticates the user against the selected authorization server; it does **not** by itself prove that the account is the user's ChatGPT account.

### Sign in with ChatGPT

OpenAI now documents Sign in with ChatGPT as an official way for an application to obtain verified OpenAI account identity through OIDC. However, the dedicated **ChatGPT plugin connector integration** is documented as available only to selected commercial partners in a limited trial. It must not be treated as generally available for this custom MCP connector unless OpenAI confirms eligibility for this project.

The separate Sign in with ChatGPT website / open-source app flows are not automatically interchangeable with the connector's OAuth transaction. Wiring a local sign-in session into MCP request authorization would be a distinct architecture and must not be assumed to provide authenticated per-request ChatGPT identity.

## Decision boundary for Zone MCP

The current direct-local owner-approved trust model says the connected AI/MCP client is trusted within local application safeguards; Zone MCP does not prove that a human personally initiated each call. The product does not operate a Zone MCP cloud account, hosted IdP, OAuth broker or Relay.

Therefore there are two materially different production policies, and neither should be silently selected:

1. **Retain the approved direct-local trust boundary:** treat the configured ChatGPT connector/tunnel/workspace access as the remote client boundary, keep local safeguards and least privilege mandatory, and explicitly decide whether anonymous MCP calls over this private tunnel are acceptable for each tool class. The successful `No authentication` test is evidence only for `system_info`, not production approval for filesystem or mutation tools.
2. **Require user-authenticated MCP requests:** select an established external OAuth/OIDC provider and implement its resource-server contract over a transport that demonstrably delivers the Bearer token to Zone MCP. This adds an external identity dependency and authenticates that provider's account, not necessarily the ChatGPT account. No provider has been selected or approved.

If the non-negotiable requirement is cryptographic proof of the actual ChatGPT account inside every connector tool call, the generally documented custom-connector OAuth path does not provide that by itself. Sign in with ChatGPT connector integration is currently limited-trial. Until OpenAI confirms availability or a new supported mechanism is established, that specific identity requirement remains blocked; do not substitute another provider or claim that CIMD, OpenAI mTLS, tunnel ID, runtime key, or workspace association proves the human ChatGPT identity.

## Transport implication

The current stdio path remains the verified diagnostic path. The current HTTP adapter is loopback-only and unauthenticated; it is not approved for tunnel exposure. HTTP is the more natural candidate for per-request Bearer-token resource-server validation because it has an HTTP request boundary, but this is a design candidate, not an approved transport change. Before choosing it, a disposable prototype must demonstrate that the supported tunnel-client HTTP binding forwards the required Authorization header and that the Host validates it correctly. No current live profile or listener should be changed for that prototype.

## Next action that creates value

Do not run a broad audit or interrupt the live tunnel now. The next decision is narrow: decide whether the direct-local trusted-client boundary is sufficient for the intended first read-only tool set, or whether per-user OAuth is a product requirement. If OAuth is required, investigate one concrete provider and a disposable HTTP proof; if actual ChatGPT-account identity is mandatory, first obtain OpenAI confirmation that the limited-trial connector flow is available. Schedule the live D6-C restart test only when a release depends on it.

## Official references checked 2026-12-05

- Secure MCP Tunnel: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- ChatGPT MCP authentication: https://developers.openai.com/plugins/build/auth
- Custom MCP connection setup: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- Sign in with ChatGPT in a plugin: https://developers.openai.com/siwc/chatgpt-plugin
- Sign in with ChatGPT website flow: https://developers.openai.com/siwc/website
- tunnel-client configuration: https://github.com/openai/tunnel-client/blob/master/docs/configuration.md
- tunnel-client v0.0.19 stdio recovery release note: https://github.com/openai/tunnel-client/releases/tag/v0.0.19