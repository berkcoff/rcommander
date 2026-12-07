# RCommander Node.js Module and Visual Studio Code Integration Target

Date: 2026-12-05
Status: **OWNER-REQUESTED FUTURE DIRECTION / DOCUMENTED REQUIREMENT.** This document records the requested target architecture. It does not authorize package restructuring, public npm publication, a VS Code extension, new runtime behavior, new MCP tools, or capability activation.

## 1. Product direction

RCommander is planned to evolve from the current single development package into a properly structured, reusable **Node.js module**. Its architecture, package boundaries, public API, metadata, exports, TypeScript declarations, runtime dependencies, lifecycle and distribution must follow the Node.js package/module conventions documented by Node.js.

A second target is the ability to integrate RCommander into **Visual Studio Code** as an optional extension/module. The VS Code integration must consume the same RCommander core and security model; it must not become a separate implementation of policy, permissions, audit or Windows operations.

The current repository remains a private ESM TypeScript package (`rcommander`, `private: true`). This target is prospective. Do not change `package.json`, publish the package, move source files, add workspaces or create a VS Code extension until those steps receive their own implementation/release authorization.

## 2. Architectural separation

The future design must separate reusable application logic from execution and user-interface adapters.

| Layer | Responsibility | Must not depend on |
|---|---|---|
| Core module | Domain services, security policy, validation contracts, audit abstractions, typed application API | MCP SDK transport, VS Code API, CLI presentation |
| Windows platform adapter | Windows-specific storage, ACL, Credential Manager integration, process and OS adapters | VS Code UI and MCP protocol details |
| MCP adapter / Host | MCP tools/resources/prompts, protocol lifecycle, transport bindings | VS Code API; duplicated policy logic |
| CLI adapter | Setup, diagnostics and explicit Host lifecycle commands | Internal implementation paths or private source imports |
| VS Code extension adapter | VS Code commands, views, status and user-facing integration | Direct access to private core internals; alternate policy engine |

Dependencies must point inward: adapters depend on stable public core contracts. Core code must not import `vscode`, MCP transport packages, CLI argument parsers or presentation frameworks.

The same security engine and authorization decisions must apply regardless of whether a caller is ChatGPT through MCP, the CLI, or a future VS Code integration. An adapter may present or transport an operation; it may not widen its authority.

## 3. Node.js package/module requirements

The implementation must be designed and reviewed against the official Node.js documentation for packages, package exports and ECMAScript modules.

### 3.1 Package metadata and exports

The future publishable package must define, deliberately and consistently:

- a stable package name and supported Node.js engine range;
- `type: "module"` for the ESM package unless a separately reviewed compatibility requirement changes this;
- an explicit `exports` map for the supported public entry points;
- TypeScript declaration entry points (`types` and/or conditional export `types` entries);
- a deliberate `files` allowlist for the published tarball;
- a documented public API and supported subpath imports;
- package versioning and SemVer compatibility policy;
- runtime dependencies separated from development/test-only dependencies.

Illustrative target shape only (not an approved `package.json` patch):

```json
{
  "name": "rcommander",
  "type": "module",
  "engines": { "node": ">=<approved Node.js baseline>" },
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    },
    "./core": {
      "types": "./dist/core/index.d.ts",
      "import": "./dist/core/index.js"
    }
  }
}
```

The illustrative placeholder is not a literal supported Node.js engine value. The final minimum must be selected against supported Node.js release lines and all dependencies at release time.

### 3.2 Public API discipline

- Consumers import only documented package entry points; deep imports into `dist/**` or `src/**` are unsupported.
- Public types and runtime exports are versioned together.
- Internal modules remain private behind the `exports` map.
- Importing the package must not start a Host, open listeners, spawn processes, read credentials, modify user storage or register global process handlers.
- Runtime startup and shutdown are explicit lifecycle operations.
- Core services receive dependencies through typed interfaces/options rather than hidden global state.
- Errors exposed by the public API are structured, bounded and stable enough for callers to handle; secrets and raw payloads are never embedded in routine errors.
- ESM is the current target. CommonJS support, if ever required, is a separate compatibility decision rather than an automatic dual-build promise.

An illustrative API (names and signatures are proposals, not approved interfaces):

```ts
import { createRCommanderRuntime } from 'rcommander';

const runtime = await createRCommanderRuntime({ /* typed, non-secret options */ });
try {
  await runtime.start();
} finally {
  await runtime.stop();
}
```

The actual API must be designed from concrete lifecycle and security requirements before implementation.

### 3.3 Module boundaries and dependencies

- The core must be usable without importing the MCP server or VS Code packages.
- MCP SDK packages belong to the MCP adapter/Host boundary unless a demonstrated core contract requires otherwise.
- VS Code API packages belong only to the extension package and must never become dependencies of the core or CLI package.
- Windows-only adapters must be isolated behind platform interfaces and fail closed on unsupported platforms.
- Package entry points must not expose raw filesystem, process, credential or arbitrary command primitives as unrestricted convenience APIs.
- The package must not rely on consumers reaching into internal files to compose supported behavior.

## 4. Future package layout

