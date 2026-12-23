# RCommander Windows + Ubuntu cross-platform source audit

**Audit date:** 2026-12-23
**Repository:** berkcoff/rcommander
**Branch / baseline:** main / 1f405927951d67641d9a1b80ac494bd5c845e40f
**Initial Git state:** clean; main...origin/main
**Scope:** read-only source, script, package, test and architecture-document inspection. No source, test, dependency, runtime configuration or generated build files were intentionally changed.

## 1. Executive conclusion

**Current code is Windows-first and is not yet a cross-platform Windows + Ubuntu implementation.** Ubuntu can install the project dependencies, typecheck and compile the TypeScript output, but important product workflows remain directly coupled to Windows APIs, paths, executables, storage security and launch scripts.

The current state should be described as:
- Shared TypeScript/Node.js codebase: FACT.
- Build/typecheck on Ubuntu: previously verified PASS in this Ubuntu environment.
- Full RCommander product operation on Ubuntu: NOT VERIFIED; known blockers exist.
- Windows product operation: existing Windows implementation and historical Windows acceptance evidence; not re-executed as part of this read-only audit.
- macOS: OUT OF SCOPE / DEFERRED.

A Linux build is not evidence that the CLI, Host lifecycle, protected storage, MCP Manager, tunnel integration or Windows-specific tools work on Linux.

## 2. Confirmed blockers

### B1 — Protected storage is Windows-only (critical)

Evidence:
- src/storage/windows.ts:188-212: selects Windows PowerShell, rejects non-win32, and executes Windows ACL APIs.
- src/storage/windows.ts:215-237: legacy copy uses robocopy.exe.
- src/storage/windows.ts:240-286: path/reparse-point and known-folder handling is Windows-specific.
- src/storage/secure-json.ts:19,74-76: uses path.win32.join and Windows ACL verification.
- src/storage/managed-files.ts:37-50: relies on USERPROFILE, path.win32, and Windows reserved-name rules.
- src/storage/uninstall.ts:52-57,87-90,137-171: Windows launcher paths, tasklist.exe, PowerShell and Credential Manager.

Impact: core configuration, managed Prompts/Skills, protected storage initialization, storage diagnostics and uninstall are not ready for Ubuntu. Linux permission bits/ownership are not a drop-in substitute for the existing Windows ACL model; the Linux security contract must be designed and tested first.

### B2 — CLI startup and Tunnel Client lifecycle are Windows-specific (critical)

Evidence:
- src/cli.ts:78-81: Tunnel Client commands are dispatched through powershell.exe and rcommander-tunnel.ps1.
- src/cli.ts:151: setup guidance explicitly refers to a local PowerShell window.
- src/cli.ts:165: output describes Windows ACL/UAC.
- src/host/supervisor.ts:80-81,165-167,240-258,288-316: Windows absolute paths, PowerShell supervisor, Windows-only platform guard and Windows process supervision.
- scripts/rcommander-tunnel.ps1: Windows PowerShell implementation.
- scripts/rcommander-host-supervisor.ps1 and scripts/RCommanderSupervisorNative.cs: Windows-specific supervisor implementation.
- scripts/rcommander-tunnel.ps1:206-212,624-680,723-778: hard-coded windows-amd64 Tunnel Client artifact and .exe names.

Impact: the existing production start/stop/restart path cannot be assumed to run on Ubuntu. The actual Secure MCP Tunnel Client's Linux availability, artifact provenance, profile format and lifecycle compatibility remain unverified and are a separate blocking dependency.

### B3 — MCP stdio executable validation is Windows-bound (critical)

Evidence:
- src/mcp-manager.ts:216-229: executable discovery uses where.exe; accepted executable must have .exe extension.
- src/mcp-manager.ts:260-269: upstream credential resolution is Windows Credential Manager via PowerShell.
- src/mcp-manager.ts:291-292,335-343: command/cwd validation and stdio transport creation depend on the Windows executable resolver.

