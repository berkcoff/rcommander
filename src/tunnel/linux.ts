import { createHash, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { lstat, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { getSecretProvider } from '../secrets/index.js';
import { inspectUserStorage, resolveUserDataLocation, assertNoReparsePoints } from '../storage/index.js';

const execFileAsync = promisify(execFile);
const RUNTIME_TARGET = 'ZoneMCP-OpenAI-Tunnel-RuntimeKey';
const RUNTIME_ALIAS = 'zonemcp';
const RUNTIME_TUNNEL_ID = 'tunnel_6b13f9ae3e6081919836cb8abe06efea';
const PROFILE_NAME = 'zone-mcp-local';
const RUNTIME_API_KEY_REF = 'env:CONTROL_PLANE_API_KEY';
const MAX_OUTPUT = 64 * 1024;

export interface LinuxTunnelResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: 0 | 1 | 2;
}

interface TunnelPaths {
  readonly binary: string;
  readonly profileDir: string;
  readonly profilePath: string;
  readonly xdg: { config: string; data: string; state: string; cache: string };
  readonly userId: number;
}

interface RuntimeStatus {
  readonly process_running?: boolean;
  readonly healthy?: boolean;
  readonly ready?: boolean;
  readonly runtime_state?: string;
  readonly state?: string;
  readonly [key: string]: unknown;
}

function safeResult(stdout: string, stderr: string, exitCode: 0 | 1 | 2): LinuxTunnelResult {
  return { stdout, stderr, exitCode };
}

function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

async function readJson(filePath: string): Promise<Record<string, unknown>> {
  const info = await lstat(filePath);
  if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid?.()) {
    throw new Error('Managed Tunnel Client metadata is not a regular file owned by the current user.');
  }
  if ((info.mode & 0o777) !== 0o600) throw new Error('Managed Tunnel Client metadata permissions are unsafe.');
  const raw = await readFile(filePath);
  if (raw.byteLength > 64 * 1024) throw new Error('Managed Tunnel Client metadata exceeds its size limit.');
  const value: unknown = JSON.parse(raw.toString('utf8'));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Managed Tunnel Client metadata is invalid.');
  return value as Record<string, unknown>;
}

async function assertPrivateDirectory(directory: string, uid: number): Promise<void> {
  await assertNoReparsePoints(directory);
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== uid || (info.mode & 0o777) !== 0o700) {
    throw new Error('Managed Tunnel Client directory ownership or permissions are unsafe.');
  }
}

