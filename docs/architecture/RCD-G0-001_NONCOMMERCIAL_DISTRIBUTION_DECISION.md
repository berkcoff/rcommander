# RCD-G0-001 — Noncommercial distribution and DevKit license decision

- Decision ID: RCD-G0-001
- Date: 2026-12-10
- Owner decision: ACCEPTED
- Scope: RCommander Desktop Chat and proposed Sign in with ChatGPT DevKit integration
- Gate state: PARTIALLY CLOSED — noncommercial route selected; compliance conditions remain mandatory

## 1. Owner-selected product model

RCommander Desktop Chat is to be developed and distributed as a strictly noncommercial personal/community project. Its intended purpose is personal learning, experimentation and development. There is no intended or reasonably anticipated commercial application.

This decision excludes:
- use or development by/for a business, employer or client in connection with its operations or commercial advantage;
- paid or monetized distribution, paid support, commercial sponsorship or commercial partnership involving the DevKit Work/Modified Work;
- using the noncommercial license as a temporary route to a planned commercial product;
- claiming that free-of-charge distribution alone makes an activity noncommercial.

If the facts change, this decision no longer authorizes DevKit use under the noncommercial license. Stop the affected use/distribution and obtain a separate written agreement from OpenAI or use a clean-room implementation after legal review.

## 2. DevKit license findings

The official repository LICENSE is titled "SIGN-IN WITH CHATGPT DEVKIT NONCOMMERCIAL LICENSE, Version 1.0".

The license defines Noncommercial Purpose as personal learning, experimentation or development without intended or reasonably anticipated commercial application. It explicitly excludes development, testing, distribution or operation of a product/service by or for a business, employer or client in connection with operations or commercial advantage, whether or not a fee is charged. Nonprofit status alone is insufficient.

The license grants rights to use, reproduce, modify and distribute contributions solely for those Noncommercial Purposes. Redistribution of the Work or a Modified Work requires:
1. providing recipients a copy of the license;
2. prominent change notices on changed files;
3. preservation of applicable copyright, patent, trademark, attribution and third-party notices;
4. licensing modifications owned or controlled by the distributor under the same license, without additional restrictions.

The license grants no OpenAI trademark/logo rights and does not itself grant access to ChatGPT, the OpenAI API or any OpenAI service. SIWC service access, OAuth consent, account eligibility and service terms remain separate.

Official source: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE

## 3. Conditions before SDK integration or redistribution

- Record the exact DevKit Git commit/revision used.
- Keep an unmodified copy of the applicable license in the compliance/third-party notices inventory.
- Audit all package dependencies and their licenses independently; the DevKit license does not relicense third-party materials.
- Do not use OpenAI names, logos or branded assets except as permitted by separate applicable terms.
- If distributing the DevKit Work/Modified Work, satisfy every Section 4 condition, including same-license treatment of modifications.
- Keep credentials, OAuth implementation and service access compliant with the DevKit security guidance and OpenAI service terms.
- Review the intended release artifact (source, binaries, installers, CI artifacts and bundled packages) before publishing.

## 4. RCommander project license is a separate matter

The repository root now contains LICENSE, the RCommander Noncommercial Community License 1.0. The DevKit license does not grant rights to RCommander's own code and does not select a license for RCommander.

The project license and contribution terms are now recorded in the root LICENSE, CONTRIBUTING.md, CLA.md, and THIRD_PARTY_NOTICES.md. The project is maintained by one developer; the CLA is intended only for future external contributors, and the maintainer does not sign it for their own work. Do not infer that the entire RCommander repository becomes licensed under the DevKit license merely because it uses the SDK. Conversely, if a distributed combined/modified work includes DevKit Work, comply with the DevKit license for that Work/Modified Work and obtain legal review of the combined distribution.

## 5. Gate outcome

- Product model selection: CLOSED — strictly noncommercial personal/community scope.
- DevKit license interpretation: REVIEWED from the published license text; this is not a legal opinion or individualized written permission from OpenAI.
- Eligibility of actual use: CONDITIONAL on the real-world facts continuing to meet the license definition.
- SDK integration/distribution: NOT YET AUTHORIZED operationally until revision, dependency, notice and packaging compliance checks are completed.
- Commercial use: BLOCKED absent a separate written agreement with OpenAI.
- RCommander root project license: DOCUMENTED in LICENSE 1.0; the owner has confirmed the copyright identifier berkcoff; legal review remains recommended before external distribution.

G0 is therefore PARTIALLY CLOSED, not fully closed. This decision does not claim that OpenAI has granted an exception or endorsed RCommander.

## 6. References

- DevKit: https://github.com/openai/sign-in-with-chatgpt-devkit
- License: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE
- Security guidance: https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/docs/security.md
- OpenAI SIWC Cookbook: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt

## 7. Change control

Any change to product purpose, monetization, business involvement, distribution channel or DevKit use must trigger a new G0 review before further use or distribution.
