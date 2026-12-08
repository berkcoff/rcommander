# G0 вЂ” isolated Go stdio multiplexer prototype

**Status:** disposable experiment; not production code.
**Toolchain:** Go 1.27.4 Windows/amd64, unpacked under the user's temporary directory (not installed globally).
**Scope:** one real child process, one newline-delimited stdio connection, one reader, serialized writes, concurrent outstanding JSON-RPC requests, a long-lived `subscriptions/listen` lifecycle, subscription-ID notification routing, cancellation, child exit and late-response retirement.

## Why the prototype uses raw JSON-RPC

The production tunnel is a transparent forwarding layer. The Go SDK typed client API does not provide a generic arbitrary JSON-RPC pass-through operation, so G0 isolates the transport/router mechanics with standard-library JSON framing. This avoids accidentally narrowing the tunnel's method surface. The protocol messages are shaped according to MCP stdio and subscriptions/listen semantics; this prototype is not an MCP SDK server implementation.

## Run

From this directory, using the isolated toolchain:

```powershell
$go = "$env:LOCALAPPDATA\Temp\rcommander-g0-go1274\sdk\go\bin\go.exe"
& $go version
& $go test -count=20 ./...
& $go vet ./...
```

The toolchain is intentionally not added to PATH and does not modify machine-wide Go settings.

## Test coverage

- Concurrent `tools/call` and `tools/list` while a subscription remains active.
- Out-of-order responses mapped to their original caller IDs.
- Long-lived subscription acknowledgement and `notifications/tools/list_changed` routing by `io.modelcontextprotocol/subscriptionId`.
- Cancellation via `notifications/cancelled` and terminal response.
- Late response after timeout cannot satisfy a subsequent request.
- Child-process exit releases pending requests.

## Known G0 limitations

- No production integration with `stdioCommandTransport`, dispatcher or tunnel control plane.
- No reconnect supervisor or generation replacement yet.
- No stress/soak or race-detector result is claimed until actually run.
- Queue overflow currently terminates only the affected subscription; policy needs review before G1.
- Tombstone retention is unbounded in this disposable prototype; production must use bounded TTL/capacity.
- G0 does not prove that a remote control plane keeps a long-lived command open or that the remote MCP client applies refreshed tools/list results.

## Promotion rule

Only after G0 tests pass should the design proceed to G1 unit tests and G2 integration fixture. No production source, configuration, active tunnel process or deployment is modified by this experiment.
