# D5-C - Audit Segment Rotation and 30-Day Retention

Date: 2026-12-05
Status: **IMPLEMENTED AND VERIFIED on Windows.**
Authorization: separate owner authorization for D5-C. Scope does not extend to D5-D or D6.

## 1. Binding limits

- Retention: 30 days, measured from each event's canonical UTC timestamp.
- Maximum segments: 5.
- Maximum size per segment: 10 MiB (10,485,760 bytes), measured from UTF-8 bytes on disk.
- Maximum audit segment storage: 50 MiB, excluding the small manifest and lock/temporary metadata.
- A JSONL record is never split across segments.
- No segment is truncated, silently rewritten or discarded to make room.
- Cross-segment SHA-256 chain continuity is mandatory.

## 2. Production files

All files are within the already protected `%LOCALAPPDATA%\ZoneMCP` root:

| File | Purpose |
|---|---|
| `security-audit.jsonl` | One segment slot |
| `security-audit.1.jsonl` ... `security-audit.4.jsonl` | Four additional segment slots |
| `security-audit.manifest.json` | Strict manifest and cross-segment anchor |
| `security-audit.jsonl.lock` | D5-B exclusive cross-process writer lock |
| `security-audit.manifest.<uuid>.tmp` | Temporary manifest during atomic replacement; an orphan is a recovery blocker |

The manifest's ordered `segments` array defines chronological order; filenames are reusable fixed slots, not a time ordering. The manifest may contain zero segments after all verified old segments have been pruned; its `anchorHash` remains the chain continuation point.

## 3. Manifest and integrity verification

Manifest format version 1 includes:

- monotonically increasing generation;
- `anchorHash`, initially 64 zeroes and later the terminal hash of the pruned prefix;
- ordered segment metadata: filename, byte size, record count, first previous hash, first record hash, terminal hash, oldest timestamp and newest timestamp;
- `manifestHash`, a SHA-256 digest of the strict manifest payload.

Before append, rotation or retention deletion, the writer holds the D5-B exclusive lock and:

1. validates the strict manifest schema and manifest digest;
2. rejects duplicate, missing, unreferenced or out-of-allowlist segment files;
3. rejects orphaned manifest temporary files;
4. batch-verifies the exact protected ACL of every referenced segment;
5. verifies each segment's regular-file/reparse-point state, exact byte size and newline-terminated JSONL structure;
6. validates every schema-v2 record and recomputes every record hash;
7. checks the first record's `previousHash` against the previous segment's terminal hash, or against `anchorHash` for the first retained segment;
8. recomputes and compares all manifest segment metadata.

The manifest digest is an unkeyed SHA-256 integrity check, not a digital signature or proof against a malicious actor able to rewrite all files and hashes. The chain is tamper-evident for accidental corruption and partial/isolated changes, not a keyed authenticity mechanism.

## 4. Append and rotation protocol

- Event fields are strictly validated before filesystem access.
- The prospective record size is calculated in UTF-8 bytes before any write. A record larger than the configured segment limit is rejected without a partial write.
- If the active segment has room, the writer appends and flushes the complete JSONL record, then atomically commits updated manifest metadata.
- If the record would exceed the active segment, the writer creates the next unused segment slot exclusively, flushes it, applies and reads back the protected ACL, commits an empty segment entry to the manifest, then appends the record and commits updated metadata.
- A successful append is reported only after both the segment record and corresponding manifest update have been flushed/verified.
- A write/flush/manifest failure poisons the writer instance. A record that reached disk but whose manifest commit failed is not reported as success; the manifest/segment mismatch blocks subsequent appends pending review.

The D5-B cross-process lock covers the full verify/append/rotate/prune/manifest transaction. No per-instance hash cache is trusted across processes.

## 5. Retention and deletion order

Retention is applied only to the oldest contiguous prefix of verified segments. A segment is eligible only when its newest event timestamp is strictly earlier than the 30-day cutoff and is not in the future relative to the injected/current clock. An empty non-final segment may be removed because it contains no audit event; the final empty segment is retained until a subsequent segment exists or a future append requires it to be reused.

Future timestamps, malformed records, invalid timestamps, clock rollback, manifest uncertainty, missing files or hash-chain problems never make evidence eligible for deletion.

Deletion order is intentionally conservative:

