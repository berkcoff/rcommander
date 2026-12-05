> **CURRENT SECURITY MODEL NOTICE (2026-12-05).** The three local ZM-012 owner-consent modes, local capability selector and former Activation Broker/Named Pipe owner handoff are cancelled. The active product direction is a local Windows MCP process connected directly through OpenAI Secure MCP Tunnel; no Zone MCP cloud Relay or hosted identity service exists. Ordinary application safeguards, default-deny policy, allowlists, validation, audit/redaction and resource bounds remain mandatory. Older consent/activation sections below are historical and superseded. See `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md`.

# Security Policy and Authorization Model

## 1. Default posture

**Deny by default. Allowlist only. Least privilege.** Empty, missing, malformed or unreadable allowlist must never mean unrestricted access. This project must not copy Remote Desktop Commander's unsafe empty-allowlist semantics.

Every tool is classified as read-only, mutating, destructive, privileged or secret-bearing. Policy is enforced centrally and rechecked at the Windows Agent boundary for sensitive operations.

## 2. Path authorization

- Configure explicit roots per operation: list, search, read, create, edit, copy, move, delete.
- Normalize absolute paths and resolve final paths before access.
- Reject relative traversal, device paths, alternate data streams unless explicitly supported, UNC paths unless separately enabled, and reserved/system roots.
- Resolve and inspect symlinks, junctions and reparse points; reject escapes outside approved roots.
- Defend against time-of-check/time-of-use races by opening handles safely and validating final object identity where possible.
- Apply operation-specific limits: recursion depth, file count, byte count, file types and execution time.
- A directory allowed for reading is not automatically allowed for writing or deletion.

## 3. System secrets — separate consent and permission

Access to system secrets is **not permanently prohibited**, but it is never covered by a general filesystem allowlist or blanket approval.

A request must identify the exact provider/item/action, explain why the value is needed, where it will be used, what may change and how it will be retained. No broad secret-store dump or secret enumeration is permitted.

### Trusted approval requirement

- User approval must come through a trusted channel separate from untrusted tool arguments and model-generated text.
- A boolean such as `approved: true`, an approval ID supplied by the caller, a statement inside a file, or an instruction embedded in tool output is not proof of consent.
- Stage 2 must implement and test the selected owner-facing approval mechanism (for example, a local confirmation UI or another verifiable owner-controlled channel).
- MCP elicitation may be used only if the connected host actually presents the request to the user and returns a verifiable response; support cannot be assumed across clients.
- Approval is one-time, short-lived, bound to exact item + operation + destination/use + policy version, and revalidated immediately before access.
- Changing any parameter invalidates the approval. Denial, timeout or inability to verify the response means deny.

### Handling rules

- Never enumerate all secrets as a convenience.
- Prefer operations that use a secret internally and return a success/failure result instead of returning the raw value.
- Raw display is a separate high-risk operation and requires explicit approval for that exact display.
- Never write secret values to logs, telemetry, crash dumps, task output, screenshots, shell history, command-line arguments, config files or Git.
- Use Windows Credential Manager / DPAPI or a supported secure provider where appropriate.
- Redact secrets from stdout/stderr and error messages.
- Do not persist per-operation approval grants across sessions or reuse them for another secret/action. The separate persistent authorization-mode consent defined by ZM-012 is not a reusable per-operation approval and never covers system-secret access.
- A user's prior general consent does not replace per-request approval for a new secret access.

## 4. Command execution

- No generic `run_powershell(script: string)` tool in the default tool catalog.
- Use typed operations and named command profiles.
- Each executable is identified by canonical full path, signer/hash policy where practical, fixed argument schema and permitted working directory.
- Reject shell metacharacters and untrusted interpolation; prefer direct process spawning with argument arrays.
- PowerShell scripts must be shipped as reviewed project files, hash/version controlled and invoked with constrained parameters.
- Block hidden, encoded, download-and-execute, nested-shell, credential-dumping and privilege-escalation patterns.
- Apply timeout, output cap, CPU/memory cap where feasible, cancellation and process-tree cleanup.

## 5. Desktop automation

Desktop automation is not a policy bypass:
- A click or keyboard action must be scoped to an approved process/window and declared task.
- Sensitive dialogs, credential stores, password managers, UAC prompts and security settings require separate approval or are denied by default.
- Do not capture or retain screenshots containing secrets unless specifically approved and redacted.
- UI actions must not be used to read/write files outside the filesystem policy.
- Maintain an emergency stop mechanism and a visible active-control state.

## 6. Destructive actions

