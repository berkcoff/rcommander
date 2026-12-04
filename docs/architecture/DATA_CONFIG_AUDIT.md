# Configuration, State and Audit

## 1. Configuration layout

Proposed files:
- `config/default.example.json`: safe sample with no enabled filesystem roots and no executable profiles.
- `config/local.json`: machine-specific non-secret settings; ignored by Git.
- `config/schema.ts`: versioned schema and validation.
- Secret references: Windows Credential Manager / DPAPI / protected environment injection; no literal secrets in JSON.

Missing or empty allowlist must resolve to **no access**, not unrestricted access.

## 2. Example configuration (illustrative, not active)

```json
{
  "schemaVersion": 1,
  "server": {
    "name": "zone-mcp",
    "transport": "stdio",
    "http": { "host": "127.0.0.1", "port": 0 }
  },
  "policy": {
    "defaultDecision": "deny",
    "profiles": [],
    "pathRules": [],
    "commandProfiles": [],
    "secretAccess": { "enabled": false, "approvalTtlSeconds": 60 }
  },
  "limits": {
    "maxConcurrentTasks": 3,
    "maxSearchResults": 500,
    "maxReadBytes": 1048576,
    "maxTaskOutputBytes": 262144
  },
  "audit": {
    "enabled": true,
    "directory": "./logs",
    "redactSecrets": true
  }
}
```

This example intentionally grants no roots or commands. It is not a production config.

## 3. State model

- Operation: one request, with operation ID and correlation ID.
- Approval: single-use, short-lived, bound to operation + normalized scope + policy version + plan hash.
- Task: durable metadata and safe output; secrets are never persisted.
- Policy version: increments on each configuration/policy update.
- Audit event: append-only record.

## 4. Audit JSONL

Each line is one structured event. Suggested fields: `schemaVersion`, `timestamp`, `eventId`, `correlationId`, `operationId`, `taskId`, `principal`, `toolName`, `resourceFingerprint`, `riskClass`, `decision`, `approvalId`, `policyVersion`, `durationMs`, `resultCode`, `itemCount`, `bytesRead`, `bytesWritten`.

Do not log raw file contents, secret values, auth headers, tokens, full environment, or unredacted process output. For path privacy, use configurable redaction or stable keyed fingerprints.

## 5. Retention and integrity

- Separate audit records from diagnostic logs.
- Restrict ACLs on logs and config to the user account.
- Rotate by size/time; retention policy configurable.
- Optional hash chain per rotated file; verify chain during diagnostics.
- Export only sanitized diagnostics.
- Never place logs, local config, tunnel credentials or machine identifiers in Git.

## 6. Concurrency and idempotency

Mutating operations require idempotency keys and operation state. A retry must return the original result or a conflict, not duplicate a side effect. For multi-file operations, use a manifest, preflight validation and per-item outcome reporting. Where atomicity is impossible, document partial completion and recovery behavior.

## 7. Stage 2 implementation status

The current implementation provides a strict schema loader, an in-memory immutable policy snapshot, a preflight path guard, command-profile validation (without execution), a deny-only default approval channel, a redacting JSONL audit writer with a SHA-256 hash chain, and standalone in-memory concurrency/rate limiters. It does not yet enforce Windows ACLs, handle-based TOCTOU protection, cross-process audit locking, retention/rotation or signed audit integrity. These are release gates, not assumed properties.