async function resolvePaths(): Promise<TunnelPaths> {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('The managed Linux Tunnel Client adapter supports only Linux x86_64.');
  const storage = await inspectUserStorage();
  if (storage.state !== 'READY') throw new Error('Protected RCommander user storage is not READY.');
  const location = await resolveUserDataLocation();
  if (!location.xdgPaths || typeof location.uid !== 'number') throw new Error('Protected XDG paths or effective UID are unavailable.');
  const uid = location.uid;
  const componentRoot = path.join(location.root, 'components', 'tunnel-client');
  await assertPrivateDirectory(componentRoot, uid);

  const pointer = await readJson(path.join(componentRoot, 'current.json'));
  const version = pointer.version;
  if (pointer.schemaVersion !== 1 || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
      pointer.platform !== 'linux-amd64' || pointer.executable !== version + '/linux-amd64/tunnel-client') {
    throw new Error('Managed Tunnel Client current pointer failed strict validation.');
  }

  const versionRoot = path.join(componentRoot, version);
  const platformRoot = path.join(versionRoot, 'linux-amd64');
  await assertPrivateDirectory(versionRoot, uid);
  await assertPrivateDirectory(platformRoot, uid);
  const binary = path.join(platformRoot, 'tunnel-client');
  const cloudflared = path.join(platformRoot, 'cloudflared');
  const binaryInfo = await lstat(binary);
  const cloudflaredInfo = await lstat(cloudflared);
  for (const info of [binaryInfo, cloudflaredInfo]) {
    if (!info.isFile() || info.isSymbolicLink() || info.uid !== uid || (info.mode & 0o700) !== 0o700 || (info.mode & 0o077) !== 0) {
      throw new Error('Managed Tunnel Client executable ownership or permissions are unsafe.');
    }
  }
  const manifest = await readJson(path.join(platformRoot, 'zone-mcp-install-manifest.json'));
  if (manifest.schemaVersion !== 1 || manifest.version !== version || manifest.platform !== 'linux-amd64' ||
      manifest.provenanceVerified !== true || typeof manifest.provenance !== 'string' || !manifest.provenance.includes('verified') ||
      typeof manifest.binarySha256 !== 'string' || typeof manifest.cloudflaredSha256 !== 'string') {
    throw new Error('Managed Tunnel Client provenance manifest failed strict validation.');
  }
  const [binaryBytes, cloudflaredBytes] = await Promise.all([readFile(binary), readFile(cloudflared)]);
  if (sha256(binaryBytes) !== manifest.binarySha256 || sha256(cloudflaredBytes) !== manifest.cloudflaredSha256) {
    throw new Error('Managed Tunnel Client executable hash does not match the verified installation manifest.');
  }

  const profileDir = path.join(location.xdgPaths.config, 'tunnel-client');
  await mkdir(profileDir, { recursive: true, mode: 0o700 });
  await assertPrivateDirectory(profileDir, uid);
  return {
    binary,
    profileDir,
    profilePath: path.join(profileDir, PROFILE_NAME + '.yaml'),
    xdg: location.xdgPaths,
    userId: uid
  };
}

function tunnelEnvironment(paths: TunnelPaths, runtimeKey?: string): NodeJS.ProcessEnv {
  const allowed = [
    'HOME', 'PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'NO_COLOR',
    'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR', 'DISPLAY', 'WAYLAND_DISPLAY',
    'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy',
    'SSL_CERT_FILE', 'SSL_CERT_DIR', 'TMPDIR'
  ];
  const env: NodeJS.ProcessEnv = {};
  for (const name of allowed) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  env.XDG_CONFIG_HOME = paths.xdg.config;
  env.XDG_DATA_HOME = paths.xdg.data;
  env.XDG_STATE_HOME = paths.xdg.state;
  env.XDG_CACHE_HOME = paths.xdg.cache;
  if (runtimeKey !== undefined) env.CONTROL_PLANE_API_KEY = runtimeKey;
  return env;
}

async function runClient(paths: TunnelPaths, args: string[], runtimeKey?: string): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const result = await execFileAsync(paths.binary, args, {
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: MAX_OUTPUT,
      windowsHide: true,
      env: tunnelEnvironment(paths, runtimeKey)
    });
    return { stdout: result.stdout, stderr: result.stderr, code: 0 };
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; code?: number | string };
    const stderr = typeof failure.stderr === 'string' ? failure.stderr : '';
    return {
      stdout: typeof failure.stdout === 'string' ? failure.stdout : '',
      stderr,
      code: typeof failure.code === 'number' ? failure.code : 1
    };
  }
}

async function readRuntimeKey(): Promise<string> {
  const provider = getSecretProvider();
  const status = await provider.inspect('runtime');
  if (status.state !== 'available') throw new Error('Linux Secret Service is not available (' + (status.reasonCode ?? status.state) + ').');
  return provider.read(RUNTIME_TARGET, 'runtime');
}

async function runtimeStatus(paths: TunnelPaths): Promise<RuntimeStatus | undefined> {
  const result = await runClient(paths, ['runtimes', 'status', RUNTIME_ALIAS, '--json']);
  if (result.code !== 0) {
    if (/alias .* is not known/i.test(result.stderr)) return undefined;
    throw new Error('Tunnel Client could not inspect the local runtime alias.');
  }
  const payload: unknown = JSON.parse(result.stdout);
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw new Error('Tunnel Client returned an invalid runtime status payload.');
  return payload as RuntimeStatus;
}

export function isLinuxTunnelRuntimeReady(status: RuntimeStatus): boolean {
  return status.process_running === true && status.healthy === true && status.ready === true;
}

