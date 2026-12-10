# Contributing to RCommander

Thank you for your interest in RCommander.

RCommander is currently a one-person-maintained project. External
contributions are welcome for review, but submitting a pull request does
not guarantee acceptance, merge, or release.

## Project scope and license

RCommander-owned code in this repository is made available under the
[RCommander Noncommercial Community License](LICENSE). This is a
source-available, noncommercial license, not an OSI-approved Open Source
license.

Contributions must be compatible with that license and with the
project's noncommercial scope. Do not submit work intended for a
commercial product, employer, business, or client use. The project
maintainer may decline contributions that create licensing, security,
maintenance, or scope concerns.

Third-party components remain under their own licenses. Review
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and do not copy code,
documentation, assets, or other material from a third-party project
unless its license permits the intended use and all notice obligations
can be met.

## Before opening a pull request

1. Open an issue or discussion for substantial changes before investing
   in implementation.
2. Keep changes focused and explain the problem they solve.
3. Do not include secrets, personal data, machine-specific paths,
   credentials, generated user state, or unrelated artifacts.
4. Do not add dependencies without explaining why they are needed and
   documenting their license.
5. Do not introduce OpenAI/ChatGPT branding or imply endorsement.
6. Do not include Sign-in with ChatGPT DevKit code or modified DevKit
   material unless the maintainer has approved the exact revision and
   the separate DevKit license requirements have been reviewed.

## Required contribution agreement

Before a pull request can be merged, each external contributor must
accept the terms in [CLA.md](CLA.md). The maintainer does not need to
sign a CLA for their own work. The CLA preserves contributor ownership
and grants the project maintainer the rights needed to maintain and
distribute accepted contributions under the project license.

A pull request may be closed without merging if the contributor has
not accepted the CLA or cannot establish the right to submit the work.

## Development workflow

Use the Node.js version required by the current package.json and
README. Install dependencies with npm, then run:

    npm run typecheck
    npm test
    npm run build
    npm run smoke

For the complete local validation sequence:

    npm run check

Before submitting:

- ensure all relevant tests pass;
- add or update tests for behavior changes;
- update documentation when commands, interfaces, security boundaries,
  or supported behavior change;
- inspect the diff and avoid unrelated formatting churn;
- describe any tests that could not be run.

## Security issues

Do not report exploitable vulnerabilities in public issues. Follow
[SECURITY.md](SECURITY.md) and use GitHub's private vulnerability
reporting / Security Advisories.

## Review and merge

The project maintainer performs final review and decides whether a
change is in scope, safe, maintainable, and legally distributable.
Acceptance of a pull request does not imply employment, partnership,
joint ownership, or endorsement.
