# Zone MCP вЂ” User Distribution and Setup Requirements

Status: OWNER-APPROVED PRODUCT DIRECTION; DOCUMENTATION CONSOLIDATION ONLY. No installer, package publication, ChatGPT app, OAuth, UI, tunnel provisioning, or OS capability implementation is authorized by this document.

Document role: canonical product/distribution requirements. `NPM_PACKAGE_CLI_AND_SETUP_SPEC.md` defines the user-facing package/setup contract; `CLI_AND_SETUP_IMPLEMENTATION_DESIGN.md` defines the implementation-level CLI/storage design. Transport alternatives are evaluated separately in `STDIO_TUNNEL_ARCHITECTURE_CANDIDATE.md`; OD-ACT-01 remains the approved HTTP target.

## 1. Product delivery model

Zone MCP is delivered as two coordinated user-facing components:

1. **Windows component** вЂ” a Node.js module/package, installed and managed through the Node.js ecosystem in a manner comparable to Remote Desktop Commander. Node.js/npm determine the package installation location. The user is not asked to browse for or choose a conventional Windows application installation directory.
2. **ChatGPT component** вЂ” the user's own Zone MCP application/connection in ChatGPT. It is not required to be an application supplied from the shared ChatGPT app library/catalog. The user must be able to add/connect their own Zone MCP instance through an officially supported ChatGPT custom MCP mechanism.

The exact package publication/distribution mechanism (for example, npm registry package versus another Node.js distribution route), ChatGPT setup/import mechanism, and tunnel provisioning workflow remain technical verification items. Do not promise one-click import or automatic app creation until supported product interfaces are confirmed.

## 2. Unified setup experience

A guided setup experience coordinates configuration of both components. It must allow the user to choose settings rather than impose one fixed deployment profile.

### 2.1 Windows / Node.js component

- Detect and validate the installed Node.js/npm runtime and supported versions.
- Install/manage Zone MCP as a Node.js module; use the package manager's installation model and location.
- Do not offer a conventional Windows installation-directory picker as the primary package-location mechanism.
- Explain and configure supported Host lifecycle/startup behavior only where the relevant implementation and security gates permit it.
- Preserve the mandatory local Windows owner-activation step. ChatGPT connection, account pairing, tunnel connectivity, or MCP discovery must never activate local OS access.

### 2.2 ChatGPT connection

- Guide the user through adding their own Zone MCP custom MCP application/connection in ChatGPT using an officially supported mechanism.
- Do not make the shared ChatGPT app library/catalog a required distribution channel.
- Keep ChatGPT account identity pairing, MCP request authentication, Secure MCP Tunnel transport, and local Windows owner authorization as separate security concerns.
- Do not substitute an unrelated identity provider for the approved actual-ChatGPT-account verification requirement.

### 2.3 Capability settings

- Capability categories and their enable/disable settings are configured exclusively in the connected Zone MCP plugin settings on the ChatGPT side.
- The Windows setup wizard and local owner-approval UI must not duplicate this category-selection interface or persist a second requested-category list.
- ChatGPT-side settings determine which categories the connected plugin may request; they are not Windows permissions, Security Engine grants, or permission to bypass local policy.
- The local Security Engine independently enforces its deny-by-default policy, allowlists, implemented capability gates and high-risk restrictions.
- Local ZM-012 consent is a separate owner-consent layer (persistent, current session, or per-operation Allow/Deny) for using capabilities already enabled in ChatGPT.

### 2.4 Connection and readiness checks

The guided setup must report distinct states rather than a single ambiguous "connected" result:

- Node.js/npm runtime compatible;
- Zone MCP package installed and Host process healthy;
- Secure MCP Tunnel configured and connected;
- local MCP endpoint reachable through the tunnel;
- user's ChatGPT custom MCP connection configured and able to discover/call the harmless diagnostic tool;
- ChatGPT identity pairing status, if that feature is available and successfully verified;
- local Windows owner activation state;
- ChatGPT plugin capability settings (user-managed in ChatGPT; not mirrored by the local CLI) and independent local Security Engine policy readiness.