Impact: a normal Linux MCP server executable (for example, an absolute POSIX path without .exe) is rejected. This blocks one of RCommander's core user workflows: starting local stdio MCP servers on Ubuntu. Credential references also have no Linux provider.

### B4 — Security path/config model is Windows-specific (critical)

Evidence:
- src/security/path-guard.ts:16-17,22,39-52,69-84: path containment and canonicalization use path.win32.
- src/security/config.ts:5-10,59,65-66: security configuration schemas require Windows absolute paths.
- src/security/command-guard.ts:11-28,72-73: command profiles use Windows path validation and normalization.
- src/security/audit.ts:154: audit file path uses path.win32.join.
- src/storage/secure-json.ts: ACL checks are part of protected configuration read/write, not an optional decoration.

Impact: simply replacing path.win32 with path is unsafe. The path model, symlink handling, ownership/permissions and TOCTOU defenses must be specified per OS and covered by adversarial tests.

### B5 — Per-user launcher postinstall is PowerShell-only (high)

Evidence:
- package.json:16: npm postinstall runs scripts/install-user-launcher.mjs.
- scripts/install-user-launcher.mjs:8-9,31-48: creates a Start-RCommander.ps1 launcher invoking the CLI.
- scripts/install-user-launcher.mjs:102: uses USERPROFILE || homedir() for the target profile.
- scripts/install-user-launcher.mjs:181-190: reports creation of a PowerShell launcher.

Impact: on Linux, the script can still enter the global-install path and create a PowerShell file under the POSIX home directory. That is not a usable POSIX launcher and violates the intended transparent OS selection. Postinstall must become platform-aware and safe/idempotent for both environments.

### B6 — Process, resource, desktop and package-management tools are Windows-only (high)

Evidence:
- src/powershell.ts:8-12: PowerShell execution explicitly rejects non-Windows.
- src/processes.ts:30-41,140-153,196-199: Windows process inventory, .exe validation and taskkill.exe.
- src/resources.ts:12-24: Windows-only resource/system implementation via PowerShell.
- src/desktop.ts:88-91,116-123: Windows-only desktop automation through PowerShell/.NET/Win32 APIs.
- src/package-management.ts:19,118,141-176,240-300: Windows-only guard, taskkill.exe, where.exe, Chocolatey and Windows package-manager discovery.

Impact: some tools may legitimately remain platform-specific, but they must be classified as capability-specific and reported accurately. Core MCP/CLI operation must not fail merely because a Windows-only optional tool is unavailable. Linux alternatives or explicit unsupported-capability responses are needed.

## 3. Partial portability and positive evidence

- The project is TypeScript/Node.js ESM with NodeNext resolution (tsconfig.json); the shared codebase can be compiled on Ubuntu.
- The CLI entry declares a Node shebang (src/cli.ts:1).
- Several modules already use native Node APIs and process.execPath, and MCP stdio transport construction is based on the MCP SDK rather than a Windows-only protocol.
- src/filesystem.ts contains a platform branch for path behavior, but this is isolated behavior, not a central platform abstraction.
- src/cli.ts:266 contains a platform-dependent branch, but no central runtime platform/capability service was found in the inspected source.
- The lockfile contains Linux and Windows optional native package variants (including Rolldown and Lightning CSS bindings). This is positive packaging evidence, not proof that all runtime paths are portable.
- Tests use POSIX-compatible temporary file/process APIs in places, but several live integration tests are explicitly gated to Windows.

## 4. Test coverage gap

Windows-gated integration coverage includes:
- tests/processes.test.ts:14,23;
- tests/resources.test.ts:18,71,85,104;
- tests/package-management.test.ts:53,75,81,86,97;
- tests/development.test.ts:38,52,69,89.

These tests are skipped on Ubuntu rather than replaced by Linux-native acceptance tests. The current suite therefore cannot establish Linux behavior for process management, system resources, package management or development workflows.