async function verifyGeneratedProfile(paths: TunnelPaths, runtimeKey: string): Promise<void> {
  const info = await lstat(paths.profilePath);
  if (!info.isFile() || info.isSymbolicLink() || info.uid !== paths.userId || (info.mode & 0o777) !== 0o600) {
    throw new Error('Generated Tunnel Client profile ownership or permissions are unsafe.');
  }
  const contents = await readFile(paths.profilePath, 'utf8');
  if (contents.length > 64 * 1024 || (runtimeKey.length > 0 && contents.includes(runtimeKey))) {
    throw new Error('Generated Tunnel Client profile is oversized or unexpectedly contains runtime secret material.');
  }
  let profile: unknown;
  try { profile = JSON.parse(contents) as unknown; }
  catch { throw new Error('Generated Tunnel Client profile is not valid JSON-compatible YAML.'); }
  if (typeof profile !== 'object' || profile === null || Array.isArray(profile)) {
    throw new Error('Generated Tunnel Client profile has an invalid root object.');
  }
  const record = profile as Record<string, unknown>;
  const controlPlane = record.control_plane;
  const mcp = record.mcp;
  if (typeof controlPlane !== 'object' || controlPlane === null || Array.isArray(controlPlane) ||
      typeof mcp !== 'object' || mcp === null || Array.isArray(mcp)) {
    throw new Error('Generated Tunnel Client profile is missing control-plane or MCP configuration.');
  }
  const control = controlPlane as Record<string, unknown>;
  const mcpConfig = mcp as Record<string, unknown>;
  const commands = mcpConfig.commands;
  if (control.api_key !== RUNTIME_API_KEY_REF || control.tunnel_id !== RUNTIME_TUNNEL_ID ||
      !Array.isArray(commands) || commands.length !== 1 ||
      typeof commands[0] !== 'object' || commands[0] === null ||
      (commands[0] as Record<string, unknown>).channel !== 'main' ||
      (commands[0] as Record<string, unknown>).command !== 'node ' + path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.js')) {
    throw new Error('Generated Tunnel Client profile does not match the approved tunnel, secret reference and RCommander stdio entrypoint.');
  }
}
async function startRuntime(paths: TunnelPaths): Promise<LinuxTunnelResult> {
  const current = await runtimeStatus(paths);
  if (current && isLinuxTunnelRuntimeReady(current)) return safeResult('Ubuntu runtime ' + RUNTIME_ALIAS + ' is already healthy and ready.', '', 0);
  const key = await readRuntimeKey();
  const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.js');
  const mcpCommand = 'node ' + entry;
  const args = [
    'runtimes', 'connect',
    '--alias', RUNTIME_ALIAS,
    '--tunnel-id', RUNTIME_TUNNEL_ID,
    '--profile', PROFILE_NAME,
    '--profile-dir', paths.profileDir,
    '--mcp-command', mcpCommand,
    '--runtime-api-key', RUNTIME_API_KEY_REF,
    '--json'
  ];
  const connected = await runClient(paths, args, key);
  if (connected.code !== 0) {
    const message = connected.stderr.replaceAll(key, '[REDACTED]').slice(0, 2000);
    return safeResult('', message || 'Tunnel Client failed to connect the Ubuntu runtime.', 2);
  }
  try {
    await verifyGeneratedProfile(paths, key);
  } catch (error) {
    await runClient(paths, ['runtimes', 'stop', RUNTIME_ALIAS]);
    throw error;
  }
  const status = await runtimeStatus(paths);
  if (!status || !isLinuxTunnelRuntimeReady(status)) {
    return safeResult('', 'Tunnel Client connect returned, but the runtime did not pass process_running/healthy/ready verification.', 2);
  }
  return safeResult('Ubuntu runtime ' + RUNTIME_ALIAS + ' is connected, healthy and ready for tunnel ' + RUNTIME_TUNNEL_ID + '.', '', 0);
}

