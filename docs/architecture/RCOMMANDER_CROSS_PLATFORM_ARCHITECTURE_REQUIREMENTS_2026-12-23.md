# RCommander cross-platform architecture requirements

**Status:** OWNER_APPROVED ARCHITECTURAL REQUIREMENT
**Decision date:** 2026-12-23
**Scope:** Windows and Ubuntu Linux only
**macOS:** EXCLUDED / DEFERRED. No macOS implementation, packaging, testing or compatibility promise is authorized by this decision.

## 1. Binding product requirement

RCommander is one cross-platform product. A user must not have to choose an operating system, select a platform-specific launcher, or understand internal OS differences during ordinary installation and use.

At installation, startup and diagnostics, RCommander must automatically identify the current operating system and CPU architecture, select the appropriate supported platform implementation, and expose the same product-level commands and workflows wherever the underlying capability is available.

The intended user contract is one RCommander CLI and one coherent product experience. Platform-specific implementation details remain internal.

This does **not** require one identical binary for every OS. Native packages, launchers, runtime components and platform-specific artifacts may differ, provided the user-facing contract remains consistent.

## 2. Current supported platform scope

| Platform | Current scope | Test environment |
|---|---|---|
| Windows | In scope | Windows 10 version 22H2 (build 19045) and Windows 11; Windows-native regression remains mandatory |
| Ubuntu Linux | In scope | Ubuntu 26.04.1 LTS, x86_64, current local test environment |
| Other Linux distributions | Not yet committed | To be evaluated after Windows + Ubuntu baseline |
| macOS | Excluded / deferred | No test environment; no implementation or support commitment |

Ubuntu 26.04.1 LTS x86_64 is the initial Linux reference environment. This decision does not imply that every Ubuntu release, derivative, desktop environment, CPU architecture or Linux distribution is supported. Windows support starts at Windows 10 version 22H2 and includes later Windows releases (including Windows 11); older Windows 10 releases are not in the tested support baseline. Windows 10 itself reached end of ordinary Microsoft support on 2025-10-14, so users remain responsible for applicable ESU/LTSC/security servicing.

## 3. Architectural shape

### 3.1 Shared Core

The shared TypeScript/Node.js Core owns platform-independent product behavior, including:

- MCP Host and protocol behavior;
- MCP Manager configuration, upstream sessions, catalog aggregation and routing;
- Bridge and tool projection;
- common CLI command model and output contracts;
- operation tracking, cancellation and lifecycle abstractions;
- common configuration schemas and migrations;
- audit event model, redaction policy and retention semantics;
- Prompts, Skills and provider context formatting;
- product-level diagnostics and capability reporting.

Core modules must not directly invoke Windows-only executables, use Windows-only path semantics for host paths, or assume Windows account/storage conventions.

### 3.2 Platform detection and capabilities

A central platform layer must expose a typed, testable runtime description, including at minimum:

- OS family (windows or linux);
- CPU architecture;
- OS/runtime version where reliably available;
- detected shell/runtime details where relevant;
- available system capabilities and their operational status.

Node.js runtime facts such as process.platform, process.arch, process.version, and process.execPath are inputs to detection, not a substitute for capability checks.

OS identity alone is insufficient. Linux environments differ in service manager, desktop session, Secret Service availability, permissions, display server and installed utilities. Features must be gated by verified capabilities, not assumed solely from the string linux.

### 3.3 Platform services and adapters

Platform-dependent behavior must be behind explicit interfaces. Initial adapters:

- WindowsPlatformAdapter
- LinuxPlatformAdapter

The interfaces should cover only actual RCommander needs, including as applicable:

- user-data root and native path handling;
- secure secret storage;
- filesystem ownership and permission verification;
- process discovery, identity, spawn, wait, cancellation and termination;
- service/autostart integration, if separately approved;
- shell and executable discovery;
- environment and system information;
- desktop integration;
- package/runtime discovery;
- installation, launcher generation, update and uninstall;
- external Secure MCP Tunnel Client installation and lifecycle.

A capability may be unavailable on one platform or in a particular Linux session. The adapter must report this explicitly and fail safely; it must not silently emulate a security guarantee it cannot provide.

### 3.4 Unified launcher and CLI

The rcommander command is the canonical user entry point on both Windows and Ubuntu.

The launcher/bootstrap must:

1. determine OS and architecture;
2. validate the Node.js runtime and package compatibility;
3. load the matching platform adapter;
4. resolve platform-specific paths and executables safely;
5. select the correct platform-specific setup/startup flow;
6. report unsupported OS/architecture/capability combinations clearly.

Internal launch mechanisms may differ (for example, Windows command shims versus a POSIX executable entry point). The user must not need to choose between Start-RCommander.ps1, a Linux shell script, or an OS-specific product mode for routine operation.

### 3.5 Packaging and build

One source repository and shared Core may produce different native artifacts. Build and release validation must cover each target OS/architecture explicitly.

The packaging strategy must distinguish:
- platform-independent TypeScript output;
- optional/native dependencies;
- platform-specific launchers and scripts;
- external binaries such as Secure MCP Tunnel Client;
- installation and per-user data layout.

A successful build on Ubuntu does not prove that the Windows artifact works, and vice versa. Cross-compilation may be used only where dependency and packaging behavior is verified; otherwise use native CI runners.

## 4. Security invariants

Cross-platform work must preserve product security properties rather than merely reproduce Windows code paths.

- No weaker default access to credentials, configuration, logs or managed data.
- Secret values must not enter ordinary configuration, command-line arguments, logs or diagnostics.
- File ownership/permission verification must be native to each OS and tested against the actual threat model.
- Path validation must use the correct host platform semantics and resist traversal, symlink/reparse-point and race attacks.
- Child processes must use explicit executable paths/argument arrays where required; avoid shell interpolation.
- Process identity and termination must not rely on a PID alone where PID reuse is material.
- Unsupported security primitives must block the protected operation rather than silently downgrade protection.
- Third-party MCP servers continue to run with the Host account's OS permissions; process separation is not a sandbox.

Windows ACL/DPAPI/Credential Manager guarantees cannot be copied literally to Linux. The initial Linux equivalents (XDG layout, owner/mode/link protections and Secret Service) are approved in the Platform Foundation Contracts; implementation must preserve their stated assumptions and fail-closed behavior. The initial Linux mechanisms are selected in RCD-CP-03 and the Platform Foundation Contracts; future platform-specific services remain subject to separate review.

## 5. Linux reference environment and test expectations

Initial Linux validation is on Ubuntu 26.04.1 LTS x86_64. The implementation must not assume that every Ubuntu machine has a graphical desktop session, X11, Wayland, systemd user services, a Secret Service provider or a particular package manager.

At minimum, test:
- CLI invocation from an interactive shell and non-interactive process;
- package installation and postinstall behavior;
- startup, graceful shutdown, signals and child-process cleanup;
- MCP stdio upstream startup, tool discovery, invocation and shutdown;
- configuration and managed-data creation, permissions and recovery;
- secret storage availability/failure behavior;
- diagnostics and unsupported capability reporting;
- build, typecheck, unit tests and smoke tests.

Windows must retain its own native acceptance run. Linux passing tests must not replace Windows acceptance.

## 6. Non-goals and explicit exclusions

This decision does not:
- authorize macOS support or macOS-specific code;
- promise support for all Linux distributions;
- select a Linux secret-storage backend;
- approve systemd services, desktop autostart, daemons or privilege escalation;
- approve a replacement for OpenAI Secure MCP Tunnel;
- authorize a second MCP Manager or a second set of upstream MCP sessions;
- change SIWC/Desktop Chat G1 decisions or billing/authentication architecture;
- authorize source-code implementation, dependency changes or release publication by itself.

## 7. Implementation sequencing

1. Complete a source-level cross-platform audit and record concrete blockers.
2. Agree the platform abstraction boundaries and security equivalents.
3. Implement runtime/platform detection and common capability contracts.
4. Port storage, secrets and filesystem security foundations.
5. Port process execution, MCP Manager and Host lifecycle.
6. Port CLI, install/bootstrap, tunnel integration and uninstall.
7. Classify Windows-only product tools (resources, services, desktop, package management) and implement Linux equivalents or explicit capability-unavailable behavior.
8. Add Ubuntu CI and retain Windows CI; verify the full matrix.
9. Only then make a Windows + Ubuntu support claim.

## 8. Acceptance definition

The cross-platform requirement is not complete until the same documented RCommander user workflows can be installed, started, diagnosed, used and safely uninstalled on Windows and Ubuntu without the user selecting an OS-specific product mode.

Platform-specific capabilities may differ, but each difference must be explicit, capability-reported, documented and covered by tests. A typecheck, compilation or passing platform-independent unit-test subset is not sufficient.
