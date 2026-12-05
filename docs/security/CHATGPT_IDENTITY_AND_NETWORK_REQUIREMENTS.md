> **HISTORICAL RESEARCH — NOT A CURRENT PRODUCT REQUIREMENT (2026-12-05).** This document records the earlier ZM-014 request for separate ChatGPT-account identity pairing. The later Relay/account design that superseded that request is now itself superseded by the direct local architecture. No separate Zone MCP account-pairing feature is currently approved. Do not implement this flow unless a new direct-local requirement is explicitly approved. See `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`.

# ChatGPT Identity Pairing and Network Requirements

Status: **Owner-approved requirement to verify the actual ChatGPT account; official local Sign in with ChatGPT flow documented. OpenAI documents identity scopes separately from optional ChatGPT plan-usage scopes, including retaining identity when plan usage is not granted. Zone MCP's eligibility for the local/open-source route remains to be verified. Documentation/research only.**

Research date: 2026-12-04.

## 1. Purpose and separation of protocols

Zone MCP has two distinct authentication concerns. They must not be conflated:

1. **ChatGPT account identity for local device pairing.** The local Zone MCP app/Launcher initiates the official Sign in with ChatGPT flow and validates an OpenAI-issued OIDC ID token. This is the identity shown on the local pairing page.
2. **Authentication of ChatGPT's MCP requests to Zone MCP.** This is the separate MCP authorization/resource-server flow recorded in ZM-013. ChatGPT acts as OAuth client; Zone MCP validates access tokens issued by the configured Authorization Server.

The Sign in with ChatGPT token used to establish a local account identity must not automatically be treated as an access token for the Zone MCP MCP resource. The audiences, clients, scopes and purposes differ. Do not forward or accept one token in place of the other.

Secure MCP Tunnel is transport only. Its runtime API key authenticates tunnel-client to the OpenAI tunnel control plane; it is not the user's ChatGPT identity and is not local owner consent.

## 2. Official Sign in with ChatGPT route for local/open-source apps

OpenAI's current open-source integration documentation describes a native flow suitable for a local application:

- First registration starts with `client_id=dynamic_agent_client`.
- The app supplies its consistent product name through `agent_name_hint` and a stable per-host `ext_agent_host_id`.
- OpenAI returns an issued client ID in the successful first-registration callback. Persist and reuse that issued ID for the same ChatGPT account/host; do not persist `dynamic_agent_client` as the issued client ID.
- The documented direct open-source flow requires neither a client secret nor a partner API key.
- The browser is opened at OpenAI's authorization endpoint: `https://auth.openai.com/api/accounts/authorize`.
- The local app starts a loopback callback listener before opening the browser.
- First-time registration includes the user sign-in/account and workspace selection/consent experience. Returning authorization can use the saved issued client ID and optional validated `id_token_hint` / `login_hint`.
- The validated ID token's `sub`, together with its issuer and issued client ID, is the stable account identity. Email is display information, not the primary key.

The published open-source flow is a real documented integration path, not a generic third-party OAuth provider. It is the first route to investigate for Zone MCP.

## 3. Callback and network requirements

OpenAI's documented open-source flow explicitly specifies an HTTP loopback callback bound to IPv4 loopback:

- Example: `http://127.0.0.1:1455/auth/callback`.
- Start the local listener before opening the system browser.
- For later sign-ins, another available port may be used. The scheme, host and path remain fixed; only the port may vary.
- Use `127.0.0.1` exactly; do not substitute `localhost`.
- Within one authorization attempt, use the exact same callback URI (including the selected port) in the authorization request and code exchange.
- The callback listener must be local-only and short-lived; it must not bind to a LAN/public interface.
- The local callback is not the MCP HTTP endpoint and must not be routed through Secure MCP Tunnel.

Consequences for the default Home-PC architecture:

| Requirement | Finding |
|---|---|
| Static/public IP for Home-PC | Not required for the documented loopback callback |
| Public DNS name for Home-PC | Not required for the documented loopback callback |
| Public HTTPS callback hosted on Home-PC | Not required |
| Router port forwarding / inbound firewall rule | Not required |
| Local callback | Required by the documented flow; bind to 127.0.0.1 |
| Outbound HTTPS | Required to reach OpenAI authorization/token/JWKS services |
| Public HTTPS for OpenAI endpoints | Provided by OpenAI; verify TLS normally |
| Secure MCP Tunnel egress | tunnel-client needs outbound HTTPS to `api.openai.com:443` (or `mtls.api.openai.com:443` when configured) |
| Tunnel-to-MCP reachability | tunnel-client must reach the private MCP endpoint locally |

This finding removes the earlier assumption that an external HTTPS callback component may be necessary for Sign in with ChatGPT. Do not add a cloud relay, public reverse proxy, static IP, DNS, or inbound port unless a later verified requirement proves it necessary.

## 4. OAuth/OIDC request and validation requirements

The documented open-source flow specifies:

- Authorization Code flow.
- PKCE with `S256`.
- Fresh unpredictable `state` and OIDC `nonce` for every attempt.
- Identity scopes: `openid profile email`.
- The documented resource value: `https://api.openai.com/v1`.
- Callback validation against the exact pending attempt; reject state mismatch, OAuth errors, missing issued client ID on first registration, or unexpected client ID.
- Exchange the code at OpenAI's documented token endpoint using the same redirect URI and PKCE verifier.
- Validate the ID token signature against OpenAI's published JWKS.
- Validate issuer, audience against the issued client ID, expiration and nonce.
- Use verified `sub` as the account identifier; retain issuer and issued client ID with it.
- Do not display unverified callback query values as an authenticated account.
- Do not log authorization codes, ID/access/refresh tokens, PKCE verifier or sensitive callback parameters.

