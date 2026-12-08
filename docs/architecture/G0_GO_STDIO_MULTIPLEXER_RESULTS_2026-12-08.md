# G0 results вЂ” Go stdio session multiplexer

**Date:** 2026-12-08
**Status:** G0 prototype passed; G1/G2/G4 remain open.
**Scope:** isolated experiment only; no production source or runtime integration.

## 1. Toolchain provenance

- Official Go release: **go1.27.4 windows/amd64**.
- Downloaded the official Windows ZIP into %LOCALAPPDATA%\Temp\rcommander-g0-go1274.
- Verified SHA-256 against the checksum published on go.dev:
  178ab98950ac69ab25069307dc6ade79f3816e414cce95b4da166a115cde1e7e.
- Extracted to the same temporary directory and invoked by absolute path.
- Did not install Go globally, modify machine PATH, or alter existing Go configuration.

## 2. Prototype location

experiments/g0-stdio-multiplexer/

Files:
- go.mod вЂ” isolated module.
- mux.go вЂ” one-reader stdio session, serialized writes, request ID routing, subscription registry, cancellation and close handling.
- mux_test.go вЂ” disposable child-process fixture and integration tests.
- README.md вЂ” reproduction instructions and limitations.

The fixture is a real child process created from the Go test binary. The parent communicates with it over OS stdin/stdout pipes using newline-delimited JSON-RPC messages. The parent session owns exactly one reader goroutine.

## 3. Verification

Executed with the isolated Go 1.27.4 binary:

| Command | Result |
|---|---|
| go fmt ./... | PASS |
| go test -count=10 ./... | PASS |
| go test -count=20 ./... | PASS |
| go vet ./... | PASS |

The final repeated test run completed successfully:
ok example.com/rcommander/g0-stdio-multiplexer 6.158s

The 20-run suite covers:
1. Concurrent ordinary requests while a long-lived subscriptions/listen remains active.
2. Sixteen concurrent tools/call requests plus tools/list on the same child stdio connection.
3. Out-of-order server responses routed to the correct original caller IDs.
4. notifications/subscriptions/acknowledged and notifications/tools/list_changed routed by io.modelcontextprotocol/subscriptionId.
5. Two concurrent subscriptions, independent event routing, and cancellation of one without disrupting the other.
6. Late response after caller timeout discarded using a retired wire ID.
7. Child process termination releases a pending logical request.

## 4. What G0 proves

- A single physical child stdio stream can support multiple concurrent logical request lifecycles.
- One reader can demultiplex ordinary JSON-RPC responses and subscription notifications.
- Physical writes can be serialized without serializing the complete request/response lifecycle.
- Wire IDs can be separated from caller-visible IDs and restored on response delivery.
- A long-lived subscription does not prevent ordinary tools/list and tools/call requests from completing.
- Subscription notifications can be correlated independently using the protocol subscription ID.
- Cancellation of one subscription does not require closing the shared physical connection.
- Child-process exit can settle outstanding logical operations.

## 5. Deliberate deviations and limits

### Raw JSON-RPC rather than typed Go SDK client

The prototype uses the Go standard library for framing and routing. It does not instantiate the typed Go SDK client. This is deliberate: the tunnel requires transparent forwarding of arbitrary JSON-RPC methods, while the typed client API does not provide the required generic pass-through surface. G0 therefore proves the transport/router primitive, not SDK client integration.

The production tunnel-client's pinned Go SDK dependency remains a separate compatibility consideration for G1/G3. Do not interpret this prototype as proof that the SDK's ClientSession can replace the raw forwarding path.

### Not yet proved

- Race-detector execution: not run because the isolated Go environment reports CGO_ENABLED=0 and no GCC/Clang compiler was found on PATH.
- Bounded tombstone retention: current disposable prototype retains retired IDs without a production TTL/capacity policy.
- Reconnect and child-generation fencing.
- Queue saturation/backpressure recovery policy.
- Integration with the actual stdioCommandTransport, ForwardingTransport, dispatcher and forwardResponses().
- Remote control-plane stream lifetime, command TTL, cancellation propagation or remote-client subscription behavior.
- End-to-end remote catalog refresh after add/remove/schema change.

## 6. Decision

**G0: PASS for the isolated stdio multiplexing proof-of-concept.**

Proceed to G1 (unit tests around the router/state machine) and G2 (integration fixture against the existing child-session owner) as separate prototype stages.

Do not modify the production dispatcher or active tunnel-client based solely on G0. G3 remains blocked until G1/G2 acceptance. G4 remains blocked until the actual control-plane contract and remote client behavior are verified.
