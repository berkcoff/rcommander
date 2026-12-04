# MCP Tool Catalog (proposed contract)

Tool names and schemas are provisional until implementation. The catalog is deliberately grouped by capability; do not create an oversized collection of near-duplicate tools. All tools return structured data with stable error codes and correlation IDs.

## Common contract

Common fields where applicable: `requestId`, `dryRun`, `scopeProfile`, `expectedVersion`, `approvalId`. The server derives the principal and policy context; clients cannot self-assert their permissions.

Standard errors: `INVALID_ARGUMENT`, `NOT_FOUND`, `OUT_OF_SCOPE`, `POLICY_DENIED`, `APPROVAL_REQUIRED`, `APPROVAL_EXPIRED`, `CONFLICT`, `LIMIT_EXCEEDED`, `TIMEOUT`, `CANCELLED`, `AGENT_UNAVAILABLE`, `INTERNAL_ERROR`.

## System / discovery
- `system_info`: OS, runtime, Zone MCP version, enabled capabilities and health; no secrets or sensitive environment variables.
- `capability_status`: active policy profile, available modules and disabled capabilities.
- `get_operation_status`: retrieve a previous operation by opaque operation ID, subject to ownership and retention policy.

## Filesystem
- `list_directory`: list children under an authorized root; bounded depth/page size.
- `search_files`: search by name/type/content within authorized roots; bounded results and time.
- `get_file_info`: metadata, timestamps, size and safe attributes.
- `read_file`: bounded text/binary read; encoding and byte limits.
- `write_file`: create or replace only within write allowlist; default create-new; overwrite requires dry-run and approval.
- `edit_file`: patch with expected hash/version; fail on concurrent modification.
- `copy_file`, `move_file`: explicit source and destination scopes; plan before batch operations.
- `delete_file`: dry-run first; exact targets and approval required.
- `compare_files`: hashes and bounded textual diff.
- `find_duplicates`: hash-based duplicate report; no deletion in same call.

## Commands
- `list_command_profiles`: describe preconfigured command actions and constraints.
- `run_command_profile`: execute a named, typed profile with validated arguments; no arbitrary script field.
- `get_command_result`: retrieve exit code and redacted bounded stdout/stderr.
- `cancel_command`: cancel a running process tree where supported.

## Processes and tasks
- `list_processes`: allowlisted process metadata; sensitive command-line fields omitted/redacted.
- `get_process_info`: details for a process the caller is allowed to inspect.
- `request_process_termination`: plan and approval for exact PID + start-time identity.
- `start_task`: launch an approved long-running workflow; returns task ID.
- `get_task_status`, `get_task_output`, `stop_task`: status, bounded output and cancellation.
- `list_tasks`: only tasks owned by the active user/session or explicitly shared.

## Desktop / windows
- `list_windows`: approved visible windows and safe metadata.
- `get_active_window`: foreground window metadata.
- `get_screenshot`: screenshot only from approved display/window; default redact sensitive regions where possible.
- `click_mouse`, `move_mouse`, `scroll_mouse`: coordinate actions scoped to approved window/task.
- `type_text`, `press_key`: input actions with explicit target window and safety restrictions.
- `window_action`: minimize, maximize, restore, move, resize or close an approved window.

## Git / project workflows
- `get_git_status`, `get_git_diff`, `get_git_log`, `list_git_branches`.
- `run_project_checks`: run configured lint/test/build profiles.
- `git_stage_paths`: exact path list only; never implicit add-all.
- No default tools for force push, hard reset, destructive rebase, or deleting untracked files.

## Secret access (separate protected capability)
- `request_secret_access`: request purpose-bound approval for one named item/provider/action; does not return the value.
- `use_approved_secret`: use a short-lived secret handle for a narrowly defined operation; avoid exposing the value.
- `revoke_secret_grant`: revoke an active grant.
Secret tools are disabled until a provider, approval UX, redaction and threat tests are implemented.

## Tool implementation requirements

Every tool must define: purpose, input schema, output schema, risk class, policy action, approval requirements, limits, timeout, cancellation behavior, audit fields, stable error codes and at least one positive and negative test. Tool descriptions are not a security boundary.
