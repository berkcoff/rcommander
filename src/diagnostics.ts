import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBootstrapStatus, RCOMMANDER_VERSION } from './health.js';
import type { DiagnosticCheck, DiagnosticReport, ReadinessState } from './cli-contracts.js';
import { inspectUserStorage, isRuntimeCredentialPresent } from './storage/index.js';
import { getWatchdogManagerStatus } from './watchdog/manager.js';

interface PackageMetadata { name?: unknown; version?: unknown; private?: unknown; bin?: unknown; engines?: unknown; }
interface TunnelPointer { schemaVersion?: unknown; version?: unknown; platform?: unknown; executable?: unknown; }
interface TunnelInstallManifest { schemaVersion?: unknown; version?: unknown; platform?: unknown; archiveSha256?: unknown; provenance?: unknown; provenanceVerified?: unknown; binarySha256?: unknown; cloudflaredSha256?: unknown; }
type LocalInspection = { state: 'READY'; evidence: string; version?: string } | { state: 'NOT_CONFIGURED'; evidence: string } | { state: 'BLOCKED'; evidence: string };

function check(id: string, state: ReadinessState, summary: string, evidence: string, remediation?: string): DiagnosticCheck {
  return remediation === undefined ? { id, state, summary, evidence } : { id, state, summary, evidence, remediation };
}
function npmVersionFromUserAgent(userAgent: string | undefined): string | undefined {
  if (userAgent === undefined) return undefined;
  return /^npm\/(\d+\.\d+\.\d+)(?:\s|$)/.exec(userAgent)?.[1];
}
async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    const info = await lstat(filePath);
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}
async function readJson(filePath: string): Promise<unknown> {
  const contents = (await readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
  return JSON.parse(contents) as unknown;
}
async function readPackageMetadata(): Promise<PackageMetadata | undefined> {
  try {
    const packagePath = fileURLToPath(new URL('../package.json', import.meta.url));
    return JSON.parse(await readFile(packagePath, 'utf8')) as PackageMetadata;
  } catch {
    return undefined;
  }
}

async function inspectManagedTunnelClient(root: string): Promise<LocalInspection> {
  const componentRoot = path.join(root, 'components', 'tunnel-client');
  const pointerPath = path.join(componentRoot, 'current.json');
  if (!(await isRegularFile(pointerPath))) return { state: 'NOT_CONFIGURED', evidence: 'components/tunnel-client/current.json is absent.' };
  try {
    const pointer = await readJson(pointerPath) as TunnelPointer;
    if (pointer.schemaVersion !== 1 || typeof pointer.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pointer.version) ||
      pointer.platform !== 'windows-amd64' || pointer.executable !== pointer.version + '/windows-amd64/tunnel-client.exe') {
      return { state: 'BLOCKED', evidence: 'Tunnel Client current pointer failed strict schema or path validation.' };
    }
    const installDirectory = path.join(componentRoot, pointer.version, 'windows-amd64');
    const executablePath = path.join(installDirectory, 'tunnel-client.exe');
    const manifestPath = path.join(installDirectory, 'zone-mcp-install-manifest.json');
    if (!(await isRegularFile(executablePath)) || !(await isRegularFile(manifestPath))) {
      return { state: 'BLOCKED', evidence: 'Current Tunnel Client executable or install manifest is missing or unsafe.' };
    }
    const manifest = await readJson(manifestPath) as TunnelInstallManifest;
    if (manifest.schemaVersion !== 1 || manifest.version !== pointer.version || manifest.platform !== pointer.platform ||
      typeof manifest.archiveSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(manifest.archiveSha256) ||
      typeof manifest.provenance !== 'string' || !manifest.provenance.includes('verified') || manifest.provenanceVerified !== true ||
      typeof manifest.binarySha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(manifest.binarySha256) ||
      typeof manifest.cloudflaredSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(manifest.cloudflaredSha256)) {
      return { state: 'BLOCKED', evidence: 'Tunnel Client install manifest failed strict provenance or binary-hash metadata checks.' };
    }
    const cloudflaredPath = path.join(installDirectory, 'cloudflared.exe');
    if (!(await isRegularFile(cloudflaredPath))) return { state: 'BLOCKED', evidence: 'Managed cloudflared.exe is missing or unsafe.' };
    const binaryHash = createHash('sha256').update(await readFile(executablePath)).digest('hex');
    const cloudflaredHash = createHash('sha256').update(await readFile(cloudflaredPath)).digest('hex');
    if (binaryHash !== manifest.binarySha256 || cloudflaredHash !== manifest.cloudflaredSha256) {
      return { state: 'BLOCKED', evidence: 'Managed Tunnel Client executable hash does not match the protected installation manifest.' };
    }
    return { state: 'READY', version: pointer.version, evidence: 'Managed Tunnel Client ' + pointer.version + ' passed provenance metadata and executable SHA-256 verification.' };
  } catch {
    return { state: 'BLOCKED', evidence: 'Managed Tunnel Client pointer or manifest could not be read safely.' };
  }
}

