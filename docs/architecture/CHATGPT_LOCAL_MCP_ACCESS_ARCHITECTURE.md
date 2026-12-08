# RCommander — ChatGPT access to local MCP servers

**Date:** 2026-12-08

**Status:** OWNER_APPROVED PRODUCT ARCHITECTURE; B1/B2 IMPLEMENTED; P1 REAL CHATGPT-TO-UPSTREAM CALL VERIFIED 2026-12-08; P2 TRANSPORT NOTIFICATION/RECONNECT BEHAVIOR OPEN

**Canonical owner decision:** ZM-024 in docs/DECISION_LOG.md

**Related implementation contract:** MCP_BRIDGE_TYPESCRIPT_IMPLEMENTATION_CONTRACT_2026-12-08.md

**Historical ADR:** ADR_MCP_BRIDGE_AND_GO_TUNNEL_CLIENT_2026-12-07.md (read with the superseding correction at its end)

## 1. Product purpose

RCommander gives ChatGPT access to MCP tools provided by MCP servers running on the user's local PC. ChatGPT discovers the tools exposed by RCommander, selects and invokes them through its configured MCP connection, and receives the results.

The product outcome is the complete working path:

**ChatGPT → MCP connection / Secure Tunnel → RCommander → configured local MCP server → tool result → ChatGPT.**

MCP Bridge is an internal RCommander subsystem that makes multiple upstream local MCP servers available through one RCommander MCP endpoint. It is not a separate product objective. Catalog synchronization is necessary to keep the available tool list accurate, but it is subordinate to the primary outcome: ChatGPT must be able to invoke local tools and receive their results.

## 2. How the system works

~~~text
                         CHATGPT
             discovers available RCommander tools
                 selects and calls a tool
                           |
                           v
              MCP connection / Secure Tunnel
                    external transport
                           |
                           v
                       RCOMMANDER
       +-------------------------------------------+
       | MCP Host                                  |
       |   authoritative MCP Server endpoint      |
       |                                           |
       | MCP Manager                               |
       |   configuration, credentials, lifecycle  |
       |                                           |
       | MCP Bridge                                |
       |   upstream MCP sessions                  |
       |   tool catalog aggregation                |
       |   call routing                            |
       |                                           |
       | Host proxy/catalog projection             |
       +-------------------------------------------+
                           |
                 local MCP connections
                 /          |           \
                v           v            v
          Filesystem       Git       Other MCPs
             |              |            |
           files        repositories  local tools
                \           |           /
                 +----------+-----------+
                            |
                       tool results
                            |
                 reverse path to ChatGPT
~~~

Filesystem, Git and Other MCPs are examples, not an exhaustive or hard-coded list. Any compatible upstream MCP server that satisfies the configured transport and security constraints may be connected. The architecture must not depend on a fixed set of server types.

### 2.1 Request flow

1. The user configures one or more upstream MCP servers in RCommander. New entries default to disabled; configuration never installs packages or launches a process.
2. When the Host starts, it automatically starts every configured entry with enabled=true; disabled entries are skipped. Enabling an entry while Host is already running only changes its persisted state; use mcp_server_start for immediate launch. A Host restart reads the same mcp.json and starts enabled entries.
3. Bridge discovers the server's tools, validates and normalizes their definitions, and adds them to its aggregate catalog.
4. Host projects the complete Bridge catalog into its own MCP Server tool registry. Public proxy names are namespaced as mcp_<serverId>__<toolName>.
5. The MCP endpoint exposed by Host is the endpoint connected through the configured MCP connection / Secure Tunnel. ChatGPT discovers the tools from that endpoint.
6. ChatGPT calls a namespaced tool. Host resolves the proxy registration and Bridge routes the call to the correct upstream server using the original upstream tool name and arguments.
7. The upstream result or error returns through Bridge and Host over the MCP connection to ChatGPT.

The Host remains the MCP server at the tunnel boundary. Bridge does not connect directly to Secure Tunnel and does not replace Host.

### 2.2 Tool catalog changes