export async function runLinuxTunnelCommand(mode: 'start' | 'stop' | 'restart' | 'status' | 'doctor' | 'install' | 'rollback'): Promise<LinuxTunnelResult> {
  try {
    const paths = await resolvePaths();
    if (mode === 'install') return safeResult('Verified Tunnel Client ' + path.basename(path.dirname(path.dirname(paths.binary))) + ' is already installed.', '', 0);
    if (mode === 'rollback') return safeResult('', 'Linux Tunnel Client rollback is not yet implemented; no files were changed.', 1);
    if (mode === 'doctor') {
      const provider = getSecretProvider();
      const store = await provider.inspect('runtime');
      const keyPresent = store.state === 'available' ? await provider.has(RUNTIME_TARGET, 'runtime') : false;
      let profileState = 'NOT_CONFIGURED';
      try {
        await verifyGeneratedProfile(paths, '');
        profileState = 'READY';
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') profileState = 'BLOCKED';
      }
      return safeResult([
        'Tunnel Client binary: READY',
        'Secret Service: ' + store.state,
        'Runtime credential: ' + (keyPresent ? 'PRESENT' : 'ABSENT'),
        'Managed profile: ' + profileState,
        'Runtime alias: ' + RUNTIME_ALIAS
      ].join('\n'), '', store.state === 'available' && keyPresent && profileState === 'READY' ? 0 : 1);
    }
    if (mode === 'status') {
      const status = await runtimeStatus(paths);
      if (!status) return safeResult('Ubuntu runtime ' + RUNTIME_ALIAS + ': NOT_CONNECTED.', '', 1);
      return safeResult(JSON.stringify(status, null, 2), '', isLinuxTunnelRuntimeReady(status) ? 0 : 1);
    }
    if (mode === 'stop') {
      const status = await runtimeStatus(paths);
      if (!status) return safeResult('Ubuntu runtime ' + RUNTIME_ALIAS + ' is already stopped (no local alias).', '', 0);
      const stopped = await runClient(paths, ['runtimes', 'stop', RUNTIME_ALIAS]);
      if (stopped.code !== 0) return safeResult('', stopped.stderr.slice(0, 2000) || 'Tunnel Client could not stop the local runtime.', 2);
      const after = await runtimeStatus(paths);
      return after && isLinuxTunnelRuntimeReady(after)
        ? safeResult('', 'Tunnel Client stop returned but the runtime is still healthy; stop is not verified.', 2)
        : safeResult('Ubuntu runtime ' + RUNTIME_ALIAS + ' stopped.', '', 0);
    }
    if (mode === 'start') return await startRuntime(paths);
    const stopped = await runLinuxTunnelCommand('stop');
    if (stopped.exitCode !== 0) return stopped;
    return await startRuntime(paths);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Linux Tunnel Client operation failed.';
    return safeResult('', message, /not configured|absent|unavailable|locked|TTY|interactive/i.test(message) ? 1 : 2);
  }
}

export async function storeLinuxRuntimeCredential(secret: Buffer): Promise<void> {
  const provider = getSecretProvider();
  const status = await provider.inspect('runtime');
  if (status.state !== 'available') throw new Error('Linux Secret Service is not available (' + (status.reasonCode ?? status.state) + ').');
  if (secret.length === 0 || secret.length > 16 * 1024) throw new Error('Runtime API key is empty or exceeds the supported size limit.');
  const value = secret.toString('utf8');
  const existing = await provider.has(RUNTIME_TARGET, 'runtime');
  if (existing) throw new Error('The RCommander runtime credential is already present. It was not overwritten.');
  await provider.store(RUNTIME_TARGET, 'runtime', value);
  const saved = Buffer.from(await provider.read(RUNTIME_TARGET, 'runtime'), 'utf8');
  try {
    if (saved.length !== secret.length || !timingSafeEqual(saved, secret)) {
      await provider.delete(RUNTIME_TARGET, 'runtime');
      throw new Error('Stored runtime credential verification failed; the new entry was removed.');
    }
  } finally {
    saved.fill(0);
  }
}
