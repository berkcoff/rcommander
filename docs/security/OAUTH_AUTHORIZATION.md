> **HISTORICAL / REASSESSMENT REQUIRED (2026-12-05).** This document records the former ZM-013/ZM-014 OAuth and Zone MCP account-pairing design. The Relay/account architecture that motivated its managed Identity Provider and broker has been superseded by direct local ChatGPT-to-Zone-MCP connectivity through OpenAI Secure MCP Tunnel. No Zone MCP account service, hosted identity provider or OAuth broker is currently part of the product. Reassess only the authentication/context actually required by the direct local tunnel transport; do not implement this document as current authorization architecture. See `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`.

# OAuth Authorization for ChatGPT MCP

Status: **HISTORICAL RESEARCH / NOT CURRENTLY APPROVED FOR IMPLEMENTATION. Direct-local transport authentication remains OPEN.**

## 1. Owner-approved direction

The owner approved the following connection architecture:

- ChatGPT is the MCP client.
- OAuth 2.1 Authorization Code flow with PKCE S256 is the user-authentication protocol for the ChatGPT custom MCP connection.
- Zone MCP is an OAuth **Resource Server**. It validates access tokens issued by an external Authorization Server; it does not issue authorization codes, access tokens or refresh tokens.
- Secure MCP Tunnel is the private transport path. Tunnel credentials authenticate the tunnel client to OpenAI's tunnel control plane; they are not user identity and do not authorize Zone MCP operations.
- The local installed npm-module/CLI owner-control flow remains separate from OAuth authentication. A verified persistent-consent recovery may follow OD-ACT-02/07; otherwise a fresh local owner-consent handoff is required.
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

The owner requires the pairing UI to identify the actual ChatGPT account, not an arbitrary third-party IdP account. The selected research direction is the official Sign in with ChatGPT flow documented for open-source/local applications. See `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md` for current callback, networking, validation and eligibility findings.

Important separation:
- The local app opens the OpenAI authorization page in the system browser. An existing ChatGPT browser session can be reused, but the user may be asked to choose an account/workspace or sign in.
- The local app receives the authorization result through a loopback callback and validates the OpenAI ID token. Only then may it display the verified account.
- A generic OAuth flow to another provider does not identify a ChatGPT account.
- Bind the account by validated issuer + subject (`iss` + `sub`) and retain the issued client ID/host association; email is display data, not the primary key.
- A validated Sign in with ChatGPT identity token is for pairing identity. It is not automatically an access token for the Zone MCP resource in ZM-013.

OpenAI publishes an open-source/local-app registration flow with a `127.0.0.1` callback and no client secret or partner API key. Its scope table separates identity scopes (`openid profile email`) from optional ChatGPT plan-usage scopes, and its recovery guidance allows retaining a valid ID token when plan usage was not granted. This makes identity-only local pairing a documented candidate; do not conflate it with the separate partner-limited commercial identity integration. Zone MCP's eligibility for this route, given the private repository and local personal deployment, still requires a controlled registration test. Do not request plan-usage scopes merely to obtain identity.

## 5. Separation from local owner authorization

OAuth success never activates the Windows host and never enables OS access.

Protected operations remain denied until all applicable gates pass:

1. Valid OAuth access token for the Zone MCP resource.
2. Authenticated principal and required scope.
3. Verified local owner-control binding to the exact Host instance, or a valid OD-ACT-02/07 persistent-consent recovery after Host restart.
4. The valid previously persisted mode after successful recovery, or a fresh local ZM-012 owner-consent handoff when recovery is unavailable.
5. Security Engine policy/allowlist approval and capability release gate.
6. Trusted local per-operation approval when the selected mode and operation require it.

Tunnel connection, OAuth login, browser account session, MCP initialize, tool discovery and reconnect are not local owner consent.

## 6. Provider and eligibility gates remain open

For MCP request authentication under ZM-013, provider/token verification requirements remain as described in Section 3.

For local ChatGPT account pairing under ZM-014, the preferred documented route is official Sign in with ChatGPT for open-source/local apps. Before implementation, verify:
- whether Zone MCP is eligible while the GitHub repository is private;
- whether identity-only scopes (`openid profile email`) can be used without ChatGPT plan-usage scopes;
- current OpenAI registration/consent and workspace restrictions;
- exact callback and token-validation requirements in `CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`.

If identity-only use is unavailable, do not silently request additional ChatGPT plan permissions or substitute a Microsoft, Google, GitHub or other account while labeling it a ChatGPT account. Return to the owner for a decision.

## 7. Current implementation boundary

The current HTTP host is an unauthenticated **loopback-only development endpoint** and exposes only the harmless `system_info` tool. It is not configured in Secure MCP Tunnel and must not be exposed through a tunnel or any non-loopback listener until OAuth Resource Server verification, endpoint authentication and the remaining security gates are implemented and tested.

No OAuth provider is configured. No authorization/token endpoint, OAuth callback, browser pairing page, account binding, Launcher, IPC or OS capability has been implemented by this document.

## References

- MCP TypeScript SDK v2 — Require authorization: https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization
- MCP TypeScript SDK v2 — Serve over HTTP: https://ts.sdk.modelcontextprotocol.io/v2/serving/http
- MCP TypeScript SDK v2 — Sessions, state and scaling: https://ts.sdk.modelcontextprotocol.io/v2/serving/sessions-state-scaling
- OpenAI — Connecting custom MCP servers in ChatGPT: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt
- OpenAI — Secure MCP Tunnel: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- OpenAI — Sign in with ChatGPT open-source/local registration and sign-in: https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- OpenAI — Integrating Sign in with ChatGPT in your open-source app: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- Zone MCP network and identity findings: `docs/security/CHATGPT_IDENTITY_AND_NETWORK_REQUIREMENTS.md`
