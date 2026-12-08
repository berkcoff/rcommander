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

- retains one physical reader for the child stdout stream;
- serializes physical writes;
- supports multiple outstanding JSON-RPC request IDs;
- routes each response to the logical request that owns its ID;
- routes subscription notifications to the matching active subscription;
- preserves the existing ForwardingTransport / ForwardingConnection contract where practical, minimizing changes in dispatcher response delivery;
- keeps child-process lifecycle and generation ownership in stdioCommandTransport;
- never treats ProtocolObservation as the production catalog.

The multiplexer is a transport/session primitive. It is not a second MCP Manager and does not own upstream tool definitions.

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

## 6. Subscription protocol contract

For modern protocol sessions:

1. The client/session owner establishes the supported modern protocol version.
2. It requests tools-list change notifications with subscriptions/listen.
3. It records the acknowledgement and the server-honored filter.
4. It maps the returned subscription identity to the listen lifecycle.
5. Each tools-list change notification is delivered to the matching subscription.
6. The callback/event path only marks the catalog dirty and signals a refresh worker.
7. The refresh worker performs a complete tools/list through the same multiplexed session.
8. The catalog is committed only after the full result is validated.
9. Subscription loss is explicit; it is not treated as a successful event-driven state.
10. The subscription is cancelled on shutdown and re-established after a new child generation/session.

The reader must not perform tools/list, catalog diffing, downstream publication or tool execution synchronously.

The notification itself does not carry the new tool definitions. A full tools/list is required after the event.

## 7. Catalog refresh ownership

The multiplexer is responsible only for correct message delivery and session lifecycle.

A separate catalog worker owns:
- dirty flag and notification coalescing;
- complete tools/list pagination;
- schema/description/metadata comparison;
- generation and revision checks;
- atomic snapshot replacement;
- explicit publication event to the verified downstream adapter.

The existing ProtocolObservation remains a passive health/diagnostic projection. Its bounded tool-name list and partial-state tracking are not a substitute for the complete catalog.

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

The current dispatcher already forwards notifications received during an active request through forwardNotification() and Responder.PostResponse(). This is a useful existing delivery primitive for subscription events.

However:
- it only proves that an intermediate notification can be forwarded for the active command;
- it does not prove that the remote control plane keeps a listen command open for the required duration;
- it does not prove that the remote tool registry applies a live catalog refresh;
- it does not prove that add/remove/schema changes are visible without a reconnect.

Before accepting the design, verify command TTL, response stream lifetime, cancellation propagation, retry behavior and remote catalog update semantics with the actual control-plane contract. Do not infer remote behavior from the local notification forwarding code.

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

### Subscription and ordinary request concurrency
9. Modern subscriptions/listen opens and acknowledgement is routed.
10. A tools/list_changed event reaches only the owning subscription.
11. An ordinary tools/list request completes while a subscription remains open.
12. An ordinary tools/call completes while a subscription remains open.
13. Multiple subscriptions are independently routed if the protocol/remote contract permits them.
14. Subscription cancellation closes only its logical lifecycle.
15. Subscription loss is reported and a replacement session re-subscribes.
16. Queue saturation does not block the physical reader or silently drop events.

### Child lifecycle and deadlines
17. Child exit settles all pending logical requests.
18. Old-generation responses/events cannot mutate the replacement generation.
19. Per-command deadline retires only that logical request.
20. A late response after deadline is discarded.
21. A subscription lifetime/TTL expiry sends cancellation and releases resources.
22. Shutdown closes the physical connection and all logical channels within the lifecycle bound.

### Compatibility and control plane
23. Legacy initialization behavior remains unchanged.
24. Modern self-contained request behavior remains unchanged.
25. Unknown/custom JSON-RPC methods remain transparently forwarded.
26. Preserved MCP error payloads remain byte-exact.
27. Intermediate subscription notifications reach the control plane.
28. Remote tool registry reflects add, remove and schema changes without manual refresh or tunnel reconnect.
29. Failure to publish a downstream catalog update is visible and recoverable without corrupting local state.

Tests 1–27 are local transport/session acceptance. Tests 28–29 require the actual control-plane/remote integration and are mandatory release gates.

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

**Recommended technical direction (PROPOSED):** implement a generation-scoped raw JSON-RPC multiplexer above the existing shared stdio connection and below the dispatcher-facing ForwardingTransport interface.

This preserves transparent forwarding and the existing child-process supervisor while removing only the one-request-at-a-time limitation. It is safer than adding a callback to the probe client and more compatible than replacing the raw tunnel with typed ClientSession calls.

This recommendation remains subject to G0–G4 proof and separate production implementation authorization.
