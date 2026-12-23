import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBootstrapStatus, RCOMMANDER_VERSION } from './health.js';
import type { DiagnosticCheck, DiagnosticReport, ReadinessState } from './cli-contracts.js';
import { inspectUserStorage, isRuntimeCredentialPresent, resolveUserDataLocation } from './storage/index.js';
import { getSecretProvider } from './secrets/index.js';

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
async function isSupportedLinuxTarget(architecture: string): Promise<boolean> {
  if (architecture !== 'x64') return false;
  try {
    const release = await readFile('/etc/os-release', 'utf8');
    const id = /^ID=(?:"([^"]+)"|([^\n]+))$/m.exec(release);
    const version = /^VERSION_ID=(?:"([^"]+)"|([^\n]+))$/m.exec(release);
    const distro = (id?.[1] ?? id?.[2] ?? '').trim();
    const versionId = (version?.[1] ?? version?.[2] ?? '').trim();
    return distro === 'ubuntu' && versionId === '26.04';
  } catch {
    return false;
  }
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
    const platformTag = process.platform === 'win32' ? 'windows-amd64' : process.platform === 'linux' ? 'linux-amd64' : 'unsupported';
    const executableName = process.platform === 'win32' ? 'tunnel-client.exe' : 'tunnel-client';
    if (pointer.schemaVersion !== 1 || typeof pointer.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pointer.version) ||
      pointer.platform !== platformTag || pointer.executable !== pointer.version + '/' + platformTag + '/' + executableName) {
      return { state: 'BLOCKED', evidence: 'Tunnel Client current pointer failed strict schema or path validation.' };
    }
    const installDirectory = path.join(componentRoot, pointer.version, platformTag);
    const executablePath = path.join(installDirectory, executableName);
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
    const cloudflaredPath = path.join(installDirectory, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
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

export async function inspectManagedTunnelProfile(root: string): Promise<LocalInspection> {
  const profilePath = process.platform === 'linux'
    ? path.join(root, 'tunnel-client', 'zone-mcp-local.yaml')
    : path.join(root, 'config', 'tunnel-client', 'zone-mcp-local.yaml');
  if (!(await isRegularFile(profilePath))) return { state: 'NOT_CONFIGURED', evidence: 'config/tunnel-client/zone-mcp-local.yaml is absent.' };
  try {
    const profileInfo = await lstat(profilePath);
    if (process.platform === 'linux' && (profileInfo.uid !== process.getuid?.() || (profileInfo.mode & 0o777) !== 0o600)) {
      return { state: 'BLOCKED', evidence: 'Linux Tunnel Client profile owner or private mode is unsafe.' };
    }
    const contents = (await readFile(profilePath, 'utf8')).replace(/^\uFEFF/, '');
    if (contents.length > 64 * 1024) return { state: 'BLOCKED', evidence: 'Tunnel Client profile exceeds its bounded size.' };
    let parsed: unknown;
    try { parsed = JSON.parse(contents) as unknown; } catch { parsed = undefined; }
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const profile = parsed as Record<string, unknown>;
      const controlPlane = profile.control_plane;
      const mcp = profile.mcp;
      if (typeof controlPlane !== 'object' || controlPlane === null || Array.isArray(controlPlane) ||
          typeof mcp !== 'object' || mcp === null || Array.isArray(mcp)) {
        return { state: 'BLOCKED', evidence: 'Tunnel Client JSON/YAML profile is missing control-plane or MCP configuration.' };
      }
      const control = controlPlane as Record<string, unknown>;
      const mcpConfig = mcp as Record<string, unknown>;
      const commands = mcpConfig.commands;
      const safeCredentialReference = control.api_key === 'env:CONTROL_PLANE_API_KEY';
      const validTunnelId = typeof control.tunnel_id === 'string' && /^tunnel_[a-f0-9]{32}$/.test(control.tunnel_id);
      const command = Array.isArray(commands) && typeof commands[0] === 'object' && commands[0] !== null
        ? (commands[0] as Record<string, unknown>).command
        : undefined;
      const stdioCommand = Array.isArray(commands) && commands.length === 1 &&
        typeof commands[0] === 'object' && commands[0] !== null &&
        (commands[0] as Record<string, unknown>).channel === 'main' &&
        typeof command === 'string' &&
        /^node .+\/dist\/index\.js$/.test(command.replaceAll('\\', '/'));
      if (!safeCredentialReference) return { state: 'BLOCKED', evidence: 'Tunnel profile must reference CONTROL_PLANE_API_KEY; literal or ambiguous credentials are rejected.' };
      if (!validTunnelId) return { state: 'BLOCKED', evidence: 'Tunnel profile must contain one valid tunnel ID.' };
      if (!stdioCommand) return { state: 'BLOCKED', evidence: 'Tunnel profile must launch the packaged RCommander stdio entrypoint.' };
      return { state: 'READY', evidence: 'Managed stdio profile is present, references the protected platform secret and targets the packaged RCommander MCP entrypoint.' };
    }
    const apiKeyLines = contents.split(/\r?\n/).filter((line) => /^\s*api_key\s*:/.test(line));
    const commandLines = contents.split(/\r?\n/).filter((line) => /^\s*command\s*:/.test(line));
    const safeCredentialReference = apiKeyLines.length === 1 && /^\s*api_key\s*:\s*["']?env:CONTROL_PLANE_API_KEY["']?\s*$/.test(apiKeyLines[0]!);
    const stdioCommand = commandLines.length === 1 && /^\s*command\s*:\s*"node [^"]*dist[\\/]index\.js"\s*$/.test(commandLines[0]!);
    if (!safeCredentialReference) return { state: 'BLOCKED', evidence: 'Tunnel profile must reference CONTROL_PLANE_API_KEY; literal or ambiguous credentials are rejected.' };
    if (!stdioCommand) return { state: 'BLOCKED', evidence: 'Tunnel profile must launch the packaged RCommander stdio entrypoint.' };
    return { state: 'READY', evidence: 'Managed stdio profile is present and references the protected platform secret through CONTROL_PLANE_API_KEY.' };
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

  const supportedLinux = platform === 'linux' ? await isSupportedLinuxTarget(architecture) : false;
  checks.push(platform === 'win32'
    ? check('runtime.os', 'READY', 'Supported Windows runtime detected.', 'platform=' + platform + '; architecture=' + architecture)
    : supportedLinux
      ? check('runtime.os', 'READY', 'Supported Ubuntu 26.04 LTS x86_64 runtime detected.', 'platform=linux; distribution=Ubuntu 26.04; architecture=' + architecture)
      : check('runtime.os', 'BLOCKED', 'The current operating system is outside the verified support baseline.', 'platform=' + platform + '; architecture=' + architecture, 'Use Windows 10 22H2 or newer, or Ubuntu 26.04 LTS x86_64.'));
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
    storage.state === 'READY' ? (platform === 'linux' ? 'Protected per-user data root and owner/mode protections are verified.' : 'Protected per-user data root and Windows ACL are verified.') : storage.state === 'NOT_CONFIGURED' ? 'Protected per-user data root has not been initialized.' : 'Protected per-user data root could not be verified.',
    storage.state === 'READY' ? (platform === 'linux' ? 'XDG user data root, local path components, effective UID ownership and private modes were verified.' : 'Windows Known Folder, local path components and exact user/SYSTEM/Administrators ACL were verified.') : storage.detail,
    storage.state === 'NOT_CONFIGURED' ? 'Run "rcommander storage init" to create the protected data root and initial setup journal.' : undefined));
  checks.push(check('storage.setup_journal', storageState,
    storage.state === 'READY' ? 'Version 1 setup journal and managed directory protections are valid.' : storage.state === 'NOT_CONFIGURED' ? 'No initialized setup journal is available.' : 'Setup journal or managed directory state is blocked by storage verification.',
    storage.state === 'READY' ? (platform === 'linux' ? 'Strict schema, bounded size, managed directory tree, effective UID ownership and private modes were verified.' : 'Strict schema, bounded size, managed directory tree, ownership and private permissions were verified.') : storage.detail,
    storage.state === 'NOT_CONFIGURED' ? 'Run "rcommander storage init"; malformed or unknown entries are never overwritten.' : undefined));

  const stdioEntry = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './index.ts' : './index.js', import.meta.url));
  checks.push(await isRegularFile(stdioEntry)
    ? check('host.process', 'READY', 'Production MCP stdio entrypoint is packaged; Tunnel Client owns the child process lifecycle.', 'entry=' + path.basename(stdioEntry) + '; transport=stdio')
    : check('host.process', 'BLOCKED', 'Production MCP stdio entrypoint is missing or unsafe.', 'Expected the packaged RCommander stdio entrypoint beside diagnostics.', 'Rebuild and reinstall the RCommander npm package.'));

  checks.push(check('security.trust_model', 'READY', 'Local trust model uses the launching OS account and native filesystem/process permission boundaries.', 'No separate local consent broker, Security Engine authorization layer or OAuth Resource Server gate is required for the approved stdio tunnel path.'));
  const capabilities = getBootstrapStatus().capabilities;
  const localAccessAvailable = capabilities.filesystem && capabilities.processes && capabilities.git && (platform === 'linux' || capabilities.commands);
  checks.push(localAccessAvailable
    ? check('security.capabilities', 'READY', 'Local filesystem, process and Git capabilities are registered under the Host process account.', 'The launching OS account and native filesystem/process permissions remain the effective privilege boundary; platform-specific command and desktop tools are reported separately.')
    : check('security.capabilities', 'BLOCKED', 'Expected local-PC capabilities are not registered.', 'The current MCP bootstrap capability invariant failed.'));

  const root = typeof storage.root === 'string' ? storage.root : undefined;
  let configRoot = root;
  if (root !== undefined && process.platform === 'linux') {
    try { const location = await resolveUserDataLocation(); configRoot = location.xdgPaths?.config ?? root; }
    catch { configRoot = root; }
  }
  const tunnelInstall = root === undefined ? { state: 'NOT_CONFIGURED', evidence: 'Protected RCommander data root is unavailable.' } as const : await inspectManagedTunnelClient(root);
  checks.push(check('tunnel.binary', tunnelInstall.state,
    tunnelInstall.state === 'READY' ? 'Verified Tunnel Client is installed in the managed RCommander components directory.' : tunnelInstall.state === 'NOT_CONFIGURED' ? 'No managed Tunnel Client installation is selected.' : 'Managed Tunnel Client installation failed verification.',
    tunnelInstall.evidence,
    tunnelInstall.state === 'NOT_CONFIGURED' ? 'Run "rcommander tunnel install" to download and verify the official release.' : undefined));

  const tunnelProfile = configRoot === undefined ? { state: 'NOT_CONFIGURED', evidence: 'Protected RCommander config root is unavailable.' } as const : await inspectManagedTunnelProfile(configRoot);
  checks.push(check('tunnel.profile', tunnelProfile.state,
    tunnelProfile.state === 'READY' ? 'Managed Tunnel Client stdio profile is valid.' : tunnelProfile.state === 'NOT_CONFIGURED' ? 'No managed Tunnel Client profile is configured.' : 'Managed Tunnel Client profile failed safety validation.',
    tunnelProfile.evidence,
    tunnelProfile.state === 'NOT_CONFIGURED' ? 'Configure the platform-specific managed tunnel profile using the protected platform secret reference.' : undefined));

  let credentialState: ReadinessState = 'NOT_CONFIGURED';
  let credentialEvidence = 'The exact RCommander runtime credential target has not been checked because no valid managed profile is present.';
  if (tunnelProfile.state === 'READY') {
    try {
      const provider = getSecretProvider();
      const store = await provider.inspect('runtime');
      if (store.state !== 'available') {
        credentialState = 'NOT_VERIFIED';
        credentialEvidence = store.state === 'locked'
          ? 'The platform secret store is locked; runtime secret access is fail-closed.'
          : 'The platform secret store is unavailable or not verifiable (' + (store.reasonCode ?? store.state) + ').';
      } else {
        const present = await isRuntimeCredentialPresent();
        credentialState = present ? 'READY' : 'NOT_CONFIGURED';
        credentialEvidence = present ? 'The exact RCommander runtime secret exists in the platform secret store; secret bytes were not exposed.' : 'The exact RCommander runtime secret is absent from the platform secret store.';
      }
    } catch {
      credentialState = 'NOT_VERIFIED';
      credentialEvidence = 'The platform secret provider could not verify the exact runtime credential target.';
    }
  }
  checks.push(check('tunnel.credential', credentialState,
    credentialState === 'READY' ? 'RCommander runtime secret is present in the platform secret store.' : credentialState === 'NOT_CONFIGURED' ? 'RCommander runtime credential is not configured.' : 'RCommander runtime credential presence could not be verified.',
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
