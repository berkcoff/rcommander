# ZM-021 — RCommander public brand and technical rename

**Date:** 2026-12-07
**Status:** OWNER APPROVED — implementation in progress
**Approved public name:** **RCommander** (exact capitalization)

## Decision

The public name of the ChatGPT plugin/app and the local AI platform is RCommander. The spelling is one word, with uppercase R and C. “Remote Commander” is not the public product name. MCP remains an integration protocol and implementation technology, not the product identity.

## Approved technical naming

- npm package: `rcommander` (remains private; publication is not authorized)
- global CLI: `rcommander`
- MCP server metadata/service identifier: `rcommander`
- GitHub repository: `berkcoff/rcommander`
- local checkout: `C:\Users\evgeny\rcommander`
- per-user data root: `%LOCALAPPDATA%\RCommander`
- per-user launcher: `%USERPROFILE%\RCommander\Start-RCommander.ps1`

## User-data migration and compatibility

- Existing `%LOCALAPPDATA%\ZoneMCP` data must be preserved and migrated to `%LOCALAPPDATA%\RCommander`.
- Migration is an atomic same-volume directory rename performed only by explicit storage initialization, after the old Tunnel Client/Host has been stopped.
- Migration fails closed if the destination already exists, the source contains unknown entries, reparse points, active runtime state or writer locks, or ACL validation fails. No merge, overwrite or deletion is permitted.
- Existing setup journal, `mcp.json`, third-party MCP server configuration, Tunnel Client binaries and verification manifests, logs, cache, Prompts and Skills are preserved.
- The old generated launcher may be removed only when it exactly matches the known generated ZoneMCP template. User-modified or unrecognized launchers are preserved.
- Persisted Tunnel Client identifiers `zone-mcp-local.yaml`, `zone-mcp-install-manifest.json` and Credential Manager target `ZoneMCP-OpenAI-Tunnel-RuntimeKey` are retained as compatibility identifiers for the existing connection. They are not public branding and must not be casually renamed without a credential/profile migration.
- Existing MCP server entries are preserved. Only exact project working-directory references are updated when the local checkout is moved.

## Boundaries

- Do not alter Zone Stalker or its repository.
- Do not enable new capabilities or change the existing ChatGPT capability settings.
- Cursor configuration import/export remains excluded.
- Do not add Windows services, scheduled tasks, startup persistence or privilege escalation.
- Do not publish the npm package.
- The ChatGPT app/connector display label is managed in ChatGPT's UI. Local MCP server metadata can be renamed here; if the existing connection retains its old UI label, the owner must refresh or recreate that connection in ChatGPT.


## Implementation note — 2026-12-07

On the owner environment, Windows returned EPERM when the legacy data-root directory rename was attempted. The implementation now attempts the atomic rename first and falls back only for EPERM, EACCES or EBUSY: Robocopy copies the validated tree into a new protected RCommander root, ACLs are reapplied and verified on all entries, and the complete directory/file manifest plus every file's SHA-256 are compared. The old ZoneMCP root is retained untouched as a rollback backup; the fallback never deletes the source.

## Acceptance

The rename is complete only after typecheck, full tests, production build, MCP stdio smoke, new CLI diagnostics, storage migration verification, Tunnel Client doctor/status, MCP tool discovery and representative live calls succeed. Existing user data and the pre-existing uncommitted/untracked repository artifacts must remain intact.
