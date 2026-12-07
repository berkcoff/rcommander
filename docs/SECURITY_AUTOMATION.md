# GitHub security automation

Repository: https://github.com/berkcoff/rcommander (public).

## Workflows

- CI (.github/workflows/ci.yml): Windows runners. Node.js 22, 24 and 26 run typecheck, the full Vitest suite, build, MCP SDK smoke and npm audit --audit-level=high. A separate Node.js 20 job verifies runtime compatibility with typecheck, build, smoke and audit. Vitest 5 requires Node.js 22.12 or newer, so the Node 20 job intentionally verifies runtime/build compatibility rather than running the Vitest suite.
- CodeQL (.github/workflows/codeql.yml): JavaScript/TypeScript code scanning on pushes, pull requests and a weekly schedule; uploads results to GitHub code scanning.
- Dependency Review (.github/workflows/dependency-review.yml): pull-request dependency diff; fails on high or critical severity.
- Dependabot (.github/dependabot.yml): weekly npm and GitHub Actions dependency update PRs; repository-level Dependabot security updates are enabled.

Every third-party action referenced by the workflows is pinned to a full immutable commit SHA. The trailing comments identify the upstream release tag. Dependabot tracks GitHub Actions updates; a changed SHA is reviewed as a dependency update rather than implicitly trusted through a moving major tag.

Workflow token permissions are least privilege:
- CI: contents: read.
- CodeQL: contents: read, security-events: write, actions: read.
- Dependency Review: contents: read.
- Repository default workflow token permission: read.
- Workflows are not allowed to approve pull requests.

## Repository security settings

Verified through GitHub repository settings/API on 2026-12-06:

- Secret Scanning: enabled.
- Secret Scanning push protection: enabled.
- Dependabot security updates: enabled.
- Non-provider secret patterns: disabled; do not claim coverage for those patterns.
- Secret validity checks: disabled.
- GitHub Actions: enabled; repository policy currently allows all actions and reusable workflows. Workflow files themselves use SHA-pinned actions, but the repository-wide allowlist is not restricted.
- Default workflow token permissions: read.
- Open Code Scanning alerts: 0.
- Open Dependabot alerts: 0.
- Open Secret Scanning alerts: 0.
- Local npm audit after adding the pinned Undici dependency for DNS-pinned Streamable HTTP: 0 vulnerabilities.

The repository-wide Actions allowlist remains a hardening opportunity. Do not claim that unlisted third-party actions are blocked at the repository setting level.

## Local verification record — 2026-12-06

- npm run typecheck: PASS.
- npm run build: PASS.
- npm audit --audit-level=low: PASS, 0 vulnerabilities.
- Full regression: 30 test files passed, 3 skipped; 182 tests passed, 6 skipped, 0 failed.
- MCP SDK smoke: PASS; 83 native tools registered. The smoke configured, started, discovered, invoked, refreshed, restarted, stopped, disabled and removed a temporary stdio upstream; it also created, enabled, rendered through all four adapters and deleted temporary prompt/Skill records. Host SIGTERM shutdown was clean.
- Opt-in third-party integration tests: Sequential Thinking, Context7 and Serena each passed local discovery and representative namespaced tool invocation. No packages were installed by these tests.

## Interpreting GitHub results

A workflow being present is not evidence that it passed. After every push, inspect all workflow runs for the pushed commit, review failed job steps and logs, fix code or workflow defects, and repeat until the checks pass. CodeQL findings, Dependabot alerts and secret-scanning alerts must be triaged; do not suppress a finding merely to obtain a green check. A local npm audit result is a snapshot and does not replace GitHub's scheduled checks.
