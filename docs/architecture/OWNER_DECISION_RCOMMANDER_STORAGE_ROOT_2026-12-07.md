# Owner Decision — RCommander managed storage root

Date: 2026-12-07
Status: OWNER_APPROVED; IMPLEMENTED AND VERIFIED on 2026-12-07.

## Decision

The canonical per-user Managed Data Root is `%USERPROFILE%\.RCommander` (for the current Windows profile: `C:\Users\evgeny\.RCommander`). Do not use `%LOCALAPPDATA%\.RCommander`.

The MCP server configuration remains at `%USERPROFILE%\.RCommander\config\mcp.json`.

The protected root contains the managed areas `config`, `components`, `state`, `logs`, `cache`, `prompts`, and `skills`. Prompt and Skill catalogs retain their existing schemas and item layouts; no new parallel storage format is introduced.

## Security and migration

- Resolve UserProfile through the Windows Known Folder API, reject non-local/non-canonical paths and reparse points, and validate the parent profile ACL.
- The observed profile ACL is protected and contains exactly three full-control allow entries: the current user, SYSTEM, and Builtin Administrators. The `.RCommander` root and all managed descendants retain their existing protected per-user ACL policy.
- Migrate the active `%LOCALAPPDATA%\RCommander` tree to `%USERPROFILE%\.RCommander` only after RCommander Host/Tunnel processes and writer locks are stopped/absent.
- If the active LocalAppData RCommander tree is absent, `%LOCALAPPDATA%\ZoneMCP` remains a backward-compatibility migration source. It is not deleted as part of this decision.
- Prefer atomic rename. For expected Windows sharing/permission errors only, use the existing Robocopy copy fallback, then verify the full directory/file manifest, byte sizes, SHA-256 hashes and ACLs. Preserve the source whenever copy fallback is used.
- Never merge into an existing target, overwrite unknown content, or delete the source/rollback backup automatically.
- Rollback to the prior package generation uses the prior `%LOCALAPPDATA%\RCommander` root; preserve the migrated root until new-root operation is verified.

## Release gate

The change is not complete until focused and full tests, build, smoke test, real migration, ACL/hash verification, Tunnel Client restart, and live ChatGPT App tool checks pass. The package version must not be raised or published before these gates pass.
