> **CURRENT-DIRECTION NOTICE (2026-12-05).** This document contains design material from an earlier local Activation Broker and/or Remote Device/Relay proposal. Those parts are historical and superseded. Current product direction is direct ChatGPT-to-local Zone MCP connectivity through OpenAI Secure MCP Tunnel, with no Zone MCP-operated cloud Relay or hosted backend. Local ZM-012 consent modes and the former Activation Broker/Named Pipe owner handoff are cancelled. Do not implement old Relay, account, identity-provider, device-enrollment or consent requirements from this document. Use `docs/architecture/DIRECT_LOCAL_TUNNEL_ARCHITECTURE.md` for current boundaries; local Host lifecycle and HTTP-versus-stdio binding remain open.

# T3 Host Supervisor and Protected Rendezvous — Implementation Review

**Status: TECHNICAL IMPLEMENTATION REVIEW / PROPOSED CONTRACT.** The owner has authorized the D3-D6 and local integration implementation scope. This review does not authorize tunnel exposure, OAuth, owner-consent persistence, or OS capabilities.

## 1. Verified current baseline

- `src/http.ts` creates a loopback-only Streamable HTTP endpoint at `127.0.0.1:32145`, with Host/Origin checks and request bounds. It has no local client authentication and registers only `system_info`.
- `src/cli.ts` currently supports help/version, doctor/status, setup and storage commands. It has no Host start/status/stop lifecycle commands.
- `src/security/config.ts` can parse the bootstrap configuration, but the current Host does not load it. The generated `security-config.json` remains a setup template.
- The bootstrap audit destination is still relative (`./logs`); this is not acceptable for a long-lived Host.
- There is no production Host supervisor, singleton lock, protected runtime rendezvous writer/reader, process-creation identity verifier, Host restart manager or stop control.
- The isolated D3/T3 experiment validates a temporary protected record and process identity, but it is not production lifecycle code. Its record checksum is unkeyed and provides corruption detection only.

## 2. Proposed process ownership

Use a small internal Windows PowerShell/.NET supervisor adapter bundled with the npm package. It is an implementation detail invoked by the normal installed npm-module/CLI entry point; it is not a separate installed Native Launcher or user-facing application.

