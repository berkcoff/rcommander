# RCommander platform foundation — Windows compatibility review

**Date:** 2026-12-23
**Branch:** feature/ubuntu-cross-platform
**Baseline:** 5d56879fccbea206955f2708742c11ce6b3c7cdd
**Status:** STATIC COMPATIBILITY REVIEW COMPLETE — no source code changed in this review.

## 1. Executive conclusion

The approved platform contracts are compatible with retaining the current Windows implementation, but they are **not a drop-in interface replacement**. The Windows implementation must be wrapped as the Windows adapter and its existing security behavior preserved. The neutral Core boundary requires a deliberate refactor because current storage and secret operations are imported directly from Windows-specific modules.

No Windows runtime regression test was run on Ubuntu. Compatibility below is established by source inspection only; Windows CI/native acceptance remains mandatory before merging.

## 2. Storage & Security compatibility

### Current implementation facts

- `src/storage/index.ts` exports `resolveUserDataLocation`, ACL operations and reparse-point checks directly from `src/storage/windows.ts`.
- `src/storage/contracts.ts` currently defines a Windows-shaped `UserDataLocation` with `root`, `localAppData`, `userSid` and optional `userProfile`.
- `src/storage/windows.ts` resolves Windows Known Folders and SID through PowerShell/.NET, validates the parent ACL, applies and reads back exact DACLs, and rejects reparse points.
- `src/storage/journal.ts`, `src/storage/managed-files.ts` and `src/storage/secure-json.ts` directly import Windows storage functions. Journal paths include explicit `path.win32.join`.
- Current Windows root is the protected per-user Local AppData RCommander root; managed subdirectories include config, components, state, logs, cache, prompts and skills.

### Required adapter mapping

- Keep the existing Windows root, SID checks, parent ACL validation, DACL allowlist, reparse-point defenses, atomic-write behavior, migration safeguards and uninstall ownership checks.
- Implement the logical storage areas as a mapping over the existing Windows root/subdirectories. Do not relocate existing Windows files merely to imitate Linux XDG.
- Preserve the existing exported behavior during the extraction phase through compatibility wrappers; migrate callers to the neutral area/relative-segment API incrementally.
- Do not use POSIX mode bits as a substitute for Windows ACL verification.

### Incompatibilities to resolve in implementation

1. A single Windows-shaped `UserDataLocation` cannot represent Linux's separate XDG roots. The approved neutral contract now uses `UserDataLocations` and logical `StorageArea` values.
2. Current journal and secure JSON code constructs Windows paths directly and must be routed through the selected adapter.
3. Current storage APIs expose raw paths and Windows SID parameters. These are implementation details that must not leak into shared Core callers.
4. Existing Windows legacy-copy and migration behavior uses `robocopy.exe`; keep it inside the Windows adapter and do not call it from shared Core.

## 3. Secret Provider compatibility

### Current implementation facts

- `src/mcp-manager.ts` embeds a PowerShell/.NET `CredReadW` implementation and rejects non-Windows platforms before resolving server-scoped credentials.
- MCP server secret references are exact `RCommander-MCP-<serverId>-<ENV_NAME>` Credential Manager target strings.
- `src/storage/uninstall.ts` independently implements runtime Credential Manager presence/deletion.
- The runtime Tunnel Client credential uses the existing legacy target `ZoneMCP-OpenAI-Tunnel-RuntimeKey`; do not rename or migrate it as part of adapter extraction.
- `src/diagnostics.ts` currently reports Credential Manager-specific evidence and calls `isRuntimeCredentialPresent()`.

### Required adapter mapping

- The Windows SecretProvider must wrap the existing Credential Manager read/presence/delete semantics and preserve every exact target string and allowlist.
- Refactor MCP Manager, uninstall and diagnostics to consume one injected SecretProvider; remove duplicated direct Windows credential calls only after parity tests pass.
- Existing Windows secret values and references remain in Credential Manager. No credential migration or format change is part of this stage.
- Linux Secret Service attributes must be deterministic and application-namespaced. A compatibility parser maps existing logical runtime/server scopes to Linux attributes; it must not copy Windows Credential Manager values or silently import a Windows store.

### Incompatibilities to resolve in implementation

1. Secret lookup is currently coupled to MCP Manager rather than an injected provider.
2. Runtime credential lifecycle is duplicated in uninstall.
3. Diagnostics contain Windows-specific product wording.
4. The Windows runtime target has a legacy ZoneMCP name; compatibility requires preserving it even though the public product is RCommander.

## 4. Platform Detection compatibility

- Current diagnostics read `process.platform` and Node runtime facts locally; the audit found no central detector/capability registry.
- Central detection can be introduced without changing Windows behavior: `win32` maps to the Windows adapter, and the adapter initially reports the same Windows capabilities currently implemented.
- Capability detection must not be interpreted as capability authorization. Existing deny-by-default/security gates remain authoritative.
- Detection must be side-effect-free and must not install PowerShell, Tunnel Client, Secret Service providers or other dependencies.

## 5. Approved Linux layout and Secret Service policy

Linux uses separate XDG roots:
- config: `$XDG_CONFIG_HOME/rcommander` or `~/.config/rcommander`;
- persistent data: `$XDG_DATA_HOME/rcommander` or `~/.local/share/rcommander`;
- state/logs: `$XDG_STATE_HOME/rcommander` or `~/.local/state/rcommander`;
- cache: `$XDG_CACHE_HOME/rcommander` or `~/.cache/rcommander`;
- runtime-only IPC: `$XDG_RUNTIME_DIR/rcommander` only after ownership/mode verification.

Linux secrets use Freedesktop Secret Service through `secret-tool` (`libsecret-tools`) and an installed compatible provider. Headless/SSH works only when the correct user D-Bus session is available and the provider/collection is unlocked. Otherwise secret-dependent actions fail closed; unrelated features remain available. No plaintext or ad-hoc encrypted-file fallback.

## 6. Required implementation order

1. Add central Platform Detection and capability contracts; no existing Windows behavior changes.
2. Add XDG path resolution and Linux ProtectedStorage adapter with owner/mode/link/race verification and Linux-native tests.
3. Add SecretProvider interface; first wrap Windows Credential Manager and prove parity on Windows.
4. Add Linux Secret Service adapter via `secret-tool`, with provider-unavailable/locked/missing/multiple-match tests.
5. Refactor journal, managed files, secure JSON, MCP Manager, uninstall and diagnostics to injected adapters.
6. Run Ubuntu-native tests and full Windows CI. No merge to main until both platform suites pass.

## 7. Acceptance limitations

This review is static source compatibility analysis, not a Windows execution test, complete security audit, Linux acceptance or proof of Tunnel Client support on Linux. The existing Ubuntu test failures documented in the cross-platform audit remain open and must be addressed with native fixtures/adapters rather than reclassified as Windows regressions.