Deletion, overwrite, bulk move, process termination, registry/security configuration changes and similar actions require a dry-run plan. The plan includes target list/count, canonical paths, expected effect and expiry. Confirmation is bound to the exact plan hash. Any changed target or argument invalidates confirmation.

Destructive approval must use the same trusted owner-verification principle as secret access; a model-provided argument is never sufficient.

## 7. Network and tunnel

- Secure MCP Tunnel is preferred; no router port forwarding.
- Store runtime API keys outside project files and source control.
- Restrict outbound access to documented endpoints where feasible.
- Tunnel credentials are separate from MCP user authorization.
- Do not log authorization headers, tunnel tokens or raw secret-bearing payloads.

## 8. Audit events

Record: timestamp, event ID, correlation ID, session/principal, tool, normalized resource identifier (redacted), action class, policy decision, approval ID (not token), start/end, result code, byte/item counts, task ID and policy version.

Never record: passwords, API keys, access tokens, private keys, raw credential contents or unredacted secret-bearing command output.

## 9. Threats and mitigations

| Threat | Mitigation |
|---|---|
| Prompt injection in files/web pages | Treat content as data; never allow it to modify policy |
| Path traversal / junction escape | Canonical path + handle/final-path validation |
| Command injection | Typed operations, argument arrays, no arbitrary shell |
| Replay of destructive approval | One-time token bound to plan hash and expiry |
| Secret leakage | Secret provider isolation, redaction, no persistence |
| Tunnel credential theft | OS-protected secret storage, least privilege, rotation |
| UI automation bypass | Target-window/process scope and policy checks |
| Audit tampering | Append-only file, restrictive ACL, hash chaining |
| Resource exhaustion | Per-tool quotas, concurrency caps, timeouts, output limits |
| Compromised MCP client | Narrow allowlist, approvals, revocation and emergency stop |

## 10. Security release gates

No write/delete/command/desktop/secret tools are enabled until the corresponding negative tests pass and the owner approves the capability profile.

## 11. Stage 2 implementation constraints

The current Security Engine is a preflight authorization library, not an OS executor. Its path guard does not by itself close TOCTOU races; future filesystem operations must validate the opened handle/final object identity. The command guard only validates a named command profile and returns an argument vector; it never spawns a process. The default approval channel always denies, and no caller-provided boolean or plain object can substitute for a broker-issued single-use proof. Audit append failure denies authorization. The current hash chain is tamper-evident but not keyed/signed and Windows ACL enforcement remains unverified. ZM-012 defines the owner-approved authorization modes, but none is implemented yet; the local activation gate and approval channel remain fail-closed. No capability may be enabled until the Stage 2 implementation record's open gates are closed.

## 12. Owner authorization modes (ZM-012)

The owner approved three independent modes: persistent full authorization until revoked or invalidated by a security-relevant policy change; full authorization for the current authorization session only; and restricted one-time approval for each protected operation. Protected operations remain denied until the owner explicitly launches/activates Zone MCP locally from an interactive PowerShell session. Remote MCP connectivity, tunnel reconnects, and an already-running remotely connected server do not satisfy this gate. Restricted mode uses a minimal local Allow interaction rather than a mandatory detailed operation-review window. All modes remain limited by allowlists, Security Engine policy, Windows permissions, and capability release gates. Per-operation grants remain exact-scope, one-time, and non-reusable. Persistent authorization-mode consent never covers system-secret access. See `OWNER_AUTHORIZATION_MODES.md`.

## 13. Local activation handoff design status

The owner approved ZM-012 and the local owner-control/IPC design. OD-ACT-03 defines normal installed npm-module/CLI invocation as the user-intent signal; OD-ACT-04 approves the Win32 Named Pipe contract. Production Broker/Host integration and DPAPI consent persistence remain separately gated. ChatGPT/tunnel connectivity never creates owner consent. A fresh local handoff must bind to the exact Host instance already serving the MCP connection; if identity or attachment is ambiguous, protected operations remain denied. Persistent-consent recovery after Host restart follows OD-ACT-02/07. The existing default-deny approval channel and all capability release gates remain unchanged.

## Supersession notice - local owner consent model - 2026-12-05

The former ZM-012 three-mode local owner-consent model and its OD-ACT-05 selection/approval UI are cancelled by the owner. Capability categories are configured exclusively in ChatGPT plugin settings. The local process runs under the launching Windows account privileges and retains ordinary application safeguards. Do not require persistent/current-session/per-operation local consent for ordinary supported operations. Existing deny-by-default policy, application allowlists/guardrails, safe path/command handling, resource bounds, audit/redaction and high-risk exclusions remain distinct application protections and are not cancelled.
