# Audit of uncommitted working-tree artifacts

Date: 2026-12-05
Repository: `berkcoff/zone-mcp`
Audited branch/base: `main` / `593fbb7` (`origin/main`)
Status: **READ-ONLY AUDIT; NO UNTRACKED FILES MODIFIED, STAGED, DELETED OR COMMITTED**

## 1. Git baseline

At audit start:

- `HEAD`: `593fbb7 feat: add Windows CLI setup and simplify trust model`.
- `main...origin/main`: synchronized; no tracked modifications and no staged changes.
- All remaining working-tree entries were untracked and fell into four groups listed below.
- No commit or push was performed during this audit.

## 2. Untracked artifact inventory and findings

### 2.1 `references/desktop-commander/`

- 292 files, approximately 4,126,145 bytes (4.1 MB).
- Package metadata: `@wonderwhy-er/desktop-commander`, version `0.3.1`, MIT license, upstream repository URL `https://github.com/wonderwhy-er/DesktopCommanderMCP`.
- Contains README, LICENSE, logo/testimonial images, compiled `dist/` (273 files, about 3.2 MB), `vendor/telemetry-contract`, and a nested `node_modules` copy (4 files).
- The snapshot includes compiled Remote Device files (`device.js`, `device-authenticator.js`, `remote-channel.js`, etc.) but is not a full upstream source checkout. Its `src/remote-device/README.md` is absent.
- Inspection found a device authorization code flow using a PKCE S256 challenge, `/device/start` and `/device/poll` endpoints, device/session persistence, a Supabase Realtime channel, device registration/heartbeat, queued call delivery, and forwarding into the local MCP client process. It also contains telemetry/capture code and persists access/refresh tokens in a local JSON file. These are upstream implementation observations, not Zone MCP design approvals.
- The upstream snapshot does not provide a complete server-side implementation, infrastructure, deployment contract, or sufficient evidence to reproduce its full security model.
- A filename scan found no `.env`, `.pem`, `.key`, `.pfx`, `credentials` or `token`-named files in this reference tree. This was a targeted filename scan, not a cryptographic exhaustive secret scan.

**Disposition:** preserve as a local research reference. Do not copy its telemetry, Supabase dependency, plaintext credential persistence, device endpoints, compiled bundle, testimonials or UI assets into the Zone MCP package without separate license/security/product review. Do not add this entire directory to the Zone MCP production npm `files` allowlist or commit it as product source by default.

### 2.2 `experiments/t3-host-supervisor-prototype/`

Four untracked files, approximately 58 KB:

- `Run-T3-CLI-Integration-Test.mjs`
- `Run-T3-Production-Adapter-Test.ps1`
- `Run-T3-Prototype.ps1`
- `T3Supervisor.cs`

The CLI integration runner creates a disposable temporary root, copies the production PowerShell supervisor/native helper into a temporary adapter directory, removes the LocalAppData root guard only in that test copy, prepares protected temporary storage, and attempts `host start/status/stop`. Its `finally` block removes the temporary test root.

**Observed result:** rerun on Home-PC failed. Output showed `PRE_START_STATUS=STOPPED`, the child supervisor exited with code `0`, status remained `STOPPED`, and no rendezvous record was written (`NO_RENDEZVOUS`). The CLI then failed with `HOST_SUPERVISOR_UNAVAILABLE` / “exited before publishing a verified rendezvous record.” No test pass is claimed. The exact reason for the child exit code 0 was not established in this audit. The other two T3 runners were statically inspected but not accepted as passing production tests.

This experiment belongs to the superseded protected T3/Activation Broker direction. It is not a production-ready lifecycle component and must not be used as the basis for the new Remote Device lifecycle without a new design.

**Disposition:** preserve as historical evidence. Do not stage, repair, or run it as a production gate under the new direction. If later useful, archive it explicitly as superseded and retain the failing result.

### 2.3 `experiments/d3-named-pipe-prototype/Run-D3-Manual-LogonSession-Client.ps1`
### 2.4 `experiments/d3-named-pipe-prototype/Run-D3-Manual-LogonSession-Server.ps1`

Two untracked manual-test scripts.

- The server compiles a temporary client assembly into `%TEMP%`, prints `PIPE_NAME`, `INSTALLATION_ID`, `CLIENT_ASSEMBLY` and related context, then waits up to 180 seconds for a client connection.
- Its `finally` block deletes that temporary assembly when the server exits. The printed assembly path is valid only while the server is still running and waiting.
- The client requires named parameters `-AssemblyPath`, `-PipeName`, and `-InstallationId`.
- The previously pasted command was not a valid PowerShell invocation: arguments appeared before the `&` script invocation, `\` was used where PowerShell line continuation requires a backtick, and literal placeholder values were supplied. That command therefore did not invoke the client script.
- The manual check was intended to test whether a separate Windows logon session is denied by the Logon-SID-scoped pipe DACL. It is not evidence of a different Windows account test.

**Disposition:** preserve for traceability only. The entire D3 owner-activation design is superseded by the simplified local-agent model. Do not ask the user to run these scripts or continue D3 testing.

## 3. Tracked code that is now superseded

The prior commit `593fbb7` includes the CLI Host supervisor path and `scripts/zone-mcp-host-supervisor.ps1` / native helper. Those files are tracked, not part of the untracked inventory. They were implemented for the former long-lived HTTP Host / protected rendezvous direction. The current local HTTP endpoint is unauthenticated and must not be exposed through a relay. The new design prefers a Remote Device process with a local stdio MCP child; the supervisor code must be treated as diagnostic/historical until re-reviewed or replaced. Do not infer that a successful CLI test suite makes it suitable for the new remote architecture.

## 4. Safety and repository integrity

- No untracked artifact was modified, deleted, staged or committed during this audit.
- No force/reset/rebase/clean operation was run.
- No actual `%LOCALAPPDATA%\ZoneMCP` initialization was performed.
- No production Host, relay, OAuth flow, credential, ChatGPT connection or OS capability was started or enabled.
- No npm publication or GitHub push was performed.
- The earlier 67/67 test result pertains to the tracked code in commit `593fbb7`; it does not convert the T3 integration failure into a pass.

## 5. Final disposition table

| Artifact | Current status | Recommendation |
|---|---|---|
| `references/desktop-commander/` | Untracked research snapshot, v0.3.1 | Preserve locally; exclude from production package; do not commit wholesale |
| `experiments/t3-host-supervisor-prototype/` | Untracked; CLI integration test FAIL | Preserve historical; superseded; no further implementation |
| D3 manual client/server scripts | Untracked; manual invocation was malformed; test not completed | Preserve historical; do not run; D3 superseded |
| Tracked CLI Host supervisor | Already committed; former architecture | Diagnostic/historical only pending new lifecycle design |

No cleanup was performed because preservation is safer than guessing which research artifacts the owner wants removed. A separate owner instruction is needed before deleting or relocating any of these untracked directories.
