# D5-B - protected audit writer, cross-process lock and crash-safe append

Date: 2026-12-05
Status: IMPLEMENTED AND VERIFIED for the separately owner-authorized D5-B scope only.

## Scope

D5-B hardens the D5-A schema-v2 audit writer. It does not implement rotation/retention (D5-C), external tunnel-client inventory or uninstall/cleanup (D5-D), or any D6 behavior. No dependency, MCP tool, Windows capability, runtime credential, active Host, tunnel process or deployment was changed.

## Canonical storage and ACLs

- The production `FileAuditWriter` now resolves the current Windows user's Local AppData location and SID through the existing `resolveUserDataLocation()` checks.
- Production audit path: `%LOCALAPPDATA%\ZoneMCP\security-audit.jsonl`; lock path: `%LOCALAPPDATA%\ZoneMCP\security-audit.jsonl.lock`.
- The ZoneMCP root must already exist and pass the existing canonical-path, reparse-point and protected-ACL checks. The audit writer does not create or repair the real product root. Missing or unsafe storage blocks the audit write.
- New audit and lock files are created exclusively, then receive the existing protected Windows ACL and are read back for verification. Existing audit files must already pass exact ACL verification; an unexpected ACL is not silently rewritten.
- The protected ACL is owned by the current user SID and grants Full Control only to that user, Local System and built-in Administrators, with inheritance protection and no extra ACEs, matching `src/storage/windows.ts`.
- The setup journal recognizes the audit file and lock as Zone MCP-owned root entries. A pre-existing audit file alone does not prevent first journal initialization; a lock or any other unexpected entry still blocks initialization/recovery as applicable.
- `SecurityEngine` now constructs the production writer without using `config.audit.directory`; the default writer uses the canonical protected Local AppData path. The configuration field remains in the existing schema for compatibility but is not the production audit destination.
- An explicit file path passed to `FileAuditWriter` is retained solely as a test seam. Production `SecurityEngine` does not use it.

## Cross-process single-writer protocol

1. Validate and copy the strict D5-A event allowlist before filesystem access.
2. Verify the protected audit directory and reject reparse points.
3. Acquire `<audit-file>.lock` with exclusive `open(..., 'wx')`; hold the file handle for the entire read/verify/append/flush operation.
4. Apply and read back the protected ACL on the newly created lock file.
5. While holding the lock, verify the audit file type/ACL and read the complete chain from disk. No per-instance cached previous hash is trusted.
6. Append the canonical JSONL record, handle partial writes, and call `FileHandle.sync()` before reporting success or allowing the next writer.
7. Close and remove the lock on normal completion. A failed release poisons the writer and blocks subsequent writes.

Lock acquisition waits for at most five seconds. Contention, malformed path state, ACL mismatch or an existing lock that remains present through the bounded wait fails closed.

### Stale locks and crash behavior

A lock left by an abruptly terminated process is deliberately **not** stolen based only on age, PID text or an assumed lease. A child-process termination test confirms that the lock file survives process death and subsequent writers fail closed while preserving it. Recovery is a manual operational action only after the operator independently establishes that no writer remains active. This avoids breaking a live writer at the cost of requiring review after a crash.

### Partial writes and chain recovery

- The writer never truncates, skips or repairs a partial final line.
- A non-newline-terminated final record, malformed JSON, unsupported schema, broken previous-hash link or hash mismatch is preserved and blocks append.
- An append/write/flush error poisons that writer instance. It does not advance in-memory state or allow another append from that instance.
- A fresh writer re-reads and verifies the on-disk chain under the lock. A complete valid record may be accepted; an incomplete or corrupt tail remains blocked for manual reconciliation.
- No claim is made that a successful `sync()` is a keyed signature or protects against an attacker able to rewrite the complete file and chain.

## Tests and evidence

Windows-only disposable fixtures under the OS temporary directory; tests do not create, inspect or modify `%LOCALAPPDATA%\ZoneMCP`, real credentials or active tunnel state.

`tests/audit-hardening.test.ts` covers:
- independent writer instances appending to one linear chain;
- two independent child processes appending concurrently to one linear chain;
- terminating a child process while it holds the lock, then preserving and rejecting the stale lock;
- stale-lock preservation and bounded fail-closed contention;
- reparse-point lock rejection;
- protected directory/file/lock ACL read-back;
- an operating-system append failure (read-only fixture) poisoning the writer;
- partial final-line preservation and writer poisoning.

Existing D5-A schema, minimization, hash-chain and engine tests remain in place. Final Windows `npm run check` passed: TypeScript typecheck, Vitest **77 passed / 2 skipped** across 9 passing test files, production build and stdio MCP smoke (`system_info` OK; all OS capabilities disabled).

## Explicit limitations / next gates

- No automatic stale-lock recovery; crash-orphaned lock files require manual review.
- The write-failure test uses a read-only fixture; it is not a physical disk-full test. Partial-tail recovery is tested using a persisted truncated-record fixture rather than forcibly killing a process during the kernel write itself.
- Audit reads remain unsegmented/unbounded in this package. The 5 x 10 MiB rotation and 30-day retention remain D5-C.
- The writer requires the protected ZoneMCP root to have been initialized already. It does not initialize setup state as a side effect.
- Existing files with a mismatched ACL are preserved and rejected; no automatic ACL repair/migration is attempted.
- The active connected MCP server still exposes only `system_info`; the current Host does not instantiate this `SecurityEngine` audit path. No active Host/tunnel restart or deployment was performed.

D5-B does not authorize D5-C, D5-D, D6-A/B/C, capability activation, additional MCP tools or release/deployment work.

## D5-C follow-on

D5-B's single-file JSONL writer was subsequently extended by the separately authorized D5-C package. The production audit store now uses the manifest and up to five fixed segment slots; the D5-B lock, protected LocalAppData root, ACL rules and fail-closed append protocol remain the underlying coordination/security boundary. See docs/architecture/D5_C_AUDIT_RETENTION_AND_ROTATION.md for the segmented lifecycle and its limitations.