When an upstream server's tools change, Bridge refreshes that server's complete catalog and publishes a new aggregate snapshot. Host then transactionally projects that snapshot into its public tool registry and emits its own tools/list_changed notification after a successful catalog commit.

This describes the implemented local Bridge-to-Host behavior. Delivery of that notification through the external tunnel and subsequent refresh by the remote ChatGPT MCP client is a separate end-to-end transport behavior. It must not be claimed as verified merely because B1/B2 tests pass. If the existing external transport does not propagate the required subscription/notification behavior, the supported limitation and any manual refresh policy must be documented; Go development is not automatically brought into scope.

## 3. Component responsibilities

### 3.1 ChatGPT

- Connects to the RCommander MCP endpoint using the configured MCP connection.
- Discovers the tools published by RCommander.
- Selects and invokes tools with MCP arguments.
- Receives tool results and errors.
- Owns the user-facing AI interaction and tool selection.

ChatGPT does not directly start local processes or connect to each local MCP server. It sees the aggregate tool surface exposed by RCommander.

### 3.2 MCP connection / Secure Tunnel

- Provides the external transport path between ChatGPT and the local RCommander Host.
- Carries MCP requests and responses between the remote client and Host.
- Is an external transport component, not the local MCP manager and not the owner of upstream tool catalogs.

The deployed tunnel-client is outside this RCommander repository and is treated as an existing external dependency. This project does not include new Go development. No Go source modification, Go multiplexer workstream, or Go implementation phase is implied by this architecture.

### 3.3 RCommander Host

Host is the authoritative MCP Server endpoint presented to the tunnel-client and remote ChatGPT connection.

Responsibilities:
- initialize and expose the RCommander MCP Server;
- own top-level application lifecycle and shutdown;
- own the canonical upstream MCP configuration and its validation/persistence;
- retain credential resolution and safe environment construction;
- construct stdio and Streamable HTTP upstream transports;
- retain stdio child process identity (PID plus creation-time identity) and safe process cleanup;
- expose native RCommander tools and the aggregate upstream proxy tools;
- project Bridge snapshots into the Host MCP registry;
- publish Host-side catalog notifications after successful projection;
- report connection, projection and synchronization health through existing management tools.

Host must not create a second independent upstream catalog or a second upstream MCP Client for the same managed server.

### 3.4 MCP Manager

The manager is the Host-side management and orchestration boundary. It preserves the existing public mcp_server_* management surface and owns:
- loading, validating and saving mcp.json;
- configure, enable, disable, remove, start, stop, restart, status, refresh and tools-list operations;
- resolving approved secret references and building safe child environments;
- constructing stdio or Streamable HTTP transports;
- HTTP destination validation, DNS pinning and SSRF protections;
- capturing and validating stdio process identity;
- coordinating Bridge lifecycle and Host projection;
- registering Host-startup orchestration that independently starts every enabled mcp.json entry and isolates per-server failures.

The manager delegates upstream MCP sessions, catalog discovery and tool-call routing to the single Bridge instance.

### 3.5 MCP Bridge

Bridge is a logical subsystem implemented in Node.js / TypeScript and currently runs in-process with Host.

Responsibilities:
- own upstream MCP Client/session lifecycles;
- perform initial full tool discovery, including pagination;
- subscribe to upstream tool-list changes when supported;
- normalize, validate and retain Bridge-owned catalog snapshots;
- aggregate tools across independent upstream servers;
- coalesce refresh bursts and handle refresh races;
- route calls to the correct upstream server and original tool name;
- fence stale callbacks and calls by connection generation;
- isolate one upstream server's failures from healthy independent servers;
- expose snapshots, change events and synchronization health to Host.

Bridge does not own the canonical configuration file, Host MCP endpoint, Secure Tunnel, tunnel credentials or ChatGPT connection.

### 3.6 Local MCP servers

Each configured upstream server is an independent MCP endpoint. Examples:
- **Filesystem** — tools for working with files and directories.
- **Git** — tools for repository status, diffs, branches and other Git operations.
- **Other MCP servers** — any additional compatible local tools or services.