A successful transport or ChatGPT connection is not proof of identity pairing, local owner activation, or authorization to perform OS operations.

## 3. Security and lifecycle invariants

- One authoritative long-lived Host per installation/user, following OD-ACT-01.
- The installed npm-module/CLI owner-control entry point attaches to the exact Host instance; ambiguous identity fails closed.
- Host starts unactivated/recovery-pending. Authorization may be established by verified persistent-consent recovery under OD-ACT-02/07 or by a fresh local npm-module/CLI owner-consent handoff.
- Tunnel reconnects and ChatGPT reconnects do not create or extend owner consent; persistent recovery after Host restart is permitted only when every approved binding verifies.
- Package update, configuration change, policy invalidation, and revocation behavior must follow the security lifecycle design; no consent inheritance may be assumed.
- No public inbound listener or router port forwarding is part of the default private deployment model.

## 4. Explicitly not decided by this requirements record

The following require separate technical verification or Owner Decision and must not be inferred:

- exact npm package name, registry/publication scope, versioning and signing;
- whether installation is via npm global install, npx, or another supported Node.js package workflow;
- exact ChatGPT custom MCP setup/import UI and plan/workspace eligibility;
- whether any setup artifact can be imported directly by ChatGPT;
- exact tunnel-client installation, provisioning and credential-storage mechanism;
- Windows auto-start implementation and default;
- final UI technology and packaging;
- OAuth provider/eligibility and the unresolved OD-AUTH-01 gate.

## 5. Authorization boundary

This document consolidates the approved product direction and setup requirements only. It does not authorize implementation of a Windows installer/Launcher, package publication, ChatGPT application, OAuth flow, browser UI, tunnel provisioning, local IPC, consent persistence, or any OS-access capability. Existing production/security gates remain controlling.

## 6. Technical feasibility findings (checked 2026-12-04)

### 6.1 Node.js distribution вЂ” Remote Desktop Commander comparison

The current Zone MCP repository is a development checkout, not yet a distributable Node.js package:

- package.json currently has private: true.
- No bin command is declared.
- Current scripts (build, typecheck, test, start:http, smoke) are developer workflows.
- The package uses TypeScript/ESM and MCP SDK v2 dependencies; current engine floor is Node.js >=20.
- Home-PC currently has Node.js v26.13.1; this is a host fact, not a decision to require that exact major for end users.

Remote Desktop Commander's documented remote-device flow uses a small OS bootstrapper and then runs its public npm package through npx @wonderwhy-er/desktop-commander@latest remote. Its Windows bootstrapper detects Node.js, offers to install it if missing, checks the required version, then launches the package in the foreground. The npm package declares bin commands and a remote subcommand. It does not require the user to select a package installation directory.

**Recommended Zone MCP distribution model (technical recommendation, not yet Owner Decision):**

- Publish a public or appropriately scoped npm package once release/security gates permit it; remove private: true only as part of a separately reviewed release change.
- Declare a CLI entry point, provisionally zone-mcp, in package.json bin.
- Support npx <package>@<version> setup for first-run configuration and npx <package>@<version> start (or an equivalent foreground command) for operation. A small signed/inspectable Windows bootstrapper may optionally detect/install Node.js, but should not silently install runtimes or elevate without explicit consent.
- Prefer an explicit version or controlled release channel for production. @latest is convenient for development but can change the code fetched at every launch; update policy and rollback need to be designed.
- npm decides where its package cache/install files live. User configuration, logs, state and credentials must live separately in an OS-appropriate per-user data location, not inside npm's transient cache.
- Keep the long-lived Host and local Launcher/activation architecture (OD-ACT-01 and ZM-012); the package CLI is the distribution/entry-point layer, not a replacement for them.