The supervisor owns:
- a Windows global named mutex scoped to the stable installation ID and Windows account SID;
- the Host child process and a Windows Job Object configured with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`;
- the protected rendezvous record and Host generation;
- bounded Host readiness, crash-restart and stop lifecycle.

The supervisor must create the Node Host suspended, assign it to the Job Object, and only then resume it. If assignment fails, terminate the suspended child and fail closed. If the supervisor exits or crashes, closing the Job Object must terminate the Host; the mutex is released by Windows. This prevents an orphaned Host from continuing after the authoritative lifecycle owner disappears.

The Host remains a separate Node process running the existing HTTP entry point. It binds only to `127.0.0.1` and exposes only `system_info` at this stage. The supervisor does not start Secure MCP Tunnel.

## 3. Singleton and rendezvous contract

### 3.1 Singleton

- Mutex name is derived from a fixed protocol prefix, installation ID and a hash of the Windows account SID; it is not a secret.
- Use the Global namespace so two logon sessions of the same Windows account cannot start parallel Hosts.
- Apply an explicit protected DACL for the current account SID, SYSTEM and Builtin Administrators only.
- The supervisor must acquire and retain ownership for its lifetime. An existing, owned mutex means another supervisor is authoritative; do not start a second Host.
- An abandoned mutex is acquired only after Windows reports the abandoned state; the supervisor must validate/reconcile the rendezvous before starting or adopting any Host.

### 3.2 Rendezvous record

Store the record beneath the protected per-user Zone MCP data root. It is a locator, not proof of process identity or endpoint authenticity.

Required fields:
- schema/protocol version;
- installation ID;
- supervisor PID, process creation FILETIME and full image path;
- Host PID, process creation FILETIME and full image path;
- Host instance ID and generation (fresh random values for each Host process incarnation);
- loopback endpoint and port;
- record generation and corruption-detection checksum.

The record contains no OAuth token, Tunnel credential, reusable IPC secret, owner-consent record or capability grant. Apply and read back a protected DACL with exactly the current account SID, SYSTEM and Builtin Administrators. Validate strict schema and a bounded read size before using it.

Before reporting READY, verify both live process identities against PID, creation FILETIME and full image path. PID alone is never sufficient. A rendezvous record never authorizes activation or access.

### 3.3 Stale and malformed state

- If the mutex is owned by a live supervisor, a second CLI invocation must not start another Host. It may report status only after verifying the rendezvous and process identities.
- If the mutex is free and the record references dead processes with matching historical identities, the new supervisor may atomically replace the stale record after verifying the protected directory and file ACLs.
- If a referenced process is still alive but cannot be authenticated, or the record is malformed, oversized, has an unknown schema, unsafe ACL, mismatched image/creation identity, or ambiguous state, preserve it and fail closed. Do not silently delete, adopt or overwrite it.
- A Host crash causes a new Host instance ID and generation. The supervisor may restart the diagnostic-only Host with bounded backoff. It must not copy in-memory authorization or one-time proofs into the new process.
- Supervisor crash closes the Job Object, terminates the Host and releases the mutex. The stale record is reconciled on the next local CLI start.

## 4. Lifecycle and authorization boundary

- `host start`: verify protected setup state; start or discover the one authoritative supervisor; wait for Host readiness and validate the protected rendezvous.
- `host status`: read-only validation of protected storage, supervisor/Host process identity, generation and loopback readiness.
- `host stop`: local CLI request to the supervisor; stop the diagnostic Host and remove the current rendezvous only after the Host is confirmed stopped.
- Host restart always creates a fresh Host instance ID/generation.
- This T3 layer does not restore authorization. Persistent-consent recovery remains governed by OD-ACT-02/07 and requires the separate OD-ACT-06 protected consent record. Current-session and one-time modes do not survive Host restart.
- The supervisor is not an authorization authority and cannot activate the Host. ChatGPT/Tunnel connectivity never creates local owner consent.

## 5. Audit and protected storage dependency

The current relative `audit.directory` value cannot be used by a production Host. Proposed implementation default: a fixed protected directory `%LOCALAPPDATA%\\ZoneMCP\\audit`, derived from the verified `UserDataLocation.root`, not an arbitrary user-supplied path. The directory must be created with the same protected account/SYSTEM/Administrators DACL, reparse-point checks and read-back verification as the existing protected storage.

The Host runtime must receive an absolute canonical audit path under the verified Zone MCP root. It must reject paths outside that root. The CLI setup wizard must not initialize the real profile during development tests; all integration tests use disposable temporary roots. This proposed fixed audit location is an implementation detail for review, not an assertion that the current bootstrap config is already production-ready.

## 6. Hard dependencies and non-goals

This T3 work can supervise only the current diagnostic Host. It does not close or bypass:
- T4 local HTTP endpoint authentication. The HTTP endpoint must not be forwarded through Secure MCP Tunnel until this gate is implemented and validated.
- OD-AUTH-01 / ZM-013 Resource Server provider and token verification.
- ZM-014 official Sign in with ChatGPT eligibility and actual-account pairing.
- OD-ACT-06 persistent-consent schema, DPAPI protection, binding and revocation.
- OD-ACT-08 in-flight operation behavior during revoke/shutdown. No protected task execution is enabled; this gate remains required before tasks exist.
- D3's remaining real second-logon-session/different-user/remote-client checks and acceptance.
- Any OS capability implementation or activation.

No Tunnel client is started, no OAuth route or credential is created, no real Local AppData directory is initialized, and no capability is enabled by this T3 work.

## 7. Implementation and acceptance sequence

1. Add protected audit/runtime directory creation and strict absolute-path-under-root validation; test only in disposable Windows temp roots.
2. Implement the internal supervisor adapter: global mutex DACL, suspended Host creation, Job Object ownership, readiness, stop and crash handling.
3. Implement protected rendezvous creation/read-back, strict schema, process PID+creation-time+image verification, stale/malformed-state handling and atomic replacement.
4. Add local CLI `host start/status/stop` commands. They must not offer capability selection or owner-consent modes through ChatGPT arguments.
5. Test two concurrent supervisors, two logon sessions of the same account, abandoned mutex, supervisor crash, Host crash/restart, PID reuse, image substitution, malformed/oversized/tampered record, unsafe ACL/reparse points, stop races, Job Object cleanup and port collision.
6. Re-run the full Windows 10 test suite and MCP smoke test. Verify that only `system_info` is exposed and all OS capabilities remain false.

**Acceptance rule:** T3 is not closed by a successful single-process startup. It requires repeatable lifecycle, singleton, crash/cleanup and rendezvous-integrity evidence. T4/OAuth/consent gates remain separate.
## Owner decision supersession - T3 protected rendezvous - 2026-12-05

This T3 review was written for the former local owner-activation/consent architecture. The owner cancelled all ZM-012 modes and selected the simpler Desktop Commander-style local-agent trust model. The protected owner-activation rendezvous and its T3 implementation sequence are superseded and must not be treated as an active production gate. The current CLI supervisor artifacts are diagnostic/experimental only; their lifecycle contract must be redesigned around a local Remote Device process and relay connection. Do not deploy or expose the unauthenticated HTTP endpoint remotely. See `docs/ROADMAP.md` for the next design-only stage.