# ADR-ZM-023 — MCP Bridge and Go tunnel-client catalog synchronization

**Date:** 2026-12-07
**Architecture status:** HISTORICAL - superseded in scope by owner decision ZM-024; active product architecture is CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md
**Technical contract status:** REVIEWED — B1/B2 contract-level technical questions closed
**Implementation status:** HISTORICAL B0/B1/B2 record; former Go B3/B4 sequence is superseded by ZM-024; current P1 is verified and P2 remains open
**Canonical decision record:** ZM-023 in docs/DECISION_LOG.md

> Identifier note: the earlier conversational draft used ADR-ZM-019. That identifier collides with the existing ZM-019 decision on recursive conversation compaction. This repository document uses the next available decision identifier, ZM-023. The approved architectural direction is unchanged.

## 1. Purpose and scope

This document translates the approved MCP Bridge direction into component contracts, lifecycle rules, data models, implementation phases and acceptance tests.

The approved direction is:

- Node.js / TypeScript for the Bridge.
- The existing RCommander MCP Manager is the starting point; do not create a second independent manager.
- Bridge is a distinct logical subsystem responsible for upstream MCP connections, subscriptions, catalog aggregation and tool-call routing.
- RCommander Host remains the owner of configuration and application lifecycle and remains the MCP endpoint connected to OpenAI Secure MCP Tunnel.
- The Go tunnel-client must be corrected on its actual working stdio path to transparently forward remote-initiated subscriptions/listen alongside ordinary MCP requests and relay Host notifications through the control plane. The remote MCP client owns the subscription and subsequent tools/list refresh; Go does not own a local tool catalog.
- A separate Bridge OS process is conditional. It is introduced only when the isolation, lifecycle, multiple-consumer or reuse criteria in the approved ADR are demonstrated.

This is an architecture and implementation contract only. It does not authorize production source changes, tests, dependency changes, runtime configuration changes, process restarts, deployment or publication.

## 2. Repository facts and current baseline

The following are repository facts inspected on 2026-12-07:

1. The current branch is main. The inspected HEAD before this documentation change was 33644456cd6fd3326f56ce9835b0471eb9bd3093.
2. The active MCP broker is implemented in src/mcp-manager.ts as McpServerManager.
3. The manager owns a Map of active upstream servers, creates MCP Client instances and stdio or Streamable HTTP transports, calls client.listTools() during start, and registers namespaced proxy tools in the RCommander Host MCP Server.
4. The manager supports explicit configure, enable, disable, remove, start, stop, restart, status, refresh and tools-list operations.
5. The current manual refresh calls listTools(), then replaces proxy registrations. If replacement fails, it attempts to restore the previous tool set.
6. Current bounds are 8 configured upstream servers and 64 tools per server. Proxy names use the mcp_<serverId>__<toolName> namespace. The current proxy implementation uses preallocated slots and checks that a call still belongs to the active upstream instance.
7. The installed package baseline is Node.js >=20, @modelcontextprotocol/client 2.4.0 and @modelcontextprotocol/server 2.4.0.
8. The current manager does not establish upstream list-change subscriptions. Automatic refresh is not implemented.
9. The production connected Host is a stdio MCP child launched by tunnel-client. Host stdout is reserved for MCP framing; diagnostics go to stderr. Host shutdown and upstream manager cleanup are Host-owned.
10. The external Go tunnel-client is not part of this repository. The previously inspected tunnel-client v0.0.22 source uses Go SDK github.com/modelcontextprotocol/go-sdk v1.7.0. The exact working stdio path uses forwarding/serialized transport logic; the probe-client constructor is not the actual working-session owner.

The facts above are the baseline for this contract. A future implementation must re-check source revisions and SDK APIs before coding; this document is not a substitute for a fresh source audit.

## 3. Corrected end-to-end topology

The production topology is not Go tunnel-client → Bridge directly.

The verified transport topology is:

~~~text
OpenAI Secure MCP Tunnel
          |
          v
Go tunnel-client
          |
          | stdio MCP child connection
          v
RCommander Host (authoritative MCP Server)
          |
          | Bridge client / in-process Bridge adapter
          | OR stdio MCP client + separate control IPC
          v
MCP Bridge
          |
          +------ MCP Server A (stdio or Streamable HTTP)
          |
          +------ MCP Server B (stdio or Streamable HTTP)
          |
          +------ MCP Server N (stdio or Streamable HTTP)
~~~

### 3.1 Why this boundary matters

The existing tunnel-client launches the RCommander Host as its stdio MCP child. Host is therefore the MCP server whose tool catalog is presented to the tunnel-client.

If Bridge is extracted into another process, Host must remain in the middle:

1. Host starts and owns the Bridge process.
2. Host connects to Bridge as an MCP client.
3. Bridge exposes the aggregated upstream tool catalog and proxies tool calls.
4. Host mirrors those tools into its own MCP Server catalog.
5. Host emits its own tools/list_changed notification after the Host catalog has been updated.
6. The remote MCP client opens subscriptions/listen through the tunnel. Go tunnel-client forwards that long-lived request and its notification stream while multiplexing ordinary requests; the remote client then issues tools/list.

The Bridge must not be described as directly connected to tunnel-client unless the production topology is deliberately redesigned and separately approved. That redesign is outside this contract.


### 3.2 Two distinct subscription hops

There are two independent subscription relationships:

- **Upstream hop:** Bridge subscribes to each configured local MCP server and refreshes its own aggregate catalog.
- **Tunnel-facing hop:** the remote MCP client sends subscriptions/listen to the RCommander Host through the tunnel. Go tunnel-client transparently forwards the request and streams the resulting notifications back through the control plane.

Host is the MCP server at the tunnel boundary. Go tunnel-client is a transport proxy, not the MCP client that owns the Host subscription. After receiving tools/list_changed, the remote MCP client is responsible for requesting tools/list and refreshing its own view.

An upstream Bridge notification alone does not notify the remote MCP client. Host must first commit its public catalog and emit tools/list_changed. The remote MCP client must have an active subscription, and the tunnel must keep that logical stream alive while ordinary calls continue.

## 4. Component ownership

### 4.1 RCommander Host

Host remains the application and configuration authority.

Responsibilities:

- own the canonical configuration at %USERPROFILE%\.RCommander\config\mcp.json;
- validate and persist configuration changes;
- own the existing mcp_server_* management tools and their user-visible semantics;
- start, monitor and stop Bridge when process mode is selected;
- pass configuration and configuration revisions to Bridge;
- consume Bridge catalog snapshots/events;
- expose the aggregated catalog through the existing Host MCP Server;
- preserve the current tool naming convention and proxy-call semantics;
- publish Host tools/list_changed only after its own catalog has been updated;
- own top-level lifecycle, shutdown and diagnostic reporting.

Host must not maintain a second independently mutable copy of the Bridge upstream catalog. Its exposed proxy catalog is a versioned projection of the Bridge snapshot.

### 4.2 MCP Bridge

Bridge owns upstream MCP runtime behavior.

Responsibilities:

- connect to configured upstream MCP servers over stdio or Streamable HTTP;
- own each upstream MCP Client, transport and subscription lifecycle;
- perform initial full tools/list discovery, including pagination;
- subscribe to upstream tools/list changes where supported;
- coalesce refresh requests and fetch a complete replacement catalog;
- validate and atomically publish catalog snapshots;
- route calls to the correct upstream server and original tool name;
- isolate upstream failures so one server does not make unrelated upstreams unavailable;
- track connection generations, catalog revisions and subscription health;
- report health and safe diagnostics to Host.

Bridge does not own the canonical user configuration file, Host MCP endpoint, tunnel process, tunnel credential, ChatGPT connection or downstream tunnel protocol.


### 4.3 Go tunnel-client

The Go tunnel-client remains a transparent JSON-RPC tunnel proxy for the main stdio channel. It is not an MCP ClientSession toward Host in the working data path.

Responsibilities:

- receive remote MCP JSON-RPC commands from the control plane;
- forward raw requests and notifications to the Host stdio child without narrowing the supported method surface;
- preserve caller request IDs, errors, response metadata and command deadlines;
- forward server notifications received during an active request as intermediate control-plane response events;
- support a remote-initiated subscriptions/listen request without blocking ordinary tools/list and tools/call requests;
- multiplex concurrent logical requests over the existing shared physical stdio connection using one reader and response-ID routing;
- forward cancellation to the matching active logical request/subscription;
- retain child-generation fencing, late-response protection and current process restart/shutdown ownership.

The Go tunnel-client must not initiate its own subscriptions/listen, register ToolListChangedHandler as a substitute for remote subscription, fetch tools/list to maintain a local catalog, or claim ownership of catalog refresh. The remote MCP client owns subscription intent and refreshes tools/list after receiving tools/list_changed.

The Go SDK ClientOptions.ToolListChangedHandler API is relevant only if the architecture deliberately changes Go into an MCP client. That is not the current transparent tunnel design.

## 5. Bridge logical API contract

The following interfaces are proposed contracts, not existing exported TypeScript APIs. Names may be adapted to repository conventions, but semantics are binding once implementation is approved.

### 5.1 Stable identities

- serverId: configured RCommander upstream identifier, validated by the existing server ID rules;
- upstreamGeneration: monotonically increasing generation for one upstream connection lifetime;
- bridgeGeneration: monotonically increasing generation for one Bridge runtime lifetime;
- serverCatalogRevision: monotonically increasing catalog revision for one upstream server generation;
- aggregateRevision: monotonically increasing revision of the Bridge aggregate catalog;
- hostGeneration: current RCommander Host process generation;
- hostCatalogRevision: monotonically increasing revision of the Host-exposed tool catalog.

A revision is scoped to its generation. A revision value from an old generation must never supersede data from a newer generation.

### 5.2 Tool descriptor

A Bridge tool descriptor preserves the MCP definition required for discovery and invocation:

- source serverId;
- original upstream tool name;
- externally exposed proxy name;
- description;
- input schema;
- optional output schema;
- optional annotations and other supported MCP tool metadata;
- upstream generation and catalog revision.

The original tool name and serverId are retained separately. The external proxy name is not used as the upstream call name.

### 5.3 Catalog snapshot

Proposed logical model:

~~~ts
interface ToolCatalogSnapshot {
  bridgeGeneration: number;
  aggregateRevision: number;
  observedAt: string;
  servers: Array<{
    serverId: string;
    upstreamGeneration: number;
    serverCatalogRevision: number;
    state: "running" | "disconnected" | "stopping";
    tools: BridgeToolDescriptor[];
  }>;
}
~~~

The snapshot is complete for the declared set of running upstream servers. It must not silently omit a failed page or a server whose state is unknown.

A server that is disconnected is represented explicitly as disconnected and does not contribute callable tools to the active Host catalog. Whether its last-known catalog is retained for diagnostics is separate from whether it is exposed as callable.

### 5.4 Catalog change event

Proposed event fields:

- bridgeGeneration;
- previousAggregateRevision;
- aggregateRevision;
- changedServerIds;
- added proxy names;
- removed proxy names;
- changed proxy names;
- reason: initial, upstream-notification, reconnect, configuration-change or recovery.

The event is a signal that a new snapshot is available. It is not a partial substitute for the snapshot. Host must retrieve or receive the complete committed snapshot before changing its own public catalog.

### 5.5 Runtime operations

The logical Bridge runtime must support:

- initialize from a validated configuration snapshot;
- reconcile one or more server configurations;
- start and stop one configured upstream;
- report status without returning secret values;
- retrieve a complete aggregate catalog snapshot;
- invoke a tool by stable source identity;
- subscribe to aggregate catalog revision changes;
- close all subscriptions and transports during shutdown.

The in-process and out-of-process implementations must provide equivalent semantics.

## 6. Upstream connection and subscription contract

### 6.1 Startup

For each enabled server explicitly started by the manager:

1. Create the configured transport.
2. Create the MCP Client.
3. Connect within the existing bounded connection deadline.
4. Obtain the complete tools/list catalog, following all cursors/pages.
5. Validate every tool definition, name, schema and configured limits.
6. Establish the upstream tools-list subscription.
7. Confirm that the subscription is active.
8. Commit the initial catalog snapshot.
9. Make the server's proxy tools callable and visible to Host.

If the subscription cannot be established, the implementation must expose the actual capability/state. It must not report automatic synchronization as active when only initial discovery succeeded. A compatibility fallback to manual refresh is a degraded state, not equivalent acceptance.

### 6.2 Notification handling

The subscription callback must be fast and non-blocking:

- validate that the notification belongs to the current connection generation;
- record that a refresh is required;
- enqueue or signal the catalog worker;
- return without performing a network request or replacing proxy registrations inside the callback.

Repeated notifications are coalesced. Notifications received during a refresh set a dirty flag and cause another refresh after the current pass.

### 6.3 Full refresh and commit

The refresh worker:

1. captures the current upstream generation;
2. requests all tools/list pages;
3. validates the complete candidate catalog;
4. confirms that the upstream generation is still current;
5. compares full definitions, not only names;
6. atomically commits the new server snapshot;
7. updates the aggregate snapshot and aggregate revision;
8. emits one aggregate change event if the externally visible catalog changed.

A failed request, invalid schema, cursor failure or incomplete pagination must not replace the last known-good snapshot with a partial catalog.

### 6.4 Change comparison

A meaningful change includes, at minimum:

- tool addition;
- tool removal;
- description change;
- input schema change;
- output schema change;
- annotation or supported metadata change;
- externally exposed proxy-name change.

Ordering-only changes should not produce a public catalog event unless order is intentionally part of the public contract.

### 6.5 Reconnect and stale results

On upstream disconnect:

- cancel the old subscription;
- mark the connection generation inactive;
- prevent calls through the old generation;
- retain diagnostic state without claiming the server is live.

On reconnect:

- allocate a new upstream generation;
- establish a fresh MCP session;
- obtain a complete initial catalog;
- open a new subscription;
- commit the new generation only after successful validation.

Any delayed notification or refresh result from the old generation is discarded.

## 7. Host ↔ Bridge contract

### 7.1 Host catalog projection

Host consumes the Bridge aggregate snapshot and maintains the public namespaced proxy catalog in its own MCP Server.

The Host catalog is a projection, not a second source of truth.

For each Bridge tool:

- retain source serverId and original tool name;
- preserve the existing mcp_<serverId>__<toolName> naming rule;
- validate collisions and schema limits;
- route calls through the Bridge adapter;
- verify the Bridge generation and tool identity before dispatch.

### 7.2 Host update ordering

Required ordering:

1. Bridge commits a complete aggregate snapshot.
2. Host receives the change event.
3. Host obtains and validates the complete snapshot.
4. Host prepares the new proxy catalog.
5. Host atomically publishes the new proxy set.
6. Host advances hostCatalogRevision.
7. Host MCP Server emits tools/list_changed.
8. The remote MCP client receives the notification and issues tools/list through the tunnel.

Host must not emit tools/list_changed before its own tools/list response reflects the committed snapshot.

A Host-side failure must leave the previous public catalog intact. A partial catalog must never become visible.

### 7.3 Tool calls during catalog replacement

Calls already dispatched against the previous snapshot may complete or fail according to the upstream operation result. New calls must resolve against one committed catalog generation.

A removed or stale tool must not be silently redirected to a different server/tool that happens to reuse its name.

No automatic replay of tool calls is permitted after timeout, disconnect or uncertain completion.

### 7.4 Configuration ownership

The existing mcp_server_configure, enable, disable, start, stop, restart, remove, status and refresh operations remain the Host-facing management contract.

When Bridge is in-process, Host invokes its runtime API directly.

