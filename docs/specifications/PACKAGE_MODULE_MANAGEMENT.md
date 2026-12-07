# Package & Module Management — RCommander

**Status: INITIAL IMPLEMENTATION LOCALLY COMPLETE; 10 TOOLS REGISTERED IN LOCAL HOST; LIVE TUNNEL ACCEPTANCE PENDING.**

## 1. Owner-approved delivery order

1. Package & Module Management.
2. Stage 5 extension: Installed Tools Discovery.
3. Stage 7: Desktop Adapter.
4. Stage 6: Windows Launcher.

The existing Stage 5 Git and development workflow tools remain accepted. Installed Tools Discovery is a later Stage 5 extension and must not be folded into this package-management stage.

## 2. Supported adapters in the initial implementation

### npm / Node.js ecosystem

- Discover the active Node.js runtime and the installed npm CLI.
- Inspect project-local and user-global package trees.
- Install, remove and update explicitly named packages in project-local or user-global scope.
- Inspect outdated packages in either scope.
- Support production, development and optional project dependencies.
- Restrict package specifications to registry package names with optional version/range selectors. Arbitrary URLs, Git specs, local paths, flags and command fragments are rejected.
- Use the npm CLI bundled with the Host's active Node.js installation via direct node.exe npm-cli.js invocation. Do not depend on .cmd/.ps1 PATH resolution, which can select a different npm installation.
- Disable npm lifecycle scripts by default for install, remove and update. allowScripts=true is an explicit request to execute package lifecycle scripts under the Host Windows account.

### Chocolatey

- Discover Chocolatey and its executable/version.
- List locally installed Chocolatey packages.
- Install one exact package ID, optionally pinned to one version.
- Upgrade only an explicit list of package IDs; no upgrade-all operation.
- Uninstall one exact package ID.
- Do not pass arbitrary Chocolatey arguments, scripts, source overrides, checksum bypasses or force flags.
- Package scripts are part of Chocolatey's normal installation model and execute under the Host account; Windows ACL/UAC permissions remain authoritative.
- Chocolatey itself and its extension packages are protected from package mutations.
- Direct install/upgrade/uninstall of nodejs, nodejs-lts, nodejs.install and nodejs-lts.install is blocked while the Host is running from the standard active Node.js installation path. Safe Node runtime replacement requires a later Host lifecycle capability and must not be attempted by replacing the executable beneath a running Host.

### Other detected managers

winget, scoop, corepack, pnpm and yarn are detected when present, but remain discovery-only until their adapters receive their own tested command contracts. Their presence must not be represented as management support.

## 3. Tool inventory

1. package_manager_discover
2. npm_package_list
3. npm_package_install
4. npm_package_remove
5. npm_package_update
6. npm_package_outdated
7. choco_package_list
8. choco_package_install
9. choco_package_upgrade
10. choco_package_uninstall

## 4. Safety and execution contract

- Every operation runs as the Windows account running RCommander. No elevation, UAC bypass or privilege escalation.
- Strict typed schemas; reject unknown fields and malformed package IDs/specifications.
- npm local operations require one absolute project directory containing a valid package.json. Global npm operations use the configured user-global prefix.
- Package lists are explicit and bounded to 25 entries. No implicit install-all, update-all or uninstall-all.
- Package manager commands use direct process argument arrays with shell:false; no arbitrary command-line pass-through.
- npm lifecycle scripts are disabled unless allowScripts=true is supplied.
- Chocolatey package install scripts are inherent to Chocolatey and execute with the Host account's existing permissions.
- Input/output is bounded; operation deadline is at most 90 seconds. Child process tree termination is best-effort on cancellation/timeout.
- A timeout or disconnect after a mutation begins returns OUTCOME_UNKNOWN. Do not retry automatically; reconcile package state with a fresh list before any retry.
- No raw scripts, secrets or full command payloads are logged.
- Do not modify npm registry configuration, global Git configuration, credentials, PATH, Windows services, scheduled tasks or startup persistence as a side effect.

## 5. Current Windows environment observed during implementation

- Node.js: v26.13.1, active executable C:\Program Files\nodejs\node.exe.
- npm bundled with the active Node installation: 11.20.0. The discovery result reports this exact CLI path/version and separately exposes the npm launcher found on PATH.
- A separate user-global npm package 12.2.3 is present under %APPDATA%\npm\node_modules\npm. This creates PATH/launcher ambiguity; package-management tools intentionally invoke the bundled npm CLI by absolute path.
- Chocolatey: 2.7.3; locally installed packages are discoverable.
- winget, scoop, fnm, nvm, volta, corepack, pnpm and yarn were not found in the Host PATH at initial inspection.

## 6. Acceptance

- Unit tests cover package-spec/ID validation, rejection of command fragments and paths, project package inventory, manager discovery and protected package cases.
- SDK smoke must list the exact registered tool inventory and invoke all read-only discovery/list operations.
- Live tunnel acceptance must invoke all 10 tools after the ChatGPT connection refresh.
- Mutating npm acceptance must use a disposable temporary project, install a small registry package with lifecycle scripts disabled, verify the dependency/lockfile state, remove it, and verify cleanup.
- Chocolatey mutation acceptance must not install/uninstall arbitrary real system packages merely to demonstrate the adapter. Validate schema/guards and use a purpose-built disposable package fixture if one is available; otherwise mark real install/upgrade/uninstall transitions as not live-tested.
- Full typecheck, regression tests, build and MCP SDK smoke are required before live acceptance.

## 7. Initial implementation evidence (2026-12-06)

Implemented ten typed tools in src/package-management.ts and registered them in the local Host. Local validation passed: npm run typecheck; npm run build; package-management suite 9/9 including an opt-in registry integration that installed is-number@7.0.0 in a disposable project with lifecycle scripts disabled, updated it, removed it, verified package.json state and confirmed each mutation reached a confirmed-completed operation state; full regression 22 files passed, 2 skipped, 146 tests passed, 3 skipped, 0 failed (242.73 seconds) with --no-file-parallelism; 51-tool MCP SDK smoke passed, including package discovery/list and negative mutation guards. No Chocolatey install/upgrade/uninstall was run against real system packages. The currently running ChatGPT tunnel Host still reports the old 41-tool registry; live tunnel acceptance for the ten new tools awaits an authorized Host restart and connector schema refresh.
