# D5-D - Data ownership, diagnostics and uninstall/reset

Date: 2026-12-05
Status: IMPLEMENTED AND VERIFIED on Windows. Full aggregate check: typecheck PASS; 115 tests passed / 2 skipped across 16 passing files (18 test files total); build PASS; MCP stdio smoke PASS. After the final deletion-race guard, typecheck and 39 focused D5-D/D6 tests passed again, followed by build and smoke. `rcommander uninstall` dry-run verified the exact Credential Manager target PRESENT, the LocalAppData RCommander root ABSENT, and both exact launcher/profile files BLOCKED because tunnel-client.exe is RUNNING. No real data, launcher/profile file or credential was deleted.

## 1. Ownership inventory

| Data class | Canonical location / identity | Sensitivity and retention | Cleanup / deletion rule |
|---|---|---|---|
| Installation identity and setup journal | %LOCALAPPDATA%\RCommander\setup-journal.json | Installation UUID and setup checkpoints; protected user data | Delete only after canonical-root, reparse-point and ACL verification plus explicit uninstall/reset confirmation |
| Security configuration | %LOCALAPPDATA%\RCommander\security-config.json | Deny-by-default policy/configuration; strict schema, protected ACL; no credentials | Same exact-root deletion gate; malformed files are preserved but can be deleted only after explicit owner confirmation and exact ACL/path checks |
| Security audit | %LOCALAPPDATA%\RCommander\security-audit.jsonl, .1-.4.jsonl, security-audit.manifest.json | Minimized D5-A metadata; 30-day segment-granular retention, five segments × 10 MiB | Exact fixed-name allowlist only; unknown/invalid ACL/locks/temp artifacts block automated deletion |
| Writer locks | setup-journal.lock, security-config.lock, security-audit.jsonl.lock | Ephemeral synchronization state; a surviving lock may indicate an active or crashed writer | Any lock blocks uninstall/reset; never steal or delete it automatically |
| Atomic-write temporary files | setup-journal.<uuid>.tmp, security-config.json.<uuid>.tmp, security-audit.manifest.<uuid>.tmp | Potential partial or ambiguous state | Successful atomic rename consumes the temp name. On failed/ambiguous writes, preserve the temp; inventory reports it and blocks automated deletion |
| Host rendezvous/stop request | host-rendezvous.json, host-stop.request, if created by product Host | Local process/lifecycle metadata | These markers block uninstall/reset; first stop and verify the Host. Clean Host shutdown removes them. Stale markers require manual review and are never deleted automatically |
| RCommander launcher/profile | %USERPROFILE%\\.config\\tunnel-client\\Start-RCommanderTunnel.ps1 and zone-mcp-local.yaml | Product-owned launcher and RCommander-specific tunnel profile; file contents are not read during inventory | Exact two-file allowlist only. tunnel-client.exe must be stopped; on explicit confirmation, each file is path/type checked, protected with the strict user/SYSTEM/Admin ACL and reverified before deletion. The containing directory and other files are preserved |
| Runtime credential | Windows Credential Manager generic target ZoneMCP-OpenAI-Tunnel-RuntimeKey | Secret credential; value is never read, logged, exported or included in inventory | Separate explicit opt-in switch; exact CredReadW/CredDeleteW target and generic type only; no enumeration/deletion of unrelated credentials |
| Diagnostics | In-memory CLI report / stderr | Minimized operational status; not persisted by default | No automatic diagnostic file, telemetry, upload or export |

## 2. External tunnel-client boundary (observed 2026-12-05)

