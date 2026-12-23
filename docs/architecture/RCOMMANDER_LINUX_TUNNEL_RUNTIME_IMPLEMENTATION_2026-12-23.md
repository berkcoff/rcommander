# RCommander Linux Tunnel Runtime implementation — 2026-12-23

## Status

**Linux TypeScript lifecycle adapter implemented and locally validated. Live runtime connection is pending local entry of the runtime API key.**

- Branch: `feature/ubuntu-cross-platform`.
- Target: Ubuntu 26.04.1 LTS x86_64.
- Tunnel Client: official `openai/tunnel-client v0.0.23`, installed under the managed RCommander components root.
- Windows implementation remains on the existing PowerShell adapter; no Windows path or Credential Manager implementation was replaced.
- User explicitly authorized using the existing tunnel ID from Ubuntu while Home-PC is Offline:
  - alias: `zonemcp`
  - tunnel ID: `tunnel_6b13f9ae3e6081919836cb8abe06efea`
- Offline status does not prove the Windows process exited. The same-ID connection is proceeding under the user's explicit direction; a duplicate runtime on Windows remains a residual possibility until Home-PC is reachable again.

## Implemented

- Added `src/tunnel/linux.ts` as the Linux implementation selected by the existing unified CLI.
- Linux lifecycle delegates to Tunnel Client's native `runtimes connect/status/stop` commands. No `nohup`, `disown`, shell backgrounding or second supervisor is introduced.
- Uses RCommander XDG locations:
  - profile: `$XDG_CONFIG_HOME/rcommander/tunnel-client/zone-mcp-local.yaml`
  - runtime state: `$XDG_STATE_HOME/rcommander/tunnel-client`
- The native generated profile uses Tunnel Client v0.0.23's JSON-compatible YAML schema:
  - `control_plane.tunnel_id`
  - `control_plane.api_key = env:CONTROL_PLANE_API_KEY`
  - `mcp.commands[0].command = node <RCommander dist/index.js>`
- The runtime key is read from Linux Secret Service only for the Tunnel Client process launch. The child environment is allowlisted; unrelated API keys and tokens are not inherited.
- Before launch, the adapter checks the installed executable and cloudflared hashes against the managed verification manifest, file ownership and private modes, and protected XDG storage.
- After connect, it verifies the generated profile, then requires `process_running=true`, `healthy=true`, and `ready=true` from native runtime status.
- Added `rcommander tunnel credential set`: a local TTY-only, no-echo, two-entry prompt. The key is stored at the exact existing target `ZoneMCP-OpenAI-Tunnel-RuntimeKey` in GNOME Keyring through the Secret Provider, then read back and compared. Existing credentials are not overwritten implicitly. No graphical input dialog is required.
- Updated diagnostics to recognize Tunnel Client v0.0.23's actual generated profile schema and to reject literal credentials, malformed tunnel IDs, wrong MCP commands, unsafe Linux owner/mode and oversized files.

## Validation

- Real GNOME Keyring Secret Service CRUD already passed earlier in this work: store, lookup/read-back, clear and absence check.
- Tunnel Client official release assets, SLSA attestations, SHA-256 checksum, embedded SPDX, ZIP paths/symlinks and installed executable hashes were verified before installation.
- Targeted CLI/secret/tunnel/profile tests passed.
- Latest Ubuntu `npm run check`: typecheck PASS; 39 test files passed, 7 skipped; 209 tests passed, 62 skipped; production build PASS; full MCP smoke PASS.
- Windows CI run `51246429354` passed all four jobs (Node 20/22/24/26) for parent commit `480b3ac`. The new Linux lifecycle changes still require a fresh Windows CI run after this commit.

## Current runtime state

Read-only `rcommander tunnel doctor` reports:

- Tunnel Client binary: READY.
- Secret Service: available.
- Runtime credential: ABSENT.
- Managed profile: NOT_CONFIGURED.
- Runtime alias: `zonemcp`.

Native `runtimes list` has no local alias yet; `rcommander tunnel status` reports `NOT_CONNECTED`. No Ubuntu runtime has been started. This is intentional: the API key is not available in the Ubuntu Secret Service yet.

## Next local action

From a real Ubuntu terminal in the repository, run:

```bash
cd ~/rcommander
node dist/cli.js tunnel credential set
```

The terminal will prompt twice with input hidden. Paste the runtime API key locally. Do not put it in ChatGPT, a command-line argument, environment file, profile, or log.

After the command reports successful Secret Service read-back, run `node dist/cli.js start` (or ask the connected assistant to start it). The adapter will connect the approved alias/tunnel and verify native runtime health/readiness. Windows remains untouched.
