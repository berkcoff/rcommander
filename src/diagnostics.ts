import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getBootstrapStatus, ZONE_MCP_VERSION } from './health.js';
import type { DiagnosticCheck, DiagnosticReport, ReadinessState } from './cli-contracts.js';
import { inspectUserStorage } from './storage/index.js';
import { inspectSetupConfig } from './setup/inspect.js';

interface PackageMetadata { name?: unknown; version?: unknown; private?: unknown; bin?: unknown; engines?: unknown; }

function check(id: string, state: ReadinessState, summary: string, evidence: string, remediation?: string): DiagnosticCheck {
  return remediation === undefined ? { id, state, summary, evidence } : { id, state, summary, evidence, remediation };
}
function npmVersionFromUserAgent(userAgent: string | undefined): string | undefined {
  if (userAgent === undefined) return undefined;
  return /^npm\/(\d+\.\d+\.\d+)(?:\s|$)/.exec(userAgent)?.[1];
}
async function readPackageMetadata(): Promise<PackageMetadata | undefined> {
  try {
    const packagePath = fileURLToPath(new URL('../package.json', import.meta.url));
    return JSON.parse(await readFile(packagePath, 'utf8')) as PackageMetadata;
  } catch {
    return undefined;
  }
}

/** Read-only storage/ACL inspection; no network probes, process-list scans or file writes. */
export async function collectDiagnostics(environment: NodeJS.ProcessEnv = process.env): Promise<DiagnosticReport> {
  const packageMetadata = await readPackageMetadata();
  const platform = process.platform;
  const architecture = process.arch;
  const nodeVersion = process.version;
  const nodeMajor = /^v?(\d+)\./.exec(nodeVersion)?.[1];
  const parsedNodeMajor = nodeMajor === undefined ? Number.NaN : Number(nodeMajor);
  const npmVersion = npmVersionFromUserAgent(environment.npm_config_user_agent);
  const checks: DiagnosticCheck[] = [];

  checks.push(platform === 'win32'
    ? check('runtime.os', 'READY', 'Windows runtime detected.', 'platform=' + platform + '; architecture=' + architecture)
    : check('runtime.os', 'BLOCKED', 'Zone MCP currently targets Windows.', 'platform=' + platform + '; architecture=' + architecture, 'Run the Windows build on a supported Windows installation.'));
  checks.push(Number.isInteger(parsedNodeMajor) && parsedNodeMajor >= 20
    ? check('runtime.node', 'READY', 'Node.js meets the declared engine floor.', 'node=' + nodeVersion + '; required>=20')
    : check('runtime.node', 'BLOCKED', 'Node.js does not meet the declared engine floor.', 'node=' + nodeVersion + '; required>=20', 'Install a supported Node.js 20 or newer release.'));
  checks.push(npmVersion !== undefined
    ? check('runtime.npm', 'READY', 'npm invocation context detected.', 'npm=' + npmVersion)
    : check('runtime.npm', 'NOT_VERIFIED', 'npm version is not exposed by this invocation.', 'npm_config_user_agent is absent or does not contain a valid npm version.', 'Run the CLI through npm/npx to expose the npm invocation context.'));

  const packageBin = packageMetadata?.bin;
  const cliBin = typeof packageBin === 'object' && packageBin !== null ? (packageBin as Record<string, unknown>)['zone-mcp'] : undefined;
  const engines = typeof packageMetadata?.engines === 'object' && packageMetadata.engines !== null
    ? packageMetadata.engines as Record<string, unknown>
    : undefined;
  const packageValid = packageMetadata?.name === 'zone-mcp' &&
    packageMetadata.version === ZONE_MCP_VERSION &&
    packageMetadata.private === true &&
    engines?.node === '>=20' &&
    cliBin === './dist/cli.js';
  checks.push(packageValid
    ? check('package.cli', 'READY', 'Package metadata and CLI entry point are consistent.', 'name=zone-mcp; version=' + ZONE_MCP_VERSION + '; private=true; bin=' + String(cliBin))
    : check('package.cli', packageMetadata === undefined ? 'ERROR' : 'BLOCKED', 'Package metadata or CLI entry point is missing or inconsistent.', 'Expected zone-mcp package, matching version, private=true, Node >=20 and bin=./dist/cli.js.', 'Restore the expected package metadata and rebuild the project.'));

  const storage = await inspectUserStorage();
  const storageState: ReadinessState = storage.state === 'READY' ? 'READY' : storage.state === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'BLOCKED';
  checks.push(check('storage.user_root', storageState,
    storage.state === 'READY' ? 'Protected per-user data root and Windows ACL are verified.' : storage.state === 'NOT_CONFIGURED' ? 'Protected per-user data root has not been initialized.' : 'Protected per-user data root could not be verified.',
    storage.state === 'READY' ? 'Windows Known Folder, local path components and exact user/SYSTEM/Administrators ACL were verified.' : storage.detail,
    storage.state === 'NOT_CONFIGURED' ? 'Run "zone-mcp storage init" to create the protected data root and initial setup journal.' : undefined));
  checks.push(check('storage.setup_journal', storageState,
    storage.state === 'READY' ? 'Version 1 setup journal is valid and protected.' : storage.state === 'NOT_CONFIGURED' ? 'No initialized setup journal is available.' : 'Setup journal state is blocked by a storage verification failure.',
    storage.state === 'READY' ? 'Strict schema, bounded size and file ACL were verified.' : storage.detail,
    storage.state === 'NOT_CONFIGURED' ? 'Run "zone-mcp storage init"; malformed or unknown journal versions are never overwritten.' : undefined));
  const config = await inspectSetupConfig();
  checks.push(check('config.parse', config.state,
    config.state === 'READY' ? 'Protected deny-by-default configuration is valid.' : config.state === 'NOT_CONFIGURED' ? 'Protected configuration has not been initialized.' : 'Protected configuration is blocked by validation.',
    config.detail,
    config.state === 'NOT_CONFIGURED' ? 'Run the interactive zone-mcp setup wizard.' : undefined));
  checks.push(check('security.policy', 'NOT_VERIFIED', 'No effective runtime policy has been loaded by the CLI.', 'The existing Security Engine is not started or configured by doctor.', 'Do not interpret this diagnostic as an authorization grant.'));
  const capabilities = getBootstrapStatus().capabilities;
  const localAccessAvailable = capabilities.filesystem && capabilities.commands && capabilities.processes && capabilities.git;
  checks.push(localAccessAvailable
    ? check('security.capabilities', 'READY', 'Local filesystem, PowerShell command, process and Git capabilities are registered under the Host process account.', 'Windows account permissions remain the effective privilege boundary; no local consent or path-grant layer is used.')
    : check('security.capabilities', 'BLOCKED', 'Expected local-PC capabilities are not registered.', 'The current MCP bootstrap capability invariant failed.'));
  checks.push(check('host.process', 'NOT_CONFIGURED', 'Managed Host supervisor is not implemented.', 'No canonical Host supervisor or authenticated lifecycle query exists.', 'Host lifecycle remains gated by OD-ACT decisions and the local activation design.'));
  checks.push(check('host.endpoint', 'BLOCKED', 'The development HTTP endpoint is not approved for tunnel exposure.', 'OAuth Resource Server verification and local endpoint authentication are not implemented.', 'Keep the endpoint loopback-only until both authentication gates are implemented and reviewed.'));
  checks.push(check('tunnel.binary', 'NOT_CONFIGURED', 'No verified tunnel-client installation is managed by Zone MCP.', 'CLI-1 does not search for or execute arbitrary tunnel-client binaries.', 'Tunnel-client acquisition is deferred until the transport security gates close.'));
  checks.push(check('tunnel.profile', 'NOT_CONFIGURED', 'No protected tunnel profile is configured.', 'The protected user data root and credential storage are not implemented.', 'Do not create or store tunnel credentials in the current CLI.'));
  checks.push(check('tunnel.transport', 'BLOCKED', 'Secure MCP Tunnel forwarding is disabled.', 'The local endpoint lacks OAuth Resource Server verification and local endpoint authentication.', 'Do not start tunnel forwarding before the endpoint and Host trust gates close.'));
  checks.push(check('oauth.resource', 'BLOCKED', 'MCP Resource Server authentication is not implemented.', 'OD-AUTH-01 remains open; no access-token verifier is configured.', 'Resolve the approved OAuth provider and implement independent Resource Server token validation.'));
  checks.push(check('chatgpt.identity', 'NOT_VERIFIED', 'ChatGPT account pairing is not available in this build.', 'Official Sign in with ChatGPT eligibility remains unresolved; no verified pairing record exists.', 'Do not substitute a third-party identity provider.'));
  checks.push(check('owner.activation', 'BLOCKED', 'Local owner activation is not implemented.', 'No PowerShell Launcher, Activation Broker or Host-bound IPC exists.', 'ChatGPT and tunnel connectivity must never activate local Windows access.'));

  const byState: Record<ReadinessState, number> = {
    READY: 0, NOT_CONFIGURED: 0, NEEDS_USER_ACTION: 0, BLOCKED: 0,
    UNAVAILABLE: 0, ERROR: 0, NOT_VERIFIED: 0
  };
  for (const item of checks) byState[item.state] += 1;
  const overall: DiagnosticReport['summary']['overall'] = byState.BLOCKED > 0
    ? 'BLOCKED'
    : checks.every((item) => item.state === 'READY') ? 'READY' : 'INCOMPLETE';

  return {
    schemaVersion: 1,
    service: 'zone-mcp',
    version: ZONE_MCP_VERSION,
    generatedAt: new Date().toISOString(),
    platform: { os: platform, architecture, nodeVersion },
    summary: { total: checks.length, ready: byState.READY, byState, overall },
    checks
  };
}
