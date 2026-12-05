# OD-ACT-03 — Local npm-module launch and activation intent review

Status: **OWNER_APPROVED DESIGN BOUNDARY; OD-ACT-03 DECISION GATE CLOSED AT REQUIREMENT LEVEL ONLY. IMPLEMENTATION NOT AUTHORIZED.**
Date: 2026-12-05
Scope: documentation-only decision record. No Launcher, Broker, IPC, UI, installer, signing pipeline, Windows policy, or production code implemented.

## 1. Purpose and boundary

OD-ACT-03 defines what constitutes the owner's intent to activate the locally running Zone MCP Host and which internal checks protect the activation handoff. It follows the approved product distribution model: Zone MCP is installed and run as a Node.js/npm module, in the same general product model as Remote Desktop Commander. It is not a separate Windows application requiring a second installer or separate Native Launcher product.

The owner has approved the five requirements in section 4. This closes the OD-ACT-03 decision gate at the requirements level. It does not select the exact IPC implementation (OD-ACT-04), local approval UI (OD-ACT-05), consent persistence/revocation implementation (OD-ACT-06), or authorize implementation.

## 2. Existing product and authorization decisions

- Zone MCP is distributed as a public npm package with its own CLI; the user installs/runs it through the normal Node/npm workflow (for example, `npx` or an installed CLI command).
- The first launch/setup wizard configures the local module and guides the user through their own ChatGPT custom MCP connection and Secure MCP Tunnel setup.
- The user manually starts the installed Zone MCP module from a local PowerShell session. That ordinary launch action is the primary user expression of intent to run Zone MCP and begin its local activation flow.
- The module starts or attaches to the single authoritative Host according to the approved Host topology. There is no separate Native Launcher installation or second product to install.
- The three ZM-012 authorization modes remain: persistent full authorization, full authorization for the current session, and restricted per-operation approval.
- ChatGPT connectivity, Tunnel connectivity/reconnect, remote MCP calls, background startup, or an already-running Host do not by themselves create local owner consent.
- OD-ACT-02/07 recovery rules remain authoritative: a Host restart can restore the same logical connection only when protected persistent consent and all durable bindings verify; otherwise enter `REAUTHENTICATION_REQUIRED` and deny protected operations.

## 3. Security distinction

The user's normal launch of the installed npm module is the user-facing intent signal. It is not a cryptographic claim that malware running with the same Windows account could never automate the launch. Zone MCP does not require the user to prove their identity or physical presence again through Windows Hello, password re-entry, a third-party identity provider, or a separate native executable.

Internal security checks remain necessary because the local Host must not accept activation from a remote MCP request, a different Windows account, the wrong Host instance, or a replayed/stale request. These are machine-enforced checks, not additional user-facing authentication ceremonies. Their concrete Windows APIs, IPC DACL and protocol belong to OD-ACT-04.

## 4. Owner-approved OD-ACT-03 requirements

**OD-ACT-03-A — Normal module launch is the intent signal.** The supported user workflow is installation of the Zone MCP npm module followed by the user's normal local launch of that module (for example through `npx` or its installed CLI from PowerShell). This is the primary user-facing confirmation to start the Zone MCP activation flow. Do not introduce a separate Native Launcher installation, separate desktop application, or additional installer as a prerequisite.

**OD-ACT-03-B — No additional human identity/presence proof.** Do not require Windows Hello, password re-entry, external identity-provider verification, biometric confirmation, or a separate physical-presence ceremony for ordinary activation. The user selects the already approved ZM-012 authorization mode in the normal Zone MCP flow. ChatGPT account identity verification, where available, remains a separate ZM-014 concern and is not substituted for local Windows authorization.

**OD-ACT-03-C — Internal local-context and IPC verification.** The Host/Broker must internally verify that an activation request arrives through the approved local IPC channel, from the expected Windows security context, and is bound to the exact installation and authoritative Host instance/generation. Caller-supplied SID, PID, Host ID, environment variables, command-line flags, or success booleans are not authoritative evidence. Exact APIs, Named Pipe or other IPC selection, DACL, OS-observed peer-token acquisition, race handling and protocol framing are OD-ACT-04.