The Ubuntu test run was repeated on 2026-12-23: **22 test files passed, 10 failed, 6 skipped (38 total); 153 tests passed, 35 failed, 49 skipped (237 total)**. This reproduces the previously observed aggregate result. The failed suite import in tests/managed-files.test.ts is caused by resolveUserDataLocation reaching src/storage/windows.ts and rejecting non-Windows at line 189. Many audit/security tests similarly fail before exercising their intended behavior because the test setup relies on Windows protected storage/ACL APIs. Other failures include Windows path-guard expectations (for example, tests/security.test.ts expects OUTSIDE_ROOT but receives PATH_UNRESOLVABLE under POSIX paths) and uninstall tests that assume Windows launcher/profile/credential behavior. These are primarily evidence of missing Linux test adapters/fixtures and Windows-bound production assumptions, not evidence that the underlying Windows implementation has regressed. The 35 failures must not be reported as 35 independent application defects; a later port must add Linux-native test fixtures and classify tests as shared-core, platform-adapter or Windows-only.

## 5. Architectural findings

1. No central OS/architecture detector or capability registry was found in the inspected source. Platform checks and Windows assumptions are distributed across domain modules.
2. The current storage module is not an adapter behind a neutral interface; the exported storage surface directly imports Windows implementation functions.
3. MCP Manager command resolution and secret lookup combine domain behavior with Windows executable discovery and Credential Manager.
4. CLI lifecycle is coupled to a PowerShell script and Windows supervisor.
5. Windows-specific tools are registered as part of the product tool surface; platform-aware registration or explicit capability-unavailable behavior needs a deliberate contract.
6. The current package postinstall has no OS-specific launcher selection.
7. Secure MCP Tunnel Linux support is not established by this source audit. Do not infer it from the Node.js Host build.
8. Existing docs/specifications are heavily Windows-specific. The new cross-platform requirement must be treated as the current platform direction, while historical Windows implementation details remain factual descriptions until their respective migrations are implemented.

## 6. Recommended implementation order (proposal, not source authorization)

1. Define and test the platform descriptor and capability contracts.
2. Define Linux security/storage guarantees equivalent to the required Windows guarantees; select the secret provider only after verifying availability and threat model.
3. Introduce neutral path, storage and secret-provider interfaces; preserve the current Windows implementation behind its adapter.
4. Port CLI launcher/bootstrap and Host lifecycle to Ubuntu.
5. Make MCP Manager executable discovery and child-process lifecycle POSIX-aware; add Linux credential provider.
6. Port the Secure MCP Tunnel Client lifecycle only after official Linux artifact and profile support are verified.
7. Classify each Windows-only tool: implement a Linux adapter, expose a capability-unavailable result, or explicitly mark it Windows-only.
8. Add Ubuntu integration/acceptance tests and retain Windows regression.
9. Update user documentation and support matrix only after both platforms pass the same core workflow.

## 7. Not verified / open questions

- Exact Windows versions to support alongside Ubuntu 26.04.1.
- Secure MCP Tunnel Client official Linux release, architecture matrix, provenance and lifecycle contract.
- Linux secret-storage backend and behavior on headless systems.
- Whether systemd user services are needed; no such requirement is approved yet.
- Desktop automation behavior across Wayland/X11 and headless Ubuntu.
- Linux process identity/termination guarantees and whether current optional native dependencies cover the needed behavior.
- Whether the current Node.js floor >=20 remains suitable for the eventual Linux release matrix.
- Whether package distribution remains npm-only or adds DEB/RPM/AppImage; no installer format is selected.

## 8. Audit boundary and repository safety

The initial baseline was main at 1f405927951d67641d9a1b80ac494bd5c845e40f, with a clean working tree. This audit was performed against that baseline. No source files, tests, package files, lockfiles, runtime configuration or generated output were intentionally modified.

This report is a source-level audit, not a complete security audit, Linux acceptance report or Windows re-certification.
