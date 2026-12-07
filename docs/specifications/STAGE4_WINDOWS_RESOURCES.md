# ZM-017 Stage 4 — Windows resource management

**Status: LIVE ACCEPTED тАФ real service Stop/Restart state-transition edge pending.**

## 1. Owner-approved scope

Stage 4 covers Windows resource and configuration management through the running RCommander Host:

- CPU: processor identity, core/logical-processor counts and bounded utilization telemetry.
- Memory: physical/virtual memory totals, available/committed values and utilization.
- Storage: physical disks, volumes, capacity, free space and available health metadata.
- Network: interface inventory/configuration and bounded TCP/UDP connection inventory.
- Services: service discovery, exact-service inspection and account-permitted start/stop/restart.
- Environment: process/user/machine variable inventory, exact-name lookup, set and delete.
- System configuration: non-sensitive OS/build/architecture/hostname/uptime/time-zone information and explicitly typed settings where stable APIs exist.
- PowerShell remains the universal interface for Windows operations that do not yet have a dedicated typed tool.

## 2. Execution and safety contract

- Every operation runs as the Windows account that launched the RCommander Host. Windows ACL, service-control permissions and UAC remain authoritative.
- Do not add a second authorization engine, local Allow/Deny prompts, artificial privilege limits, elevation or ACL bypass.
- Dedicated tools use strict Zod schemas, exact resource identifiers, bounded result counts/output, operation deadlines, cancellation and stable error codes.
- Mutations distinguish confirmed completion from OUTCOME_UNKNOWN; never automatically replay an interrupted mutation.
- Do not log raw PowerShell scripts, environment values, secrets or full tool arguments. Environment variables whose names indicate credentials/secrets/tokens/keys/passwords are redacted on read; write operations never echo values.
- Service control must reject the RCommander Host process and its direct parent Tunnel Client if a service maps to either process. Do not install/delete services, change service startup configuration, or create scheduled tasks/startup persistence in this stage.
- Do not format/partition/initialize disks, disable network adapters, change IP/DNS/firewall configuration, or modify external Tunnel Client lifecycle as incidental side effects of inventory operations. Any future typed disruptive operation must have a specific contract and acceptance test.
- Read operations must not change system state. Mutations must target one exact service or one exact environment-variable name/scope.

## 3. Planned tool surface

Implemented local tool surface (13 tools; live ChatGPT schema refresh and acceptance pending):

| Area | Candidate tools | Contract |
|---|---|---|
| CPU | resource_cpu | Processor metadata and bounded load snapshot |
| Memory | resource_memory | Physical/virtual memory totals and availability |
| Storage | resource_storage | Physical disks and volumes; capacity/free space/health |
| Network | resource_network_interfaces | Adapters and IP configuration |
| Network | resource_network_connections | Bounded TCP/UDP endpoint inventory |
| Services | service_list, service_details, service_control | Enumerate, inspect and start/stop/restart one exact service |
| Environment | environment_list, environment_get, environment_set, environment_delete | Process/user/machine scopes; sensitive reads redacted |
| System | system_config | Non-sensitive OS and system configuration snapshot |

The existing powershell_execute remains available for operations not covered by these typed tools. Implemented tools: resource_cpu, resource_memory, resource_storage, resource_network_interfaces, resource_network_connections, service_list, service_details, service_control, environment_list, environment_get, environment_set, environment_delete and system_config.

## 4. Validation and acceptance

- Unit tests for input validation, output parsing, bounds, redaction, error mapping, deadlines and cancellation.
- Windows integration tests for each read operation against the current OS APIs/PowerShell modules.
- Service-control tests use a disposable test service only if one can be created and removed within the test fixture without installing persistent infrastructure; otherwise test exact command construction and state transitions with controlled mocks.
- Environment mutation tests use a unique disposable variable and restore the prior state in finally; machine-scope tests run only when the current account already has the required Windows permission and must not elevate.
- MCP stdio smoke must discover and invoke every Stage 4 tool, including negative cases and a clean Host shutdown.
- Live acceptance requires refreshing the ChatGPT RCommander connection, confirming every new tool schema appears, and invoking the tools through ChatGPT → Secure MCP Tunnel → Windows Host.
- Stage 4 is not complete until local tests/build/smoke and live tunnel acceptance both pass.

## 5. Initial Windows environment inventory (2026-12-06)

Read-only discovery on the current Host account confirmed availability of:

- CIM: Get-CimInstance
- Storage: Get-PhysicalDisk, Get-Volume, Get-Disk
- Network: Get-NetAdapter, Get-NetIPConfiguration, Get-NetTCPConnection, Get-NetUDPEndpoint
- Services: Get-Service, Start-Service, Stop-Service, Restart-Service
- Environment/configuration: Get-ItemProperty, Set-ItemProperty, Get-ComputerInfo

The Host ran as the ordinary account HOME-PC\evgeny on Windows 10 Pro build 19045. No service, network, disk or environment setting was changed during this inventory.


## 6. Local implementation evidence (2026-12-06)

- 13 new resource tools are registered in the local Host, bringing the local MCP tool surface to 28.
- Targeted Windows resource tests pass (4/4): resource snapshots, secret-like environment redaction, process-scope environment set/get/delete, protected service identity and invalid argument handling.
- HTTP registry test and resource tests pass together (8/8).
- typecheck, build and expanded 28-tool SDK stdio smoke pass. Smoke verifies resource snapshots, service discovery/details, protected service control, process-scope environment mutation round-trip, filesystem/process checks and clean shutdown.
- No Windows service state, machine-scope environment variable, disk layout or network configuration was changed during acceptance. A unique user-scope environment variable was created, read and deleted/restored in a test fixture.
- Full npm test: 20 files passed, 2 skipped; 133 tests passed, 2 skipped, 0 failed (224.40 seconds). typecheck, build and 28-tool SDK stdio smoke passed.
- Remaining: final diff review/commit, Host restart, ChatGPT plugin connection refresh, and live invocation of the thirteen new schemas.


## 7. Live Secure MCP Tunnel acceptance (2026-12-06)

- Refreshed ChatGPT registry exposes all 28 tools, including all 13 Stage 4 tools.
- All Stage 4 read tools were invoked through the live Secure MCP Tunnel: CPU, memory, storage, network interfaces/connections, service list/details, environment list/get and system configuration.
- Fixed PowerShell child-process standard output encoding by setting Console.OutputEncoding and OutputEncoding to UTF-8 without BOM. Live Russian adapter names, service display names and Windows system strings now return valid Unicode.
- Added integration assertions that resource JSON contains no Unicode replacement character.
- Process, User and Machine environment scopes each passed a unique temporary set/get/delete round-trip; follow-up reads confirmed the test variables are absent.
- Secret-like variable names are redacted. A live no-op start on an already-running service returned changed=false and preserved Running state.
- ResourceToolError maps to its stable code at the MCP boundary; live protected-service rejection returned PROTECTED_SERVICE.
- No service was stopped/restarted, no disk/network settings were changed, and no persistent environment variable was retained. Real Stop/Restart transitions were not exercised live.
- typecheck, targeted Windows resource tests (5/5), build, 28-tool SDK stdio smoke and full regression (20 files passed, 2 skipped; 133 tests passed, 2 skipped) passed.


**Open acceptance edge:** service_control has live acceptance for an already-running service no-op and protected-service rejection. Actual Stop/Restart transitions are intentionally not performed against real OS services. Close this subarea only with a disposable, non-production service fixture and verified cleanup; do not install persistent service infrastructure as a shortcut.
