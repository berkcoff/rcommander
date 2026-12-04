# Operations Runbook (initial)

## Current state
Documentation baseline only. No package install, MCP server process, Windows service, tunnel-client profile, tunnel endpoint, auto-start task or live access policy has been created.

## Development startup (future)
1. Open PowerShell 7 in project root.
2. Run `npm ci`.
3. Run lint, typecheck and unit tests.
4. Start local server in development stdio mode or loopback HTTP mode.
5. Connect MCP Inspector / official SDK client.
6. Verify `system_info` and `capability_status`; all OS capabilities should remain disabled until policy is configured.

## Safe shutdown (future)
- Stop accepting new tasks.
- Request cancellation for cancellable tasks.
- Wait for bounded graceful shutdown.
- Persist task metadata and audit events.
- Stop tunnel-client after MCP server has shut down.
- Never kill arbitrary processes as a generic shutdown method.

## Configuration management
- Back up non-secret policy configuration before edits.
- Validate schema before activation.
- Apply changes atomically and increment policy version.
- Review diff and audit event.
- Roll back to last known-good config if validation or health check fails.

## Incident response
1. Disable remote transport or stop tunnel-client.
2. Disable affected capability profile / revoke approvals.
3. Preserve sanitized audit logs.
4. Identify affected operation IDs and resources.
5. Rotate compromised credentials through their provider; do not paste them into chat.
6. Re-enable only after root cause and regression test.

## Backup and recovery
- Back up configuration and audit logs according to owner-selected retention.
- Never back up secret values in project archive.
- After unexpected restart, mark non-resumable tasks interrupted; do not replay uncertain mutations automatically.
- Verify policy hash/version before accepting new requests.

## Updates
- Review official MCP SDK and tunnel-client release notes.
- Update dependencies in a dedicated change.
- Run full tests and dependency audit.
- Keep previous lockfile/build for rollback.
- Never use `npm audit fix --force` as an automatic repair.