**OD-ACT-03-D — Fresh, replay-resistant activation request.** Activation handoff must use a fresh, short-lived, Host-bound challenge/request and one-time consumption semantics. Expired, duplicated, stale, cross-installation, cross-Host or replayed requests are rejected. The challenge format, cryptographic mechanism and key lifecycle are designed under OD-ACT-04; this requirement does not select a particular algorithm or IPC technology.

**OD-ACT-03-E — Same-user malware is a documented residual risk for v1.** The first release does not claim to prevent a malicious process already running with the same Windows user's privileges from automating or interfering with the ordinary launch/approval flow. This is an explicit residual-risk boundary, not a reason to add Windows Hello or a second Launcher. Zone MCP must still reject remote activation, requests from other Windows users, wrong Host/installation context, stale/replayed requests, and activation through unauthorized background paths.

## 5. Required fail-closed behavior

- If the local IPC peer, Windows security context, installation identity, Host instance/generation, challenge freshness, or one-time-consumption check cannot be verified, activation is denied.
- If the request is remote, originates from a different Windows SID, targets an ambiguous/wrong Host, or is stale/replayed, activation is denied and the event is audited where the audit subsystem is available.
- Failure must not fall back to caller-supplied identity, a weaker transport, another Host, another account, or an implicit authorization mode.
- A successful module launch alone does not grant capabilities. The Security Engine remains the final enforcement point; default deny, allowlists, Windows permissions, audit and separate high-risk gates remain mandatory.
- This section does not alter OD-ACT-02/07 recovery semantics or the three ZM-012 modes.

## 6. Acceptance criteria for later implementation

1. User installs Zone MCP as an npm module and launches it through the documented Node/npm/PowerShell workflow; no second Native Launcher installation is required.
2. The normal launch starts or attaches to the single authoritative Host without creating a duplicate Host.
3. The normal activation flow presents the three approved ZM-012 modes without requiring Windows Hello, password re-entry, biometric proof, external identity provider or separate native application.
4. A remote MCP/Tunnel request cannot trigger local owner activation or select a ZM-012 mode.
5. A request from a different Windows SID, wrong installation, wrong Host instance/generation or ambiguous Host is rejected.
6. Expired, duplicated, stale, cross-Host and replayed activation requests are rejected.
7. Failure to obtain authoritative OS peer identity or validate the local IPC channel fails closed; caller-supplied identity claims do not substitute.
8. Tests and documentation explicitly record that same-user malware/UI automation is outside the first-release protection guarantee.
9. No successful launch or transport connection alone enables a protected capability; Security Engine policy and consent checks remain required.

## 7. Dependencies and non-goals

- **OD-ACT-04 remains OPEN:** exact IPC technology, Named Pipe DACL, OS-observed peer identity, challenge protocol, key lifecycle, framing, race handling and Windows 10/11 tests.
- **OD-ACT-05 remains OPEN:** concrete local mode-selection and restricted Allow/deny UI.
- **OD-ACT-06 remains OPEN:** protected persistent-consent record, DPAPI/ACL details, invalidation and revocation implementation.
- **OD-ACT-08 remains OPEN:** in-flight operation behavior during revocation/shutdown.
- **OD-AUTH-01 remains OPEN:** ZM-013 Resource Server authentication and ZM-014 verified ChatGPT identity eligibility are independent of local Windows owner authorization.
- Host supervisor, Activation Broker, PowerShell launch integration, IPC, UI, consent persistence, OAuth, Tunnel integration and protected capabilities are not implemented or authorized by this decision.

## 8. Decision record

The owner explicitly approved all five requirements in section 4 on 2026-12-05. The earlier technical proposal requiring a separately signed Native Launcher, publisher-pinned native trust anchor, Windows Hello/strong human-presence evidence, and a three-proof user-facing ceremony is superseded and is not part of the approved first-release design.

OD-ACT-03 is closed at the requirements/Owner Decision level only. Implementation remains separately gated and requires explicit authorization after OD-ACT-04/05/06 dependencies and implementation design are reviewed.

## Supersession notice - 2026-12-05

This review is historical. The owner subsequently approved the simpler Desktop Commander-style trust model in `docs/security/DESKTOP_COMMANDER_STYLE_TRUST_MODEL.md`. Requirements for separate owner-presence verification and local IPC peer identity are superseded for the target production architecture. Do not implement this review as the active production trust boundary.