This is structurally comparable to RDC's npx experience, but Zone MCP is intended to keep its MCP Host local and forward it through OpenAI's Secure MCP Tunnel. RDC's current Remote service instead pairs a local device agent to RDC's hosted MCP service. Do not copy RDC's account/backend architecture or mistake it for a local-only tunnel design.

### 6.2 ChatGPT component вЂ” what is actually delivered

OpenAI's current custom MCP flow lets a user create a personal/workspace custom connection from ChatGPT Plugins в†’ Add custom MCP server. The user supplies a name/description, selects a server URL or Tunnel, configures authentication, acknowledges the risk warning, and creates the plugin. The result is a connection entry in the user's personal plugin list or the workspace; it is not an uploaded Node.js package or ZIP imported into ChatGPT.

A ChatGPT app can additionally have an interactive UI. The Apps SDK/MCP Apps model consists of:
- the MCP server and its tools;
- optional UI resources (HTML/JS or a bundled React component) returned/served by the MCP server and rendered by ChatGPT in an iframe.

Therefore the user's "ChatGPT half" should be authored and packaged as part of the Zone MCP product (server tools + optional UI assets), while the user adds a custom MCP connection in ChatGPT. The UI assets are not uploaded independently as a local executable or arbitrary app bundle to ChatGPT. Public App Directory submission is a separate optional distribution path and is not required for private personal/workspace use.

**Availability constraint (current OpenAI Help Center, checked 2026-12-04):**
- ChatGPT Business and Enterprise/Edu: custom MCP connections and full MCP support, subject to workspace permissions.
- ChatGPT Pro: custom MCP connections with read/fetch permissions; full read/write MCP is not available on Pro according to the current Help Center.
- Free and Plus are not listed as supported for custom MCP server connections in the current Help Center documentation. Do not promise support for those plans without new official evidence.
- Apps SDK preview supports Business and Enterprise/Edu workspace custom apps; developers with permission can build/test. App Directory submission is a separate process.

### 6.3 Secure MCP Tunnel вЂ” supported sequence

OpenAI's official tunnel documentation confirms that the current Zone MCP topology is technically compatible in principle: tunnel-client supports a local MCP target over stdio or HTTP, and for HTTP uses a configured MCP server URL. Zone MCP's existing development endpoint is http://127.0.0.1:32145/mcp by default (see src/http.ts and docs/architecture/TRANSPORT_AND_TUNNEL.md).

Expected user setup sequence:

1. Verify the target ChatGPT plan/workspace supports the required custom MCP capabilities.
2. In OpenAI Platform Tunnels settings, create or select a tunnel. Associate it with both the relevant Platform organization and the target ChatGPT workspace so it appears in the workspace connector picker.
3. Create a restricted runtime API key for tunnel-client with Tunnels Read + Use. Tunnel creation/editing requires Tunnels Read + Manage. Do not use an admin key as the long-lived runtime key.
4. Obtain the official Windows tunnel-client release from the Platform download link or official OpenAI GitHub release. Select the matching Windows architecture, verify SHA-256 using the release checksum manifest, and keep the client version/update policy controlled.
5. Configure a named tunnel-client profile pointing to the local Zone MCP HTTP endpoint. Keep runtime credentials outside source control, ordinary config literals, command-line arguments and logs; use supported environment/file secret references or a later approved Windows secret-store integration.
6. Run tunnel-client doctor --profile <name> --explain; start the client and confirm healthy/ready status and active polling.
7. In ChatGPT Plugins, select Add custom MCP server в†’ Connection: Tunnel, choose the workspace-associated tunnel (or provide its tunnel ID), configure the MCP authentication method, acknowledge the risk warning, and create the plugin.
8. Install the resulting plugin in ChatGPT and test discovery and a harmless diagnostic call. Keep tunnel-client running while ChatGPT discovers tools and makes calls.

Each end user's deployment must be associated with an OpenAI Platform organization and the intended ChatGPT workspace. For personal-account use, OpenAI documents using the personal Platform organization belonging to that account. The user (or their Platform administrator) must provision the tunnel and a restricted runtime key; the Node.js package must not contain a vendor-owned shared key or request broad admin credentials. The guided setup can explain and validate the user's tunnel ID and locally supplied runtime credential, but automated tunnel creation is not assumed.