RCommander does not assume that these examples are installed. The user configures the server command/arguments or HTTP endpoint. New entries default to disabled. At Host startup, entries explicitly enabled in mcp.json are started automatically; disabled entries are skipped. If an entry is enabled while Host is already running, it must be started with mcp_server_start or will start on the next Host restart. RCommander never automatically installs or updates upstream packages.

## 4. Current implementation

This section describes the implementation present in the RCommander working tree as of 2026-12-08. It distinguishes source implementation and automated evidence from live end-to-end verification.

### 4.1 Host and manager integration

The production manager implementation is in src/mcp-manager.ts. It now composes one McpBridge and one ProxySlotRegistry; the manager no longer owns a parallel upstream Client/catalog/router.

Current configured upstream boundaries:
- maximum 8 managed upstream servers;
- supported transports: stdio and Streamable HTTP;
- maximum 64 tools per upstream server;
- maximum 512 active aggregate proxy tools;
- public tool namespace: mcp_<serverId>__<toolName>.

Configuration uses the managed mcp.json file. New server entries default to disabled. Configuration changes do not themselves launch a process. At Host startup, every enabled entry is started automatically; disabled entries are skipped and one failed startup does not block other entries. Enabling an entry while Host is already running does not launch it immediately; explicit mcp_server_start is required for immediate launch. Host shutdown cancels and settles startup work before closing managed transports and identity-checking owned stdio processes. A normal RCommander restart repeats this lifecycle from the unchanged configuration. Stdio child processes are tracked by PID and creation-time identity; cleanup verifies identity rather than trusting a reusable PID alone.

For stdio servers, Host constructs the MCP stdio transport and owns the child process identity. For Streamable HTTP, Host constructs the HTTP transport while retaining URL validation, DNS pinning/SSRF controls and credential-header handling. Secret values are not exposed through server listing/status responses; configured secret references are resolved through the protected credential mechanism.

### 4.2 Bridge Core — B1 COMPLETE

Source modules under src/mcp-bridge/:

| File | Current responsibility |
|---|---|
| contracts.ts | Bridge IDs, capabilities, lifecycle states, snapshots and change-event contracts |
| catalog.ts | Tool validation, JSON normalization, Bridge-owned immutable copies, identity and full-definition diff |
| refresh-coordinator.ts | Single-flight refresh, burst coalescing and dirty follow-up pass |
| upstream-session.ts | MCP SDK Client lifecycle, protocol negotiation, subscription capability/loss handling, pagination bound and bounded close |
| router.ts | Generation-fenced dispatch to the original upstream tool name |
| bridge.ts | Composition, per-server lifecycle, generation fencing, aggregate snapshots and committed change events |
| index.ts | Internal module exports |

Important implemented behavior:
- SDK-owned tool objects are copied/normalized into Bridge-owned JSON-compatible objects; Bridge recursively freezes its own copies and does not freeze SDK-owned objects.
- Complete tool-definition changes are detected, including schemas, annotations and metadata.
- Refresh is single-flight; notification bursts coalesce, and a notification during a refresh schedules a follow-up pass.
- The last-known-good catalog remains callable during refresh and after a failed refresh.
- Stale callbacks and in-flight results from old connection generations are ignored.
- Modern subscription support is based on the SDK's actual honoredFilter.toolsListChanged capability. Subscription termination is observed; unexpected termination downgrades synchronization and preserves the last known catalog.
- Peers without a usable tools/list_changed subscription use the automatic generation-scoped polling fallback (30-second default); successful polls refresh the catalog, while failures preserve the last known-good catalog and report degraded synchronization.
- Tool pagination is bounded to 64 pages. A 65th page fails with LIST_PAGINATION_EXCEEDED; incomplete catalogs are never published.
- One upstream failure does not make healthy independent upstream servers unavailable.
- Close is bounded; routes/catalog entries are removed before a bounded-close failure is surfaced.

B1 focused acceptance: 19/19 tests passed.