1. verify all segments and cross-segment chain under the lock;
2. compute the eligible oldest prefix and new anchor hash;
3. atomically commit the manifest with the new anchor and remaining segment list;
4. delete only the now-unreferenced expired files;
5. verify the remaining manifest/segments again.

If the process stops after step 3 but before deletion completes, old files remain as detectable unreferenced evidence. The next writer fails closed; it does not guess whether deletion completed. If the manifest update fails, no old segment is deleted.

When five segments exist and no oldest prefix is eligible, the append is rejected. The writer never deletes an unexpired segment or creates a sixth segment.

## 6. Crash and recovery behavior

- Segment created but not referenced by a committed manifest: orphaned segment, preserve and block.
- Manifest temporary file left by a crash: preserve and block.
- Manifest references a missing segment: preserve all remaining evidence and block.
- Record append interrupted before newline: preserve the incomplete tail and block.
- Record fully flushed but manifest update missing/stale: preserve both and block; no automatic reconciliation or replay.
- Retention manifest committed but file deletion interrupted: preserve orphaned files and block for manual review.
- Stale D5-B lock: preserve and require the existing manual stale-lock recovery procedure.

No automatic truncation, segment repair, stale-lock stealing or speculative recovery is introduced.

## 7. Legacy schema-v2 single-file disposition

If no manifest exists, the writer may adopt the existing `security-audit.jsonl` as the first segment only if it is a valid schema-v2 chain and no larger than 10 MiB. It then creates the initial manifest anchored at the zero hash.

An oversized legacy single-file audit is preserved and rejected. D5-C does not automatically split, rewrite or delete an oversized existing file because an interrupted multi-file migration could otherwise lose or ambiguously reorder evidence. No deployed production LocalAppData audit file was present/verified during this implementation; the active connected MCP does not instantiate this SecurityEngine audit writer.

## 8. Test coverage and evidence

`tests/audit-rotation.test.ts` uses Windows disposable temporary roots and an injected clock/small segment threshold to cover:

- exact byte-boundary arithmetic at 10 MiB minus one, exactly 10 MiB and one byte over;
- rotation before overflow and chain continuity after a new writer/process instance;
- 30-day retention, including the exact cutoff boundary;
- pruning only a verified expired prefix and preserving the cross-segment anchor;
- future timestamps/clock rollback preserving segments;
- five-segment cap when no data is eligible for deletion;
- missing segment, orphaned segment after interrupted rotation, orphaned manifest temporary file (including when the manifest itself is missing), and corrupt manifest;
- evidence preservation and fail-closed behavior.

Existing D5-A/D5-B strict-schema, ACL, cross-process-lock, append-failure and partial-tail tests remain applicable. The complete Windows check passed: TypeScript typecheck, 85 tests passed / 2 skipped across 10 passing files, production build and stdio MCP smoke. A separate post-change typecheck and the focused 9-test D5-C suite also passed.

## 9. Explicit limitations

- Retention is segment-granular, not per-record compaction: an expired event can remain in a segment that also contains a newer event until the whole segment becomes eligible. This is conservative (it never deletes a newer or unverifiable event) but is not a hard per-event 30-day deletion deadline. Exact per-record expiry would require a separately designed, crash-safe segment compaction/re-anchoring protocol.

- Retention is evaluated during audit writes. There is no background scheduler or Windows scheduled task. If the application remains idle, an expired segment can remain on disk until the next audit event triggers retention evaluation. A separate maintenance lifecycle would need its own design/authorization.
- Physical disk-full conditions and actual power-loss/kernel-write interruption were not simulated. The suite exercises bounded-size rejection, missing/corrupt/orphan states and interrupted-rotation recovery states using fixtures.
- The SHA-256 manifest digest is not keyed. It does not provide authenticity against a full rewrite by an actor with write access to all audit files.
- Windows directory-entry durability across sudden power loss is not claimed beyond the implemented flushed-file/atomic-rename ordering; any ambiguous state is detected and fails closed where observable.
- Oversized legacy single-file logs require a separate manual disposition; no migration is performed.
- No real `%LOCALAPPDATA%\ZoneMCP` root, real credentials, active Host, tunnel-client process or deployment was touched.

D5-C does not authorize D5-D, D6-A/B/C, new MCP tools, Windows capability activation, package publication, VS Code extension development or deployment.