async function inspectManagedTunnelProfile(root: string): Promise<LocalInspection> {
  const profilePath = path.join(root, 'config', 'tunnel-client', 'zone-mcp-local.yaml');
  if (!(await isRegularFile(profilePath))) return { state: 'NOT_CONFIGURED', evidence: 'config/tunnel-client/zone-mcp-local.yaml is absent.' };
  try {
    const contents = (await readFile(profilePath, 'utf8')).replace(/^\uFEFF/, '');
    const apiKeyLines = contents.split(/\r?\n/).filter((line) => /^\s*api_key\s*:/.test(line));
    const commandLines = contents.split(/\r?\n/).filter((line) => /^\s*command\s*:/.test(line));
    const safeCredentialReference = apiKeyLines.length === 1 && /^\s*api_key\s*:\s*["']?env:CONTROL_PLANE_API_KEY["']?\s*$/.test(apiKeyLines[0]!);
    const stdioCommand = commandLines.length === 1 && /^\s*command\s*:\s*"node [^"]*dist\/index\.js"\s*$/.test(commandLines[0]!);
    if (!safeCredentialReference) return { state: 'BLOCKED', evidence: 'Tunnel profile must reference CONTROL_PLANE_API_KEY; literal or ambiguous credentials are rejected.' };
    if (!stdioCommand) return { state: 'BLOCKED', evidence: 'Tunnel profile must launch the packaged RCommander stdio entrypoint.' };
    return { state: 'READY', evidence: 'Managed stdio profile is present and references the protected Credential Manager secret through CONTROL_PLANE_API_KEY.' };
  } catch {
    return { state: 'BLOCKED', evidence: 'Managed Tunnel Client profile could not be read safely.' };
  }
}

