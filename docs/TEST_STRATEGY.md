# Test Strategy

## Test layers

### Unit
- Schema validation, policy decisions, path normalization, command profile validation, redaction, approval expiry, idempotency and task transitions.
- Mock OS boundaries; no real user files or processes.

### Security
- Traversal, symlink/junction/reparse-point escape, case normalization, UNC/device paths, ADS handling and TOCTOU.
- Shell metacharacters, argument injection, malicious executable path, environment injection and encoded payloads.
- Expired/replayed/wrong-scope approval; policy changed after approval.
- Secret redaction in success, failure, timeout, crash and audit paths.
- UI automation targeting wrong window, UAC/credential dialog and focus changes.
- Oversized files, deep recursion, huge result sets, task floods and output floods.
- Empty/malformed config must deny all access.

### Integration
- MCP SDK v2 server/client round-trip.
- stdio transport and Streamable HTTP.
- Policy Engine → domain module → Windows Agent.
- Task start/status/output/cancel and restart recovery.
- Git read-only operations and exact-path staging in a disposable repository.

### End-to-end
- MCP Inspector or official SDK client against local fixture.
- Tunnel connection test with harmless read-only capability.
- Human approval flow for a controlled write/delete fixture.
- Revoke permission and verify subsequent call is denied.

## Test environment rules

- Use temporary directories created by tests.
- Never run destructive tests against the user's real project folders.
- Never use actual credentials or secret stores in CI.
- Use synthetic secrets to test redaction.
- Use a disposable Git repository and fixture processes/windows.
- No test should require administrator rights unless the test specifically validates a separately approved privileged capability.

## Release gates

- 100% of tools have positive + negative authorization tests.
- All security-critical tests pass.
- No unhandled promise rejections or leaked child processes.
- Coverage threshold for policy/path/command/approval modules set before implementation gate.
- Lockfile clean and reproducible install.
- Tunnel and MCP health checks pass.
- Manual review of tool descriptions and exposed data.
