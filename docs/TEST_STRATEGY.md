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

## Current Stage 2 coverage (2026-12-04)

- 30 Vitest tests currently cover strict config loading, deny-by-default policy, malformed request rejection, Windows path preflight boundaries, symlink/junction escape, command-profile validation, approval expiry/scope/replay, redaction, audit tamper detection/fail-closed behavior, and in-memory rate/concurrency limiters.
- Filesystem and command tests use temporary fixtures only. No real file-operation or process-execution adapter exists yet.
- The path tests verify preflight containment only; they do not prove handle-level TOCTOU resistance or Windows ACL enforcement.
- Trusted approval UI, authenticated principal integration, tunnel, desktop automation and Windows 11 behavior remain outside current test coverage and are release gates.