# ZM-017 Stage 5 — Git and development workflows

**Status: BASE GIT/DEVELOPMENT WORKFLOWS LIVE ACCEPTED; Installed Tools Discovery extension deferred until after Package & Module Management.**

## 1. Owner-requested scope

Stage 5 adds dedicated, typed workflows for:
- repository discovery and Git working-tree status;
- unstaged and staged diff inspection;
- bounded commit history;
- branch listing, creation, switching and safe deletion;
- explicit staging, unstaging and commit creation;
- Node.js, npm, Git and other installed development-tool version discovery;
- listing project package scripts and running selected build/test/check scripts.

PowerShell remains the universal interface for commands and tools without a dedicated typed interface.

## 2. Git safety contract

- Every Git operation targets one explicitly supplied absolute repository path.
- Resolve and verify the repository root using Git; do not silently search parent folders for a different repository.
- Never use 'git add .', 'git add -A', implicit staging, force push, force reset, rebase, or destructive checkout/clean as convenience defaults.
- Staging requires a non-empty explicit list of repository-relative paths. Reject absolute paths, traversal, NUL/control characters and option-like path arguments; pass paths after '--'.
- Unstage requires an explicit path list and only updates the index.
- Commit creates a commit from the current index only. It must not stage files implicitly. Return the resulting commit ID and summary.
- Branch switching must fail if it would overwrite or discard local changes. No automatic stash.
- Branch deletion is non-force only and must reject the current branch and unmerged branches.
- Diff and log output are bounded; disable external diff/textconv and avoid executing repository-provided pagers.
- Report untracked paths separately; never read or stage their contents unless explicitly selected.
- Do not modify Git global configuration or credentials.

## 3. Development-tool contract

- Provide read-only versions/paths for Node.js, npm, Git and requested installed tools.
- Enumerate scripts from the target project's package.json without executing them.
- Run only an exact script name present in that package.json via npm run; pass arguments as a direct argument array after '--'.
- Use the requested project directory and verify package.json exists. Do not run package lifecycle scripts during discovery.
- Bound runtime and stdout/stderr; support cancellation and report non-zero exit codes.
- Do not install, upgrade, remove or globally configure packages as part of a script-run operation.
- PowerShell remains available for explicitly requested general-purpose development commands.

## 4. Initial tool set

Candidate dedicated tools:
- git_status
- git_diff
- git_log
- git_branch_list
- git_branch_create
- git_branch_switch
- git_branch_delete
- git_stage
- git_unstage
- git_commit
- dev_environment
- dev_project_scripts
- dev_run_script

Final schemas and output contracts are to be recorded in the module specification before implementation.

## 5. Acceptance

- Unit tests cover path validation, repo-root verification, output bounds, dirty-worktree protections, no-force branch deletion, explicit staging, commit-from-index-only behavior and npm script allowlisting.
- Integration tests use disposable temporary Git repositories and package.json fixtures; never use the RCommander repository as a destructive test fixture.
- Live tunnel acceptance lists all new tools and invokes read-only operations against a disposable repository/project.
- Mutating Git acceptance uses a disposable repository, explicit file paths, a temporary branch and a test commit; it verifies index/worktree preservation and cleanup.
- Development script acceptance runs harmless fixture scripts and verifies timeout/non-zero-exit behavior.
- Full typecheck, regression suite, build and MCP stdio smoke must pass before live deployment.

## 6. Current target repositories

The primary future development target is the user's Zone Stalker repository. Stage 5 must preserve all pre-existing untracked files and artifacts, use exact-path staging only, and never infer permission to commit or push merely from the ability to inspect or build the repository.


## 7. Initial implementation evidence (2026-12-06)

Implemented locally in src/development.ts and src/development-tools.ts: git_status, git_diff, git_log, git_branch_list, git_branch_create, git_branch_switch, git_branch_delete, git_stage, git_unstage, git_commit, dev_environment, dev_project_scripts and dev_run_script. The MCP registry and SDK smoke now expect 41 total tools. Windows integration tests use disposable temporary Git repositories and a temporary npm fixture project; they verify explicit path staging, index-only commits, branch lifecycle, path traversal rejection, npm script allowlisting and tool version discovery. Targeted Stage 5 suite passes 5/5; typecheck, build and 41-tool stdio smoke pass. Full regression: 21 files passed, 2 skipped; 138 tests passed, 2 skipped; 0 failed (232.35 seconds) using --no-file-parallelism. typecheck, build and 41-tool stdio smoke passed. The thirteen base tools were subsequently accepted through the live tunnel after the 41-tool registry refresh; the Installed Tools Discovery extension is deferred to the sequence recorded in section 8.

## 8. Owner execution-order clarification (2026-12-06)
The existing thirteen Git/development tools were accepted through the live ChatGPT Secure MCP Tunnel after the 41-tool registry refresh. The Installed Tools Discovery extension remains a separate future tranche, scheduled after Package & Module Management and before Stage 7. It will cover installed-tool discovery, versions, executable locations, availability and safe launch by explicit tool name; it will not install, update or remove tools/packages. See docs/ROADMAP.md for the current owner-approved order.