When Bridge is a separate process, Host sends configuration/reconciliation commands over the control channel. Bridge must not independently edit mcp.json or race Host as a second configuration writer.

## 8. Deployment modes and process boundary

### 8.1 Mode 1 — in-process Bridge subsystem

This is the first implementation mode.

- Bridge core is a distinct module/service inside the RCommander Host process.
- Host remains the only public MCP Server connected to tunnel-client.
- The Bridge runtime API is called directly.
- No new OS process or IPC channel is introduced.
- Existing Host shutdown owns Bridge shutdown.

This mode validates subscription semantics, catalog consistency and end-to-end behavior with the smallest operational change.

### 8.2 Mode 2 — separate Node.js Bridge process

This mode is conditional on the approved ADR extraction criteria.

If selected:

- Host remains the lifecycle owner and starts the Bridge child.
- Bridge exposes an internal MCP Server endpoint over its child stdio pipes; Host connects as MCP Client.
- Bridge stdout is reserved exclusively for MCP framing; logs and diagnostics use stderr.
- Host-to-Bridge configuration, health and lifecycle control use a separate local IPC channel, with Windows Named Pipes as the preferred candidate.
- The MCP data plane and management control plane are separate.
- Bridge runs under the same Windows account and effective permissions as the Host unless a separate security decision changes that model.
- Process separation is operational isolation, not a security sandbox.
- Host shutdown closes its Bridge MCP client, requests Bridge shutdown, waits within a bounded grace and verifies the exact child process identity.
- A Bridge crash invalidates its session and proxy catalog; Host reports a disconnected state and does not route calls to stale child generations.

The tunnel-client must continue to launch/connect to Host. It must not be reconfigured to launch Bridge directly under this contract. The remote MCP client remains responsible for subscriptions/listen and tools/list refresh.

### 8.3 Extraction criteria

Do not extract the process merely to enable subscriptions.

Extraction is justified when at least one concrete requirement is demonstrated:

- multiple independent consumers need the same Bridge;
- Bridge failure/resource pressure must be isolated from Host;
- Bridge needs an independent update or restart lifecycle;
- the Bridge runtime is reused outside RCommander Host;
- separate operational/security controls are required and reviewed.

Otherwise keep the Bridge as an in-process subsystem.


## 9. Go tunnel-client transparent forwarding contract

### 9.1 Actual working data path

The verified path is:

1. The remote MCP client submits a JSON-RPC request through the control plane.
2. The dispatcher receives it as a polled JsonRpcCommand.
3. processJsonRpcCommand() opens a logical forwarding connection and writes the raw request to the Host stdio child.
4. forwardResponses() reads server responses and notifications.
5. Intermediate notifications are forwarded to the control plane through forwardNotification() / Responder.PostResponse().
6. The terminal response completes that command.

The Go tunnel-client does not create a main-channel ClientSession with the Go SDK for this working stdio path. newMcpClient() is used by the startup probe; the probe explicitly skips stdio.

### 9.2 Remote-initiated subscription

The remote MCP client is responsible for sending subscriptions/listen.

Go must:
- forward the raw subscriptions/listen request to Host;
- keep its logical request stream alive while the server subscription is active;
- forward the acknowledgement and subsequent notifications to the control plane as intermediate events;
- preserve the original request correlation and response semantics;
- forward the remote cancellation notification to the matching active listen request;
- terminate the logical stream cleanly on cancellation, session loss, child loss or the applicable command TTL.

Go must not open a second, independent subscription to Host.

### 9.3 Concurrent ordinary requests

The long-lived listen command must coexist with normal tools/list, tools/call and other supported JSON-RPC commands on the same child generation.

The current serializedForwardingTransport holds its one-slot lifecycleSlot until a matching terminal response. A subscriptions/listen request remains active while waiting for cancellation, so the current wrapper blocks ordinary requests.

The production correction therefore requires a generation-scoped raw JSON-RPC multiplexer:
- one physical reader for the shared stdio stream;
- serialized physical writes;
- pending request map keyed by unique wire request ID;
- response demultiplexing back to logical control-plane commands;
- subscription event routing to the owning listen command;
- cancellation and bounded queue/backpressure handling;
- stale generation and late-response protection.

The multiplexer must preserve raw method forwarding. A typed Go SDK ClientSession is not a transparent substitute because its public API does not expose arbitrary JSON-RPC forwarding.

### 9.4 Remote catalog refresh

After receiving tools/list_changed, the remote MCP client must issue tools/list through the control plane. Go forwards that request and its response like any other command.

Go does not independently call tools/list, compare tool schemas, maintain a callable tool catalog or publish a catalog snapshot. Those responsibilities belong to the remote MCP client and to Bridge/Host on the server side.

### 9.5 Downstream/control-plane verification gate

The following must be proven against the actual control-plane and remote MCP client contract:

- the remote client actually sends subscriptions/listen for the Host MCP session;
- the control plane keeps the listen command open for the required duration;
- intermediate notifications posted by forwardNotification() reach the remote MCP client in order;
- cancellation reaches the tunnel-client and Host;
- the remote MCP client processes tools/list_changed and issues a fresh tools/list;
- add, remove and schema changes become visible without manual refresh or tunnel reconnect.

Local forwarding code proves only that notifications can be posted as intermediate events for an active command. It does not prove remote catalog refresh.

### 9.6 Legacy compatibility

For legacy protocol peers, the remote client may rely on the legacy notification behavior supported by the negotiated protocol. Go forwards those notifications verbatim. It must not synthesize its own subscriptions or change the negotiated protocol on behalf of the remote client.

A peer that does not subscribe in the modern protocol and does not use a supported legacy notification path cannot receive event-driven updates. Report this as a remote capability limitation, not as a successful subscription.

## 10. Failure and consistency rules

| Failure | Required behavior |
|---|---|
| Upstream tools/list fails | Retain last known-good snapshot; report refresh failure |
| Pagination incomplete | Do not commit candidate |
| Invalid tool schema | Reject candidate; preserve previous catalog |
| Repeated notifications | Coalesce; do not run unbounded parallel refreshes |
| Notification during refresh | Run another pass after current refresh |
| Old upstream generation responds late | Discard result |
| Bridge process exits | Host marks Bridge unavailable; no stale routing |
| Host update fails | Preserve previous Host catalog |
| Remote listen stream lost | Report the logical stream as lost; the remote client must re-establish its subscription |
| Remote tools/list fails | Forward the actual request error; the remote client retains its prior catalog |
| Notification delivery to control plane fails | Mark the listen stream unhealthy and apply only the verified transport retry policy |
| Tool call times out/disconnects | Report actual/unknown outcome; never automatically replay mutation |
| Host/tunnel session replaced | Cancel old subscription; create a new one after fresh initialization |

Catalog refresh is idempotent and may be repeated. Tool invocation is not assumed idempotent and must not be automatically replayed.

## 11. TypeScript implementation decomposition

### B0 — SDK and protocol spike

- Verify exact installed TypeScript SDK APIs for client subscriptions and server tool-list notifications.
- Build disposable stdio fixtures for one upstream server and one Host server.
- Prove subscription establishment, notification delivery, full list refresh and concurrent tool calls.
- Confirm notification emission occurs only after the public server catalog has been updated.
- No live Host or tunnel-client restart.

Deliverable: short spike result and API compatibility note.

### B1 — Bridge core and catalog model

Proposed module boundaries:

- src/mcp-bridge/contracts.ts — runtime and catalog contracts;
- src/mcp-bridge/catalog.ts — immutable snapshots, revisions and diff;
- src/mcp-bridge/subscriptions.ts — subscription lifecycle and coalescing;
- src/mcp-bridge/upstream.ts — per-server MCP client/transport lifecycle;
- src/mcp-bridge/router.ts — stable source routing and call forwarding;
- src/mcp-bridge/bridge.ts — composition and shutdown.

Names are proposed; final layout follows existing project conventions.

