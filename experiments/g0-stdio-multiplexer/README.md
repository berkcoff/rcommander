# G0/G1/G2a — isolated Go stdio session multiplexer

**Status:** G0, G1 and G2a passed; G2b remains blocked; disposable experiment only, not production code.
**Toolchain:** Go 1.27.4 Windows/amd64, unpacked under the user's temporary directory.
**Scope:** newline-delimited stdio, one reader, serialized full writes, concurrent JSON-RPC requests, long-lived subscriptions, request-ID demultiplexing, bounded retired-ID tracking, notification routing, cancellation and child exit.

## Run

From this directory:

```powershell
$env:GOROOT = "$env:LOCALAPPDATA\Temp\rcommander-g0-go1274\sdk\go"
$env:GOTOOLCHAIN = "local"
$env:GOCACHE = "$env:LOCALAPPDATA\Temp\rcommander-g0-go1274\gocache"
& "$env:GOROOT\bin\go.exe" version
& "$env:GOROOT\bin\go.exe" test -count=50 ./...
& "$env:GOROOT\bin\go.exe" vet ./...
```

Go is invoked by absolute path. The experiment does not install Go globally, modify PATH, or change machine-wide Go settings.

## G0 coverage

- A real disposable child process connected through OS stdin/stdout pipes.
- Sixteen concurrent `tools/call` requests plus `tools/list` while a subscription is active.
- Out-of-order responses restored to original caller IDs.
- Subscription acknowledgement and `notifications/tools/list_changed` routing by `io.modelcontextprotocol/subscriptionId`.
- Two independent subscriptions and cancellation of one without affecting the other.
- Late response after timeout cannot satisfy another request.
- Child exit releases pending calls.

## G1 coverage

- Partial writes are completed; zero-progress writes return `io.ErrShortWrite`.
- Unknown response IDs and malformed JSON-RPC frames fail the session.
- Closing the session releases pending calls.
- Subscription queue overflow retires its long-lived request ID; a later terminal response does not poison the shared session.
- Retired wire-ID tombstones are bounded to 1024 entries.
- Write failure closes the underlying connection and releases the call.
- Subscription-open timeout ignores a late acknowledgement and leaves the session usable.
- Caller JSON-RPC ID type (numeric vs string) is preserved.

## G2a coverage

- Real Node.js child process using @modelcontextprotocol/server v2.4.0 and StdioServerTransport.
- initialize, notifications/initialized, tools/list and tools/call over the same stdio session.
- Dynamic tool registration followed by notifications/tools/list_changed, updated tools/list and successful call to the new tool.
- subscriptions/listen probe returned JSON-RPC -32601 Method not found on the installed TypeScript SDK stdio server.

## Known limits

- No production integration with the tunnel-client dispatcher or its child-session owner; G2a uses a disposable SDK child fixture, not the actual tunnel-client owner.
- No reconnect supervisor or child-generation fencing.
- No queue backpressure recovery beyond fail-and-retire for the affected subscription; overflow of the general notification queue fails the whole session.
- Race detector not run: isolated toolchain reports `CGO_ENABLED=0`; GCC/Clang were not available.
- The prototype uses raw JSON-RPC to preserve transparent method forwarding; it does not prove compatibility with the pinned Go SDK typed client API.
- The installed TypeScript SDK stdio server rejects subscriptions/listen; remote control-plane subscriptions are a separate unverified leg.
- G0/G1/G2a do not prove control-plane stream lifetime, remote cancellation, remote-client subscription behavior, or end-to-end remote catalog refresh.

See `docs/architecture/G0_GO_STDIO_MULTIPLEXER_RESULTS_2026-12-08.md`, `docs/architecture/G1_GO_STDIO_MULTIPLEXER_UNIT_TESTS_2026-12-08.md`, and `docs/architecture/G2_TYPESCRIPT_SDK_STDIO_INTEGRATION_2026-12-08.md`.
