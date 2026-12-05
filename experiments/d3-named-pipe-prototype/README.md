# D3 isolated Named Pipe and T3 identity prototype

**Status: PARTIAL VALIDATION / D3 NOT ACCEPTED.** This remains an isolated Windows 10 experiment. It is not production IPC, Host, Broker, Launcher, activation state machine, Security Engine integration, or capability implementation.

Platform tested: the user's local Windows 10 Home-PC only. No Windows 11 or remote-PC compatibility claim.

## Run

From the repository root in local Windows PowerShell 5.1:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\experiments\d3-named-pipe-prototype\Run-D3-Prototype.ps1
```

The runner builds a temporary client assembly, runs the T3 rendezvous-record checks, then starts a **separate PowerShell client process** and runs the Named Pipe handshake and negative matrix. The temporary client assembly is removed after the run.

## Validated Named Pipe behavior

- `CreateNamedPipeW` with `PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED`.
- Byte-mode, blocking pipe with `PIPE_REJECT_REMOTE_CLIENTS`; one server instance.
- Pipe DACL read-back: protected DACL, one allow ACE scoped only to the current Logon SID. Measured mask is `0x00100083`.
- Client process uses `CreateFileW` and requests exactly `FILE_READ_DATA | FILE_WRITE_DATA | SYNCHRONIZE` (`0x00100003`), `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`, and `FILE_FLAG_OVERLAPPED`.
- The positive protocol client is a separate child PowerShell process with a distinct PID. The server verifies OS-observed client PID/session and impersonation-token User SID, Logon SID (`SE_GROUP_LOGON_ID`), TokenSessionId and raw `TokenStatistics.AuthenticationId` against the server's startup context.
- The separate client independently calls `GetNamedPipeServerProcessId`, reads the protected rendezvous record and verifies the server PID, process creation FILETIME and full image path against the live process.
- First-instance collision rejected; a second concurrent client receives `ERROR_PIPE_BUSY`.
- Same-machine remote UNC path `\\localhost\pipe\...` rejected with `ERROR_ACCESS_DENIED`. This is a local SMB redirector probe, not a second physical computer test.
- Positive cross-process same-logon handshake, duplicate challenge response rejection and single-use challenge consumption.
- Wrong nonce, challenge, installation ID, Host instance ID and generation are rejected. An expired challenge is rejected.
- Strict 16 KiB length-prefixed UTF-8 frames and exact property allowlists.
- End-to-end rejection of client disconnect before header, oversized length, malformed JSON, malformed UTF-8, unknown field, unknown protocol version, partial header, partial body and slow bytewise write.
- Stalled peer after a valid HELLO/challenge exchange: pending server read cancelled at approximately 3 seconds.
- No client connects: pending `ConnectNamedPipe` cancelled at approximately 3 seconds.
- Both server and client use per-operation `OVERLAPPED` structures/events. A monotonic 3-second deadline is shared across each attempt. Pending I/O is cancelled with `CancelIoEx`, then completion is drained with `GetOverlappedResult` before the event/OVERLAPPED memory is released.

## T3 rendezvous/process identity prototype

`D3T3Prototype.cs` creates a disposable rendezvous record under a unique temporary directory; it does not touch the real `%LOCALAPPDATA%` Zone MCP profile.

- Directory and record use protected DACLs with exactly three Full Control allow ACEs: current Windows account SID, SYSTEM and Builtin Administrators. This is deliberately separate from the Named Pipe DACL, which remains Logon-SID-only.
- The record is written to a unique same-directory temporary file, flushed, assigned its protected file DACL, then moved into place.
- Strict schema and 16 KiB read bound; record includes schema version, installation ID, Host instance ID, generation, pipe name, PID, process creation FILETIME, full process image path and record generation.
- The separate client checks the actual pipe server PID against the record, then opens the live process and compares PID, creation FILETIME and image path. PID alone is not trusted.
- Negative checks reject a stale creation identity, wrong expected account SID, substituted image path and a tampered record checksum.
- The checksum is an **unkeyed corruption-detection checksum**, not a MAC and not protection against malware running as the same Windows user. No DPAPI key, reusable IPC secret or credential is created.

This validates the narrow T3 identity dependency needed by D3 in a cross-process prototype. It does **not** implement or close the full T3 Host supervisor/singleton lifecycle, mutex ownership, production rendezvous location/atomic recovery, endpoint authentication, or stale-record replacement policy.

## DACL finding

The originally attempted DACL mask `0x00100003` (data read/write plus `SYNCHRONIZE`) was insufficient on this Windows 10 host: `CreateFileW` returned `ERROR_ACCESS_DENIED (5)`.

The smallest mask verified by the current experiment is `0x00100083`:
- `FILE_READ_DATA` (`0x1`)
- `FILE_WRITE_DATA` (`0x2`)
- `FILE_READ_ATTRIBUTES` (`0x80`)
- `SYNCHRONIZE` (`0x00100000`)

The additional `FILE_READ_ATTRIBUTES` bit was necessary for the tested `CreateFileW` client open. The client-requested access mask remains exactly `0x00100003`. The DACL does not grant `FILE_APPEND_DATA` / `FILE_CREATE_PIPE_INSTANCE` (`0x4`) or `FILE_GENERIC_WRITE`; it contains no broad principal ACEs.

## Why the timeout is not a product quota

The 3-second deadline is a local IPC reliability boundary. It prevents a stalled local peer from holding the activation channel indefinitely. It does not count ChatGPT requests, tool calls, files, users, devices, sessions or product usage. Zone MCP must not add daily/monthly/per-user/per-device operation quotas or proprietary cloud usage metering. External OpenAI/ChatGPT/Secure MCP Tunnel service limits remain outside Zone MCP's control.

## Remaining D3 blockers / untested cases

- Different Windows user: no second account was created and no second-account token test was run. The record DACL's account-SID scope was structurally checked, but this is not an OS-level different-user access test.
- Same account, different logon session: Windows reports two interactive logon sessions for `HOME-PC\\evgeny` in Terminal Services session 1 (AuthenticationId `0x3F1AF` for the D3 Host process and `0x3F1ED` for the Explorer process). Both observed tokens expose the same Logon SID `S-1-5-5-0-258352`. This means the Logon-SID DACL alone does not distinguish these two observed AuthenticationIds; the Host's exact `TokenStatistics.AuthenticationId` comparison is therefore essential. Automated creation of a child under the Explorer token was blocked (`CreateProcessWithTokenW` error 5; `CreateProcessAsUserW` error 1314 because the executor lacks the required assign-primary-token privilege). No child was launched and no privilege/system setting was changed. A manual cross-logon probe is provided by `Run-D3-Manual-LogonSession-Server.ps1` and `Run-D3-Manual-LogonSession-Client.ps1`; the first 30-second server window expired without a client connection, so the end-to-end result remains pending.
- Remote named-pipe rejection was tested through the same-machine `\\localhost\\pipe` UNC redirector only; no second physical computer was available for a remote-host test.
- Harness fault-injection seams force `ImpersonateNamedPipeClient` failure, token-query failure after impersonation, and a `RevertToSelf` reported failure (the real revert is still performed so the test thread is not left impersonating). Each path fails closed and the pipe is disconnected. These are controlled code-path injections, not naturally occurring OS API failures.
- Live Host/Broker crash, private-channel loss, actual Host restart, audit failure and remote MCP/Tunnel influence cannot be exercised because the production Host, Broker, supervisor, audit transition and Tunnel path do not exist. A stale generation is rejected by the isolated challenge validator, but this is not a live Host-restart test.
- No Windows 11, other Windows versions or remote-PC compatibility claim.
- No production source (`src/`), actual Local AppData, user account, system security setting, credential or persistent IPC secret was changed or created.

**D3 remains NOT ACCEPTED. D4 has not started.** Do not promote this prototype into production or enable any capability on the basis of these results.

### Additional restricted-token test and process-boundary clarification

A restricted token with the active Logon SID disabled was denied by the OS pipe DACL with `ERROR_ACCESS_DENIED`. This is a real OS access check for a token lacking the active Logon SID, but it is not a second logon session or a different Windows account.

The positive protocol client is now a separate PowerShell child process with a distinct PID. The earlier same-process-thread limitation recorded in the initial D3 progress notes is superseded by this cross-process implementation. The full runner passed three consecutive runs after this change.


### Manual second-logon-session probe

The automatic runner cannot create a process from the Explorer token in the Remote Desktop Commander executor context (`CreateProcessWithTokenW` returns `ERROR_ACCESS_DENIED`; `CreateProcessAsUserW` returns `ERROR_PRIVILEGE_NOT_HELD`). A manual probe is provided instead:

1. Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\experiments\\d3-named-pipe-prototype\\Run-D3-Manual-LogonSession-Server.ps1` in the Remote Desktop Commander context and keep it waiting.
2. In a separate PowerShell window launched directly from the Windows desktop/Explorer (not from the Remote Desktop Commander process), run the exact `Run-D3-Manual-LogonSession-Client.ps1` command printed by the server, using its `CLIENT_ASSEMBLY`, `PIPE_NAME` and `INSTALLATION_ID` values.
3. Expected secure result is client code 10 (pipe opened, then Host disconnected before challenge because the observed `AuthenticationId` differed), or code 0 (OS DACL denied the different Logon SID). If code 20, 21 or 22 appears, the test fails. The server independently reports the observed peer token and whether the mismatch was specifically `AuthenticationId`.

The manual server waits up to 180 seconds. A prior 30-second window expired without a client connection; that attempt is **NOT A TEST RESULT** and does not count as pass or fail.

## Architecture status - 2026-12-05

This prototype is retained as a historical experiment. The owner has cancelled the ZM-012 local consent modes and selected the Desktop Commander-style local-agent trust model. The production Named Pipe owner-activation handshake is no longer required. D3 is therefore superseded as a production gate (not accepted as a production security boundary), and D4 must not start for this design. Do not use this experiment as a prerequisite for the simplified relay architecture.
