# Module Specifications

## 1. Server / MCP adapter
Owns MCP SDK v2 initialization, tool/resource registration, transport lifecycle and protocol error mapping. No OS access. Must support a local stdio profile for development and Streamable HTTP for private remote access. The server factory should be reusable by tests and multiple transports.

## 2. Security Engine
Submodules:
- `policy-engine`: deterministic allow/deny/approval decision.
- `allowlist`: versioned capability and resource profiles.
- `path-guard`: canonical path and final object validation.
- `command-guard`: executable/profile/argument validation.
- `approval-broker`: short-lived, single-use, scope-bound grants.
- `redaction`: secrets and personal-data masking.
- `audit`: append-only events and integrity metadata.

Security Engine is a mandatory dependency of every module. No module may implement its own weaker authorization path.

## 3. Filesystem
Responsibilities: list, search, read, create, patch, copy, move, delete, metadata, hash and diff. Enforce separate read/write/delete roots and file-size/result limits. Use atomic write/replace where safe; verify expected hash before edits. Batch operations use a manifest and dry-run.

## 4. Command Engine
Executes named command profiles, not arbitrary shell. Profile contains executable path, fixed argument schema, working directory scope, environment allowlist, timeout, output cap and risk class. Child processes run without elevation. All output passes through redaction.

## 5. Process Manager
Lists approved process metadata and identifies processes by PID plus creation time to prevent PID reuse mistakes. Termination requires exact target, dry-run and approval. Protect critical/system/security processes and current Zone MCP/tunnel processes.

## 6. Task Manager
Task lifecycle: queued → running → completed/failed/cancelled/interrupted. Each task has owner, operation ID, progress, timestamps, bounded output, cancellation capability and expiry. Persist metadata, not secrets. Idempotency keys prevent duplicate side effects.

## 7. Windows Manager
Enumerates and controls approved top-level windows through Windows APIs/UI Automation. Window actions must validate process identity and target handle before execution. Do not silently close unsaved work.

## 8. Desktop Automation
Separate screenshot, keyboard, mouse and UIA adapters. Every action is tied to an approved process/window and a task. Use coordinate scaling/DPI awareness and verify foreground window before input. Sensitive UI surfaces require separate approval or denial.

## 9. Git Manager
Read operations first: status, diff, log, branch list. Mutations are explicit and path-scoped. Stage exact files only. Protect untracked artifacts and user modifications. No force operations in standard capability profiles.

## 10. Windows Agent
A narrow local adapter, initially an in-process module or child process under the same standard user. IPC contract is versioned and typed. It validates payload size, operation type and policy context; it cannot accept raw PowerShell code. Service isolation can be evaluated later, only if required.

## 11. Config subsystem
Loads versioned JSON, validates schema and rejects unsafe defaults. Missing allowlist means no capability. Config reload is atomic; every policy change increments a version and is audited. Secrets are referenced by secure provider handles, never literal values.

## 12. Observability
Health checks, structured logs, task metrics and audit events. Diagnostics must be safe to share and must not include environment dumps, tokens, private file contents or unredacted command output.