/** Read-only local storage, package and Tunnel Client inspection; no network probes, process-list scans or file writes. */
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
    : check('runtime.os', 'BLOCKED', 'RCommander currently targets Windows.', 'platform=' + platform + '; architecture=' + architecture, 'Run the Windows build on a supported Windows installation.'));
  checks.push(Number.isInteger(parsedNodeMajor) && parsedNodeMajor >= 20
    ? check('runtime.node', 'READY', 'Node.js meets the declared engine floor.', 'node=' + nodeVersion + '; required>=20')
    : check('runtime.node', 'BLOCKED', 'Node.js does not meet the declared engine floor.', 'node=' + nodeVersion + '; required>=20', 'Install a supported Node.js 20 or newer release.'));
  checks.push(npmVersion !== undefined
    ? check('runtime.npm', 'READY', 'npm invocation context detected.', 'npm=' + npmVersion)
    : check('runtime.npm', 'NOT_VERIFIED', 'npm version is not exposed by this invocation.', 'npm_config_user_agent is absent or does not contain a valid npm version.', 'Run the CLI through npm/npx to expose the npm invocation context.'));

  const packageBin = packageMetadata?.bin;
  const cliBin = typeof packageBin === 'object' && packageBin !== null ? (packageBin as Record<string, unknown>)['rcommander'] : undefined;
  const engines = typeof packageMetadata?.engines === 'object' && packageMetadata.engines !== null
    ? packageMetadata.engines as Record<string, unknown>
    : undefined;
  const packageValid = packageMetadata?.name === 'rcommander' &&
    packageMetadata.version === RCOMMANDER_VERSION &&
    packageMetadata.private === true &&
    engines?.node === '>=20' &&
    cliBin === './dist/cli.js';
  checks.push(packageValid
    ? check('package.cli', 'READY', 'Package metadata and CLI entry point are consistent.', 'name=rcommander; version=' + RCOMMANDER_VERSION + '; private=true; bin=' + String(cliBin))
    : check('package.cli', packageMetadata === undefined ? 'ERROR' : 'BLOCKED', 'Package metadata or CLI entry point is missing or inconsistent.', 'Expected rcommander package, matching version, private=true, Node >=20 and bin=./dist/cli.js.', 'Restore the expected package metadata and rebuild the project.'));

  const storage = await inspectUserStorage();
  const storageState: ReadinessState = storage.state === 'READY' ? 'READY' : storage.state === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'BLOCKED';
  checks.push(check('storage.user_root', storageState,
    storage.state === 'READY' ? 'Protected per-user data root and Windows ACL are verified.' : storage.state === 'NOT_CONFIGURED' ? 'Protected per-user data root has not been initialized.' : 'Protected per-user data root could not be verified.',
    storage.state === 'READY' ? 'Windows Known Folder, local path components and exact user/SYSTEM/Administrators ACL were verified.' : storage.detail,
    storage.state === 'NOT_CONFIGURED' ? 'Run "rcommander storage init" to create the protected data root and initial setup journal.' : undefined));
  checks.push(check('storage.setup_journal', storageState,
    storage.state === 'READY' ? 'Version 1 setup journal and managed directory ACLs are valid.' : storage.state === 'NOT_CONFIGURED' ? 'No initialized setup journal is available.' : 'Setup journal or managed directory state is blocked by storage verification.',
    storage.state === 'READY' ? 'Strict schema, bounded size, managed directory tree and protected ACLs were verified.' : storage.detail,
    storage.state === 'NOT_CONFIGURED' ? 'Run "rcommander storage init"; malformed or unknown entries are never overwritten.' : undefined));

  const stdioEntry = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './index.ts' : './index.js', import.meta.url));
  checks.push(await isRegularFile(stdioEntry)
    ? check('host.process', 'READY', 'Production MCP stdio entrypoint is packaged; Tunnel Client owns the child process lifecycle.', 'entry=' + path.basename(stdioEntry) + '; transport=stdio')
    : check('host.process', 'BLOCKED', 'Production MCP stdio entrypoint is missing or unsafe.', 'Expected the packaged RCommander stdio entrypoint beside diagnostics.', 'Rebuild and reinstall the RCommander npm package.'));

  checks.push(check('security.trust_model', 'READY', 'Owner-approved local trust model uses the launching Windows account and OS ACL/UAC boundaries.', 'No separate local consent broker, Security Engine authorization layer or OAuth Resource Server gate is required for the approved stdio tunnel path.'));
  const capabilities = getBootstrapStatus().capabilities;
  const localAccessAvailable = capabilities.filesystem && capabilities.commands && capabilities.processes && capabilities.git;
  checks.push(localAccessAvailable
    ? check('security.capabilities', 'READY', 'Local filesystem, PowerShell command, process and Git capabilities are registered under the Host process account.', 'Windows account permissions remain the effective privilege boundary; capability categories are controlled in ChatGPT plugin settings.')
    : check('security.capabilities', 'BLOCKED', 'Expected local-PC capabilities are not registered.', 'The current MCP bootstrap capability invariant failed.'));

  const root = typeof storage.root === 'string' ? storage.root : undefined;
  const tunnelInstall = root === undefined ? { state: 'NOT_CONFIGURED', evidence: 'Protected RCommander data root is unavailable.' } as const : await inspectManagedTunnelClient(root);
  checks.push(check('tunnel.binary', tunnelInstall.state,
    tunnelInstall.state === 'READY' ? 'Verified Tunnel Client is installed in the managed RCommander components directory.' : tunnelInstall.state === 'NOT_CONFIGURED' ? 'No managed Tunnel Client installation is selected.' : 'Managed Tunnel Client installation failed verification.',
    tunnelInstall.evidence,
    tunnelInstall.state === 'NOT_CONFIGURED' ? 'Run "rcommander tunnel install" to download and verify the official release.' : undefined));

  const tunnelProfile = root === undefined ? { state: 'NOT_CONFIGURED', evidence: 'Protected RCommander data root is unavailable.' } as const : await inspectManagedTunnelProfile(root);
  checks.push(check('tunnel.profile', tunnelProfile.state,
    tunnelProfile.state === 'READY' ? 'Managed Tunnel Client stdio profile is valid.' : tunnelProfile.state === 'NOT_CONFIGURED' ? 'No managed Tunnel Client profile is configured.' : 'Managed Tunnel Client profile failed safety validation.',
    tunnelProfile.evidence,
    tunnelProfile.state === 'NOT_CONFIGURED' ? 'Configure config/tunnel-client/zone-mcp-local.yaml using the protected Credential Manager reference.' : undefined));

  let credentialState: ReadinessState = 'NOT_CONFIGURED';
  let credentialEvidence = 'The exact RCommander runtime credential target has not been checked because no valid managed profile is present.';
  if (tunnelProfile.state === 'READY') {
    try {
      const present = await isRuntimeCredentialPresent();
      credentialState = present ? 'READY' : 'NOT_CONFIGURED';
      credentialEvidence = present ? 'The exact generic Credential Manager target exists; secret bytes were not read or exposed.' : 'The exact RCommander runtime credential target is absent from Windows Credential Manager.';
    } catch {
      credentialState = 'NOT_VERIFIED';
      credentialEvidence = 'Windows Credential Manager could not verify the exact runtime credential target.';
    }
  }
  checks.push(check('tunnel.credential', credentialState,
    credentialState === 'READY' ? 'RCommander runtime credential is present in Windows Credential Manager.' : credentialState === 'NOT_CONFIGURED' ? 'RCommander runtime credential is not configured.' : 'RCommander runtime credential presence could not be verified.',
    credentialEvidence,
    credentialState === 'NOT_CONFIGURED' ? 'Create or restore the exact RCommander runtime credential through the approved setup flow.' : undefined));

  const tunnelTransportState: ReadinessState = tunnelInstall.state === 'BLOCKED' || tunnelProfile.state === 'BLOCKED'
    ? 'BLOCKED'
    : tunnelInstall.state !== 'READY' || tunnelProfile.state !== 'READY' || credentialState !== 'READY'
      ? 'NOT_CONFIGURED'
      : 'NOT_VERIFIED';
  checks.push(check('tunnel.transport', tunnelTransportState,
    tunnelTransportState === 'NOT_VERIFIED' ? 'Managed stdio tunnel configuration is ready; live tunnel connectivity has not been verified by this read-only diagnostic.' : tunnelTransportState === 'BLOCKED' ? 'Tunnel forwarding is blocked by an invalid binary or unsafe profile.' : 'Managed stdio tunnel is not fully configured.',
    'Transport=stdio; no HTTP endpoint, OAuth Resource Server or separate local activation broker is used.',
    tunnelTransportState === 'NOT_CONFIGURED' ? 'Complete the missing Tunnel Client installation, profile or Credential Manager setup.' : tunnelTransportState === 'NOT_VERIFIED' ? 'Run "rcommander tunnel doctor" and then "rcommander start" when lifecycle commands are available.' : undefined));

  let watchdogState: ReadinessState = 'NOT_VERIFIED';
  let watchdogSummary = 'Watchdog state could not be verified by read-only diagnostics.';
  let watchdogEvidence = 'No daemon process or recovery action was started by doctor.';
  if (platform === 'win32' && storage.state === 'READY') {
    try {
      const watchdog = await getWatchdogManagerStatus();
      watchdogState = watchdog.daemon === 'STALE' || watchdog.daemon === 'UNKNOWN' ? 'NOT_VERIFIED' : 'READY';
      watchdogSummary = watchdog.enabled
        ? watchdog.daemon === 'RUNNING' ? 'Tunnel Watchdog is enabled and its managed daemon is running.' : 'Tunnel Watchdog is enabled but its daemon is not running.'
        : 'Tunnel Watchdog is disabled; automatic recovery is not armed.';
      watchdogEvidence = 'enabled=' + watchdog.enabled + '; daemon=' + watchdog.daemon + (watchdog.pid === undefined ? '' : '; pid=' + watchdog.pid);
    } catch {
      watchdogState = 'NOT_VERIFIED';
      watchdogSummary = 'Tunnel Watchdog configuration or daemon state could not be verified.';
      watchdogEvidence = 'No configuration or process changes were made.';
    }
  }
  checks.push(check('watchdog.state', watchdogState, watchdogSummary, watchdogEvidence,
    watchdogState === 'NOT_VERIFIED' ? 'Run rcommander watchdog status and inspect the Watchdog lock/configuration before enabling recovery.' : undefined));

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
    service: 'rcommander',
    version: RCOMMANDER_VERSION,
    generatedAt: new Date().toISOString(),
    platform: { os: platform, architecture, nodeVersion },
    summary: { total: checks.length, ready: byState.READY, byState, overall },
    checks
  };
}