Acceptance:
- full catalog pagination;
- add/remove/schema/description changes;
- coalescing and refresh race handling;
- generation isolation;
- failure retains last known-good snapshot.

### B2 — Host integration

- Refactor McpServerManager into configuration/lifecycle orchestration plus Bridge adapter.
- Preserve existing management tools and configuration schema.
- Preserve current server IDs, namespacing, bounds and secret-handling behavior.
- Make Host catalog replacement transactional from the MCP client's perspective; batch proxy-slot notifications into one tools/list_changed after commit.
- Emit Host tools/list_changed only after a successful Host catalog commit.
- Preserve unrelated native Host tools.
- Preserve bounded shutdown and exact child ownership if process mode is later selected.

Acceptance:
- existing Manager tests continue to pass;
- no duplicate tool names or proxy slots;
- no stale route after removal/restart;
- Host tools/list reflects the committed catalog revision.

### B3 — Go working-session subscription

- Trace the actual stdio session owner.
- Implement the single-reader multiplexing/session lifecycle.
- Add tools-list subscription on that session.
- Keep ordinary requests concurrent.
- Add a catalog refresh worker and atomic local snapshot.
- Add reconnect/resubscribe and stale-generation protection.
- Connect to the actual downstream publication mechanism only after its contract is verified.

Acceptance:
- active subscription plus concurrent tools/list and tools/call;
- notification refreshes the local catalog;
- no blocked request queue or competing reader;
- subscription cancellation and resubscription work;
- downstream update is proven, not inferred.

### B4 — End-to-end integration

Exercise the complete path with disposable local MCP fixtures:

- add a tool;
- remove a tool;
- change description;
- change input schema;
- change output schema;
- run multiple upstream servers;
- invoke tools during catalog refresh;
- disconnect/reconnect an upstream;
- restart Bridge in process-mode fixture;
- replace Host session;
- reconnect tunnel-client fixture;
- confirm remote/downstream catalog matches Host tools/list.

### B5 — Separate-process extraction decision

Only after B1-B4 results, evaluate the extraction criteria in Section 8.3.

If extraction is justified, implement:
- Bridge child packaging/entrypoint;
- Host-owned exact process lifecycle;
- MCP stdio data plane;
- Named Pipe control plane;
- health/readiness and bounded shutdown;
- child crash/restart tests;
- stdout protocol-purity tests.

Do not combine process extraction with the initial protocol correctness fix unless a demonstrated requirement makes it necessary.


## 12. Test contract

### 12.1 Bridge tests

1. Initial discovery from zero tools.
2. Initial discovery with multiple pages.
3. Add one tool.
4. Remove one tool.
5. Change description only.
6. Change input schema only.
7. Change output schema/annotations.
8. Two servers expose the same original tool name.
9. Proxy-name collision is rejected.
10. Tool count limit is enforced.
11. Invalid schema leaves old snapshot intact.
12. Failure on a later page leaves old snapshot intact.
13. Duplicate notifications are coalesced.
14. Notification during refresh causes a subsequent pass.
15. Old generation response is ignored.
16. Disconnect invalidates callable routes.
17. Reconnect builds a fresh generation.
18. One failed upstream does not block other servers.
19. Concurrent tool calls continue during refresh.
20. Shutdown closes clients, transports and subscriptions.

### 12.2 Host tests

1. Bridge initial snapshot is projected into Host tools/list.
2. Host preserves all native tools.
3. Host emits list_changed only after catalog commit.
4. Host tools/list after notification matches the new snapshot.
5. Failed projection retains the previous Host catalog.
6. Removed proxy cannot be invoked.
7. Changed schema is reflected in tools/list.
8. Old Bridge generation cannot mutate current Host catalog.
9. Existing mcp_server_* behavior and configuration remain compatible.
10. Host shutdown closes Bridge integration within the lifecycle bound.
11. A multi-slot proxy catalog commit emits one Host tools/list_changed after the commit; rollback emits at most one event reflecting the restored catalog.

### 12.3 Go tunnel-client tests

1. A remote subscriptions/listen command is forwarded to the actual Host stdio child.
2. The acknowledgement and tools/list_changed notifications are forwarded to the matching control-plane request stream.
3. An ordinary tools/list request completes while the listen command remains active.
4. An ordinary tools/call completes while the listen command remains active.
5. Multiple concurrent request IDs receive only their matching responses.
6. Notifications are routed only to the owning active subscription.
7. Remote cancellation reaches the correct listen request and releases its resources.
8. No second reader consumes the same physical stdio stream.
9. A child restart invalidates all old logical requests and subscriptions.
10. Late responses from old/retired requests cannot satisfy new requests.
11. Per-command deadlines retire only the matching logical request.
12. Unknown/custom JSON-RPC methods remain transparently forwarded.
13. Existing initialization and initialized-notification behavior remains unchanged.
14. Intermediate notification forwarding failure is visible and does not corrupt unrelated request routing.
15. No tool call is replayed because a subscription or catalog notification was lost.

### 12.4 End-to-end acceptance

The acceptance test must assert the same visible catalog at each boundary:

- upstream server tools/list;
- Bridge committed snapshot;
- Host tools/list;
- remote MCP client's tools/list after it receives tools/list_changed.

The test must show:
- Bridge subscribes to upstream changes and updates Host;
- remote MCP client opens subscriptions/listen through the tunnel;
- Go forwards the long-lived stream and ordinary calls concurrently;
- the remote client receives the event and issues tools/list;
- add, remove and schema changes are visible remotely without manual refresh or tunnel reconnect.

If the remote control plane/client does not support this flow, the end-to-end requirement remains BLOCKED and must be handled as a separate control-plane design. Do not simulate success by making Go maintain an unrelated local catalog.

## 13. Diagnostics contract

Safe status may include:

- Bridge process/runtime state;
- upstream server ID, transport and connection state;
- upstream generation and catalog revision;
- subscription state and last successful refresh timestamp;
- aggregate revision;
- Host catalog revision;
- last error code/category and retry state.

Never return:
- credential values;
- secret-bearing environment values;
- raw authorization headers;
- full process command lines if they may contain secrets;
- raw tool arguments or tool results in diagnostics.

MCP stdout remains protocol-only. Diagnostics go to stderr or the existing safe Host diagnostic surface.

## 14. Explicit non-goals and prohibitions

- Do not connect Go tunnel-client directly to Bridge under the current production topology.
- Do not replace the existing Host MCP Server as the tunnel-facing endpoint.
- Do not create a second configuration writer for mcp.json.
- Do not create a parallel independent MCP Manager.
- Do not use a probe-only handler as the production subscription fix.
- Do not use a second reader on the stdio stream.
- Do not block normal MCP requests behind a long-lived subscription request.
- Do not publish partial catalogs.
- Do not silently route stale proxy names to a different upstream.
- Do not automatically replay tool calls or mutations.
- Do not assume downstream tunnel catalog propagation without source and integration evidence.
- Do not add a polling loop and call it event-driven synchronization.
- Do not restart, reconfigure or replace the currently running Host/tunnel-client as part of documentation or isolated implementation work.
- Do not install/update third-party MCP servers automatically.
- Do not add services, scheduled tasks, startup persistence or privilege elevation.


## 15. Open technical gates

These are implementation questions, not reasons to reopen the approved architecture direction:

1. Verify the exact current Host stdio child/session path and the response-ID/deadline protections that the new multiplexer must preserve.
2. Prove that the remote MCP client/control plane sends subscriptions/listen for the Host session.
3. Prove that the control plane keeps the long-lived listen command open while allowing ordinary commands to run concurrently.
4. Verify intermediate notification ordering and cancellation propagation through the control plane.
5. Design and test the raw JSON-RPC multiplexer over the existing shared stdio connection; do not attach a handler to the startup probe and call that the fix.
6. Verify the remote MCP client refreshes tools/list after tools/list_changed and exposes add/remove/schema changes without reconnect.
7. Verify the installed TypeScript SDK 2.4.0 subscription behavior for Bridge upstream clients and Host catalog projection.
8. Select and specify the Host ↔ Bridge Named Pipe control protocol only if separate-process extraction is justified.
9. Decide whether resources/prompts are future Bridge catalog types. The first implementation scope is tools only; resources and prompts are not implicitly included.

