# RCommander platform foundation contracts — Windows + Ubuntu

**Date:** 2026-12-23
**Status:** DESIGN PROPOSAL — prepared on the Ubuntu cross-platform development branch; awaiting contract-level owner acceptance before implementation.
**Scope:** Windows and Ubuntu 26.04.1 LTS x86_64. macOS excluded/deferred.
**Branch:** feature/ubuntu-cross-platform

This document defines the first three platform contracts. It is an architecture specification, not an implementation. It does not change current runtime behavior or select an unapproved Linux secret backend.

## 1. Design principles

1. **One product contract.** The CLI and product workflows remain coherent across Windows and Ubuntu. Platform selection is automatic.
2. **Core depends on interfaces.** Domain modules do not import PowerShell, Win32 APIs, path.win32, Linux desktop utilities, Secret Service clients or OS-specific package tools directly.
3. **Detection is centralized.** OS/architecture facts and capability probes are provided by one platform runtime service.
4. **Capabilities are explicit.** An OS can be recognized while a particular capability is unavailable (for example, secret storage in a headless session).
5. **Security is fail-closed.** An unavailable or unverified security capability blocks the protected operation. No silent plaintext or weaker-permission fallback.
6. **No destructive migration by detection.** Detecting a platform never moves, converts, deletes or merges existing data/credentials.
7. **Windows is preserved.** The existing Windows implementation becomes the Windows adapter; it is not replaced by a generalized POSIX approximation.
8. **No source changes in this stage.** The interfaces below are proposed contracts for review.

## 2. Contract A — Platform Detection

### 2.1 Responsibilities

The platform runtime service is responsible for:
- identifying the Node.js host OS family and CPU architecture;
- obtaining a normalized OS/runtime version when reliable;
- detecting relevant runtime context (interactive/headless, shell, user-data home, desktop session) without assuming its presence;
- probing capabilities required by RCommander;
- returning structured, safe diagnostics;
- selecting the matching adapter factory for supported OS families.

It must not install packages, elevate privileges, change permissions, create services, start desktop agents or mutate user configuration during detection.

### 2.2 Proposed TypeScript contract

    export type SupportedOs = 'windows' | 'linux';
    export type CpuArchitecture = 'x64' | 'arm64' | 'ia32' | 'arm' | 'unknown';
    export type CapabilityState = 'available' | 'unavailable' | 'unknown';

    export interface CapabilityStatus {
      state: CapabilityState;
      reasonCode?: string;
      evidence?: string;       // sanitized; no secrets or private paths
      checkedAt: string;       // ISO-8601
    }

    export interface PlatformDescriptor {
      os: SupportedOs | 'unsupported';
      nodePlatform: string;
      architecture: CpuArchitecture;
      nodeArchitecture: string;
      nodeVersion: string;
      osVersion?: string;
      isInteractive: boolean;
      shell?: 'powershell' | 'cmd' | 'bash' | 'zsh' | 'other' | 'unknown';
      desktopSession: 'available' | 'headless' | 'unknown';
      capabilities: Readonly<Record<PlatformCapability, CapabilityStatus>>;
    }

    export type PlatformCapability =
      | 'user_data_storage'
      | 'secure_file_permissions'
      | 'secret_store'
      | 'process_spawn'
      | 'process_inspection'
      | 'process_termination'
      | 'stdio_mcp'
      | 'desktop_automation'
      | 'system_service_manager'
      | 'package_manager'
      | 'secure_mcp_tunnel';

    export interface PlatformDetection {
      detect(): Promise<PlatformDescriptor>;
      refreshCapabilities(
        capabilities?: readonly PlatformCapability[]
      ): Promise<Readonly<Record<PlatformCapability, CapabilityStatus>>>;
    }

The exact TypeScript names may change during implementation; the semantic contract is the binding part.

### 2.3 Detection rules

- process.platform and process.arch are the primary runtime identity inputs. Linux distribution identification is supplemental, not the sole selector.
- Supported initial OS mapping: win32 → windows; linux → linux; all other values → unsupported.
- Architecture must be checked against the actual published/runtime artifact matrix. Do not assume every Node architecture is supported.
- Capabilities must be probed independently. linux does not imply systemd, Secret Service, Wayland, X11 or an interactive desktop.
- Capability probes must be bounded, read-only and side-effect-free. If a probe cannot establish availability, report unknown, not available.
- Capability results can become stale; consumers may request a refresh before a consequential operation.
- Unsupported OS/architecture combinations must stop before protected setup or persistent writes.
- Detection must not disclose usernames, tokens, credential contents, full environment dumps or unnecessary absolute paths.

### 2.4 Adapter selection

A single composition root maps the normalized OS family to one adapter set:
- WindowsPlatformAdapter
- LinuxPlatformAdapter

No platform selection branches are to be scattered through business modules. The composition root fails closed if no supported adapter exists.

## 3. Contract B — Storage & Security

### 3.1 Boundary

The Storage & Security contract owns per-user RCommander data location, secure filesystem operations and integrity/permission verification. It is distinct from application-level document semantics (Prompts, Skills, MCP config schemas).

Core code should request operations using a neutral storage API. It should not construct host paths with path.win32, read USERPROFILE directly, invoke icacls/PowerShell, or infer Linux security from a chmod call.

### 3.2 Proposed neutral types

    export type StorageObjectKind = 'directory' | 'file';

    export interface UserIdentity {
      stableId: string;          // platform-specific opaque identity; not assumed to be a SID
      displayName?: string;      // diagnostics only; avoid exposing by default
    }

    export interface UserDataLocation {
      root: string;              // native absolute path for this host only
      identity: UserIdentity;
      platform: 'windows' | 'linux';
      schemaVersion: number;
    }

    export type StorageSecurityState =
      | 'verified' | 'unsafe' | 'unavailable' | 'unknown';

    export interface StorageSecurityReport {
      state: StorageSecurityState;
      ownerMatchesCurrentUser?: boolean;
      permissionsRestricted?: boolean;
      inheritedAccessReviewed?: boolean;
      reparseOrSymlinkSafe?: boolean;
      reasonCode?: string;
    }

    export interface ProtectedStorage {
      resolveUserDataLocation(): Promise<UserDataLocation>;
      initializeUserStorage(): Promise<UserDataLocation>;
      inspectUserStorage(): Promise<StorageSecurityReport>;
      verifyObject(path: string, kind: StorageObjectKind): Promise<StorageSecurityReport>;
      createDirectorySecurely(path: string): Promise<void>;
      readFileBounded(path: string, maxBytes: number): Promise<Buffer>;
      createFileAtomic(path: string, contents: Uint8Array,
        options: { maxBytes: number; overwrite: false }): Promise<void>;
      writeFileAtomic(path: string, contents: Uint8Array,
        options: { maxBytes: number }): Promise<void>;
      removeVerifiedOwnedPath(path: string): Promise<void>;
    }

The final API may split location, filesystem and storage initialization into smaller interfaces. The invariant is that callers cannot bypass the adapter's security checks by using a raw platform path helper.

### 3.3 Platform-specific security obligations

**Windows adapter**
- Preserve current SID-aware ACL verification and reparse-point defenses.
- Preserve exact per-user data-root validation and protected atomic file creation.
- Retain current Windows compatibility/migration checks until a separately reviewed migration is designed.
- Do not silently relax ACL rules to fit a cross-platform lowest common denominator.

**Linux adapter**
- Resolve the current user's home/data root using trusted OS/runtime information; do not assume HOME alone is authoritative if it conflicts with process identity.
- Verify effective UID and ownership of the data root and every relevant path component.
- Restrict directory/file permissions to the intended owner (candidate defaults: directories 0700, files 0600) and verify the resulting mode and owner after creation.
- Account for symlinks, hard links where relevant, mount boundaries and TOCTOU races. lstat plus a later open is not by itself a complete race defense.
- Prefer descriptor-relative operations and no-follow semantics where Node.js/platform APIs permit; document residual race limits.
- Do not claim protection against root, the same-UID malicious process, compromised user session or filesystem-level compromise.
- If ownership or permissions cannot be established and verified, protected storage initialization fails closed.

The numeric mode values above are design candidates, not an approved complete Linux threat model. The exact Linux security policy must be validated before implementation.

### 3.4 Path rules

- All stored paths are native to the running host. A Windows path must not be interpreted as a POSIX path or vice versa.
- Platform path parsing/canonicalization lives inside the adapter.
- Core APIs should prefer opaque location handles or adapter-owned path resolution over accepting arbitrary absolute paths.
- Managed paths must remain beneath their approved root after canonicalization.
- Reject traversal, unexpected links/reparse points, non-regular files, unsafe ownership and unexpected file types.
- Atomic writes must use exclusive temporary creation, bounded writes, sync/flush as required, safe rename semantics, post-write verification and cleanup that never removes an unowned target.
- Never overwrite a protected config file where current semantics require create-only behavior.
- Locking must be safe across concurrent RCommander processes; stale-lock recovery must be explicit and evidence-based.

### 3.5 Migration and compatibility

- Existing Windows data remains in its existing Windows location and format unless a separately approved migration says otherwise.
- Ubuntu uses its own native per-user data root; it must not scan Windows drive mounts or import Windows data implicitly.
- No cross-OS shared data root is assumed.
- No automatic conversion, merge, deletion or credential migration.
- Storage schema migrations remain platform-independent where possible, but filesystem operations are adapter-owned.
- Uninstall may remove only paths whose ownership and product identity have been verified by the active adapter.

## 4. Contract C — Secret Provider

### 4.1 Boundary

Secrets are opaque values managed by a platform secret-store adapter. Business modules hold references, not secret values. The provider never returns secrets in status/diagnostic output, logs, errors or ordinary configuration.

Existing use cases include:
- the RCommander runtime/Tunnel Client credential;
- server-scoped MCP stdio environment secrets;
- Streamable HTTP MCP header secrets.

### 4.2 Proposed neutral types

    export type SecretScope =
      | { kind: 'runtime'; name: string }
      | { kind: 'mcp-server'; serverId: string; name: string };

    export interface SecretReference {
      provider: 'rcommander';
      scope: SecretScope;
      version: 1;
    }

    export type SecretAvailability =
      | 'present' | 'absent' | 'unavailable' | 'unknown';

    export interface SecretProvider {
      readonly providerId: string;
      isAvailable(): Promise<CapabilityStatus>;
      put(reference: SecretReference, value: Uint8Array): Promise<void>;
      get(reference: SecretReference): Promise<Uint8Array>;
      has(reference: SecretReference): Promise<SecretAvailability>;
      delete(reference: SecretReference): Promise<void>;
    }

Reference serialization must be versioned and must not encode secret bytes. Existing Credential Manager target strings and MCP credential-reference syntax require a compatibility mapping; do not change them implicitly in this design phase.

### 4.3 Security requirements

- Secret bytes must never be written to mcp.json, normal config, logs, command-line arguments, diagnostic evidence, telemetry or exception messages.
- get() is available only to the component that must inject the secret into a child process environment or HTTP header at the point of use.
- Minimize secret lifetime in memory; do not cache values longer than required; zero buffers where practical and supported.
- Child process environments must contain only the required secret variables, not the entire parent environment or unrelated credentials.
- Never expose secret values through tool schemas, status, list, inspect or delete results.
- has() reports presence only; it must not retrieve or return the value.
- delete() must require an exact validated reference and must not support wildcard/provider-wide deletion.
- Provider errors use stable reason codes and must not include secret content.
- If the provider is unavailable, the protected operation is blocked. No plaintext-file fallback or environment-variable persistence.
- Credential migration/deletion requires explicit user authorization and a separately verified plan.

### 4.4 Windows provider

The first adapter wraps the existing Windows Credential Manager behavior. It must preserve:
- exact target-name allowlists and server-scoped naming;
- generic credential semantics currently used by RCommander;
- safe presence checks and exact-target deletion;
- no secret extraction into diagnostics or logs.

This is an adapter extraction, not a credential format change.

### 4.5 Linux provider — unresolved selection

No Linux backend is selected by this contract.

Candidates for a separate technical investigation:
- Secret Service API via an installed provider such as GNOME Keyring/KWallet compatibility layer;
- a desktop-session secret store exposed through a standard D-Bus interface.

Open questions:
- behavior when no D-Bus session or Secret Service provider is available;
- behavior in headless SSH/CI sessions;
- whether a supported system can provide a secure non-interactive unlock path;
- package/runtime dependency and maintenance implications;
- how to test lock, unlock, provider restart and unavailable states;
- whether a separately encrypted file backend is acceptable at all (not approved by this document).

**Default decision until backend approval:** no usable secure provider means Tunnel/MCP features requiring secrets report unavailable/blocked. Do not silently store credentials in plaintext, a locally encrypted file with an embedded key, shell profile or environment file.

### 4.6 Reference compatibility

- Existing config stores references only; it must continue to do so.
- The provider abstraction must support both runtime and MCP-server credential namespaces.
- Existing references should be parsed by a compatibility layer and resolved through the selected provider.
- Provider migration must be a separate explicit operation with source verification, target verification, rollback strategy and no deletion of the source until the owner authorizes it.

## 5. Composition and dependency direction

Proposed dependency graph:

    CLI / Host composition root
      ├─ PlatformDetection
      ├─ WindowsPlatformAdapter OR LinuxPlatformAdapter
      │    ├─ ProtectedStorage
      │    ├─ SecretProvider
      │    ├─ ProcessPlatformServices       (later contract)
      │    ├─ TunnelPlatformServices        (later contract)
      │    └─ Desktop/System capabilities   (later contracts)
      └─ Platform-independent Core
           ├─ MCP Manager
           ├─ MCP Host / Bridge
           ├─ config schemas and migrations
           ├─ Prompts / Skills
           └─ diagnostics and operation model

Core consumes interfaces. The composition root creates exactly one active platform adapter set. Platform adapters may depend on Node.js and OS APIs; Core must not depend on adapter implementations.

## 6. Error and diagnostics contract

Use stable, non-sensitive error categories, for example:
- PLATFORM_UNSUPPORTED
- PLATFORM_ARCH_UNSUPPORTED
- CAPABILITY_UNAVAILABLE
- CAPABILITY_NOT_VERIFIED
- STORAGE_OWNER_MISMATCH
- STORAGE_PERMISSIONS_UNSAFE
- STORAGE_LINK_UNSAFE
- STORAGE_ATOMIC_WRITE_FAILED
- SECRET_PROVIDER_UNAVAILABLE
- SECRET_NOT_FOUND
- SECRET_REFERENCE_INVALID

Diagnostics report capability state and reason, never credential values, private key material, full environment dumps or raw secret-provider payloads.

## 7. Contract acceptance gates

Before implementation begins, the owner should approve or amend:

1. Supported Windows versions and the initial Ubuntu reference baseline.
2. Platform descriptor and capability vocabulary.
3. Linux storage root, ownership, permissions and link/race threat model.
4. Whether Linux protected storage must work in headless sessions.
5. Linux Secret Service provider support policy and unavailable behavior.
6. Secret-reference compatibility and migration policy.
7. Exact atomic-write and uninstall ownership guarantees.

Implementation must then begin in isolated slices, retaining the current Windows adapter and running Windows regression plus Ubuntu-native tests at every gate.

## 8. Explicitly not decided here

- Linux secret backend/provider package.
- Linux data-root final path and whether it is ~/.config, ~/.local/share or another XDG-conformant location.
- systemd user services, desktop autostart, daemons or privilege escalation.
- Linux Secure MCP Tunnel Client availability or lifecycle.
- Other Linux distributions or CPU architectures.
- macOS support.
- Changes to SIWC/Desktop Chat, authentication, billing or MCP topology.
- Source implementation, dependency installation or credential migration.

## 9. Current source mapping

| Contract area | Existing implementation evidence | Required boundary |
|---|---|---|
| Platform identity | src/diagnostics.ts:99-109; src/cli-contracts.ts:22 | Central detector + capability probes |
| Storage location/security | src/storage/windows.ts:188-347; src/storage/index.ts | ProtectedStorage + Windows/Linux adapters |
| Protected JSON | src/storage/secure-json.ts:1-110 | Platform-neutral semantics over secure filesystem operations |
| Managed Prompts/Skills files | src/storage/managed-files.ts:1- | Managed storage API |
| Journal and migration | src/storage/journal.ts:153- | Native path and filesystem adapter; preserve migration safeguards |
| Uninstall | src/storage/uninstall.ts:137-176 | Platform lifecycle + storage + secret-provider contracts |
| MCP secrets | src/mcp-manager.ts:240-343 | SecretProvider injected into MCP Manager |
| Tunnel secret diagnostics | src/diagnostics.ts:88-90,165-182 | Provider presence check; no Credential Manager-specific language in Core |
| Windows path guards | src/security/path-guard.ts:16-84; src/security/config.ts:5-66 | Platform-native path policy and neutral path rules |
| Audit path | src/security/audit.ts:154 | Adapter-owned path resolution |

The source audit remains the baseline evidence. This design document does not claim that any of these contracts have already been implemented.