- A process named tunnel-client.exe was observed running at `%LOCALAPPDATA%\Temp\rcommander-tunnel-client-zm015-20261205\extract-verified\tunnel-client.exe` during inspection. Its containing artifact name identifies `tunnel-client-v0.0.22-windows-amd64`; Windows FileVersion/ProductVersion fields were empty.
- The extraction directory also contained cloudflared.exe, cloudflared-manifest.json, LICENSE, NOTICE and the tunnel-client license/SPDX files.
- tunnel-client.exe was not found on PATH. The process command line was deliberately not inspected because it may contain credential-bearing arguments. A stable parent process path was not available at the later follow-up inspection.
- The exact Credential Manager target ZoneMCP-OpenAI-Tunnel-RuntimeKey was confirmed present. Transparency note: the initial read-only diagnostic used `cmdkey /list` with output filtered to the exact target; `cmdkey /list` enumerates credential target names (not secret values). This one-time inventory step was broader than the intended exact-target-only boundary. No secret values were read and no credential entries were changed. The product implementation uses exact-target CredReadW/CredDeleteW and does not enumerate unrelated entries.
- The RCommander-specific local profile is `%LOCALAPPDATA%\\RCommander\\config\\tunnel-client\\zone-mcp-local.yaml`; the local launcher is `%USERPROFILE%\\.config\\tunnel-client\\Start-RCommanderTunnel.ps1`. Their contents were not read. The exact two files are treated as RCommander-owned and are included in dry-run inventory. Both currently fail the strict product ACL check; after explicit uninstall/reset confirmation and only when `tunnel-client.exe` is stopped, the implementation applies the restricted ACL to each exact file, verifies it, rechecks that the tunnel-client is still stopped, then deletes it. The parent directory and every other file are left untouched. The running-process check uses the exact image name `tunnel-client.exe` only; it does not inspect process command lines, environment blocks or arguments. Product-root locks/Host markers/unknown entries are rechecked before each LocalAppData deletion and before root removal.
- External tunnel-client logs, other profiles/configuration, process-manager captures, external backups and cloud-side retention remain EXTERNAL / NOT VERIFIED; RCommander cannot claim to control or delete them.
- No tunnel-client process was stopped, restarted, upgraded or deleted; no profile, command line, log or credential value was read or changed.

## 3. Diagnostics and temporary-file policy

Diagnostics remain read-only and non-persistent by default. No automatic diagnostic export is implemented. A future export requires a separate design with explicit user initiation, preview, redaction, bounded size, secret exclusion and a chosen destination.

Journal/config atomic writers now preserve temporary artifacts after failed or ambiguous writes. On success, atomic rename consumes the temporary name. Orphaned temp files and unknown entries are surfaced by storage/uninstall inspection and are never silently removed. Audit manifest writer already preserves its temp on ambiguous commit failure.

## 4. Uninstall/reset contract

- `rcommander uninstall` and `rcommander reset` perform a dry-run inventory by default. They do not modify product data or credentials.
- `--confirm` is a separate explicit destructive action. Before each deletion, the canonical `%LOCALAPPDATA%\RCommander` root and exact entry path are rechecked for reparse points, regular-file type and protected ACL.
- Only fixed product-owned file names are eligible. No recursive deletion is used. Sibling data, arbitrary files, unknown entries, writer locks and known temp/orphan files are preserved. Any such blocker prevents automated product-data deletion.
- Partial deletion is reported with exact remaining product-owned paths; no secure-erasure claim is made.
- Credential deletion is independent: `--delete-runtime-credential` requires `--confirm` and targets only the exact generic credential name `ZoneMCP-OpenAI-Tunnel-RuntimeKey`. The adapter calls Windows Credential Manager for that exact target; it does not enumerate unrelated entries and never reads the secret blob.
- Reset deletes the local RCommander data root and the exact RCommander-owned launcher/profile files, therefore creating a new installation identity on the next initialization; it does not remove the installed Node package. Uninstall in this package removes only RCommander-owned LocalAppData state and the exact two launcher/profile files, not the containing directory, other tunnel-client files or external tunnel-client distribution.
- No automatic cleanup of unknown/orphaned files, no deletion of unrelated Credential Manager entries, no deletion of tunnel-client files and no deletion from backups, filesystem snapshots or cloud services.

## 5. Verification boundary

Automated deletion tests use disposable temporary roots and mocked Windows/Credential Manager adapters. The real user LocalAppData RCommander root was absent at inspection time; no real user product data was deleted. The real Credential Manager target was only presence-checked; its value was never read and it was not deleted.