A gate may be closed only by source inspection, a disposable protocol test or a documented upstream guarantee. It must not be closed by architectural assumption.


## 16. Definition of done

The technical work is accepted only when:

- Bridge receives upstream change notifications and maintains complete versioned snapshots;
- Host reflects the committed Bridge catalog and emits its own tools/list_changed notification only after commit;
- the remote MCP client opens subscriptions/listen through the control plane for the Host session;
- Go tunnel-client forwards that long-lived request and its notifications over the actual working stdio path;
- ordinary MCP calls remain concurrent with the active listen request;
- notification events reach the remote MCP client in order and cancellation is propagated;
- the remote MCP client requests tools/list and sees add, remove and schema changes without manual refresh or tunnel reconnect;
- stale generations and partial Bridge/Host snapshots cannot overwrite current state;
- no mutation is automatically replayed;
- existing Manager, Host and tunnel lifecycle behavior remains intact;
- all relevant tests and full regression gates pass.

**Final status:** ADR-ZM-023 is OWNER_APPROVED as an architectural direction. B1 Bridge Core was separately owner-authorized and is now complete within its isolated boundary. B2 Host integration remains NOT AUTHORIZED.

## 17. B0 protocol verification record — 2026-12-08

This section records read-only source inspection and disposable local protocol fixtures. It does not authorize or contain production implementation.

### 17.1 TypeScript SDK 2.4.0 — verified

Environment:
- Node.js 26.13.1.
- @modelcontextprotocol/client 2.4.0.
- @modelcontextprotocol/server 2.4.0.
- Disposable fixture used StdioClientTransport ↔ child process running serveStdio() and McpServer.
- All temporary fixture files were removed after execution.

Results:

| Check | Result |
|---|---|
| Legacy 2025-11-25 notification callback | PASS |
| Modern 2026-07-28 negotiation with versionNegotiation: { mode: "auto" } | PASS |
| Auto-open subscriptions/listen | PASS |
| Server acknowledgement and honored toolsListChanged filter | PASS |
| Dynamic tool addition reflected in callback catalog | PASS |
| Tool description update reflected in callback catalog | PASS |
| Ordinary tools/call completes while subscription is active | PASS |
| Default McpServer tool capability advertises tools.listChanged | PASS |
| registerTool() / RegisteredTool.update() emit list-changed without explicit manual notification | PASS |

Important SDK behavior:
- The default TypeScript ClientOptions.versionNegotiation mode is legacy, even though SDK 2.4.0 contains the modern protocol implementation.
- The Bridge must explicitly opt into versionNegotiation: { mode: "auto" } to negotiate 2026-07-28 when supported.
- On the base StdioClientTransport, auto-negotiation uses a short-lived sibling process for server/discover, then starts the actual caller transport. This adds one probe spawn per stdio connection attempt. A legacy peer is detected and falls back to the legacy handshake.
- ClientOptions.listChanged.tools.onChanged receives the refreshed tools array. The modern subscription is exposed as client.autoOpenedSubscription; runtime capability must check honoredFilter.toolsListChanged (not honoredFilter.tools) and observe its closed promise for subscription loss.
- listTools() auto-aggregates pages, with the SDK's default listMaxPages bound of 64. Explicit pagination/error/race tests remain required.
- The installed Host SDK's McpServer advertises the tools list-changed capability by default when tools are registered. The disposable fixture confirmed this without explicit constructor capabilities.
- RegisteredTool.update() and registerTool() triggered a client catalog callback without a manual sendToolListChanged() call. The existing Host instrumentToolRegistration() wrapper preserves the original update call; no additional notification shim should be added without a test demonstrating a gap.

Implication for the existing RCommander manager:
- src/mcp-manager.ts currently creates new Client({ name, version }) without versionNegotiation or listChanged options.
- It performs initial listTools() and explicit manual refresh only.
- B1 must create the upstream Client with explicit modern auto-negotiation and a tools list-changed callback. The callback must only enqueue/coalesce a refresh; it must not mutate proxy slots directly.
- Legacy peers may remain event-driven only when they actually emit the supported unsolicited legacy list-changed notifications. If they do not, or a modern peer does not advertise the list-changed capability, report degraded/manual-refresh mode; never report a modern subscription as active when autoOpenedSubscription is absent.

### 17.2 Go tunnel-client v0.0.22 — exact source revision inspected

Installed component manifest:
- Version: 0.0.22.
- Source commit: a6b1820911559da47f763c0b5e3651eb63702288.
- Go SDK dependency: github.com/modelcontextprotocol/go-sdk v1.7.0.

The following files were fetched and inspected at that exact source commit:
- pkg/mcpclient/fxmodule.go
- pkg/mcpclient/stdio_command.go
- pkg/mcpclient/serialized_forwarding_transport.go
- pkg/mcpclient/protocol_observation.go
- pkg/dispatcher/fxmodule.go
- pkg/dispatcher/internal/processor.go
- go.mod

Confirmed facts:
1. newMcpClient() constructs mcp.NewClient(..., nil), so no list-change handlers are registered there.
2. probeMcpServer() explicitly skips startup probing for stdio. Therefore changing only newMcpClient() would not install the subscription in the actual working stdio command path.
3. The actual stdio path is built by newProcessorChannelBindings(), which wraps the forwarding transport with NewStdioForwardingTransportWithOptions() and ObserveStdioForwardingTransport().
4. serializedForwardingTransport uses a one-slot lifecycleSlot. The dispatcher comments explicitly state that only one request lifecycle may be active on a shared stdio connection so concurrent workers cannot consume another request's response.
5. A subscriptions/listen request does not complete until cancellation/closure. The current forwarding lifecycle therefore retains the slot while that request is open; ordinary tool requests cannot proceed concurrently through the current wrapper.
6. serializedForwardingConnection.observeRead() recognizes notifications/tools/list_changed and calls ProtocolObservation.listChanged().
7. ProtocolObservation.listChanged() only advances diagnostic revision, resets the observed catalog and marks the tools observation partial. It does not issue tools/list and does not construct a callable catalog.
8. ProtocolObservation parses only tool names, with bounded diagnostic retention; it does not preserve complete tool definitions or schemas.
9. forwardResponses() can forward notifications received during an active request to the control plane through forwardNotification(). This is the transport primitive for forwarding a remote-initiated listen stream; it does not prove that the remote tool registry applies a refreshed catalog.
10. Go SDK v1.7.0 source supports ClientOptions.ToolListChangedHandler and modern auto-subscription, but this API is not used by the transparent main stdio forwarding path and is not the required fix.
11. The remote MCP client is the subscription owner. Go tunnel-client forwards its subscriptions/listen request, the resulting notifications and subsequent tools/list request; it does not maintain its own tool catalog.

B0 limitation:
- The Home-PC environment has no go executable and no cached Go SDK v1.7.0 module. A local Go runtime fixture was therefore not executed.
- Go conclusions above are source-level findings pinned to the installed binary's exact source commit, not runtime test results.
- The downstream remote registry update mechanism remains unverified and is still a release-blocking gate.


### 17.3 Updated implementation constraints

