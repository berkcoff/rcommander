# GitHub security automation

The public `berkcoff/zone-mcp` repository uses GitHub-hosted checks on `main` and pull requests.

## Workflows

- **CI** (`.github/workflows/ci.yml`): Windows runners: Node.js 22, 24 and 26 run the full Vitest suite, typecheck, build, MCP SDK smoke and `npm audit --audit-level=high`; a separate Node.js 20 job verifies runtime compatibility with typecheck, build, smoke and audit. Vitest 5 requires Node.js 22.12 or newer.
- **CodeQL** (`.github/workflows/codeql.yml`): JavaScript/TypeScript code scanning on pushes, pull requests and a weekly schedule; uploads results to GitHub code scanning.
- **Dependency Review** (`.github/workflows/dependency-review.yml`): pull-request dependency diff; fails on high or critical severity.
- **Dependabot** (`.github/dependabot.yml`): weekly npm and GitHub Actions dependency update PRs; repository-level Dependabot security updates are enabled.

Workflows use least-privilege token permissions and require no repository secrets. Third-party actions use maintained major-version tags; Dependabot tracks their updates.

## Repository security settings

- Secret Scanning: enabled.
- Secret Scanning push protection: enabled.
- Dependabot security updates: enabled.
- Non-provider secret patterns: not enabled by the repository setting; do not claim coverage for those patterns.

## Interpreting results

A workflow being present is not evidence that it passed. After every push, inspect all workflow runs for the pushed commit, review failed job steps and logs, fix code or workflow defects, and repeat until the checks pass. CodeQL findings and secret-scanning alerts must be triaged; do not suppress a finding merely to obtain a green check. A local `npm audit` result is a snapshot and does not replace GitHub's scheduled checks.