The tunnel requires outbound HTTPS from Home-PC to api.openai.com:443 (or mtls.api.openai.com:443 when configured) and local reachability to the MCP endpoint. No inbound port forwarding or public MCP endpoint is required. The tunnel is transport, not application authentication or owner authorization.

Latest official OpenAI tunnel-client release checked during this research: v0.0.22 (2026-12-02), with Windows amd64 and arm64 release archives. Do not hard-code this as the permanent production version; resolve the supported release at packaging/release time and verify its checksum/provenance.

### 6.4 Mandatory blockers before a live tunnel test

The existing Zone MCP HTTP endpoint is loopback-only and currently exposes only system_info, but it has no OAuth Resource Server verification or local endpoint authentication. Existing project documentation explicitly forbids exposing it through Secure MCP Tunnel until those protections are implemented. Therefore this research does not authorize or perform tunnel creation, key creation, tunnel-client installation/configuration, or a live ChatGPT connection test.

Open gates:
- OD-AUTH-01: resolve MCP Resource Server authentication provider and separately resolve Sign in with ChatGPT eligibility (ZM-013 / ZM-014 remain distinct).
- Implement and review the local endpoint authentication/host trust boundary before any tunnel forwarding.
- Complete Host supervisor, Activation Broker/IPC, installed npm-module/CLI controller and ZM-012 owner-consent integration.
- Define safe secret storage for runtime tunnel credentials.
- Confirm the user's target ChatGPT plan/workspace and Platform organization permissions before guided setup can claim readiness.
- Add Apps SDK UI only after the core MCP tools and authorization behavior are independently safe and useful without UI.

No OAuth, tunnel, ChatGPT app, UI, package publication, installer, Launcher, IPC, or OS capability implementation was performed as part of this research.

## Product usage and quota boundary - owner clarification - 2026-12-05

Zone MCP is intended as a local Windows MCP agent comparable in user experience/distribution to Remote Desktop Commander, without a Zone MCP proprietary cloud device/account quota service or Zone MCP cloud usage metering. Do not introduce daily/monthly, per-user, per-device, per-session, or arbitrary operation-count quotas, nor billing/accounting based on the number of local operations.

This product requirement does not remove technical safety controls. Bounded message sizes, local IPC deadlines/cancellation, safe concurrency, output/read bounds, audit integrity and process/resource safeguards remain permitted and required where justified by security and stability. They must not be repurposed as usage quotas.

The selected ChatGPT transport uses OpenAI Secure MCP Tunnel. OpenAI/ChatGPT/Tunnel service-side limits, plan/workspace eligibility and external rate/queue/deadline limits remain outside Zone MCP's control. Zone MCP cannot remove those external limits and must not bypass them by multiplying tunnel clients. See docs/architecture/TRANSPORT_AND_TUNNEL.md.


## Supersession notice - 2026-12-05

The owner subsequently selected the Desktop Commander-style Remote Device / relay architecture as the Zone MCP remote-transport target. OpenAI Secure MCP Tunnel is no longer the intended product transport (it may remain a development/evaluation option). The detailed Zone MCP device OAuth, relay protocol, ChatGPT-to-relay authentication, lifecycle and deployment design are still required before implementation. See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`.

## Current owner decision supersession - 2026-12-05

The owner cancelled all three local ZM-012 consent modes and the associated local approval/activation ceremony. Capability categories are configured only in ChatGPT plugin settings. The local process runs under the launching Windows account with ordinary application safeguards. The intended remote topology is a Zone MCP Remote Device authenticated to a Zone MCP relay/service; device OAuth/enrollment, relay API, ChatGPT-to-relay authentication, credential storage and deployment remain design-only. See `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md` and the current next-stage plan in `docs/ROADMAP.md`.