1. Do not add a ToolListChangedHandler only to newMcpClient(); that client belongs to the probe/typed-client path, not the working transparent stdio data path.
2. Do not run a remote long-lived subscriptions/listen request through the existing one-request-at-a-time serialized lifecycle.
3. Do not use ProtocolObservation as the production tool catalog.
4. Keep the current working stdio child ownership and restart/generation fencing, but introduce a raw JSON-RPC session multiplexer with one physical reader and concurrent logical request/response demultiplexing.
5. Treat the remote MCP client as the subscription owner; Go forwards its listen request, notifications and cancellation.
6. Do not make Go call tools/list or maintain a parallel local catalog. The remote client refreshes tools/list after receiving tools/list_changed.
7. Verify the control-plane stream lifetime and remote refresh behavior before claiming end-to-end propagation.
8. The Go runtime test must be run in a controlled Go 1.27.4 environment matching the installed tunnel-client build toolchain, against a disposable stdio MCP server. Do not install a Go toolchain or alter the Home-PC environment as part of this read-only B0 pass.


### 17.4 Gate status after B0

| Gate | Status |
|---|---|
| TypeScript SDK 2.4.0 upstream subscription API | CLOSED — disposable modern stdio fixture passed |
| TypeScript Host list-changed capability and dynamic tool notifications | CLOSED — disposable fixture passed |
| TypeScript SDK modern protocol default | CLOSED — explicit versionNegotiation: auto required |
| Go SDK v1.7.0 ClientSession subscription API | VERIFIED AS SDK CAPABILITY; NOT USED BY THE MAIN TRANSPARENT PROXY PATH |
| Go actual working stdio multiplexing | OPEN — requires raw JSON-RPC session/multiplexer design and runtime tests |
| Remote subscriptions/listen request through the control plane | OPEN — remote request origin and stream behavior not verified |
| Concurrent ordinary requests while remote listen is active | BLOCKED by current serialized lifecycle; redesign and test required |
| Full Go runtime fixture | OPEN — Go toolchain unavailable on Home-PC |
| Remote client tools/list refresh after notification | OPEN — remote client behavior not proven |
| End-to-end add/remove/schema propagation | OPEN — must be proven at remote boundary |

### 17.5 Go SDK ClientSession suitability for transparent tunnel forwarding

The Go SDK v1.7.0 ClientSession public surface was inspected at tag v1.7.0.

Confirmed:
- Client.Connect() negotiates the protocol and owns the MCP client session initialization/discovery lifecycle.
- A non-nil ClientOptions.ToolListChangedHandler causes the modern Client.Connect() path to request tools-list notifications through subscriptions/listen.
- ClientSession exposes typed operations such as ListTools, CallTool, GetPrompt, ReadResource, ListResources, ListPrompts, Subscribe and Unsubscribe.
- The public ClientSession API does not expose a generic arbitrary JSON-RPC request/forward method.
- The SDK transport Connection contract allows Read concurrently with Close and permits concurrent Write calls. The current RCommander tunnel wrapper deliberately imposes a stricter one-request lifecycle.

Architecture consequence:
- Replacing the current transparent JSON-RPC forwarding path with a Go SDK ClientSession is not a drop-in change. It would require translating the tunnel's incoming JSON-RPC methods into the SDK's typed method surface and would risk narrowing support for protocol extensions or methods not represented by the public ClientSession API.
- The existing tunnel-client forwards raw JSON-RPC requests. Preserving that behavior is the default compatibility requirement unless a separate owner-approved scope reduction is made.
- The preferred design candidate is therefore a raw JSON-RPC session multiplexer over one physical stdio child connection, with the protocol semantics of subscriptions/listen implemented according to the MCP wire specification. The Go SDK remains useful as a reference and may continue to serve probe or typed-client use cases, but it must not be assumed to be a transparent generic proxy.
- The multiplexer must preserve the existing child-generation fencing, response-ID alias/tombstone protections, per-command deadlines, response delivery semantics and safe shutdown. It must add a single physical reader, serialized physical writes, a pending-response map keyed by wire request ID, and explicit subscription lifecycle/event routing.
- The control-plane response model already supports forwarding intermediate notifications for an active request through forwardNotification(). This can carry subscription events while the listen command remains active, but does not prove that the remote registry refreshes its tool catalog.
- The raw multiplexer is a design candidate, not an implementation authorization. Its interaction with per-request headers, request IDs, command TTL, subscription cancellation and concurrent dispatcher workers must be prototyped and tested before production code is changed.

**Recommended Go direction after B0:** preserve transparent raw JSON-RPC forwarding and introduce a generation-scoped multiplexed session owner. Do not simply attach ToolListChangedHandler to the probe client or replace the proxy with typed ClientSession calls.


### 17.6 Follow-on Go session design

The source-level findings have been translated into a separate proposed contract:

docs/architecture/GO_STDIO_SESSION_MULTIPLEXER_CONTRACT_2026-12-08.md

That document specifies the generation-scoped raw JSON-RPC multiplexer over the existing shared stdio connection, logical request routing, one-reader rule, subscription registry, cancellation, backpressure, child-generation fencing, compatibility constraints and G0-G4 test sequence.

The multiplexer design is a technical recommendation only. It does not change the owner-approved architecture direction and does not authorize production implementation.


### 17.7 Host tools/list_changed notification batching

The TypeScript SDK 2.4.0 server implementation was inspected after the disposable subscription fixture:

- each registerTool() operation calls sendToolListChanged();
- each RegisteredTool.update() operation calls sendToolListChanged();
- a disposable modern stdio fixture with three tool mutations separated in time produced three distinct client onChanged callbacks.

Implication:
- a Bridge catalog refresh that changes several preallocated Host proxy slots can produce a burst of Host tools/list_changed notifications;
- the remote MCP client may perform repeated tools/list refreshes for one logical Bridge catalog commit unless the Host side batches the notifications or the remote side is proven to coalesce them.

B2 must therefore include a notification-batching contract around Host proxy catalog commits:
1. apply all proxy-slot changes as one synchronous/atomic catalog transaction;
2. suppress intermediate list-changed emissions only within that transaction;
3. emit one Host tools/list_changed after the new catalog is committed;
4. if the transaction rolls back, emit at most one notification reflecting the restored public catalog;
5. do not suppress independent native Host tool changes outside the transaction.

A disposable fixture verified a synchronous wrapper around the public McpServer.sendToolListChanged() method: three tool mutations inside one batch produced one onChanged callback containing the final three-tool catalog; a later independent update outside the batch produced its own callback. Batching is therefore technically feasible without changing SDK internals. The fixture wrapper was temporary and removed; production was not changed. B2 must still test failure rollback, native Host tool changes outside a batch, asynchronous notification errors and preservation of the original method return semantics. Keep the batch synchronous; do not await inside it.


## 18. Node.js / TypeScript implementation contract - 2026-12-08

Detailed Bridge B1 and Host integration B2 contracts are specified in docs/architecture/MCP_BRIDGE_TYPESCRIPT_IMPLEMENTATION_CONTRACT_2026-12-08.md. This supplement refines the proposed TypeScript interfaces, upstream subscription and refresh lifecycle, generation-safe routing, Host catalog transaction, notification batching, security invariants, decomposition and acceptance tests. It preserves ZM-023; the separate B1 authorization is recorded in Section 20.

SDK-derived refinement: SDK 2.4.0 opens the modern auto-subscription during Client connection. Verify actual subscription capability after connect, complete initial tools/list discovery before publishing the first snapshot, and repeat discovery if a notification arrived during that initial pass. This closes the discovery/subscription race and refines Section 6.1.

**Status:** REVIEWED. B1 Bridge Core implementation is owner-authorized as of 2026-12-08; B2 Host integration remains NOT AUTHORIZED.

## 19. B1/B2 technical contract review - 2026-12-08

The detailed Node.js / TypeScript contract has been reviewed against the checked-out Host manager, package lock and installed MCP TypeScript SDK 2.4.0 through RCommander MCP Tunnel. The review disposition is recorded in Section 13 of MCP_BRIDGE_TYPESCRIPT_IMPLEMENTATION_CONTRACT_2026-12-08.md.

Contract-level technical decisions are closed for:
- SDK list-change callback signature and explicit auto-refresh policy;
- modern subscription verification and legacy-unverified behavior;
- Bridge-owned immutable catalog snapshots;
- synchronous Host proxy-slot transaction semantics and distinction between local rollback and post-commit notification delivery failure;
- no additional public Bridge status tool;
- explicit listMaxPages bound separate from the 64-tools/server limit;
- retention of the existing reserved proxy-slot model for B2.

