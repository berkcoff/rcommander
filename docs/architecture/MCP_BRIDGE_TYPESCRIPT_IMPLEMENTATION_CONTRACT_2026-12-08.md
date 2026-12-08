# MCP Bridge - Node.js / TypeScript implementation contract

**Date:** 2026-12-08

**Status:** HISTORICAL IMPLEMENTATION CONTRACT - ZM-024 supersedes the former Go B3/B4 sequence; no new Go development is in scope. Current architecture and acceptance order are in CHATGPT_LOCAL_MCP_ACCESS_ARCHITECTURE.md and docs/ROADMAP.md.

**Parent decision:** ADR-ZM-023 / ZM-023

**Status:** REVIEWED — B1/B2 contract-level design questions closed

**Implementation status:** B1 COMPLETE; B2 IMPLEMENTATION COMPLETE — isolated in-process Host integration; B3 separate

**Scope:** Bridge B1 and Host integration B2 only. Go tunnel-client B3 is a separate workstream.

## 1. Authority and non-negotiable architecture

This document refines, but does not replace, `ADR_MCP_BRIDGE_AND_GO_TUNNEL_CLIENT_2026-12-07.md`.

Binding decisions inherited from ZM-023:

1. Bridge is Node.js / TypeScript.
2. The existing `src/mcp-manager.ts` is the starting point. Do not create a second independent MCP manager.
3. Bridge is a distinct logical subsystem for upstream MCP client/transport lifecycle, subscriptions, complete catalog snapshots, aggregation and tool-call routing.
4. RCommander Host remains the canonical configuration, application lifecycle and tunnel-facing MCP Server owner.
5. Go tunnel-client remains a separate transparent transport workstream. It does not own the Bridge catalog or perform tools/list refresh.
6. First implementation mode is an in-process Bridge subsystem. A separate Bridge process is conditional and is not part of B1/B2.
7. Owner approval dated 2026-12-08 authorizes B1 Bridge Core code and isolated tests only, within Section 10. B2 Host integration, production Host wiring, tunnel-client changes, runtime configuration, process restart, deployment and publication remain outside this authorization.

## 2. Verified repository baseline

Read-only inspection through the RCommander tunnel confirmed:

- Repository: `C:\Users\evgeny\rcommander`.
- Branch: `main`.
- HEAD: `3e5ed8f6e610b85ab7ce6a06365063a1e46f8cea`.
- Branch is ahead of `origin/main` by 7 commits; no push was performed.
- Existing user modifications and untracked files were left untouched.
- `src/mcp-manager.ts` currently combines configuration validation/persistence, upstream transport creation, MCP Client lifecycle, proxy-slot allocation, tool-call forwarding, process identity tracking and manager-facing operations.
- Existing limits: 8 managed servers and 64 active tools per server (512 active proxy tools maximum). The manager pre-registers two disabled slot pools of 512 each (plain and output-schema; 1,024 physical placeholders), while configured server/tool limits cap active use at 512. Public proxy names use `mcp_<serverId>__<sanitizedToolName>`; internal slot names are separate.
- Existing transports: stdio and Streamable HTTP. Existing configuration version is 1 and remains Host-owned.
- Existing management surface: list/configure/enable/disable/remove/start/stop/restart/status/refresh/tools-list.
- Existing SDK baseline: `@modelcontextprotocol/client` 2.4.0 and `@modelcontextprotocol/server` 2.4.0; Node engine >=20.
- Current manager connects, calls `listTools()`, and supports explicit manual refresh. It does not configure an upstream list-change callback or automatic refresh.
- The manager's proxy callbacks already fence calls against the current active server object and use the original upstream tool name for `callTool()`.

These are a source baseline, not permission to change these files. Re-check source and SDK types at implementation time.

## 3. Responsibility split and module boundaries

### 3.1 Host responsibilities

Host remains responsible for:

- reading, validating and atomically persisting `%USERPROFILE%\\.RCommander\\config\\mcp.json`;
- exposing the existing `mcp_server_*` tools and preserving their input/output semantics;
- passing validated configuration to Bridge;
- owning Host lifecycle and shutdown;
- projecting Bridge snapshots into the Host MCP Server's public proxy catalog;
- preserving native Host tools and unrelated registrations;
- publishing Host `tools/list_changed` only after a complete Host catalog commit;
- safe diagnostics and operation deadlines.

Host must not keep an independently mutable upstream catalog. The Host catalog is a public projection of a committed Bridge snapshot.

### 3.2 Bridge responsibilities

Bridge owns:

- one upstream MCP Client and transport lifecycle per active server;
- upstream protocol negotiation and list-change subscription;
- initial and subsequent complete tools/list discovery;
- refresh coalescing, generation fencing and snapshot revisions;
- validation and comparison of complete tool definitions;
- aggregate catalog snapshots and change events;
- routing from stable source identity to the correct upstream Client and original tool name;
- per-upstream failure isolation and bounded shutdown.

Bridge does not own `mcp.json`, Host's public MCP Server, tunnel credentials, tunnel-client lifecycle or downstream remote catalog state.

### 3.3 Proposed module layout

Initial in-process layout, subject to repository conventions:

- `src/mcp-bridge/contracts.ts` — public internal types and error codes.
- `src/mcp-bridge/catalog.ts` — immutable per-server and aggregate snapshots, revisions and diff.
- `src/mcp-bridge/refresh-coordinator.ts` — dirty flag, coalescing, single-flight refresh and retry scheduling.
- `src/mcp-bridge/upstream-session.ts` — one server's Client, transport, subscription and generation lifecycle.
- `src/mcp-bridge/router.ts` — stable tool identity and call dispatch.
- `src/mcp-bridge/bridge.ts` — composition, configuration reconciliation and shutdown.
- `src/mcp-bridge/host-adapter.ts` — Host-facing adapter and catalog projection boundary; may remain under the existing manager module if that better fits current conventions.

The existing manager's configuration schemas, secure transport construction, credential resolution, DNS/SSRF protections, process identity checks and persistence functions should be reused or moved without semantic weakening. Do not duplicate them.

## 4. Logical TypeScript contracts

Names below are proposed. Semantics are the contract; names can follow codebase conventions.

```ts
type ServerId = string & { readonly __brand: "ServerId" };
type UpstreamGeneration = number;
type BridgeGeneration = number;
type CatalogRevision = number;
type UpstreamToolDefinition = Awaited<ReturnType<Client["listTools"]>>["tools"][number];

type BridgeCapability =
  | "modern-subscription"
  | "legacy-notification"
  | "legacy-unverified"
  | "manual-refresh-only"
  | "unavailable";

type UpstreamState =
  | "connecting"
  | "synchronizing"
  | "running"
  | "degraded"
  | "disconnected"
  | "stopping";

interface BridgeToolDescriptor {
  serverId: ServerId;
  upstreamGeneration: UpstreamGeneration;
  serverCatalogRevision: CatalogRevision;
  originalName: string;
  proxyName: string;
  definition: Readonly<UpstreamToolDefinition>;
  // definition preserves every tool field exposed by the pinned SDK; Bridge owns a cloned immutable copy.
}

interface ServerCatalogSnapshot {
  serverId: ServerId;
  upstreamGeneration: UpstreamGeneration;
  revision: CatalogRevision;
  state: UpstreamState;
  capability: BridgeCapability;
  observedAt: string;
  tools: readonly BridgeToolDescriptor[];
}

interface ToolCatalogSnapshot {
  bridgeGeneration: BridgeGeneration;
  revision: CatalogRevision;
  observedAt: string;
  servers: readonly ServerCatalogSnapshot[];
  tools: readonly BridgeToolDescriptor[];
}

interface CatalogChangedEvent {
  bridgeGeneration: BridgeGeneration;
  previousRevision: CatalogRevision;
  revision: CatalogRevision;
  changedServerIds: readonly ServerId[];
  added: readonly string[];
  removed: readonly string[];
  changed: readonly string[];
  reason:
    | "initial"
    | "upstream-notification"
    | "reconnect"
    | "configuration-change"
    | "recovery";
}

interface UpstreamStatus {
  serverId: ServerId;
  state: UpstreamState;
  generation: UpstreamGeneration;
  capability: BridgeCapability;
  catalogRevision: CatalogRevision;
  lastSuccessfulRefreshAt?: string;
  lastErrorCode?: string;
}

interface ToolCallTarget {
  serverId: ServerId;
  upstreamGeneration: UpstreamGeneration;
  originalName: string;
}

interface BridgeRuntime {
  initialize(config: Readonly<ManagerConfig>): Promise<void>;
  reconcile(config: Readonly<ManagerConfig>): Promise<void>;
  start(serverId: ServerId, signal?: AbortSignal): Promise<UpstreamStatus>;
  stop(serverId: ServerId, signal?: AbortSignal): Promise<void>;
  status(serverId: ServerId): Promise<UpstreamStatus>;
  getSnapshot(): ToolCatalogSnapshot;
  callTool(
    target: ToolCallTarget,
    args: Record<string, unknown>,
    options: { signal?: AbortSignal; timeoutMs: number }
  ): Promise<unknown>;
  onCatalogChanged(listener: (event: CatalogChangedEvent) => void): () => void;
  shutdown(signal?: AbortSignal): Promise<void>;
}
```

Contract notes:

- Snapshots and their nested collections are immutable from consumer perspective. Consumers receive a stable snapshot reference or defensive copy.
- Revisions are monotonic within their owning generation. A revision from an older Bridge/upstream generation can never supersede a newer one.
- `proxyName` is for public discovery only. Routing always uses `serverId + upstreamGeneration + originalName`.
- Tool metadata must be preserved where supported by SDK 2.4.0; do not reduce a definition to name/description/inputSchema if the SDK exposes outputSchema, annotations or additional supported fields.
- Do not expose credentials, secret environment values, authorization headers, raw arguments or tool results through status/diagnostics.

## 5. Upstream session lifecycle and subscription contract

### 5.1 SDK construction

Each upstream Client must explicitly configure modern protocol negotiation and the tools list-change callback:

```ts
new Client(
  { name: "rcommander-bridge", version: "<package-version>" },
  {
    versionNegotiation: { mode: "auto" },
    listMaxPages: 64,
    listChanged: {
      tools: {
        autoRefresh: false,
        debounceMs: 0,
        onChanged: (error, _items) => {
          if (error) refreshCoordinator.reportNotificationError(serverId, generation, error);
          refreshCoordinator.requestRefresh(serverId, generation);
        }
      }
    }
  }
);
```

This is an API-shape illustration, not production code. Use exact SDK types and the repository's version source at implementation time.

SDK B0 verification (recorded in parent ADR):

- SDK 2.4.0 supports modern 2026-07-28 negotiation and legacy fallback.
- The default negotiation mode is legacy; modern auto-negotiation must be explicit.
- Modern list-change subscription is auto-opened by the Client connection path.
- `client.autoOpenedSubscription` and its honored filter are the runtime evidence for modern subscription capability.
- The callback signature is `(error: Error | null, items: Tool[] | null) => void`. With the Bridge setting `autoRefresh: false`, `items` is `null`; the callback only signals the Bridge refresh coordinator. The coordinator performs the one authoritative full `listTools()` walk. This avoids a duplicate SDK auto-refresh followed by a second Bridge fetch.
- `listTools()` aggregates pages with a default maximum of 64; explicit incomplete-pagination and failure tests remain required.
- First release supports legacy event-driven refresh when the peer advertises tools list-changed and the SDK callback actually observes a notification. Until the first event is observed, report `legacy-unverified` and degraded status; do not claim automatic synchronization is proven. If the peer does not advertise the capability, report `manual-refresh-only`.

### 5.2 Race-free startup order — required refinement

The implementation must close the list/subscription race. Since SDK 2.4.0 opens the modern subscription as part of the Client connection path, the proposed order is:

1. Allocate a new upstream generation and create Client/transport.
2. Connect and negotiate protocol; allow SDK auto-subscription to open.
3. Inspect and record actual subscription capability; do not infer it from successful connect alone.
4. Request the complete tools/list catalog.
5. If a notification arrived during initial discovery, repeat full discovery before publication.
6. Validate all pages, tool definitions, names, schemas and limits.
7. Confirm the generation is still current.
8. Commit the first complete server snapshot and aggregate snapshot.
9. Mark callable routes active and notify Host of the committed snapshot.

This is a refinement to the high-level ordering in ADR §6.1: subscription establishment is not a separate guessed manual operation when SDK auto-opens it. If the installed SDK behavior differs at implementation time, source and fixture evidence must determine the exact order.

### 5.3 Notification callback and refresh worker

The callback must be fast and non-blocking:

- verify the captured generation is still current;
- mark the server catalog dirty;
- enqueue or signal one refresh worker;
- return immediately.

The callback must not:

- call Host MCP Server registration APIs;
- allocate/release proxy slots;
- commit a Bridge snapshot directly;
- start an unbounded concurrent listTools call;
- run retries or wait for Host.

Refresh coordinator semantics:

- at most one full refresh is active per upstream generation;
- repeated notifications while idle coalesce into one refresh;
- notifications during a refresh set a dirty flag and cause one more pass after the active pass;
- a burst is not converted into one task per notification;
- all asynchronous work is bounded by operation deadlines and cancellation;
- retry/backoff applies only to refresh/discovery, never to replaying a tool call.

### 5.4 Full candidate and commit

For each refresh:

1. Capture Bridge and upstream generation.
2. Fetch the full catalog, including every page/cursor.
3. Validate tool names, uniqueness, schema shape and configured limits.
4. Compare full definitions: name, description, input schema, output schema, annotations and supported metadata.
5. Confirm generation still current and candidate complete.
6. Atomically replace the server snapshot and derive the aggregate snapshot.
7. Increment revisions only when externally observable content/state changes.
8. Emit one Bridge catalog-change event after commit.

On any failure, keep the last known-good snapshot for diagnostics, but do not keep its routes callable if the upstream is disconnected or its generation is invalid. Never publish partial pages or silently drop an upstream whose state is unknown.

### 5.5 Disconnect and reconnect

- Disconnect invalidates the old generation immediately.
- Cancel its subscription and refresh work.
- Prevent new calls through that generation.
- Keep safe diagnostic status; mark the server disconnected/degraded.
- Reconnect allocates a strictly newer generation, creates a new Client/transport/subscription, rediscovers the complete catalog and only then publishes callable routes.
- Delayed callbacks/results from old generations are discarded.

## 6. Tool routing contract

A call is accepted only if all are true:

- the requested proxy name maps to one committed descriptor;
- the descriptor's serverId and upstreamGeneration match the currently active session;
- the session is in a callable state;
- the original upstream tool name is the one stored in the descriptor;
- the request's cancellation signal/deadline is propagated to the upstream call.

The router must not resolve a stale proxy name by searching for a same-named tool on another server. No automatic replay is permitted after timeout, transport failure or uncertain completion. Return a bounded stable error code; do not leak upstream exception details or secrets.

Concurrent tool calls must remain independent of catalog refresh. Refresh must not hold a global lock around network calls or block unrelated upstream servers.

## 7. Host adapter and public catalog transaction

### 7.1 Adapter boundary

Host calls Bridge in-process through a narrow adapter. The adapter:

- supplies validated configuration snapshots;
- starts/stops/reconciles configured upstreams;
- reads complete Bridge snapshots;
- forwards tool calls using stable identity;
- receives post-commit catalog-change events;
- owns subscription disposal during Host shutdown.

Existing management tool names and public semantics remain unchanged. Existing config schema/version and storage path remain unchanged. Bridge never writes `mcp.json`.

### 7.2 Atomic Host projection

Host projection preserves native Host tools and the existing proxy-slot model. The first implementation retains the two preallocated slot pools; it does not introduce dynamic registration/removal or a second catalog owner.

The transaction contract is:

1. Receive a Bridge post-commit event and read its complete immutable snapshot.
2. Validate generation, revision, proxy-name collisions, every schema and the 512-active-tool capacity before mutating Host registrations.
3. Build a complete deterministic allocation/update plan, including the required plain/output-schema pool for each tool.
4. Enter a synchronous notification batch. Apply all slot updates and ownership-map changes in one JavaScript event-loop turn; there must be no `await` or other yield in this section.
5. If every synchronous mutation succeeds, publish the new Host catalog revision and emit exactly one Host `tools/list_changed` after the new `tools/list` view is visible.
6. If a synchronous mutation fails, restore the previous slot definitions and ownership maps before leaving the batch. If rollback succeeds, the externally visible catalog did not change and no list-changed event is required. If rollback itself fails, mark projection health degraded, fail closed for affected routes, reconcile to a safe disabled-slot projection and emit one event for that resulting view.

The batch suppresses intermediate calls to `McpServer.sendToolListChanged()` only while the Bridge projection transaction is active. Native Host tool changes outside that transaction continue to notify normally. The batch itself must be synchronous.

A transport/notification delivery failure after a successful local commit is not a catalog-transaction failure: do not roll back a catalog already visible to `tools/list`. Record a bounded notification-delivery error and let normal transport recovery apply. The SDK public `McpServer.sendToolListChanged()` returns `void` while the underlying server notification is asynchronous; B2 must prove that the selected adapter safely observes/reports delivery failures without changing the public method return/exception semantics or creating unhandled rejections.

SDK B0 verified that proxy `registerTool()` / `RegisteredTool.update()` each trigger list-changed and that a synchronous wrapper around the public `McpServer.sendToolListChanged()` can batch several mutations into one callback. This is a verified candidate, not a mandate to patch SDK internals. B2 must test synchronous update exceptions, successful rollback, rollback failure, notification delivery rejection, native registrations outside the batch, and exact return-value/exception behavior.

### 7.3 Calls during replacement

- Calls already dispatched against the previous committed generation may complete or fail with their actual result.
- New calls resolve only against one committed Host catalog revision.
- Removed/stale routes fail closed.
- A failed Host projection leaves the previous public catalog intact.
- No tool call is replayed during rollback or recovery.

## 8. Configuration, security and compatibility invariants

The Bridge refactor must preserve existing behavior, not reinterpret it:

- maximum 8 configured upstream servers;
- maximum 64 tools per server;
- existing proxy slot capacity and naming rules unless a separately reviewed capacity issue is demonstrated;
- stdio and Streamable HTTP transports;
- strict discriminated config schema, version 1;
- disabled-by-default configuration and explicit start semantics;
- credential references remain in Windows Credential Manager; secret values are injected only at transport creation and never returned;
- existing executable validation, reparse-point checks, DNS pinning and HTTP SSRF restrictions remain intact;
- existing stdio process PID + creation-time ownership checks remain intact;
- operation deadlines, cancellation, bounded shutdown and Host lifecycle tracking remain intact;
- untrusted upstream descriptions/schemas remain data, never instructions;
- no automatic package installation, process elevation, scheduled task, service, persistence or new listener.

No new runtime dependency is currently justified. Prefer the already installed official MCP TypeScript SDK and existing project utilities. Any dependency proposal requires separate review.

## 9. Error and status model

Status must distinguish connectivity from synchronization capability. Minimum public-safe fields:

- serverId;
- state;
- upstream generation;
- transport kind;
- subscription capability (modern, legacy, manual-only, unavailable);
- catalog revision;
- last successful refresh timestamp;
- last error code/category;
- retry/degraded indicator.

Do not report `running + automatic-sync` when the subscription is absent/unhonored. A connected peer that supports only manual refresh is `degraded`, not fully synchronized.

Minimum stable error categories:

- configuration invalid / server not configured / disabled;
- connection failed / disconnected / stopping;
- subscription unavailable / subscription lost;
- catalog refresh failed / pagination incomplete / tool definition invalid / capacity exceeded;
- stale generation / tool not found / route unavailable;
- tool call failed / timed out / cancelled;
- Host projection failed / rollback failed;
- shutdown timed out.

Exact exported error-code names should align with existing `McpManagerError` conventions.

## 10. Implementation decomposition and gates

### B1 — Bridge Core (Node.js / TypeScript)

Deliverables:
- internal contracts and state model;
- per-upstream session lifecycle;
- SDK subscription capability detection;
- refresh coordinator;
- immutable per-server and aggregate catalog snapshots;
- full-definition diff;
- generation-safe router;
- isolated unit tests with fake transports and disposable MCP fixtures.

B1 acceptance:
- modern subscription active and capability correctly reported;
- legacy/degraded capability correctly reported;
- complete paginated discovery;
- add/remove/description/input schema/output schema/annotation changes detected;
- repeated notifications coalesced;
- notification during refresh causes a follow-up pass;
- stale generation results ignored;
- failed/incomplete catalog never replaces last good snapshot;
- one upstream failure does not break other upstreams;
- tool calls continue during refresh;
- bounded shutdown closes sessions/subscriptions.

B1 does not alter Host proxy registration or the public management tools.

### B2 — Host integration

Deliverables:
- refactor existing manager into Host configuration/lifecycle orchestration plus Bridge adapter;
- preserve existing `mcp_server_*` tools and all config/security semantics;
- project Bridge snapshots transactionally into Host proxy slots;
- batch Host list-change notification to one event per catalog transaction;
- preserve native Host tools;
- add rollback, stale-route and lifecycle tests.

B2 acceptance:
- all existing manager tests pass;
- existing configuration remains byte/semantic compatible except intentional normalized writes already supported;
- no duplicate names or slot ownership;
- add/remove/schema changes visible in Host tools/list after one notification;
- old Bridge generations cannot mutate Host catalog;
- failed projection preserves previous catalog;
- native Host tools still work and independently notify;
- shutdown disposes Bridge within existing lifecycle bound.

### B3 — Go tunnel-client

Separate workstream. The Go G0-G2 prototype is experimental evidence only and is not Bridge implementation. Continue only against the actual tunnel-client source repository and its real working stdio session owner. It must not block B1/B2 design or silently expand their scope.

### B4 — end-to-end

Only after B1/B2 and the Go/control-plane gates are ready. Prove upstream catalog == Bridge snapshot == Host tools/list == remote client's refreshed tools/list for add/remove/schema changes, with concurrent ordinary calls and reconnect cases.

### B5 — process extraction decision

Only after B1-B4 evidence. Default remains in-process. Do not introduce a Bridge child process, Named Pipe protocol, extra entrypoint or process supervisor merely to obtain list-change subscriptions.

## 11. Required test matrix

| Area | Required cases |
|---|---|
| SDK negotiation | modern peer; legacy peer; modern peer without list-change capability |
| Subscription | active; rejected; lost; reconnect; filter honored |
| Discovery | empty list; one page; multiple pages; cursor failure; page limit |
| Diff | add; remove; description; input schema; output schema; annotations; metadata |
| Coalescing | notification burst; notification during active refresh |
| Generation | stale callback; stale page response; reconnect while refresh pending |
| Failure | invalid schema; timeout; disconnect; transport close; one upstream failing |
| Routing | correct server/name; removed route; reused proxy name; stale generation |
| Host transaction | atomic publish; rollback; notification batching; native tool update |
| Concurrency | calls during refresh; independent servers; shutdown during refresh |
| Security | secret redaction; untrusted descriptions; unchanged transport validation |

Tests must use disposable local fixtures and fake dependencies where possible. No tests should launch or mutate the live Host or production tunnel-client.

## 12. Initial open technical questions (superseded by Section 13 review disposition)

The following list records the questions as they appeared in the first contract draft. Their contract-level dispositions are recorded in Section 13; only the explicitly listed implementation evidence gates remain open:

1. Exact SDK TypeScript types and callback timing for `autoOpenedSubscription` and `listChanged.tools.onChanged` in the pinned package lock.
2. Whether legacy notification-only peers should remain supported in the first Bridge release or be explicitly classified manual-only.
3. Exact immutable snapshot strategy (frozen objects vs defensive copies) based on SDK object mutability.
4. Exact Host notification-batch adapter implementation and rollback behavior.
5. Whether a Bridge-level status tool is needed, or existing Host status tools are sufficient.
6. Whether SDK pagination defaults are retained or explicitly bounded/configured to match the existing 64-tools/server limit.
7. Whether the existing reserved proxy-slot model remains the simplest safe transactional projection after B1 tests.

These questions must not be used to reopen OWNER_APPROVED architecture choices.

## 13. Technical contract review and disposition — 2026-12-08

This review was performed against the checked-out RCommander source, package lock and installed SDK 2.4.0 declarations/implementation through the RCommander tunnel. It does not alter ZM-023.

### Resolved design decisions

| Former open question | Disposition | Status |
|---|---|---|
| SDK callback and subscription API | Use `listChanged.tools.onChanged(error, items)`, with `autoRefresh: false` and `debounceMs: 0`. Explicitly set `versionNegotiation: { mode: "auto" }`. Verify `client.autoOpenedSubscription` and that its honored filter includes tools. | CLOSED — API shape verified in installed SDK declarations; runtime edge cases remain B1 tests |
| Legacy peers | Support legacy notifications in B1. Until a notification is actually observed, capability is `legacy-unverified` and state is degraded. After an observed event, report `legacy-notification`. No advertised capability means `manual-refresh-only`. | CLOSED — policy decision; B1 fixture test required |
| Snapshot immutability | Validate and normalize SDK tool definitions into Bridge-owned JSON-compatible copies (`structuredClone` or equivalent), then recursively freeze the Bridge-owned objects. Never freeze or retain mutable SDK-owned objects. | CLOSED — design decision; B1 mutation-isolation test required |
| Host notification batching | Prevalidate a complete projection plan; perform all slot/owner mutations synchronously in one event-loop turn; suppress intermediate list-changed notifications; rollback synchronous mutation failures before leaving the batch. A post-commit notification delivery failure does not roll back the committed catalog. | CLOSED — semantics; exact adapter and failure handling remain B2 acceptance gates |
| Bridge status MCP tool | Do not add a new public tool. Expose additive synchronization capability/revision/error fields through existing `mcp_server_status` and summary fields through existing `mcp_server_list`, preserving existing fields and behavior. | CLOSED |
| SDK pagination | Set `listMaxPages: 64` explicitly. This is a page-walk safety cap, not the 64-tool limit. Independently reject a complete candidate containing more than 64 tools per server. A cap hit is an incomplete refresh and must never publish. | CLOSED — B1 boundary tests required |
| Reserved proxy slots | Retain the existing model for B2. There are 512 plain and 512 output-schema placeholder slots (1,024 physical placeholders); the configured limits cap active proxy tools at 8 × 64 = 512. Do not redesign slot allocation in B2 absent test evidence. | CLOSED — implementation choice; B2 transactional tests required |

### Additional corrections from source review

- The SDK callback is not `onChanged(tools)`: its declared signature is `(error, items)`. With `autoRefresh: false`, `items` is `null`; Bridge then performs one full `client.listTools()` through its refresh worker.
- `listMaxPages` defaults to 64 in SDK 2.4.0 and throws rather than returning a partial aggregate when the cap is hit. It is explicitly configured to avoid relying on a default.
- Tool `description` is optional in MCP. Bridge descriptors must not require it.
- Existing proxy slot names (`zone_mcp_proxy_plain_NNN` / `zone_mcp_proxy_output_NNN`) are internal placeholders. Public names are generated separately as `mcp_<serverId>__<sanitizedToolName>`.
- Current `refresh()` unregisters old proxies, yields across `await`, then registers replacements. That sequence can expose a temporary empty/partial public catalog. B2 must replace it with the synchronous transaction above; notification batching alone does not make an asynchronous gap atomic.
- The current public `McpServer.sendToolListChanged()` wrapper returns `void`; the underlying server notification is asynchronous. Delivery failure handling is therefore a B2 technical gate, distinct from rollback of local catalog mutation.

### Remaining evidence gates (not unresolved architecture choices)

1. B1 must test callback timing, `autoRefresh: false`, modern subscription rejection/loss, legacy first-event behavior, list pagination boundaries and stale-generation races using disposable fixtures.
2. B2 must prove atomic slot updates/rollback and safe observation of asynchronous notification delivery failures, including preservation of native Host tool notifications.
3. Neither gate authorizes changes to the live Host, production tunnel-client, configuration or running processes.

**Review outcome:** The B1/B2 technical design questions are closed at contract level. Owner authorization now covers B1 Bridge Core only. B2 implementation remains NOT AUTHORIZED.

## 14. Definition of done for the documentation stage

The documentation stage is complete when:

- responsibility boundaries are explicit;
- the TypeScript API/state/catalog contracts are specified;
- subscription and refresh race semantics are specified;
- Host projection and notification batching semantics are specified;
- existing configuration/security/lifecycle invariants are preserved;
- B1/B2 deliverables and acceptance tests are independently verifiable;
- Go B3 and conditional process extraction B5 are clearly separate;
- production implementation remains unauthorized.

**Current status:** B1 COMPLETE within the isolated authorization boundary; ready for separate B2 review. B2 Host integration remains NOT AUTHORIZED.


## 15. B1 implementation authorization and initial delivery — 2026-12-08

Owner explicitly approved implementation of B1 Bridge Core on Node.js / TypeScript, isolated with its own tests and without changing Host proxy registration. B2 remains a separate next stage and is not authorized by this approval.

Initial B1 source boundary:

- `src/mcp-bridge/contracts.ts` — Bridge types and lifecycle/catalog contracts.
- `src/mcp-bridge/catalog.ts` — tool validation, Bridge-owned JSON snapshots, recursive immutability and full-definition diff.
- `src/mcp-bridge/refresh-coordinator.ts` — single-flight refresh and dirty-pass coalescing.
- `src/mcp-bridge/upstream-session.ts` — SDK 2.4.0 Client/transport lifecycle, modern subscription detection, legacy capability state, bounded close.
- `src/mcp-bridge/router.ts` — generation-fenced routing to the original upstream tool name.
- `src/mcp-bridge/bridge.ts` — in-process Bridge composition, upstream lifecycle, aggregate snapshots and change events.
- `src/mcp-bridge/index.ts` — internal module exports.
- `tests/mcp-bridge.test.ts` — isolated unit tests, disposable in-memory and stdio MCP SDK peers, modern subscription lifecycle, pagination and concurrency fixtures.

No Host adapter/proxy registration, manager refactor, public management tool changes, config changes, dependency changes or production process changes are included. B1 remains unintegrated until a separately reviewed B2 stage.

Initial verification on 2026-12-08: `npm run typecheck` PASS; `npm run build` PASS; focused `npx vitest run tests/mcp-bridge.test.ts` PASS (19 tests). Full `vitest run tests`: 31 files passed, 1 failed, 3 skipped; 200 tests passed, 1 failed, 6 skipped. The only failure is an unchanged CLI test expecting package version 0.2.0 while unchanged package.json declares 0.3.0; details are in MCP_BRIDGE_B1_IMPLEMENTATION_PROGRESS_2026-12-08.md.

**Status:** B1 implementation authorized and in progress. B2 implementation not authorized.


## 16. B1 follow-up acceptance verification — 2026-12-08

Owner authorized continued work to close the remaining B1 acceptance gates. The isolated Bridge Core and dedicated test suite were extended without touching Host proxy registration or B2.

### SDK subscription contract correction

The installed MCP SDK 2.4.0 declares the auto-opened subscription's honored filter as `honoredFilter.toolsListChanged` (not `honoredFilter.tools`). The subscription also exposes a `closed` promise resolving to `local`, `graceful` or `remote`. B1 now checks the exact filter bit and observes termination. A non-local termination downgrades synchronization to `manual-refresh-only`, marks the upstream degraded and preserves the last known catalog. A subsequent connection uses a newer generation.

### Acceptance evidence

The focused B1 suite now passes **19/19** and covers:

- real modern negotiation and `tools/list_changed` delivery through the SDK's `serveStdio` entry;
- modern peers without list-change support and manual-refresh-only behavior;
- modern subscription termination, degraded downgrade and reconnect under a newer generation;
- real legacy notification transition from `legacy-unverified` to `legacy-notification`;
- exactly 64 pagination pages accepted; 65 pages fail with `LIST_PAGINATION_EXCEEDED` and never publish a partial catalog;
- calls during refresh, notification coalescing, stale generation callbacks and stale in-flight refresh after shutdown;
- bounded close timeout cleanup, last-known-good catalog retention and independent upstream failure isolation.

Additional checks: `npm run typecheck` PASS; `npm run build` PASS.

All 35 repository Vitest test files were executed in bounded groups: 31 files passed, 1 failed, 3 skipped; 210 tests passed, 1 failed, 6 skipped. The sole failure is the unrelated CLI expected-version mismatch (test expects 0.2.0; unchanged package metadata declares 0.3.0), documented in the B1 implementation progress note.

**B1 status:** COMPLETE within the isolated authorization boundary; all 19 B1-specific tests pass, typecheck and build pass. Ready for a separate B2 review only. **B2 remains NOT AUTHORIZED.**


## 17. B2 implementation closeout — 2026-12-08

Owner separately authorized full B2 implementation after the B2 technical review. The Host integration is implemented in the isolated repository working tree.

- `ProxySlotRegistry` validates a complete Bridge snapshot and constructs a deterministic plan before mutation. The existing 512 plain + 512 output-schema placeholders and 512 active-tool aggregate limit are retained.
- Slot updates and binding-map publication are synchronous and rollback-capable. Successful rollback preserves the prior public catalog and emits no notification. Rollback failure clears affected routes, fails closed and schedules bounded reconciliation.
- Host notification batching emits one notification after a successful multi-slot commit. Native Host registrations outside the batch retain normal notification behavior. Asynchronous notification delivery failure is separately observed and does not roll back committed local state.
- Host projection health tracks Bridge revision, Host catalog revision, pending revision, notification error and projection error. Reconciliation re-reads the latest complete Bridge snapshot and ignores stale revisions.
- The manager delegates all upstream Client/session/catalog/routing to the single Bridge. Host retains config/security/credential/transport/process identity/lifecycle ownership. PID + creation-time identity is captured before the first stdio catalog publication.
- Host operation signals are passed to Bridge start/connect, refresh/listTools, ping and MCP tool calls. Stop is intentionally cleanup-oriented after initiation; Bridge close is bounded and process wait remains operation-bound.
- Verification: `npm run typecheck` PASS; `npm run build` PASS; five-file Host/Bridge integration suite 39/39 PASS, including 9 B2 projection tests. Full repository suite: 32 passed, 1 failed, 3 skipped; 221 passed, 1 failed, 6 skipped. Sole failure is the unrelated CLI expected-version mismatch (0.2.0 expected vs unchanged package.json 0.3.0).
- No live Host/tunnel-client test, deployment, dependency/config change, commit or push was performed.

See `MCP_BRIDGE_B2_IMPLEMENTATION_PROGRESS_2026-12-08.md` for the complete B2 acceptance record.

**Current implementation status:** B1 COMPLETE; B2 IMPLEMENTATION COMPLETE in the isolated working tree. B3 Go tunnel-client and B4 end-to-end tunnel validation remain separate.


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
