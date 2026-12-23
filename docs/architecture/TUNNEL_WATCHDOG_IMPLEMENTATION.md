# Tunnel Watchdog — implementation record

**Branch:** `feature/tunnel-watchdog`
**Base:** `main` at `34a8e31dab6a56e9ae75424aa46180fa2e718134`
**Status:** Windows implementation in progress; production activation is not enabled.

## Goal

Provide a native RCommander-managed process that monitors the official OpenAI Secure MCP Tunnel and can recover a verified managed Tunnel Client after a confirmed failure. The watchdog is separate from the stdio MCP Host because the Host is a child owned by Tunnel Client and cannot reliably supervise its parent.

## Verified Tunnel Client 0.0.23 behavior

On 2026-12-23, the managed Windows Tunnel Client exposed:

- `GET http://127.0.0.1:8080/health` — HTTP 200, `live=true`, `ready=true`.
- `GET http://127.0.0.1:8080/health?details=true` — includes runtime lifecycle and the `control-plane` component.
- The observed healthy control-plane component reported `status=ok`, `state=polling`, a recent `last_success` timestamp and `consecutive_failures=0`.
- The existing `rcommander-tunnel.ps1 -Mode status` path verifies the managed PID, process creation time, executable path and profile identity.
- The existing doctor path verifies that the loopback health listener is owned by the managed Tunnel Client PID.
- Tunnel Client itself supervises its stdio MCP child. Its configured `mcp.stdio-failure-policy` defaults to internal child restart. RCommander Watchdog must not duplicate this child-level recovery.

These checks establish a usable local health signal. They do not prove that the ChatGPT UI or a particular ChatGPT conversation has a live tool catalog.

## Implemented TypeScript core

- `src/watchdog/contracts.ts` — shared state, configuration and adapter contracts.
- `src/watchdog/health.ts` — strict allowlisted parsing and evaluation of the Tunnel Client health payload.
- `src/watchdog/policy.ts` — failure threshold, rolling restart budget and backoff decisions.
- `src/watchdog/watchdog.ts` — single-flight monitor and recovery orchestration; logs state transitions rather than every polling interval.

Default policy is disabled until explicitly enabled:

- 30-second check interval.
- 5-second health/network probe timeout.
- Three consecutive actionable failures before restart.
- Three restarts per rolling 15-minute window.
- Backoff: 15, 30 and 60 seconds.
- No restart while outbound TCP connectivity to `api.openai.com:443` is unavailable or unknown.
- No restart when the managed process identity cannot be verified.
- Health evidence must include a fresh successful control-plane poll and a current health snapshot.

## Windows adapter and daemon

- `src/watchdog/windows-adapter.ts` probes outbound TCP connectivity, checks the managed process through the existing lifecycle script, verifies health-listener ownership, reads the local health endpoint and delegates restart to the existing lifecycle script.
- Restart reuses the established Tunnel Client lifecycle mutex and protected PID/profile identity checks; it does not kill an arbitrary process.
- `src/watchdog/manager.ts` manages the disabled-by-default config, daemon launch/status/stop and log reading.
- `src/watchdog/runner.ts` owns the detached user-process loop and singleton lock.
- Shutdown uses a nonce-bound stop request and waits for graceful exit. It does not signal an unverified PID.
- Logs contain only fixed event reasons and timestamps; no credentials, headers, command lines or health payloads are copied. Log paths reject symlinked files and directories.
- The daemon is a managed user process. No Windows service, scheduled task or login startup entry is created.

## CLI and diagnostics

- `rcommander watchdog status`
- `rcommander watchdog enable`
- `rcommander watchdog disable`
- `rcommander watchdog logs`

When enabled, `rcommander start` starts the daemon after the managed Tunnel Client starts. `rcommander stop` stops the daemon before stopping Tunnel Client; the enabled preference remains saved so the next explicit `rcommander start` starts it again. `rcommander restart` pauses the daemon around the existing tunnel lifecycle operation and then re-arms it.

`rcommander doctor` includes a read-only `watchdog.state` check. A disabled Watchdog is reported as ready-but-not-armed; an unknown or stale daemon identity is reported as not verified.

## Platform status

The core contracts, health evaluator, policy and orchestration are platform-neutral TypeScript. This branch is based on Windows `main` and currently contains the Windows adapter only. Linux adapter work must be integrated with the separately tested `feature/ubuntu-cross-platform` work without overwriting its detached test worktree or its six untracked launcher files. No Linux production tunnel has been started or tested as part of this work.

## Verification and safety

- Watchdog remains disabled by default.
- The production Tunnel Client was not restarted or reconfigured during implementation.
- No production Watchdog config, daemon, process, service or scheduled task was created.
- The production health endpoint was queried read-only at final verification: live and ready, control-plane `ok/polling`, zero consecutive failures.
- A separate temporary Windows profile/data-root test verified daemon launch, status (`RUNNING`) and graceful stop (`STOPPED`); the temporary test root was removed.
- TypeScript typecheck: PASS. Production build: PASS. `git diff --check`: PASS.
- `npm pack --dry-run --json` confirmed that `dist/watchdog/runner.js`, `dist/watchdog/manager.js`, `dist/watchdog/windows-adapter.js`, `scripts/rcommander-tunnel.ps1` and the updated setup guide are included in the package.
- Targeted Watchdog regression: **18 passed across 3 test files**. A later full `npm test` invocation returned an unknown tool outcome; no full-suite aggregate is claimed by this verification record.
- The separate `npm run smoke` command returned an unknown tool outcome and remains unverified.
- Real VPN-switch and tunnel-fault injection have not yet been performed. These remain required before enabling Watchdog in the production profile.

## Remaining work

1. Review and finish the Windows fault-injection regression using a fully isolated tunnel profile.
2. Integrate the Linux adapter after the cross-platform runtime branch is reconciled, then run Linux regression.
3. Re-run the smoke workflow and verify package installation from the generated package.
4. Only after owner review, consider enabling Watchdog in the production profile.

This implementation is maintained on the local feature branch; no remote push has been created.