### 4.3 Host catalog projection — B2 COMPLETE

src/mcp-bridge/host-projection.ts implements the Host projection adapter.

- Retains the existing 512 plain and 512 output-schema physical placeholder slots, with 512 active aggregate tools maximum.
- Validates the entire incoming snapshot before mutation: server/tool limits, aggregate count, generations/revisions, proxy-name uniqueness, schemas and annotations.
- Builds a deterministic projection plan and reuses stable slots for unchanged proxy identities.
- Applies slot changes and publishes ownership maps synchronously in one event-loop turn; no await occurs inside the transaction.
- On failure, restores the exact previous slot state and maps. Successful rollback emits no list-change notification.
- If rollback itself fails, affected routes fail closed, projection health degrades and bounded reconciliation is scheduled.
- Successful multi-slot commits emit one Host tools/list_changed notification. Independent native Host tool changes continue to notify normally.
- Asynchronous notification delivery failure is recorded separately; it does not roll back an already committed local catalog.
- Reconciliation reads the latest complete Bridge snapshot and ignores stale revisions.
- Existing mcp_server_status and mcp_server_list expose additive revision, pending-projection and error-health fields; no additional public Bridge status tool was introduced.

B2 projection acceptance: 9/9 tests passed. The five-file Host/Bridge integration suite passed 39/39 tests.

### 4.4 Native RCommander tools and proxied tools

RCommander has a native MCP tool surface in addition to the dynamically discovered upstream tools. Native tool groups include system/filesystem, process management, Windows resources/services/environment, Git/development workflows, package/module management, desktop interaction, MCP Server Manager, and global Prompts/Skills/AI-context adapters.

The upstream tools are not hard-coded into the native catalog. They are discovered from each running upstream MCP server and projected using the namespaced proxy convention. Their argument schemas originate from the upstream definitions and are exposed through the RCommander MCP endpoint.

The detailed native tool inventory and per-tool schemas are maintained in the MCP tool catalog and the relevant specifications, not duplicated in this architecture document.

## 5. Lifecycle, errors and safety

- Upstream servers are independently configured and managed.
- Disabled servers are never auto-started. Enabled entries are auto-started at Host startup; changing the enabled flag during an existing Host session does not itself start the process.
- Start/connect, refresh, ping and tool calls carry operation cancellation/deadline context.
- Tool calls are not automatically replayed when their outcome is uncertain.
- Stop is cleanup-oriented once initiated; Bridge close is bounded and process wait remains bounded by the Host lifecycle.
- A stale PID is not sufficient process identity; stdio cleanup verifies PID plus creation time.
- Invalid or incomplete catalog snapshots are not partially published.
- Projection rollback failure is fail-closed and triggers bounded reconciliation.
- A post-commit notification delivery failure is reported distinctly from catalog projection failure.
- Independent upstream failures are isolated.
- Existing Host validation, credential protections, transport restrictions and Windows account permissions remain authoritative.

## 6. External transport boundary and Go exclusion

The Secure Tunnel and its tunnel-client are external to the RCommander source repository. RCommander Host is the MCP endpoint connected to that transport.

**Owner-approved project boundary:** no new Go development. The existing tunnel-client may be used and tested as an external dependency, but changing its Go source is not an RCommander implementation phase. Do not search for or modify a Go source checkout as an assumed next step.

If a transport limitation appears:
1. Determine whether it blocks the primary capability — ChatGPT discovering and invoking local MCP tools and receiving results.
2. Separate basic discovery/invocation from dynamic catalog notifications, long-lived subscriptions, cancellation and reconnect behavior.
3. Check whether the requirement can be met in the Node.js/TypeScript Host or Bridge without changing the external tunnel-client.
4. If it cannot, record the unsupported behavior and its impact. Do not silently add Go development to scope.

## 7. Verification and what is not yet proven

### 7.1 Verified in automated/local tests

