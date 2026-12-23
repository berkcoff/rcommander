# RCommander platform foundation contracts — Windows + Ubuntu

**Date:** 2026-12-23
**Status:** OWNER APPROVED CONTRACT BASELINE — implementation authorized in isolated slices after compatibility review.
**Scope:** Windows 10 22H2 (build 19045) and newer, including Windows 11; Ubuntu 26.04.1 LTS x86_64 as the initial Linux reference. macOS excluded/deferred.
**Owner decisions recorded:** Windows 10+; Linux headless/SSH operation where a user-session Secret Service is reachable and unlocked; XDG Base Directory layout; Secret Service API via the `secret-tool`/libsecret client; fail closed when unavailable.
**Branch:** feature/ubuntu-cross-platform

This document defines the approved first three platform contracts. It is an architecture specification; implementation proceeds in isolated slices and does not imply that Linux runtime behavior is already complete.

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

    export type StorageArea = 'config' | 'data' | 'state' | 'cache' | 'runtime';

    export interface UserDataLocations {
      configRoot: string;        // mcp.json and non-secret configuration
      dataRoot: string;          // managed prompts, skills and durable content
      stateRoot: string;         // journal, audit and logs
      cacheRoot: string;         // recreatable cache
      runtimeRoot?: string;      // ephemeral IPC only; absent if secure XDG_RUNTIME_DIR unavailable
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
      resolveUserDataLocations(): Promise<UserDataLocations>;
      initializeUserStorage(): Promise<UserDataLocations>;
      inspectUserStorage(): Promise<Readonly<Record<StorageArea, StorageSecurityReport>>>;
      resolveManagedPath(area: Exclude<StorageArea, 'runtime'>, segments: readonly string[]): Promise<string>;
      verifyObject(area: StorageArea, segments: readonly string[], kind: StorageObjectKind): Promise<StorageSecurityReport>;
      createDirectorySecurely(area: StorageArea, segments: readonly string[]): Promise<void>;
      readFileBounded(area: Exclude<StorageArea, 'runtime'>, segments: readonly string[], maxBytes: number): Promise<Buffer>;
      createFileAtomic(area: Exclude<StorageArea, 'runtime'>, segments: readonly string[], contents: Uint8Array,
        options: { maxBytes: number; overwrite: false }): Promise<void>;
      writeFileAtomic(area: Exclude<StorageArea, 'runtime'>, segments: readonly string[], contents: Uint8Array,
        options: { maxBytes: number }): Promise<void>;
      removeVerifiedOwnedPath(area: StorageArea, segments: readonly string[]): Promise<void>;
    }

The multi-root shape is required to honor XDG correctly on Linux. On Windows, the adapter maps the logical areas onto the existing protected `%LOCALAPPDATA%\\RCommander` layout so current Windows data and behavior remain in place. Core callers use logical areas and relative segments; raw OS paths remain adapter-owned.

### 3.3 Platform-specific security obligations

**Windows adapter**
- Preserve current SID-aware ACL verification and reparse-point defenses.
- Preserve exact per-user data-root validation and protected atomic file creation.
- Retain current Windows compatibility/migration checks until a separately reviewed migration is designed.
- Do not silently relax ACL rules to fit a cross-platform lowest common denominator.

**Linux adapter**
- Resolve the current user's home/data root using trusted OS/runtime information; do not assume HOME alone is authoritative if it conflicts with process identity.
- Verify effective UID and ownership of the data root and every relevant path component.
- Restrict private application directories to mode 0700 and private files to mode 0600; verify effective-UID ownership and the resulting mode after creation.
- Account for symlinks, hard links where relevant, mount boundaries and TOCTOU races. lstat plus a later open is not by itself a complete race defense.
- Prefer descriptor-relative operations and no-follow semantics where Node.js/platform APIs permit; document residual race limits.
- Do not claim protection against root, the same-UID malicious process, compromised user session or filesystem-level compromise.
- If ownership or permissions cannot be established and verified, protected storage initialization fails closed.

The Linux adapter baseline is owner-approved: private application directories default to mode 0700 and private files to 0600, with ownership checked against the effective UID. These modes are necessary but not sufficient: path-component ownership, symlink/hardlink handling, mount boundaries, descriptor-relative operations and TOCTOU limits must also be tested. The adapter must fail closed if it cannot establish the required guarantees.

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

### 4.5 Linux provider — owner-approved selection

**Selected mechanism:** the Freedesktop Secret Service API (`org.freedesktop.secrets`) accessed through the `secret-tool` command-line client supplied by `libsecret-tools`. RCommander invokes the executable directly (no shell), passes secret bytes only through stdin for writes, captures lookup output only in memory, and never places secret values in arguments, environment variables, files or logs. The adapter uses exact, application-namespaced attributes and bounded process execution. It must validate that lookups/deletes identify exactly the intended RCommander item; ambiguous matches fail closed.

The API is provider-neutral. GNOME Keyring is the common GNOME provider; KWallet is supported only when its Secret Service interface is enabled and reachable. RCommander does not select or install a provider, alter desktop settings, unlock a wallet automatically, or migrate credentials. `secret-tool` is a client for the standard API, not the secret database itself.

**Headless/SSH policy:** headless operation is supported when the process has access to the correct user/session D-Bus bus, a Secret Service provider is running or activatable, and the required collection is already unlocked or can be unlocked through an available supported prompt. RCommander must not assume a GUI, manufacture a D-Bus session, request a wallet password through an insecure channel, or bypass a locked collection. A typical SSH/CI environment without these conditions is allowed to run non-secret-dependent RCommander features, but secret-dependent operations are blocked with a stable `SECRET_PROVIDER_UNAVAILABLE` or `SECRET_STORE_LOCKED` reason.

**Unavailable behavior:** no plaintext, environment-file, shell-profile, embedded-key encryption or ad-hoc file fallback. Secret-dependent operations fail closed; unrelated CLI, diagnostics and non-secret MCP functions remain available. Provider availability and collection unlock state are reported separately. `has()` must distinguish absent from provider-unavailable/locked where the backend permits; it must never return secret bytes.

**Operational dependency:** Linux installations requiring secret functionality must have `secret-tool` (`libsecret-tools`) and a working Secret Service provider. The installer may diagnose missing prerequisites but must not silently install desktop keyring packages or alter the user's session configuration.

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

## 7. Contract acceptance and implementation gates

The owner-approved baseline closes the product-policy questions as follows:

1. **Windows:** Windows 10 version 22H2 (build 19045) and newer, including Windows 11.
2. **Linux baseline:** Ubuntu 26.04.1 LTS x86_64. Other distributions/architectures remain deferred.
3. **Headless:** supported when the user's Secret Service session is available and unlocked; no guarantee is made for an SSH session without that prerequisite.
4. **Linux secret backend:** Freedesktop Secret Service API through `secret-tool`/`libsecret-tools`, with a compatible provider such as GNOME Keyring or KWallet. No fallback store.
5. **Linux data layout:** XDG Base Directory locations (details in section 8).
6. **Security:** private directories 0700, files 0600, effective-UID ownership verification, no-follow/link defenses and fail-closed behavior.
7. **Compatibility:** preserve current Windows SID/ACL and Credential Manager semantics; no implicit credential/data migration.

Implementation is authorized only as isolated slices with explicit acceptance evidence. The first slice is platform detection and path resolution; the next is Linux protected storage and Secret Provider. Windows regression and Ubuntu-native tests are required at each slice. The existing Windows implementation must remain the Windows adapter, not be replaced by a POSIX approximation.

## 8. XDG data layout and remaining exclusions

Linux must follow the XDG Base Directory Specification, honoring a valid absolute environment override and otherwise using the standard default. Invalid relative overrides are ignored rather than treated as paths.

| Purpose | Per-user application path |
|---|---|
| Configuration (`mcp.json`, non-secret settings, security config) | `${XDG_CONFIG_HOME:-$HOME/.config}/rcommander/` |
| Persistent application data (Prompts, Skills, managed components, durable catalogs) | `${XDG_DATA_HOME:-$HOME/.local/share}/rcommander/` |
| Mutable state, setup journal, audit logs and application logs | `${XDG_STATE_HOME:-$HOME/.local/state}/rcommander/` |
| Re-creatable cache | `${XDG_CACHE_HOME:-$HOME/.cache}/rcommander/` |
| Runtime sockets, locks and ephemeral IPC only | `${XDG_RUNTIME_DIR}/rcommander/` when valid; never use as a persistent-data fallback |

`XDG_RUNTIME_DIR` must be absolute, owned by the effective user and have the expected private permissions. If unavailable, runtime-only features requiring a private runtime directory are unavailable; do not fall back to a predictable shared `/tmp` path without a separately reviewed secure design. Secret values remain in Secret Service, never in any XDG directory.

The Windows adapter retains the current Windows Known Folder/Local AppData layout. XDG variables do not affect Windows paths.

Remaining exclusions/open topics:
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