A possible layout, to be validated before restructuring:

```text
rcommander/
  package.json
  tsconfig.json
  src/
    index.ts                 # stable public Node.js module API
    core/                    # policy, domain contracts and orchestration
    platform/
      windows/               # ACL, protected storage and Windows adapters
    adapters/
      mcp/                   # MCP server/transport adapter
      cli/                   # command-line adapter
  packages/
    vscode-extension/        # separate VS Code extension package
      package.json
      src/extension.ts
      README.md
  tests/
    unit/
    integration/
    security/
    packaging/
```

This is a target proposal, not a commitment to a monorepo or to these exact directory names. A simpler single-package layout with explicit subpath exports may be preferable initially. The chosen structure must preserve clean dependency direction and independently testable adapters.

## 5. Visual Studio Code integration target

The future VS Code integration is expected to be a separate extension package that consumes RCommander through its supported public module API or a separately approved local Host protocol.

Potential extension responsibilities:

- commands to inspect RCommander status and run safe diagnostics;
- a read-only activity/status view;
- links to the canonical setup and security documentation;
- presentation of structured, already-redacted diagnostics;
- optional user-facing workflows that invoke existing public RCommander operations.

The extension must not:

- implement a second policy engine or maintain a divergent allowlist;
- bypass the Security Engine or call private Windows adapters directly;
- duplicate or weaken the audit writer, ACL checks, path validation or resource limits;
- store runtime credentials in workspace settings, source files, launch configurations or logs;
- introduce a local Allow/Deny owner-consent flow that has already been cancelled;
- mirror or override ChatGPT plugin capability-category settings, which remain controlled in ChatGPT plugin settings;
- auto-start a Host, tunnel or Windows capability merely because VS Code opens;
- silently create background tasks or persist MCP request/result payloads.

### 5.1 Integration modes remain open

Two broad modes require a later architecture decision:

1. **Embedded mode:** the extension loads the reusable RCommander core module inside the VS Code Extension Host and uses its public API. The design must prevent duplicate runtimes and define lifecycle ownership.
2. **Connected mode:** the extension is a client of the already-running canonical RCommander Host over a narrowly scoped, authenticated local protocol. The Host remains the single policy/audit authority.

Do not implement both modes by default. Select one only after reviewing Host ownership, authentication, process lifetime, VS Code Extension Host restart behavior, tunnel connectivity and the existing local security boundary.

### 5.2 VS Code packaging and lifecycle

A future extension must follow the official VS Code Extension API and packaging conventions, including its own `package.json`, `engines.vscode`, activation events, command/view contributions, extension entry point and explicit activation/deactivation lifecycle. It must not be bundled into the core Node.js package as a runtime dependency.

Extension activation must be minimal and side-effect-safe. Deactivation must release only resources owned by that extension instance; it must not terminate an independently managed canonical Host or tunnel process unless a later explicit lifecycle contract authorizes that behavior.

## 6. Security and product invariants

All future module consumers and adapters remain subject to the same binding product constraints:

- local Windows execution remains within the user's trust boundary;
- no RCommander-operated cloud Relay, hosted queue, hosted identity provider or cloud persistence is introduced by this module direction;
- the current connected MCP surface remains diagnostic-only until separate capability authorization;
- ChatGPT plugin settings remain the sole owner of capability-category enable/disable settings;
- the cancelled local owner-consent modes are not reintroduced;
- runtime credentials remain in the approved OS-protected store and are never exported through package APIs;
- D5 audit minimization, protected ACLs, bounded segments and fail-closed recovery remain mandatory;
- adapters cannot claim exactly-once effects, silently replay mutations or bypass operation deadlines/cancellation contracts when D6 is later implemented.

## 7. Required verification before implementation/release

Before restructuring or publishing, a separate implementation plan must include:

- public API and subpath export review;
- ESM resolution tests using a real external consumer project;
- TypeScript declaration-consumer tests;
- package tarball inspection proving tests, credentials, local configuration, logs and development artifacts are excluded;
- supported Node.js version matrix and Windows architecture tests;
- dependency and supply-chain review;
- explicit runtime lifecycle and disposal tests;
- adapter contract tests proving MCP, CLI and VS Code use the same core security policy;
- VS Code extension activation/deactivation, workspace trust, restart and failure tests;
- no auto-start, no credential leakage and no policy bypass tests.

## 8. Authorization boundary

This document records the requested future target. It authorizes documentation of the direction only. It does not authorize:

- changing package metadata, `exports`, dependencies or lockfiles;
- splitting the repository into packages/workspaces;
- publishing to npm or changing `private: true`;
- creating or publishing a VS Code extension;
- implementing new public APIs, transports, local IPC or Host lifecycle behavior;
- enabling Windows capabilities or adding MCP tools.

Those are separate implementation and release decisions.

## 9. Official documentation references

- Node.js Packages: https://nodejs.org/api/packages.html
- Node.js ECMAScript Modules: https://nodejs.org/api/esm.html
- Visual Studio Code Extension API: https://code.visualstudio.com/api
- Visual Studio Code Extension Manifest: https://code.visualstudio.com/api/references/extension-manifest