Two implementation evidence gates remain: B1 disposable protocol/concurrency tests, and B2 transactional projection/rollback plus asynchronous notification-delivery failure tests. These are acceptance obligations, not unresolved architecture choices.

**Status:** technical contract reviewed. ZM-023 architecture remains OWNER_APPROVED. B1 Bridge Core implementation is separately owner-authorized; B2 remains NOT AUTHORIZED.


## 20. Owner authorization — B1 Bridge Core — 2026-12-08

The owner approved the recommendation to proceed with **B1 Bridge Core on Node.js / TypeScript**, implemented in isolation with its own tests and without changing Host proxy registration. B2 remains a separate subsequent stage.

Authorization boundary:
- authorized: isolated Bridge Core source modules, internal contracts, session/catalog/refresh/router logic and dedicated disposable/unit tests;
- not authorized by this decision: Host proxy registration, Host manager refactor/wiring, public `mcp_server_*` behavior changes, config/persistence changes, package/dependency changes, production tunnel-client changes, live process/configuration changes, deployment or publication;
- existing Host manager remains unchanged and authoritative until B2 is separately reviewed and authorized;
- no commit or push is implied by this approval.

Initial B1 implementation files and verification are recorded in Section 15 of `MCP_BRIDGE_TYPESCRIPT_IMPLEMENTATION_CONTRACT_2026-12-08.md`.

**Status:** B1 AUTHORIZED / IN PROGRESS. B2 NOT AUTHORIZED.


## 21. B1 acceptance-gate follow-up — 2026-12-08

Following the separate owner authorization in Section 20, the isolated B1 Bridge Core was extended and its acceptance suite now passes 19/19. No Host proxy registration, manager wiring, B2 slot transaction or production tunnel-client work was included.

Verified B1 evidence now includes:
- real modern protocol negotiation and `tools/list_changed` delivery through the MCP SDK's `serveStdio` serving entry;
- modern peers without list-change support correctly remain manual-refresh-only;
- subscription termination downgrades synchronization to degraded/manual-refresh-only, and reconnect creates a newer generation;
- real legacy notification changes capability from legacy-unverified to legacy-notification;
- 64 pagination pages are accepted; the 65th page raises `LIST_PAGINATION_EXCEEDED` without publishing a partial catalog;
- calls during refresh, notification coalescing, stale generation/in-flight refresh protection, bounded close cleanup and independent upstream failure isolation.

The SDK's exact acknowledged filter field is `honoredFilter.toolsListChanged`; the SDK subscription's `closed` promise is now observed. Typecheck and build pass. All repository test files have been executed in grouped runs; the only failure is the unrelated CLI expected-version mismatch documented below.

**Status:** B1 COMPLETE — isolated acceptance suite PASS (19/19); typecheck and build PASS. All 35 repository test files were executed in groups: 31 passed, 1 failed, 3 skipped; 210 tests passed, 1 failed, 6 skipped. The sole failure is the unrelated CLI expected-version mismatch (test expects 0.2.0 while unchanged package.json declares 0.3.0). B1 is ready for separate B2 review; B2 NOT AUTHORIZED.


## 22. B1 closeout and B2 Host integration review — 2026-12-08

B1 Bridge Core is confirmed **COMPLETE as an isolated stage**. Its implementation and 19/19 focused acceptance tests, typecheck and build are recorded in MCP_BRIDGE_B1_IMPLEMENTATION_PROGRESS_2026-12-08.md and the implementation contract §16. Host proxy registration and manager wiring were not part of B1.

A separate read-only B2 technical review was completed and recorded in MCP_BRIDGE_B2_HOST_INTEGRATION_REVIEW_2026-12-08.md. It covers Host integration, atomic proxy-slot projection, notification batching, rollback, Bridge/Host revision reconciliation, preservation of stdio process identity, operation cancellation and the required disposable test matrix.

Principal review findings:
- the current manager refresh path unregisters old slots before awaiting new registration, and rollback errors are swallowed;
- SDK slot updates can emit multiple tools/list_changed notifications, so B2 needs a synchronous scoped batch;
- B1 Bridge listener exceptions are swallowed, so Host projection failure requires explicit health/reconciliation state;
- Bridge must become the sole upstream MCP session/catalog owner while Host retains config, secure transport and PID + creation-time ownership;
- aggregate proxy-name collision/limit validation must finish before any slot mutation;
- asynchronous notification-delivery failure observation remains an implementation evidence gate.

**Status:** B1 COMPLETE. B2 REVIEW COMPLETE / IMPLEMENTATION NOT AUTHORIZED. No production code, configuration, dependencies, running processes or tunnel-client were changed; no staging, commit or push.


## 23. B2 Host integration implementation — 2026-12-08

Owner separately authorized full B2 implementation after the read-only review. B2 is now implemented in the isolated repository working tree.

- Added `src/mcp-bridge/host-projection.ts` with full-snapshot validation, deterministic 512 + 512 slot planning, synchronous atomic projection, rollback, fail-closed behavior and bounded reconciliation.
- Refactored `src/mcp-manager.ts` so McpBridge is the sole upstream Client/session/catalog/router owner. Host retains configuration, secure transport construction, credentials, stdio PID + creation-time identity and lifecycle.
- Added scoped notification batching: one list-changed event per successful projection transaction; successful rollback emits none; native Host changes outside a batch still notify. Asynchronous delivery failure is recorded separately and does not roll back a committed catalog.
- Added additive projection health/revision/error fields to existing management status/list surfaces.
- Operation cancellation/deadlines reach Bridge start, refresh, ping and tool calls. Stop is cleanup-oriented and non-cancellable once initiated, with bounded Bridge close and operation-bound process wait.
- B2 projection tests: 9/9 PASS. Five-file Host/Bridge integration suite: 39/39 PASS. `npm run typecheck` and `npm run build`: PASS.
- Full repository suite: 32 files passed, 1 failed, 3 skipped; 221 passed, 1 failed, 6 skipped. Sole failure remains the unrelated CLI assertion expecting 0.2.0 while unchanged package.json declares 0.3.0.
- No live Host or production tunnel-client was started or modified. No dependencies/package metadata/config changed. No files staged, committed or pushed.

Detailed evidence and exact boundaries: `MCP_BRIDGE_B2_IMPLEMENTATION_PROGRESS_2026-12-08.md`.

**Status:** B1 COMPLETE; B2 IMPLEMENTATION COMPLETE. B3 Go working-session subscription is the next required phase per Section 11; B4 follows B3; B5 extraction decision follows B1-B4.


## Version gate correction and B3 sequence clarification — 2026-12-08

### Product version

The earlier B1/B2 test records reported the CLI version assertion as an unrelated stale test. That diagnosis was incomplete. Owner-approved ZM-022 in docs/DECISION_LOG.md explicitly requires focused/full tests, build, smoke test, real migration, hash/ACL verification, Tunnel Client restart and live ChatGPT App verification to pass **before** raising the package version to 0.3.0. Those release conditions have not all been completed. Therefore the correct current product version remains **0.2.0**.

The premature 0.3.0 bump was reverted consistently in package.json, the two root package version entries in package-lock.json, and src/version.ts. CLI tests now compare against the canonical RCOMMANDER_VERSION constant. The Bridge upstream Client and smoke client also use that same constant instead of hard-coded 0.3.0. The focused CLI test passes 16/16; typecheck and build pass after the correction. Earlier statements calling the mismatch unrelated are superseded.

### Required implementation order

Section 11 defines B0 → B1 → B2 → **B3 → B4 → B5**. B3 is not an optional parallel workstream: it is the next required implementation phase after B2. It corrects the Go tunnel-client's actual working stdio path with one-reader raw JSON-RPC multiplexing, remote-initiated subscriptions/listen forwarding, concurrent ordinary requests, cancellation, reconnect/resubscribe and generation fencing. Go remains a transparent transport proxy; it must not own a tool catalog or independently initiate the Host subscription.