The open-source guide also documents ChatGPT plan-usage scopes (`offline_access resource.invoke chatgpt.tokens.use.direct`). These are separate from identity scopes. Zone MCP's pairing requirement is identity only; it must not request ChatGPT plan-usage permissions unless the owner separately approves a distinct feature that needs them.

## 5. Eligibility and identity-only distinction

OpenAI documentation describes two related but distinct integration routes; do not collapse them into one availability statement:

- The separate Sign in with ChatGPT identity integration for websites/commercial applications is described as limited to selected commercial partners.
- The open-source/local-app Sign in with ChatGPT route documents identity scopes (`openid profile email`) separately from optional ChatGPT plan-usage scopes (`offline_access resource.invoke chatgpt.tokens.use.direct`). The registration guide's scope table explicitly separates these groups. The errors/recovery guide says that after a successful OAuth exchange, a valid ID token may be retained even when ChatGPT plan usage was not granted; plan usage remains disabled. This is strong documentary evidence that the local/open-source route can establish identity without enabling plan usage.

This means the earlier assumption that all identity-only sign-in is necessarily partner-restricted was too broad. However, the following remain **not yet proven for Zone MCP**:
- whether this project's private GitHub repository and personal/local deployment qualify for the open-source/local-app route;
- whether the current OpenAI registration service accepts this app's dynamic client registration with identity scopes only;
- whether account/workspace selection and applicable terms permit this particular local MCP use case.

Do not claim unconditional approval or production eligibility until the actual registration path is tested or OpenAI confirms it. The eligibility test must request only `openid profile email`; do not request plan-usage scopes. If OpenAI rejects registration or requires additional scopes, stop and return to the owner; do not silently substitute another identity provider.

## 6. Host identity and account binding

- Generate and persist a stable `ext_agent_host_id` for this Home-PC Zone MCP installation, following OpenAI's host identity guidance.
- Keep the issued client ID associated with the verified ChatGPT account and host registration.
- Keep separate accounts/registrations separate; never replace the active account until the new ID token has been fully validated.
- If a returning sign-in uses `id_token_hint`, treat it only as an account-selection hint, not proof of a currently authenticated session. Validate the newly returned ID token.
- Display a verified account label only after token validation. Prefer verified email/name for display when present, but bind identity to issuer + subject + issued client ID.
- Account pairing is not proof of Windows-owner presence. Local npm-module/CLI owner-control, Windows principal verification, the applicable ZM-012 consent/recovery checks and Security Engine policy remain mandatory.
- Successful ChatGPT sign-in never activates the Host or enables OS capabilities.

## 7. Relationship to the MCP OAuth Resource Server and Tunnel

The standard ChatGPT-to-MCP OAuth flow in ZM-013 remains a separate protocol decision. ChatGPT's MCP connector authorization and the local app's Sign in with ChatGPT account-pairing flow have different OAuth client roles and token audiences.

Do not assume the Secure MCP Tunnel forwards a verified ChatGPT end-user identity to Zone MCP. The tunnel client authenticates to the tunnel control plane. If MCP requests require bearer-token authentication, implement and validate the separate MCP Resource Server flow according to current OpenAI/MCP requirements.

The tunnel does not automatically tunnel the Authorization Server. The Sign in with ChatGPT browser authorization and token endpoints are public OpenAI HTTPS services, while the app's callback is loopback-local. For a different Authorization Server, its reachability and callback requirements must be separately reviewed.

## 8. Implementation gates (not authorized by this document)

Before coding the identity flow:

1. Perform a controlled first-registration eligibility test for this local personal app, requesting only `openid profile email`; do not request ChatGPT plan-usage scopes.
2. Confirm that OpenAI accepts the private-repository/local-use project context and that the browser flow returns a verifiable ID token without requiring plan-use permission. If not, return to the owner.
3. Review the current OpenAI UI/branding and account/workspace consent requirements.
4. Threat-model loopback callback binding, port selection, browser-launch behavior, state/nonce/PKCE lifecycle, callback race/replay, process ownership, token storage, refresh/revocation and account switching.
5. Define protected storage for the issued client ID, host ID, validated identity and any retained tokens. Do not store credentials in the repository or ordinary JSON config.
6. Keep identity pairing separate from local Windows activation/IPC and separate from MCP Resource Server bearer-token validation.

This document records research and architecture constraints only. It does not authorize implementation of the callback listener, OAuth flow, browser UI, credential storage, Launcher, IPC, or any OS capability.

## 9. Official references

- OpenAI, Sign in with ChatGPT — Registration and sign-in (open-source client): https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- OpenAI, Sign in with ChatGPT Quickstart (identity-only scopes): https://developers.openai.com/siwc/quickstart
- OpenAI, Sign in with ChatGPT errors and recovery (identity retained when plan use is not granted): https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery
- OpenAI, Integrating Sign in with ChatGPT in your open-source app (2026-09-28): https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- OpenAI, Secure MCP Tunnel: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
- OpenAI, Authentication for ChatGPT MCP plugins: https://developers.openai.com/plugins/build/auth
- MCP Authorization specification: https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization
