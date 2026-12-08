# Go stdio session multiplexer — technical contract

**Date:** 2026-12-08
**Related architecture:** ADR-ZM-023
**Status:** PROPOSED implementation design; not production-authorized
**Verified source baseline:** openai/tunnel-client commit a6b1820911559da47f763c0b5e3651eb63702288 (installed v0.0.22)

## 1. Purpose

Define the smallest architectural change that allows the Go tunnel-client to maintain a modern MCP tools-list subscription while continuing to forward ordinary MCP requests concurrently over the same local stdio child process.

This is a technical design and test contract. It does not authorize source changes, dependency changes, runtime configuration changes, process restarts, deployment or publication.

## 2. Exact current transport topology

The installed Go source establishes this composition:

1. stdioTransportProvider.Build() creates the stdioCommandTransport and wraps it with newContextCancellationPreservingSharedConnectionTransport().
2. sharedConnectionTransport retains one physical mcp.Connection and returns the same sharedConnection from subsequent Connect() calls.
3. dispatcher.newProcessorChannelBindings() wraps that transport in NewForwardingTransport().
4. For the main stdio channel, the dispatcher then wraps it with NewStdioForwardingTransportWithOptions() and ObserveStdioForwardingTransport().
5. NewStdioForwardingTransportWithOptions() creates serializedForwardingTransport.
6. serializedForwardingTransport owns a one-slot lifecycleSlot. The slot is held while a logical request waits for its matching response.

Important distinction:
- The shared physical connection already exists.
- The serialization layer intentionally prevents multiple independent request lifecycles from reading the same physical stream concurrently.
- sharedConnection.Read() delegates directly to the same underlying connection. It does not demultiplex responses among logical callers.
- sharedConnection.Write() delegates directly to that same connection. It does not register a per-request response route.
- forwardingConnection.Read() also delegates directly to the shared connection.

Removing serializedForwardingTransport without replacing its response ownership would create competing readers and allow one dispatcher command to consume another command's response.


## 3. Design objective

Replace the one-request-at-a-time forwarding wrapper with a generation-scoped multiplexing layer that:

- transparently forwards a remote-initiated subscriptions/listen request to the Host stdio child;
- keeps that logical listen request and its notification stream active;
- continues to forward ordinary MCP requests concurrently over the same child generation;
- retains one physical reader for the child stdout stream;
- serializes physical writes;
- supports multiple outstanding JSON-RPC request IDs;
- routes each response to the logical request that owns its ID;
- routes subscription notifications to the logical listen request that the remote MCP client opened;
- preserves the existing ForwardingTransport / ForwardingConnection contract where practical, minimizing changes in dispatcher response delivery;
- keeps child-process lifecycle and generation ownership in stdioCommandTransport;
- never treats ProtocolObservation as the production catalog.

The Go tunnel-client does not initiate subscriptions and does not own or refresh a tool catalog. The remote MCP client initiates subscriptions/listen and requests tools/list after receiving tools/list_changed.

## 4. Proposed component boundaries

### 4.1 StdioChildSessionOwner

One instance per physical stdio child generation.

Owns:
- the shared physical mcp.Connection returned by sharedConnectionTransport;
- one inbound reader goroutine;
- one write mutex;
- child generation identity;
- active logical requests;
- active subscriptions;
- pending response routes;
- bounded retired/tombstoned wire IDs;
- session close and generation-loss fan-out.

Does not own:
- child process start/restart policy;
- RCommander configuration;
- remote catalog semantics;
- upstream tool discovery.

The child process supervisor remains stdioCommandTransport.

### 4.2 LogicalForwardingConnection

One logical view for each dispatcher command.

Owns:
- caller request ID and internal wire request ID;
- request context and deadline;
- response/event channel;
- per-command response headers and status metadata;
- completion/cancellation state.

Its Close() must close only the logical request unless the physical child generation itself is lost or the owner is shutting down.

### 4.3 SubscriptionRegistry

Tracks long-lived subscriptions within the child generation.

Owns:
- listen request wire ID;
- subscription ID returned/acknowledged by the server;
- negotiated notification filter;
- associated logical forwarding connection / control-plane request;
- subscription state: opening, active, closing, closed, lost;
- last notification and bounded queue/backpressure state.

A subscription is not an ordinary completed request. Its lifecycle remains active until cancellation, graceful close, connection loss or an explicit policy deadline.

### 4.4 ResponseRouter

The single physical reader dispatches each inbound message:

- JSON-RPC response with a request ID → matching pending request;
- subscription acknowledgement → matching listen request state;
- subscription notification with a subscription ID → matching SubscriptionRegistry entry;
- cancellation/terminal subscription signal → matching subscription lifecycle;
- unknown or stale response ID → tombstone check, then protocol error handling;
- message from an obsolete child generation → discard.

There must never be two goroutines calling Read() on the same physical connection.

## 5. Logical interfaces and behavior

The public dispatcher-facing contract should remain compatible with ForwardingTransport and ForwardingConnection unless implementation proves a minimal interface extension is necessary.

### 5.1 Connect

Connect(ctx):
1. obtains or references the current StdioChildSessionOwner;
2. checks that the child is running and the generation is current;
3. creates a LogicalForwardingConnection;
4. does not create a second physical reader;
5. does not hold a global request-lifecycle slot until the command completes.

A child generation transition invalidates all logical connections and subscriptions associated with the old generation.

### 5.2 Write

Write(ctx, headers, message):
1. validates the logical connection and child generation;
2. classifies request vs notification;
3. for a request, allocates a unique wire request ID and records wire ID → logical request mapping before writing;
4. for a notification, records only the lifecycle state needed for delivery/error handling;
5. writes to the shared physical connection under the physical write mutex;
6. rolls back pending state if the write fails before acceptance;
7. returns write/transport metadata without waiting for unrelated requests.

Caller IDs and wire IDs are separate. The router restores the caller-visible response ID before handing the response to the logical connection.

The ID allocator must not collide with:
- active request IDs;
- active subscription listen request IDs;
- IDs still tombstoned after timeout;
- IDs belonging to another child generation.

### 5.3 Read

Read(ctx):
- waits only on the logical connection's bounded event channel;
- returns messages routed to that logical request/subscription;
- returns the logical request's terminal response;
- returns a typed close/deadline/generation error when the logical lifecycle ends.

It never reads directly from the physical stdio stream.

### 5.4 Close and cancellation

Logical Close():
- removes the logical request from active routing;
- cancels its pending context;
- for a listen request, sends the correct MCP cancellation notification when the protocol/session is still alive;
- does not close the shared physical connection merely because one command ended.

Physical session Close():
- stops the one reader;
- closes the shared physical connection;
- settles every pending request;
- marks every subscription lost;
- clears all routing maps;
- prevents old-generation events from entering a replacement session.

Cancellation must be idempotent.


## 6. Remote-initiated subscription protocol contract

For a modern remote MCP client session:

1. The remote MCP client negotiates the Host protocol version through the tunnel.
2. The remote MCP client sends subscriptions/listen through the control plane.
3. The Go tunnel-client forwards that request unchanged to the Host stdio child.
4. The Host acknowledges the subscription and emits notifications/tools/list_changed when its public tool catalog changes.
5. The Go multiplexer routes the acknowledgement and subsequent notification events to the logical listen request.
6. forwardResponses() forwards those notifications as intermediate events to the control plane.
7. The remote MCP client receives the notification and issues a separate tools/list request through the tunnel.
8. The Go multiplexer forwards that tools/list request and routes its terminal response independently of the still-active listen request.
9. The remote MCP client updates its own view of the tool catalog.
10. The remote MCP client cancels the listen request when the session closes; Go forwards cancellation and releases the logical subscription lifecycle.

The Go tunnel-client must not originate a second subscriptions/listen request, refresh tools/list itself or create a local callable catalog.

The notification itself does not carry the new tool definitions. The remote MCP client must issue tools/list after the event.


## 7. Catalog refresh ownership

The multiplexer is responsible only for correct message delivery, logical request routing and session lifecycle.

The remote MCP client owns:
- deciding whether to open subscriptions/listen;
- receiving tools/list_changed;
- requesting the complete tools/list result;
- maintaining its own remote tool catalog.

Bridge owns:
- upstream MCP subscriptions;
- complete versioned aggregate snapshots;
- catalog diff and validation;
- publication of the committed aggregate to Host.

Host owns:
- projecting the committed Bridge snapshot into its MCP Server tool registry;
- emitting tools/list_changed only after the Host catalog has been updated.

The Go tunnel-client does not own a catalog refresh worker. The existing ProtocolObservation remains a passive health/diagnostic projection; its bounded tool-name list and partial-state tracking are not a substitute for any of the above catalogs.

## 8. Compatibility requirements

The new layer must preserve existing stdio behavior:

- legacy initialize / notifications/initialized ordering;
- self-contained modern requests;
- current optional initialized-notification shim behavior;
- raw JSON-RPC method and payload forwarding;
- unknown/custom methods not represented by the Go SDK typed client API;
- original caller response IDs;
- private wire IDs and retired-response protections;
- per-command response deadlines and connection TTL semantics;
- response headers and preserved MCP errors;
- exact child generation fencing;
- current child restart policy and shutdown ownership.

Do not automatically replay tools/call or any mutation after timeout, disconnect or uncertain completion.

### Go SDK ClientSession constraint

Go SDK v1.7.0 ClientSession exposes typed operations such as ListTools, CallTool, GetPrompt, ReadResource and ListResources. Its public API does not expose a generic arbitrary JSON-RPC forwarding method.

Therefore a direct replacement of the current raw dispatcher with ClientSession would narrow or alter the transparent tunnel contract unless all supported methods are explicitly translated. The raw multiplexer is the preferred design candidate for preserving current pass-through semantics. The SDK may still be used for protocol reference, probe behavior or separately scoped typed-client features.

## 9. Backpressure and failure policy

- The physical reader must never block indefinitely on one logical subscriber.
- Each logical connection/subscription has a bounded queue.
- Queue overflow must not silently drop catalog notifications. Mark the subscription unhealthy, terminate/recover it according to an explicit policy, and record a bounded diagnostic.
- A failed ordinary request must not close unrelated logical requests unless the physical child/session is actually lost.
- A physical read/write failure invalidates the complete child generation.
- A late response for a retired wire ID is discarded and cannot be delivered to a later request.
- An unknown response ID that is neither active nor tombstoned is a protocol error; it must not be assigned heuristically.
- A stale subscription ID or notification from an old generation is discarded.
- Subscription cancellation and reconnect must not leak goroutines or pending maps.


## 10. Control-plane integration boundary

The current dispatcher forwards notifications received during an active request through forwardNotification() and Responder.PostResponse(). This is the existing delivery primitive for events emitted during a remote-initiated subscriptions/listen command.

However:
- it only proves that an intermediate notification can be forwarded for the active command;
- it does not prove that the remote control plane keeps a listen command open for the required duration;
- it does not prove that the remote MCP client actually sends subscriptions/listen;
- it does not prove that the remote MCP client receives notifications in order;
- it does not prove that the remote client reacts by issuing tools/list;
- it does not prove that the remote tool registry applies add/remove/schema changes without reconnect.

Before accepting the design, verify command TTL, response stream lifetime, cancellation propagation, retry behavior and remote catalog update semantics with the actual control-plane/client contract. Do not infer remote behavior from the local notification forwarding code.


## 11. Acceptance test matrix

### Physical session and routing
1. One physical stdio child generation owns exactly one reader.
2. Two or more concurrent tools/list and tools/call requests receive only their matching responses.
3. Responses may arrive in a different order from writes and are routed by wire ID.
4. Physical writes are serialized without serializing complete request lifecycles.
5. No logical connection reads directly from the physical stream.
6. Unknown response IDs fail safely.
7. Retired late responses cannot satisfy a later request.
8. Caller IDs reused after retirement are safely mapped to unique wire IDs.

### Remote subscription and ordinary request concurrency
9. A remote subscriptions/listen command is forwarded to Host and its acknowledgement is routed.
10. Host tools/list_changed notifications reach the matching remote listen command.
11. An ordinary tools/list request completes while the remote listen command remains active.
12. An ordinary tools/call completes while the remote listen command remains active.
13. Multiple listen commands are independently routed if the remote protocol/session contract permits them.
14. Remote cancellation is forwarded and closes only its logical listen lifecycle.
15. Child loss closes the listen stream; the remote client can establish a new session and subscribe again.
16. Queue saturation does not block the physical reader or silently drop events.

### Child lifecycle and deadlines
17. Child exit settles all pending logical requests.
18. Old-generation responses/events cannot mutate the replacement generation.
19. Per-command deadline retires only that logical request.
20. A late response after deadline is discarded.
21. A listen lifetime/TTL expiry forwards a terminal failure/cancellation and releases resources.
22. Shutdown closes the physical connection and all logical channels within the lifecycle bound.

### Compatibility and control plane
23. Legacy initialization behavior remains unchanged.
24. Modern self-contained request behavior remains unchanged.
25. Unknown/custom JSON-RPC methods remain transparently forwarded.
26. Preserved MCP error payloads remain byte-exact.
27. Intermediate subscription notifications reach the control plane.
28. The remote MCP client reacts to tools/list_changed by issuing tools/list.
29. The remote tool registry reflects add/remove/schema changes without manual refresh or tunnel reconnect.
30. Failure to deliver a downstream notification is visible and recoverable without corrupting local request routing.

Tests 1–27 are local transport/session acceptance. Tests 28–30 require the actual control-plane/remote integration and are mandatory release gates.

## 12. Implementation sequence

### G0 — source/API prototype
- Use Go 1.27.4 and go-sdk v1.7.0 in a controlled build environment.
- Build a disposable stdio server with dynamic tool-list changes.
- Prove concurrent raw JSON-RPC requests and a long-lived subscription on one physical stdio stream.
- Prove cancellation, response-ID routing and child-close behavior.
- Do not alter the Home-PC toolchain or running tunnel-client.

### G1 — multiplexer unit tests
- Implement only the generation-scoped router and logical request state against fake physical connections.
- Test ID routing, ordering, cancellation, timeout, tombstones and queue limits.

### G2 — stdio child integration fixture
- Attach the multiplexer to a disposable child process through the existing shared-connection owner.
- Test one reader, concurrent writes, child restart and stale-generation fencing.
- Keep the production dispatcher wrapper unchanged until fixture acceptance passes.

### G3 — dispatcher adapter
- Preserve ForwardingTransport / ForwardingConnection behavior.
- Replace only the stdio serialized lifecycle adapter after G0–G2 pass.
- Keep HTTP Streamable transport and Harpoon behavior out of scope.

### G4 — downstream publication proof
- Trace the actual control-plane subscription stream and cancellation behavior.
- Prove remote add/remove/schema refresh.
- If unsupported, stop and produce a separate control-plane design; do not claim end-to-end completion.

## 13. Decision recommendation

**Recommended technical direction (PROPOSED):** implement a generation-scoped raw JSON-RPC multiplexer over the existing shared stdio connection, forwarding the remote MCP client’s subscriptions/listen stream alongside ordinary requests.

This preserves transparent forwarding and the existing child-process supervisor while removing only the one-request-at-a-time limitation. It does not make Go an MCP client or give it catalog ownership. It is safer than adding a callback to the probe client and more compatible than replacing the raw tunnel with typed ClientSession calls.

This recommendation remains subject to G0–G4 proof and separate production implementation authorization.
