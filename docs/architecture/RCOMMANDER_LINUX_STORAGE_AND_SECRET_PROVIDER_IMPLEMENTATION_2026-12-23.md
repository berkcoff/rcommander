# Linux Storage and Secret Provider Implementation Status — 2026-12-23

## Scope and status

This document records the first implementation slice on `feature/ubuntu-cross-platform`. It does not declare the complete Linux port or the production Tunnel lifecycle ready.

### Implemented in source

- `src/storage/linux.ts`: Linux storage adapter selected through `src/storage/platform.ts`.
- `src/storage/platform.ts`: runtime dispatch between the existing Windows adapter and Linux adapter; Windows implementation remains in `src/storage/windows.ts`.
- `UserDataLocation`: optional platform, UID/GID and XDG path metadata; legacy Windows fields remain intact.
- XDG data root backs journal, managed state and data directories; the XDG config root backs protected config and managed config files.
- XDG base directories are created only when missing. Existing directories are not chmod'ed or repaired.
- Protected app directories require current effective UID/GID and exact mode `0700`; protected files require current effective UID/GID and exact mode `0600`.
- Existing unsafe ownership or permissions fail closed. Symbolic links in protected path components are rejected.
- Linux reads use `O_NOFOLLOW` and verify the opened file identity/mode. Atomic replacements sync file content and parent directory. Protected JSON creation uses an exclusive hard-link step on Linux to avoid overwriting a file that appears during creation.
- Journal and managed-file operations now use platform-dispatched storage security functions and native path joining.
- Legacy Windows data migration is not run on Linux.
- `src/secrets/contracts.ts`, `src/secrets/windows.ts`, `src/secrets/linux.ts`, and `src/secrets/index.ts` establish a shared Secret Provider interface. Windows Credential Manager reads retain the existing target format and PowerShell/CredRead behavior. Linux uses `secret-tool`, exact application/scope/target attributes, no shell, and stdin for secret writes.
- Linux Secret Service checks the user D-Bus session and default collection lock state through the Secret Service D-Bus API before secret operations. Missing bus, locked collection, missing executable, timeout and missing secret are distinct error states. There is no plaintext fallback.
- MCP Manager executable resolution, child environment construction, process inspection and process lifecycle have Linux branches. Linux child processes inherit only the explicitly selected safe environment variables plus configured environment and referenced secrets.
- Linux uninstall inventory recognizes the XDG data and config roots; process checks use `/proc`. External Linux launcher/profile cleanup is not yet implemented.
- Diagnostics now recognize the approved Ubuntu 26.04 LTS x86_64 baseline and report platform secret-store state rather than assuming Windows Credential Manager.

### Runtime evidence collected on the Ubuntu development machine

- Ubuntu 26.04.1 LTS, x86_64; Node.js 22.22.1.
- User D-Bus session bus is present.
- `org.freedesktop.secrets` is provided by GNOME Keyring.
- The default `login` collection was reported unlocked by the Secret Service `Locked` property.
- KDE Wallet was not active in this session, so KWallet runtime interoperability has not been exercised.
- `secret-tool` / package `libsecret-tools` is not installed. Consequently, the actual libsecret lookup/store/clear commands cannot yet be executed on this machine. The provider reports unavailable and fails closed rather than falling back to plaintext.

## Verification

- TypeScript typecheck passed after the initial platform/storage/provider/process integration.
- Focused Linux storage tests: 6/6 passed after GID, no-follow and directory-sync hardening.
- Focused Linux uninstall tests: 3/3 passed, including unknown config preservation and symlink/unsafe-mode rejection.
- Focused Secret Provider tests: 4/4 passed, including absent D-Bus, exact target allowlists and a simulated locked default collection.
- Focused Linux process tests: 2/2 passed for /proc inspection and launch/terminate/wait; Windows-only cases were skipped on Ubuntu.
- MCP Manager unit tests: 5/5 passed; MCP stdio integration tests: 3/3 passed, including child lifecycle and PID-reuse protection.
- Latest combined focused run: 19 passed, 2 platform-specific skipped. TypeScript typecheck passed.
- Windows-oriented tests/uninstall.test.ts is now skipped on non-Windows; its Linux counterpart is tests/linux-uninstall.test.ts.
- Full Linux test suite has not yet been rerun against this implementation.
- Windows runtime regression has not been run. Windows device was offline during this work. Existing Windows ACL/Credential Manager source was retained, but static retention is not a substitute for Windows execution tests.

## Known security boundaries and remaining work

- Node.js filesystem APIs used here do not provide a complete descriptor-relative `openat(2)` traversal contract. Path-component checks, final-component `O_NOFOLLOW`, ownership/mode checks and atomic rename/link reduce risk, but ancestor replacement TOCTOU cannot be claimed eliminated.
- Linux process identity uses boot ID plus `/proc/<pid>/stat` start ticks. Termination rechecks identity but does not use pidfd; a narrow PID race remains and must not be described as pidfd-grade protection.
- Install `libsecret-tools` in the Ubuntu test environment, then test a disposable non-production secret through store, lookup, presence and exact-attribute delete. Do not use real API keys for the acceptance test.
- Test locked collection and headless SSH with: (a) D-Bus absent, (b) D-Bus present but collection locked, (c) D-Bus present and unlocked. Secret-dependent operations must fail closed in the first two cases.
- Exercise KWallet as a Secret Service provider in an actual KDE session; no KWallet runtime evidence exists yet.
- Integrate Linux runtime secret retrieval with the Tunnel Client launcher and lifecycle; a Secret Provider alone does not make the Linux secure tunnel operational.
- Complete Linux uninstall ownership/allowlist review, launcher/install flow, startup and Host/Tunnel lifecycle, diagnostics capability probes, and CI Ubuntu/Windows matrix.
- Run full Ubuntu regression and a separate Windows 10 22H2+ regression before declaring cross-platform acceptance.

## Compatibility rule

The Windows adapter remains the Windows implementation. Linux support is added through runtime dispatch and shared contracts; no Windows ACL, Credential Manager target, data layout or migration behavior is intentionally replaced by this slice.


## Follow-up validation — 2026-12-23

- TypeScript typecheck: PASS.
- Production build: PASS.
- Full Ubuntu test suite: 36 files passed, 7 files skipped; 200 tests passed, 62 skipped, 0 failed.
- Full RCommander smoke test: PASS. Verified MCP registration, Linux system capability reporting, filesystem operations, Linux process lifecycle, Git/dev environment, npm/package-manager discovery, MCP Manager stdio configure/start/proxy/refresh/restart/stop/remove, Prompts & Skills CRUD/rendering, and clean Host SIGTERM shutdown.
- Windows-only PowerShell, desktop automation, resource/service, Chocolatey and Windows ACL tests are explicitly skipped or reported unsupported on Linux; they still require the Windows CI regression.
- Linux Secret Service live CRUD remains NOT VERIFIED because libsecret-tools/secret-tool is not installed yet. GNOME Keyring's default login collection was observed unlocked over the current D-Bus session.
- Tunnel Client Linux installer/runtime integration remains OPEN. The installed GitHub CLI is 2.46.0 and lacks the required attestation-verification command; the official GitHub CLI apt repository must be configured and a current CLI installed before release artifacts can be verified. No tunnel binary or runtime was installed or started.
