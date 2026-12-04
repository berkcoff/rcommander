# OAuth Authorization for ChatGPT MCP

Status: **OAuth 2.1 + Authorization Code with PKCE (S256) approved as the protocol direction; Authorization Server / Identity Provider selection remains OPEN. No OAuth routes or token verification are implemented.**

## 1. Owner-approved direction

The owner approved the following connection architecture:

- ChatGPT is the MCP client.
- OAuth 2.1 Authorization Code flow with PKCE S256 is the user-authentication protocol for the ChatGPT custom MCP connection.
- Zone MCP is an OAuth **Resource Server**. It validates access tokens issued by an external Authorization Server; it does not issue authorization codes, access tokens or refresh tokens.
- Secure MCP Tunnel is the private transport path. Tunnel credentials authenticate the tunnel client to OpenAI's tunnel control plane; they are not user identity and do not authorize Zone MCP operations.
- The local interactive PowerShell Launcher remains a separate mandatory owner-activation gate.
- ZM-012 still governs local authorization modes after owner activation.

This decision approves the protocol direction only. It does not select an identity provider, create an OAuth client, implement authentication, or enable any operating-system capability.

## 2. Roles and flow

| Component | Responsibility |
|---|---|
| ChatGPT | OAuth client for the custom MCP connection |
| External Authorization Server / IdP | Authenticates the person, obtains consent, issues and refreshes OAuth tokens |
| Zone MCP | Resource Server; validates bearer access tokens, audience/resource and scopes |
| Secure MCP Tunnel | Forwards MCP traffic to the private loopback endpoint |
| Windows Launcher | Independently verifies local owner activation and selected ZM-012 mode |

Expected flow:

1. ChatGPT sends an MCP request to the configured Zone MCP resource.
2. If the request lacks a valid access token, Zone MCP returns HTTP 401 with a Bearer challenge referencing Protected Resource Metadata (RFC 9728).
3. ChatGPT discovers the Authorization Server through the resource metadata and the server's OAuth/OIDC metadata (RFC 8414 / OpenID Connect Discovery).
4. ChatGPT opens the browser authorization flow. The browser may reuse a valid session **at that Authorization Server**; an existing ChatGPT browser session is not automatically reusable by an unrelated IdP.
5. The Authorization Server authenticates the user and obtains consent. ChatGPT completes Authorization Code + PKCE S256 and obtains an access token.
6. ChatGPT retries the MCP request with the bearer token.
7. Zone MCP validates the token and enforces the resource audience and required scopes before dispatching the MCP request.

For durable connections, the provider should support refresh tokens and advertise/issue the appropriate offline access capability (commonly `offline_access`). Token renewal belongs to the OAuth client/provider flow, not to the Zone MCP Resource Server.

## 3. Resource Server requirements

Before enabling authenticated HTTP MCP access, implementation must:

- Publish Protected Resource Metadata (RFC 9728) for the exact MCP resource URL.
- Advertise the selected Authorization Server's metadata correctly.
- Return a standards-compliant 401 Bearer challenge for missing/invalid tokens.
- Validate signature or use trusted token introspection; never accept an unverified JWT payload.
- Enforce exact issuer, Zone MCP audience/resource, expiration, not-before, allowed signing algorithms, token type where defined, and required scopes.
- Reject tokens intended for another resource, tokens without an expiry, expired/revoked tokens, malformed tokens, and unknown issuers.
- Use maintained cryptographic/OAuth libraries and the pinned MCP SDK helpers; do not hand-roll token issuance or cryptographic verification.
- Redact Authorization headers, access tokens, refresh tokens, authorization codes, PKCE verifiers and client secrets from logs and audit.
- Keep provider/client secrets outside the repository and ordinary config files.
- Fail closed if discovery, signature verification, introspection, revocation state or required metadata cannot be checked.

Opaque tokens require a provider-supported introspection endpoint; JWT tokens require a trusted signing-key/JWKS validation path. The selected provider determines which mode is possible.

## 4. Account identity and the ChatGPT session

OAuth authentication identifies the account authenticated by the selected Authorization Server. It does **not** automatically identify the user's ChatGPT account.

- A browser already signed in to ChatGPT normally reuses that ChatGPT session when opening ChatGPT itself.
- A generic OAuth flow redirects to the configured Authorization Server. Its existing browser session is reused only if that provider has a valid session in that browser profile.
- Zone MCP must display only identity claims that have been cryptographically verified and actually supplied by the selected provider. Email alone is not a stable account identifier; bind identities by issuer plus subject (`iss` + `sub`).
- If the UI must prove that the account is specifically a ChatGPT account, that requires the official Sign in with ChatGPT identity integration. It is not implied by generic OAuth or by Secure MCP Tunnel.

**Availability constraint:** current OpenAI developer documentation describes identity-only Sign in with ChatGPT as limited to selected commercial partners. The open-source integration path for ChatGPT plan usage is a separate capability and must not be treated as a general identity provider or proof of ChatGPT account identity. Zone MCP must not assume it can register for identity-only Sign in with ChatGPT until eligibility and client registration are confirmed.

## 5. Separation from local owner authorization

OAuth success never activates the Windows host and never enables OS access.

Protected operations remain denied until all applicable gates pass:

1. Valid OAuth access token for the Zone MCP resource.
2. Authenticated principal and required scope.
3. Explicit local PowerShell activation of the exact Host instance.
4. Explicit ZM-012 mode selection or the valid previously persisted mode after a fresh local activation.
5. Security Engine policy/allowlist approval and capability release gate.
6. Trusted local per-operation approval when the selected mode and operation require it.

Tunnel connection, OAuth login, browser account session, MCP initialize, tool discovery and reconnect are not local owner consent.

## 6. Provider decision remains open

Before implementing OAuth, the owner must select an Authorization Server / identity source and verify:

- availability and eligibility for this project;
- authorization and token endpoints / discovery metadata;
- support for Authorization Code + PKCE S256;
- refresh-token behavior and offline access;
- token format (JWT or opaque), issuer, audience/resource claims and scope semantics;
- callback and browser behavior through Secure MCP Tunnel;
- ability to display the verified account identity needed by the local pairing UI.

If the owner requires the actual ChatGPT account identity, verify official Sign in with ChatGPT identity eligibility first. If unavailable, do not silently substitute a Microsoft, Google, GitHub or other account while labeling it a ChatGPT account.

## 7. Current implementation boundary

The current HTTP host is an unauthenticated **loopback-only development endpoint** and exposes only the harmless `system_info` tool. It is not configured in Secure MCP Tunnel and must not be exposed through a tunnel or any non-loopback listener until OAuth Resource Server verification, endpoint authentication and the remaining security gates are implemented and tested.

No OAuth provider is configured. No authorization/token endpoint, OAuth callback, browser pairing page, account binding, Launcher, IPC or OS capability has been implemented by this document.

## References

- MCP TypeScript SDK v2 — Require authorization: https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization
- MCP TypeScript SDK v2 — Serve over HTTP: https://ts.sdk.modelcontextprotocol.io/v2/serving/http
- MCP TypeScript SDK v2 — Sessions, state and scaling: https://ts.sdk.modelcontextprotocol.io/v2/serving/sessions-state-scaling
- OpenAI — Connecting custom MCP servers in ChatGPT: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- OpenAI — Secure MCP Tunnel: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- OpenAI — Sign in with ChatGPT quickstart and eligibility: https://developers.openai.com/siwc/quickstart
- OpenAI — Sign in with ChatGPT inside a ChatGPT plugin: https://developers.openai.com/siwc/chatgpt-plugin