B4 then proves the complete Bridge → Host → Go tunnel → control plane → remote MCP client catalog-refresh path. B5 evaluates separate-process Bridge extraction only after B1–B4.

B3 has not yet been implemented. The Go tunnel-client source is external to this RCommander repository; no Go source checkout was present in the inspected RCommander tree. The next action is to locate the exact source repository and revalidate the actual working stdio session owner before modifying it. A probe-only change is not an acceptable substitute.

**Current sequence status:** B0 COMPLETE; B1 COMPLETE; B2 IMPLEMENTATION COMPLETE; B3 NEXT / NOT IMPLEMENTED; B4 NOT STARTED; B5 DEFERRED until B1–B4 evidence.


## Final version-consistency and regression verification — 2026-12-08

The ZM-022 release gate was applied: current product version remains 0.2.0 until the full release gate (including real migration, ACL/hash verification, Tunnel Client restart and live ChatGPT App verification) is satisfied. The stale 0.3.0 bump was corrected in package.json, package-lock.json root metadata and src/version.ts. Runtime MCP Client identities and smoke validation use RCOMMANDER_VERSION; tests/cli.test.ts asserts against the same canonical constant.

Verification after correction:
- npm run typecheck: PASS.
- npm run build: PASS.
- tests/cli.test.ts: 16/16 PASS.
- Five-file Bridge/Host integration set: 39/39 PASS.
- All repository test files were executed in bounded groups: 36 files total, 33 passed and 3 skipped; 223 tests passed, 6 skipped, 0 failed. The three skipped files/cases are the external MCP acceptance suite (3 tests) and two audit child-process fixture files (1 test each), intentionally skipped by their fixture guards.
- CI/read-only smoke run: PASS. Desktop interaction, live process/resource inventory, protected-storage CRUD/adapter rendering and process-environment mutation were explicitly skipped by the smoke client's CI/read-only gates. Host stdio startup/shutdown completed; shutdown was 489 ms and stdout remained clean.
- Product version references in production source, package metadata and runtime CLI now resolve to 0.2.0. Remaining 0.3.0 mentions are release-gate targets or historical records describing the premature bump and its correction.
- git diff --check: PASS.

This supersedes the earlier full-suite record that listed the CLI version assertion as the sole failure. No release version bump, package publication, live Tunnel Client restart, live ChatGPT App validation, commit or push was performed.


## 24. Superseding owner scope correction — ZM-024 — 2026-12-08

**This section supersedes conflicting implementation-scope and sequencing statements earlier in this ADR.** The historical Go transport investigation is retained as background evidence, not as authorization or a current implementation requirement.

The owner-approved product objective is ChatGPT access to tools exposed by configured MCP servers running on the user's local PC through RCommander and the configured MCP connection / Secure Tunnel. The complete topology, component responsibilities and current implementation are now described canonically in docs/architecture/CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md.

Binding corrections:
- The primary acceptance outcome is real ChatGPT discovery and invocation of a tool from a configured local upstream MCP server, with the result returned through RCommander.
- B1 Node.js / TypeScript Bridge Core and B2 Host integration are COMPLETE in the current working tree.
- **There is no Go B3 implementation phase. No new Go development is in scope.** The external tunnel-client is treated as an existing transport dependency. Do not search for its source repository or modify Go code as an assumed next step.
- Former B4 is replaced by P1: real end-to-end product validation of ChatGPT -> configured MCP connection / Secure Tunnel -> Host -> Bridge -> local upstream server -> result. P1 remains OPEN / NOT VERIFIED.
- Dynamic catalog notification propagation, long-lived subscriptions, cancellation and reconnect across the existing external transport are a separate P2 capability assessment. Check Node.js / TypeScript Host/Bridge options first; if the external dependency prevents a behavior, document the limitation rather than expanding into Go development.
- Former B5 is replaced by P3: separate-process Bridge extraction remains DEFERRED unless concrete isolation, lifecycle or reuse evidence requires it.
- Filesystem, Git and other MCP servers are illustrative examples, not an exhaustive or hard-coded list.

The old Sections 4.3, 9, 11, 12, 14, 16, 17 and 23 contain historical Go-related analysis, proposed contracts or sequence statements. Read them as historical records only where they conflict with ZM-024. In particular, statements that Go B3 is mandatory, that B4 depends on Go B3, or that the next action is to locate and modify the Go source repository are superseded.

This correction does not erase the historical Go source findings and does not claim that the live external tunnel path, remote catalog notifications or P1 product acceptance have been verified. B1/B2 automated tests prove local Bridge/Host behavior only. No live Host/tunnel-client modification, restart, deployment, commit or push is authorized by this documentation correction.

**Current sequence:** B0 COMPLETE; B1 COMPLETE; B2 COMPLETE; P1 OPEN / NOT VERIFIED; P2 OPEN / capability assessment; P3 DEFERRED.

## 25. Upstream catalog polling fallback - implementation update 2026-12-08

This implementation update applies to the Node.js / TypeScript Bridge and does not modify the external Go tunnel-client, its configuration, profile or source.

- Upstreams with a confirmed `tools/list_changed` subscription remain event-driven.
- Upstreams that do not advertise or establish the subscription, including Context7, now use generation-scoped automatic catalog polling with a 30-second default interval.
- Poll refreshes are serialized through the existing RefreshCoordinator. A successful complete catalog refresh commits atomically and keeps synchronization `running`; a failed refresh preserves the last known-good catalog, reports `degraded` with an error code, and retries on the next interval.
- A lost notification subscription downgrades to polling fallback. A dead or non-responsive upstream remains degraded/disconnected; polling does not mask process or protocol failure.
- Runtime status now exposes capability, synchronization mode, polling interval when applicable, last successful refresh time and last error.
- Poll timers are cancelled on upstream stop and Host shutdown.

Verification on 2026-12-08: typecheck/build passed; the focused Bridge/Host Manager suite passed 36/36; a disposable stdio peer without `tools/list_changed` was dynamically changed and its new tool was discovered by automatic polling; a polling failure/recovery test passed. The deployed Context7 server returned successful `resolve-library-id` and `query-docs` calls, and live status showed multiple advancing `lastSuccessfulRefreshAt` values at the 30-second interval with Host projection healthy.

This is bounded-staleness automatic synchronization, not push-notification equivalence. The full repository regression suite has not been rerun after this implementation update.

## 26. RCommander-managed MCP server lifecycle - implementation update 2026-12-08

This section records the later owner-approved lifecycle requirement in ZM-025 and supersedes the earlier no-deployment restriction in Section 24 only for this bounded Host lifecycle change.

- %USERPROFILE%\.RCommander\config\mcp.json is the source of truth for configured MCP servers.
- When the RCommander stdio Host initializes, it starts every entry with enabled=true. Disabled entries are skipped. Starts run independently; a single failed upstream is logged with its ID and safe error code and does not block other entries.
- Host shutdown aborts startup work, waits for startup settlement, then runs the existing McpServerManager cleanup hook to close transports and verify owned stdio process identities.
- The Host handles SIGINT, SIGTERM, SIGBREAK and stdin EOF as graceful shutdown paths.
- Restart remains an ordinary RCommander Host/Tunnel Client restart. The new Host reads the same mcp.json and starts enabled entries; no per-server restart orchestration or config mutation is needed.
- No Tunnel Client binary, profile, configuration or source was changed. No package installation, service, scheduled task or OS startup persistence was added.

Live acceptance 2026-12-08: all 7 enabled servers were running after restart; after stop, all 7 previously observed upstream PIDs were absent; after start, all 7 servers were running again with healthy projection. Typecheck/build and 18 focused lifecycle/manager tests passed. Full repository regression was not rerun.