As of the final recorded verification on 2026-12-08:
- npm run typecheck: PASS.
- npm run build: PASS.
- CLI tests: 16/16 PASS.
- Five-file Bridge/Host integration suite: 39/39 PASS.
- Full repository test run in bounded groups: 36 files total; 33 passed and 3 intentionally skipped; 223 tests passed, 6 skipped, 0 failed.
- CI/read-only npm run smoke: PASS. Host stdio startup/shutdown completed; shutdown was 489 ms and stdout remained clean.
- git diff --check: PASS.

The smoke run's CI/read-only gates intentionally skipped desktop interaction, live process/resource inventory, protected-storage CRUD/adapter rendering and process-environment mutation. These were not exercised by that smoke result.

### 7.2 Product acceptance status

**P1 - COMPLETE / LIVE VERIFIED 2026-12-08.** Through the actual ChatGPT MCP connection and Secure MCP Tunnel, ChatGPT queried the configured Playwright upstream catalog and invoked browser_tabs through the stable powershell_execute gateway. The upstream result returned to ChatGPT. Exact verification evidence is recorded in docs/specifications/CHATGPT_FROZEN_CATALOG_GATEWAY.md.

**P2 - OPEN / NOT VERIFIED.** Dynamic upstream catalog notification propagation, long-lived subscriptions, cancellation and reconnect behavior across the external transport remain separate acceptance items. Local Bridge/Host tests do not prove these remote behaviors.

**P3 - DEFERRED.** Separate-process Bridge extraction is not required for the current product path.

No live Tunnel Client source/profile/configuration change was made. The product version remains 0.2.0 until the separate ZM-022 release gate (including migration SHA-256/ACL evidence and post-migration Tunnel Client restart) is fully satisfied.

## 8. Work sequence and acceptance

The former B0–B5 sequence is reinterpreted around the product outcome:

| Work item | Purpose | Status |
|---|---|---|
| B0 — protocol/SDK verification | Verify MCP SDK and protocol behavior used by Bridge | COMPLETE |
| B1 — Bridge Core | Upstream sessions, catalog, refresh and routing in Node.js/TypeScript | COMPLETE |
| B2 — Host integration | One Bridge owner, atomic Host projection and management integration | COMPLETE |
| P1 — basic product E2E | Real ChatGPT discovery, invocation and result from a local upstream MCP server through the configured connection | OPEN / NOT VERIFIED |
| P2 — advanced transport behavior | Dynamic catalog notifications, long-lived subscriptions, cancellation and reconnect through the existing external transport | OPEN / capability to be assessed |
| P3 — separate-process extraction | Consider only if concrete isolation, lifecycle or reuse evidence requires it | DEFERRED |

There is no Go B3 phase. P1 is the primary product acceptance gate. P2 is valuable but distinct. P3 is not required to prove the current in-process architecture.

## 9. Documentation map

- docs/DECISION_LOG.md — owner decisions, including ZM-024.
- docs/architecture/ADR_MCP_BRIDGE_AND_GO_TUNNEL_CLIENT_2026-12-07.md — historical ADR with a superseding scope correction.
- docs/architecture/MCP_BRIDGE_TYPESCRIPT_IMPLEMENTATION_CONTRACT_2026-12-08.md — detailed TypeScript contracts and B1/B2 technical review.
- docs/architecture/MCP_BRIDGE_B1_IMPLEMENTATION_PROGRESS_2026-12-08.md — B1 implementation and test evidence.
- docs/architecture/MCP_BRIDGE_B2_HOST_INTEGRATION_REVIEW_2026-12-08.md — B2 review record.
- docs/architecture/MCP_BRIDGE_B2_IMPLEMENTATION_PROGRESS_2026-12-08.md — B2 implementation and test evidence.
- docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md — direct-local tunnel topology and related transport decisions.
- docs/specifications/MCP_SERVER_MANAGER.md — public upstream server management contract.
- docs/specifications/MCP_TOOL_CATALOG.md — native RCommander MCP tool inventory.

This document is the canonical integrated overview of the product goal, target topology, current Bridge/Host implementation and remaining product acceptance. Detailed implementation reports remain the evidence sources for individual stages.
