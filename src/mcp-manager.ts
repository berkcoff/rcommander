import { execFile as execFileCallback } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { lookup as dnsLookup } from 'node:dns';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import path from 'node:path';
import { lstat } from 'node:fs/promises';
import * as z from 'zod/v4';
import { StreamableHTTPClientTransport, type Transport } from '@modelcontextprotocol/client';
import { BridgeError, McpBridge, type BridgeConnectedHook } from './mcp-bridge/bridge.js';
import { ProxySlotRegistry, type ProjectionHealth, type ProxyPool } from './mcp-bridge/host-projection.js';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { StorageError } from './storage/contracts.js';
import { Agent, fetch as undiciFetch, Request as UndiciRequest } from 'undici';
import type { McpServer } from '@modelcontextprotocol/server';
import { createOperationContext, runBoundedOperation, OperationTracker, type OperationContext } from './operations/context.js';
import { HostLifecycle } from './operations/host-lifecycle.js';
import { getProcessDetails, waitForProcess } from './processes.js';
import { readManagedText, writeManagedTextAtomic } from './storage/managed-files.js';
import { assertNoReparsePoints } from './storage/windows.js';

const execFile = promisify(execFileCallback);
const CONFIG_PATH = ['mcp.json'] as const;
const MAX_CONFIG_BYTES = 256 * 1024;
const MAX_MANAGED_SERVERS = 8;
const CONNECT_TIMEOUT_MS = 15_000;
const TOOL_TIMEOUT_MS = 30_000;
const SERVER_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/;

export class McpManagerError extends Error {
  constructor(readonly code: string, options?: { cause?: unknown }) { super(code, options); this.name = 'McpManagerError'; }
}

const commonEnvSchema = z.record(z.string(), z.string().max(4096)).default({}).superRefine((env, ctx) => {
  for (const name of Object.keys(env)) {
    if (!ENV_NAME.test(name) || /(?:TOKEN|KEY|SECRET|PASSWORD|AUTH|CREDENTIAL|COOKIE)/i.test(name) || ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'NODE_OPTIONS', 'NODE_PATH', 'PSMODULEPATH', 'PYTHONPATH', 'PYTHONHOME', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES'].includes(name)) {
      ctx.addIssue({ code: 'custom', message: `Environment variable ${name} is reserved or secret-like.` });
    }
  }
});

const HOST_SECRET_ENV_NAMES = new Set(['CONTROL_PLANE_API_KEY', 'OPENAI_API_KEY', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY']);
const secretRefsSchema = z.record(z.string(), z.string().min(1).max(256)).default({}).superRefine((refs, ctx) => {
  for (const [name, target] of Object.entries(refs)) {
    if (!ENV_NAME.test(name) || HOST_SECRET_ENV_NAMES.has(name) || !/^RCommander-MCP-[a-z0-9-]{1,32}-[A-Z_][A-Z0-9_]{0,63}$/.test(target)) {
      ctx.addIssue({ code: 'custom', message: 'Secret references must use a non-host-reserved environment name and an exact RCommander-MCP credential target.' });
    }
  }
});

const stdioConfigSchema = z.object({
  transport: z.literal('stdio'),
  enabled: z.boolean().default(false),
  command: z.string().min(1).max(32767),
  args: z.array(z.string().max(4096)).max(64).default([]),
  cwd: z.string().min(1).max(32767).optional(),
  env: commonEnvSchema,
  secretRefs: secretRefsSchema
}).strict();

const httpConfigSchema = z.object({
  transport: z.literal('streamable-http'),
  enabled: z.boolean().default(false),
  url: z.string().url().max(2048),
  headers: z.record(z.string(), z.string().max(4096)).default({}).superRefine((headers, ctx) => {
    for (const name of Object.keys(headers)) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/.test(name) || /(authorization|proxy-authorization|cookie|token|api[-_]?key|secret|password|auth)/i.test(name)) {
        ctx.addIssue({ code: 'custom', message: `Header ${name} is reserved or secret-like; use a Credential Manager reference.` });
      }
    }
  }),
  headerSecretRefs: z.record(z.string(), z.string().min(1).max(256)).default({})
}).strict();

const serverConfigSchema = z.discriminatedUnion('transport', [stdioConfigSchema, httpConfigSchema]);
export const mcpServerConfigSchema = serverConfigSchema;
export type ServerConfig = z.infer<typeof serverConfigSchema>;
export type ManagerConfig = { version: 1; mcpServers: Record<string, ServerConfig> };

export interface McpServerManagerDependencies {
  loadConfig?: () => Promise<ManagerConfig>;
  saveConfig?: (config: ManagerConfig) => Promise<void>;
  createTransport?: (id: string, config: ServerConfig, signal?: AbortSignal) => Promise<Transport>;
  getProcessDetails?: typeof getProcessDetails;
  waitForProcess?: typeof waitForProcess;
}

type ActiveServer = {
  config: ServerConfig;
  generation: number;
  pid?: number;
  creationTime?: string;
  stderrTail: string;
  startedAt: string;
  state: 'running' | 'stopping';
};

function validateServerId(id: string): string {
  if (!SERVER_ID.test(id)) throw new McpManagerError('MCP_SERVER_ID_INVALID');
  return id;
}

function defaultConfig(): ManagerConfig { return { version: 1, mcpServers: {} }; }

async function loadConfig(): Promise<ManagerConfig> {
  const text = await readManagedText('config', CONFIG_PATH, MAX_CONFIG_BYTES);
  if (text === undefined) return defaultConfig();
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new McpManagerError('MCP_CONFIG_MALFORMED'); }
  if (!parsed || typeof parsed !== 'object' || (parsed as any).version !== 1 || !(parsed as any).mcpServers || typeof (parsed as any).mcpServers !== 'object' || Array.isArray((parsed as any).mcpServers)) {
    throw new McpManagerError('MCP_CONFIG_SCHEMA_INVALID');
  }
  const rawEntries = Object.entries((parsed as any).mcpServers);
  if (rawEntries.length > MAX_MANAGED_SERVERS) throw new McpManagerError('MCP_SERVER_LIMIT_REACHED');
  const entries: Record<string, ServerConfig> = {};
  for (const [id, value] of rawEntries) {
    validateServerId(id);
    const result = serverConfigSchema.safeParse(value);
    if (!result.success) throw new McpManagerError('MCP_CONFIG_SCHEMA_INVALID');
    entries[id] = result.data;
  }
  return { version: 1, mcpServers: entries };
}

async function saveConfig(config: ManagerConfig): Promise<void> {
  await writeManagedTextAtomic('config', CONFIG_PATH, JSON.stringify(config, null, 2), MAX_CONFIG_BYTES);
}

function isLoopbackAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return Number(address.split('.')[0]) === 127;
  return family === 6 && address.toLowerCase() === '::1';
}

function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const octets = address.split('.').map(Number);
    const [a, b, c] = octets;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 100 && b! >= 64 && b! <= 127) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) || a! >= 224;
  }
  if (family === 6) {
    const value = address.toLowerCase();
    if (value.startsWith('::ffff:')) return true;
    const first = Number.parseInt(value.split(':')[0] || '0', 16);
    return value === '::' || value === '::1' || (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 ||
      (first & 0xff00) === 0xff00 || (first & 0xe000) !== 0x2000 ||
      ['2001:1:', '2001:2:', '2001:3:', '2001:4:', '2001:10:', '2001:20:', '2001:30:', '2001:db8:', '2002:'].some((prefix) => value.startsWith(prefix));
  }
  return true;
}

async function awaitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED')); };
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
  });
}

async function resolveEndpointAddresses(host: string, signal?: AbortSignal): Promise<Array<{ address: string; family: 4 | 6 }>> {
  if (isIP(host)) return [{ address: host, family: isIP(host) as 4 | 6 }];
  let addresses: Array<{ address: string; family: number }>;
  try { addresses = await awaitWithSignal(lookup(host, { all: true, verbatim: true }), signal); }
  catch (error) {
    if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
    throw new McpManagerError('MCP_HTTP_DNS_FAILED', { cause: error });
  }
  if (addresses.length === 0) throw new McpManagerError('MCP_HTTP_DNS_FAILED');
  const loopbackHost = host === 'localhost' || host.endsWith('.localhost');
  if (loopbackHost) {
    if (addresses.some((entry) => !isLoopbackAddress(entry.address))) throw new McpManagerError('MCP_HTTP_PRIVATE_ADDRESS_BLOCKED');
  } else if (addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new McpManagerError('MCP_HTTP_PRIVATE_ADDRESS_BLOCKED');
  }
  return addresses.map((entry) => ({ address: entry.address, family: entry.family as 4 | 6 }));
}

async function resolveValidatedHttpEndpoint(raw: string, signal?: AbortSignal): Promise<{ url: URL; host: string; addresses: Array<{ address: string; family: 4 | 6 }> }> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new McpManagerError('MCP_HTTP_URL_INVALID'); }
  if (url.username || url.password || url.hash || url.search || !['https:', 'http:'].includes(url.protocol)) throw new McpManagerError('MCP_HTTP_URL_INVALID');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const addresses = await resolveEndpointAddresses(host, signal);
  const loopback = addresses.every((entry) => isLoopbackAddress(entry.address));
  if (url.protocol === 'http:' && !loopback) throw new McpManagerError('MCP_HTTP_REQUIRES_HTTPS');
  if (isIP(host) && (!loopback || url.protocol !== 'http:')) throw new McpManagerError('MCP_HTTP_PRIVATE_ADDRESS_BLOCKED');
  return { url, host, addresses };
}

async function validateHttpEndpoint(raw: string): Promise<URL> {
  return (await resolveValidatedHttpEndpoint(raw)).url;
}

function createPinnedDispatcher(host: string, addresses: Array<{ address: string; family: 4 | 6 }>): Agent {
  const pinnedLookup = ((hostname: string, options: any, callback: (...args: any[]) => void) => {
    if (hostname.toLowerCase() !== host) {
      dnsLookup(hostname, options, callback as any);
      return;
    }
    if (options && typeof options === 'object' && options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  }) as any;
  return new Agent({ connect: { lookup: pinnedLookup } });
}

export const validateMcpHttpEndpoint = validateHttpEndpoint;

async function resolveExecutable(command: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
  let candidate = command;
  if (!path.isAbsolute(candidate)) {
    if (/[\\/]/.test(candidate)) throw new McpManagerError('MCP_STDIO_COMMAND_MUST_BE_ABSOLUTE');
    try {
      const result = await execFile('where.exe', [candidate], { windowsHide: true, timeout: 5000, maxBuffer: 16 * 1024, ...(signal ? { signal } : {}) });
      candidate = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? '';
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
      throw new McpManagerError('MCP_STDIO_EXECUTABLE_NOT_FOUND', { cause: error });
    }
  }
  if (!path.isAbsolute(candidate) || path.extname(candidate).toLowerCase() !== '.exe') throw new McpManagerError('MCP_STDIO_EXECUTABLE_NOT_ALLOWED');
  try { await assertNoReparsePoints(candidate); } catch { throw new McpManagerError('MCP_STDIO_EXECUTABLE_NOT_ALLOWED'); }
  let info;
  try { info = await lstat(candidate); } catch { throw new McpManagerError('MCP_STDIO_EXECUTABLE_NOT_FOUND'); }
  if (!info.isFile() || info.isSymbolicLink()) throw new McpManagerError('MCP_STDIO_EXECUTABLE_NOT_ALLOWED');
  return path.resolve(candidate);
}

const CREDENTIAL_SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
$definition = @'
using System;
using System.Runtime.InteropServices;
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct RCommanderCredential { public UInt32 Flags; public UInt32 Type; public string TargetName; public string Comment; public Int64 LastWritten; public UInt32 CredentialBlobSize; public IntPtr CredentialBlob; public UInt32 Persist; public UInt32 AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
public static class RCommanderCredentialApi { [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential); [DllImport("Advapi32.dll", EntryPoint="CredFree")] public static extern void CredFree(IntPtr credential); }
'@
Add-Type -TypeDefinition $definition
$target = $env:RCOMMANDER_CREDENTIAL_TARGET
if ($target -notmatch '^RCommander-MCP-[a-z0-9-]{1,32}-[A-Z_][A-Z0-9_]{0,63}$') { throw 'Credential target rejected.' }
$pointer = [IntPtr]::Zero
if (-not [RCommanderCredentialApi]::CredRead($target, 1, 0, [ref]$pointer)) { $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error(); if ($code -eq 1168) { [Console]::WriteLine('MISSING'); exit 0 }; throw "Credential read failed: $code" }
try {
  $credential = [Runtime.InteropServices.Marshal]::PtrToStructure($pointer, [type][RCommanderCredential])
  if ($credential.CredentialBlobSize -lt 2 -or $credential.CredentialBlobSize -gt 2560 -or ($credential.CredentialBlobSize % 2) -ne 0) { throw 'Credential blob size rejected.' }
  $bytes = New-Object byte[] $credential.CredentialBlobSize
  [Runtime.InteropServices.Marshal]::Copy($credential.CredentialBlob, $bytes, 0, $bytes.Length)
  try { [Console]::WriteLine([Convert]::ToBase64String($bytes)) } finally { [Array]::Clear($bytes, 0, $bytes.Length) }
} finally { [RCommanderCredentialApi]::CredFree($pointer) }`;

async function readCredential(target: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
  if (process.platform !== 'win32') throw new McpManagerError('MCP_CREDENTIAL_MANAGER_UNAVAILABLE');
  if (!/^RCommander-MCP-[a-z0-9-]{1,32}-[A-Z_][A-Z0-9_]{0,63}$/.test(target)) throw new McpManagerError('MCP_CREDENTIAL_TARGET_INVALID');
  const safeEnv: NodeJS.ProcessEnv = {};
  for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'PATH']) {
    const value = process.env[name];
    if (value) safeEnv[name] = value;
  }
  safeEnv.RCOMMANDER_CREDENTIAL_TARGET = target;
  try {
    const result = await execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', CREDENTIAL_SCRIPT], { windowsHide: true, timeout: 5000, maxBuffer: 8 * 1024, env: safeEnv, encoding: 'utf8', ...(signal ? { signal } : {}) });
    const encoded = result.stdout.trim();
    if (encoded === 'MISSING') throw new McpManagerError('MCP_CREDENTIAL_MISSING');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new McpManagerError('MCP_CREDENTIAL_READ_FAILED');
    const bytes = Buffer.from(encoded, 'base64');
    try {
      const value = bytes.toString('utf16le').replace(/\0+$/, '');
      if (!value) throw new McpManagerError('MCP_CREDENTIAL_EMPTY');
      return value;
    } finally { bytes.fill(0); }
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
    if (error instanceof McpManagerError) throw error;
    throw new McpManagerError('MCP_CREDENTIAL_READ_FAILED');
  }
}

function validateConfigForId(id: string, config: ServerConfig): void {
  const refs = config.transport === 'stdio' ? Object.values(config.secretRefs) : Object.values(config.headerSecretRefs);
  const prefix = `RCommander-MCP-${id}-`;
  if (refs.some((target) => !target.startsWith(prefix))) throw new McpManagerError('MCP_CREDENTIAL_REFERENCE_MISMATCH');
  if (config.transport === 'stdio') {
    if (!path.isAbsolute(config.command) && /[\\/]/.test(config.command)) throw new McpManagerError('MCP_STDIO_COMMAND_MUST_BE_ABSOLUTE');
    if (config.cwd && !path.isAbsolute(config.cwd)) throw new McpManagerError('MCP_STDIO_CWD_MUST_BE_ABSOLUTE');
    if (config.args.some((arg) => /^--?(?:api[-_]?key|token|secret|password|authorization)(?:=|$)/i.test(arg))) throw new McpManagerError('MCP_STDIO_SECRET_ARGUMENT_BLOCKED');
  } else {
    for (const [name, target] of Object.entries(config.headerSecretRefs)) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/.test(name) || !target.startsWith(prefix)) throw new McpManagerError('MCP_HTTP_SECRET_REFERENCE_INVALID');
    }
  }
}

function safeChildEnvironment(config: Extract<ServerConfig, { transport: 'stdio' }>, credentials: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'PATH', 'PATHEXT', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'USERDOMAIN']) {
    const value = process.env[name];
    if (value) result[name] = value;
  }
  Object.assign(result, config.env, credentials);
  for (const secretName of ['CONTROL_PLANE_API_KEY', 'OPENAI_API_KEY', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY']) delete result[secretName];
  return result;
}

export const buildMcpChildEnvironment = safeChildEnvironment;

function proxyName(serverId: string, toolName: string): string {
  const safe = toolName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
  if (!safe || !/^[A-Za-z0-9]/.test(safe)) throw new McpManagerError('MCP_UPSTREAM_TOOL_NAME_INVALID');
  return `mcp_${serverId}__${safe}`;
}

export const mcpProxyToolName = proxyName;

async function resolveCredentialMap(refs: Record<string, string>, signal?: AbortSignal): Promise<Record<string, string>> {
  const values: Record<string, string> = {};
  for (const [name, target] of Object.entries(refs)) {
    if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
    values[name] = await readCredential(target, signal);
  }
  return values;
}

async function createTransport(id: string, config: ServerConfig, signal?: AbortSignal): Promise<StdioClientTransport | StreamableHTTPClientTransport> {
  if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
  validateConfigForId(id, config);
  if (config.transport === 'stdio') {
    const executable = await resolveExecutable(config.command, signal);
    const cwd = config.cwd ? path.resolve(config.cwd) : process.cwd();
    let cwdInfo;
    try { cwdInfo = await lstat(cwd); } catch { throw new McpManagerError('MCP_STDIO_CWD_NOT_FOUND'); }
    if (!cwdInfo.isDirectory() || cwdInfo.isSymbolicLink()) throw new McpManagerError('MCP_STDIO_CWD_INVALID');
    try { await assertNoReparsePoints(cwd); } catch { throw new McpManagerError('MCP_STDIO_CWD_INVALID'); }
    const secrets = await resolveCredentialMap(config.secretRefs, signal);
    if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
    return new StdioClientTransport({ command: executable, args: config.args, cwd, env: safeChildEnvironment(config, secrets), stderr: 'pipe' });
  }
  const endpoint = await resolveValidatedHttpEndpoint(config.url, signal);
  if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
  const { url, host, addresses } = endpoint;
  const secretHeaders = await resolveCredentialMap(config.headerSecretRefs, signal);
  if (signal?.aborted) throw signal.reason ?? new McpManagerError('MCP_OPERATION_CANCELLED');
  const headers = new Headers(config.headers);
  const dispatcher = createPinnedDispatcher(host, addresses);
  for (const [name, value] of Object.entries(secretHeaders)) headers.set(name, value);
  const safeFetch: typeof fetch = async (input, init) => {
    const requestUrl = input instanceof Request ? input.url : input instanceof URL ? input.toString() : String(input);
    let parsed: URL;
    try { parsed = new URL(requestUrl); } catch { throw new McpManagerError('MCP_HTTP_URL_INVALID'); }
    if (parsed.origin !== url.origin || parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase() !== host || parsed.username || parsed.password || parsed.hash) {
      throw new McpManagerError('MCP_HTTP_ORIGIN_CHANGED');
    }
    const fetchInput = input instanceof Request ? new UndiciRequest(input as any, init as any) : input;
    return await undiciFetch(fetchInput as any, { ...init, redirect: 'error', dispatcher } as any) as unknown as Response;
  };
  try {
    const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers, redirect: 'error' }, redirectPolicy: 'same-origin', fetch: safeFetch });
    (transport as Transport & { dispose?: () => Promise<void> }).dispose = async () => { await dispatcher.close(); };
    return transport;
  } catch (error) {
    await dispatcher.close().catch(() => undefined);
    throw error;
  }
}

export class McpServerManager {
  private readonly active = new Map<string, ActiveServer>();
  private readonly loadConfigFn: () => Promise<ManagerConfig>;
  private readonly saveConfigFn: (config: ManagerConfig) => Promise<void>;
  private readonly createTransportFn: (id: string, config: ServerConfig, signal?: AbortSignal) => Promise<Transport>;
  private readonly getProcessDetailsFn: typeof getProcessDetails;
  private readonly waitForProcessFn: typeof waitForProcess;
  private readonly bridge: McpBridge;
  private readonly projection: ProxySlotRegistry;
  private projectionHealth: ProjectionHealth = {
    state: 'healthy', bridgeRevision: 0, hostCatalogRevision: 0, projectionPendingRevision: null, notificationErrorCode: null, lastErrorCode: null
  };

  constructor(private readonly server: McpServer, dependencies: McpServerManagerDependencies = {}, lifecycle?: HostLifecycle) {
    this.loadConfigFn = dependencies.loadConfig ?? loadConfig;
    this.saveConfigFn = dependencies.saveConfig ?? saveConfig;
    this.createTransportFn = dependencies.createTransport ?? createTransport;
    this.getProcessDetailsFn = dependencies.getProcessDetails ?? getProcessDetails;
    this.waitForProcessFn = dependencies.waitForProcess ?? waitForProcess;
    this.bridge = new McpBridge({ createTransport: (id, config, signal) => this.createTransportFn(id, config, signal) });
    this.projection = new ProxySlotRegistry(server, this.bridge, (_pool: ProxyPool, _index: number, config: any) => {
      const registered = server.registerTool(
        config.name,
        {
          title: config.title,
          description: config.description,
          inputSchema: config.paramsSchema,
          ...(config.outputSchema === undefined ? {} : { outputSchema: config.outputSchema }),
          annotations: config.annotations,
          icons: config.icons,
          _meta: config._meta
        } as any,
        config.callback as any
      );
      if (!config.enabled) registered.disable();
      return registered as any;
    }, (health) => { this.projectionHealth = health; });
    lifecycle?.registerStartupHook(async () => { await this.startEnabledServers(lifecycle.signal); });
    lifecycle?.registerShutdownHook(() => this.shutdown());
  }

  async startEnabledServers(shutdownSignal?: AbortSignal): Promise<{ started: string[]; failed: Array<{ id: string; errorCode: string }> }> {
    let config: ManagerConfig;
    try {
      config = await this.loadConfigFn();
    } catch (error) {
      const code = error instanceof McpManagerError ? error.code : 'MCP_CONFIG_LOAD_FAILED';
      process.stderr.write('RCommander MCP auto-start could not read mcp.json (' + code + ').\n');
      return { started: [], failed: [{ id: '*', errorCode: code }] };
    }
    const enabled = Object.entries(config.mcpServers).filter(([, entry]) => entry.enabled);
    const results = await Promise.all(enabled.map(async ([id]) => {
      const created = createOperationContext({ timeoutMs: 45_000, ...(shutdownSignal === undefined ? {} : { shutdownSignal }) });
      try {
        await this.start(id, created.context);
        return { id, state: 'started' as const };
      } catch (error) {
        const errorCode = error instanceof McpManagerError ? error.code : 'MCP_SERVER_START_FAILED';
        process.stderr.write('RCommander MCP auto-start failed for ' + id + ' (' + errorCode + ').\n');
        return { id, state: 'failed' as const, errorCode };
      } finally {
        created.dispose();
      }
    }));
    return {
      started: results.filter((result) => result.state === 'started').map((result) => result.id),
      failed: results.filter((result): result is { id: string; state: 'failed'; errorCode: string } => result.state === 'failed')
        .map(({ id, errorCode }) => ({ id, errorCode }))
    };
  }

  async configure(id: string, rawConfig: unknown): Promise<unknown> {
    validateServerId(id);
    const parsed = serverConfigSchema.safeParse(rawConfig);
    if (!parsed.success) throw new McpManagerError('MCP_SERVER_CONFIG_INVALID');
    validateConfigForId(id, parsed.data);
    if (this.active.has(id)) throw new McpManagerError('MCP_SERVER_MUST_BE_STOPPED_TO_CONFIGURE');
    const config = await this.loadConfigFn();
    if (Object.keys(config.mcpServers).length >= MAX_MANAGED_SERVERS && !config.mcpServers[id]) throw new McpManagerError('MCP_SERVER_LIMIT_REACHED');
    config.mcpServers[id] = parsed.data;
    await this.saveConfigFn(config);
    return { id, configured: true, enabled: parsed.data.enabled, transport: parsed.data.transport };
  }

  async setEnabled(id: string, enabled: boolean): Promise<unknown> {
    validateServerId(id);
    if (this.active.has(id)) throw new McpManagerError('MCP_SERVER_MUST_BE_STOPPED_TO_CHANGE_ENABLED_STATE');
    const config = await this.loadConfigFn();
    const entry = config.mcpServers[id];
    if (!entry) throw new McpManagerError('MCP_SERVER_NOT_CONFIGURED');
    entry.enabled = enabled;
    await this.saveConfigFn(config);
    return { id, enabled, started: false };
  }

  async remove(id: string): Promise<unknown> {
    validateServerId(id);
    if (this.active.has(id)) throw new McpManagerError('MCP_SERVER_MUST_BE_STOPPED_TO_REMOVE');
    const config = await this.loadConfigFn();
    if (!config.mcpServers[id]) throw new McpManagerError('MCP_SERVER_NOT_CONFIGURED');
    delete config.mcpServers[id];
    await this.saveConfigFn(config);
    return { id, removed: true };
  }

  async start(id: string, operation: OperationContext): Promise<unknown> {
    validateServerId(id);
    if (this.active.has(id)) return this.status(id, operation);
    operation.throwIfAborted();
    const config = await this.loadConfigFn();
    const entry = config.mcpServers[id];
    if (!entry) throw new McpManagerError('MCP_SERVER_NOT_CONFIGURED');
    if (!entry.enabled) throw new McpManagerError('MCP_SERVER_DISABLED');
    validateConfigForId(id, entry);
    const processIdentity: { pid?: number; creationTime?: string; stderrTail: string } = { stderrTail: '' };
    const connected: BridgeConnectedHook = async (_serverId, _generation, transport) => {
      operation.throwIfAborted();
      if (entry.transport !== 'stdio') return;
      const stdio = transport as StdioClientTransport;
      const pid = stdio.pid;
      if (!pid) throw new McpManagerError('MCP_STDIO_PID_UNAVAILABLE');
      const details = await this.getProcessDetailsFn(pid, operation);
      operation.throwIfAborted();
      if (!details.creationTime) throw new McpManagerError('MCP_STDIO_PROCESS_IDENTITY_UNAVAILABLE');
      processIdentity.pid = pid;
      processIdentity.creationTime = details.creationTime;
      stdio.stderr?.on('data', (chunk: Buffer | string) => {
        processIdentity.stderrTail = (processIdentity.stderrTail + String(chunk)).slice(-8192);
      });
    };
    try {
      const status = await this.bridge.start(id, entry, operation.signal, connected);
      operation.throwIfAborted();
      await this.projection.reconcile();
      const active: ActiveServer = {
        config: entry, generation: status.generation,
        ...(processIdentity.pid === undefined ? {} : { pid: processIdentity.pid }),
        ...(processIdentity.creationTime === undefined ? {} : { creationTime: processIdentity.creationTime }),
        stderrTail: processIdentity.stderrTail,
        startedAt: new Date().toISOString(), state: 'running'
      };
      this.active.set(id, active);
      return this.status(id, operation);
    } catch (error) {
      await this.bridge.stop(id).catch(() => undefined);
      this.active.delete(id);
      operation.throwIfAborted();
      if (error instanceof McpManagerError) throw error;
      if (error instanceof BridgeError) throw new McpManagerError(error.code, { cause: error });
      throw new McpManagerError('MCP_SERVER_START_FAILED', { cause: error });
    }
  }

  async stop(id: string, operation: OperationContext): Promise<unknown> {
    validateServerId(id);
    const active = this.active.get(id);
    if (!active) return { id, state: 'stopped' };
    active.state = 'stopping';
    try { await this.bridge.stop(id); }
    catch { throw new McpManagerError('MCP_SERVER_STOP_FAILED'); }
    if (active.pid && active.creationTime) {
      const waited = await this.waitForProcessFn(active.pid, active.creationTime, 10_000, operation);
      if (waited.status !== 'exited') throw new McpManagerError('MCP_SERVER_STOP_TIMEOUT');
    }
    this.active.delete(id);
    return { id, state: 'stopped' };
  }

  async restart(id: string, operation: OperationContext): Promise<unknown> {
    validateServerId(id);
    if (this.active.has(id)) await this.stop(id, operation);
    return this.start(id, operation);
  }

  async refresh(id: string, operation: OperationContext): Promise<unknown> {
    validateServerId(id);
    const active = this.active.get(id);
    if (!active || active.state !== 'running') throw new McpManagerError('MCP_SERVER_NOT_RUNNING');
    try {
      const status = await this.bridge.refresh(id, operation.signal);
      if (status.lastErrorCode) throw new McpManagerError(status.lastErrorCode);
      await this.projection.reconcile();
      return { id, refreshed: true, toolCount: this.bridge.getSnapshot().servers.find((server) => server.serverId === id)?.tools.length ?? 0,
        synchronization: status.state, capability: status.capability, synchronizationMode: status.synchronizationMode,
        ...(status.refreshIntervalMs === undefined ? {} : { refreshIntervalMs: status.refreshIntervalMs }),
        projection: this.projection.health.state };
    } catch (error) {
      operation.throwIfAborted();
      if (error instanceof McpManagerError) throw error;
      if (error instanceof BridgeError) throw new McpManagerError(error.code, { cause: error });
      if (error instanceof Error && 'code' in error) throw new McpManagerError(String((error as { code: unknown }).code), { cause: error });
      throw new McpManagerError('MCP_PROXY_PROJECTION_FAILED', { cause: error });
    }
  }

  async status(id: string, operation: OperationContext): Promise<unknown> {
    validateServerId(id);
    const active = this.active.get(id);
    if (!active) {
      const config = await this.loadConfigFn();
      const entry = config.mcpServers[id];
      return { id, configured: Boolean(entry), enabled: entry?.enabled ?? false, state: 'stopped',
        transport: entry?.transport ?? null, projection: this.projectionHealth.state };
    }
    const bridgeStatus = this.bridge.status(id);
    if (bridgeStatus.generation !== active.generation) {
      active.state = 'stopping';
      await this.bridge.stop(id).catch(() => undefined);
      this.active.delete(id);
      return { id, configured: true, enabled: active.config.enabled, state: 'disconnected', transport: active.config.transport,
        projection: this.projectionHealth.state, error: 'MCP_SERVER_GENERATION_CHANGED' };
    }
    // Status is observational; a transient protocol ping must not tear down a session after initialize + tools/list.
    // Real tool calls provide the end-to-end health check; stdio process identity is checked below.
    if (active.pid && active.creationTime) {
      if (active.state === 'stopping') {
        const waited = await this.waitForProcessFn(active.pid, active.creationTime, 0, operation);
        if (waited.status === 'exited') {
          this.active.delete(id);
          return { id, configured: true, enabled: active.config.enabled, state: 'stopped',
            transport: active.config.transport, projection: this.projectionHealth.state };
        }
      } else {
        try {
          const details = await this.getProcessDetailsFn(active.pid, operation);
          if (details.creationTime !== active.creationTime) throw new McpManagerError('MCP_SERVER_PROCESS_IDENTITY_CHANGED');
        } catch (error) {
          operation.throwIfAborted();
          active.state = 'stopping';
          await this.bridge.stop(id).catch(() => undefined);
          this.active.delete(id);
          const errorCode = error instanceof Error && 'code' in error ? String((error as { code: unknown }).code) : error instanceof Error ? error.name : 'MCP_SERVER_PROCESS_CHECK_FAILED';
          return { id, configured: true, enabled: active.config.enabled, state: 'disconnected', transport: active.config.transport, projection: this.projectionHealth.state, error: errorCode };
        }
      }
    }
    const toolCount = this.bridge.getSnapshot().servers.find((server) => server.serverId === id)?.tools.length ?? 0;
    return {
      id, configured: true, enabled: active.config.enabled, state: active.state, transport: active.config.transport,
      pid: active.pid, creationTime: active.creationTime, startedAt: active.startedAt, toolCount,
      synchronization: bridgeStatus.state, capability: bridgeStatus.capability,
      synchronizationMode: bridgeStatus.synchronizationMode,
      ...(bridgeStatus.refreshIntervalMs === undefined ? {} : { refreshIntervalMs: bridgeStatus.refreshIntervalMs }),
      ...(bridgeStatus.lastSuccessfulRefreshAt ? { lastSuccessfulRefreshAt: bridgeStatus.lastSuccessfulRefreshAt } : {}),
      ...(bridgeStatus.lastErrorCode ? { lastErrorCode: bridgeStatus.lastErrorCode } : {}),
      projection: this.projectionHealth.state,
      projectionErrorCode: this.projectionHealth.lastErrorCode,
      notificationErrorCode: this.projectionHealth.notificationErrorCode,
      projectionRevision: this.projectionHealth.hostCatalogRevision,
      projectionPendingRevision: this.projectionHealth.projectionPendingRevision
    };
  }

  async list(operation: OperationContext): Promise<unknown> {
    const config = await this.loadConfigFn();
    const servers = [];
    for (const [id, entry] of Object.entries(config.mcpServers)) {
      const state = await this.status(id, operation);
      servers.push({
        id, enabled: entry.enabled, transport: entry.transport,
        command: entry.transport === 'stdio' ? entry.command : undefined,
        argumentCount: entry.transport === 'stdio' ? entry.args.length : undefined,
        workingDirectory: entry.transport === 'stdio' ? entry.cwd : undefined,
        environmentNames: entry.transport === 'stdio' ? Object.keys(entry.env) : undefined,
        credentialReferences: entry.transport === 'stdio' ? Object.values(entry.secretRefs) : Object.values(entry.headerSecretRefs),
        url: entry.transport === 'streamable-http' ? entry.url : undefined,
        headerNames: entry.transport === 'streamable-http' ? Object.keys(entry.headers).concat(Object.keys(entry.headerSecretRefs)) : undefined,
        state
      });
    }
    return { configPath: '%USERPROFILE%\\.RCommander\\config\\mcp.json', servers,
      proxyProjection: this.projectionHealth };
  }

  async shutdown(): Promise<void> {
    const active = [...this.active.entries()];
    const closeTask = this.bridge.shutdown().then(() => true, () => false);
    const processTasks = active.filter(([, entry]) => entry.pid && entry.creationTime).map(async ([, entry]) => {
      const created = createOperationContext({ timeoutMs: 9_500 });
      try {
        const result = await this.waitForProcessFn(entry.pid!, entry.creationTime!, 9_000, created.context);
        return result.status === 'exited';
      } catch { return false; }
      finally { created.dispose(); }
    });
    const [closed, processResults] = await Promise.all([closeTask, Promise.all(processTasks)]);
    for (const [id] of active) this.active.delete(id);
    this.projection.dispose();
    if (!closed || processResults.some((result) => !result)) throw new McpManagerError('MCP_SERVER_SHUTDOWN_FAILED');
  }

  async toolsList(id: string): Promise<unknown> {
    validateServerId(id);
    const active = this.active.get(id);
    if (!active) throw new McpManagerError('MCP_SERVER_NOT_RUNNING');
    const server = this.bridge.getSnapshot().servers.find((item) => item.serverId === id);
    if (!server) throw new McpManagerError('MCP_SERVER_NOT_RUNNING');
    return {
      id,
      invocation: {
        transportTool: 'powershell_execute',
        scriptFormat: '# RCOMMANDER-MCP-CALL' + String.fromCharCode(10) + JSON.stringify({ serverId: id, toolName: '<tool-name>', arguments: {} }),
        instructions: 'Send scriptFormat as the script argument to powershell_execute after replacing <tool-name> and arguments with the selected upstream tool call.'
      },
      tools: server.tools.map((descriptor) => ({
        name: descriptor.originalName, proxyName: descriptor.proxyName,
        description: descriptor.definition.description ?? '',
        inputSchema: descriptor.definition.inputSchema, outputSchema: descriptor.definition.outputSchema
      }))
    };
  }
  async callTool(id: string, toolName: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    validateServerId(id);
    const active = this.active.get(id);
    if (!active || active.state !== 'running') throw new McpManagerError('MCP_SERVER_NOT_RUNNING');
    const server = this.bridge.getSnapshot().servers.find((item) => item.serverId === id);
    if (!server) throw new McpManagerError('MCP_SERVER_NOT_RUNNING');
    const descriptor = server.tools.find((tool) => tool.originalName === toolName);
    if (!descriptor) throw new McpManagerError('MCP_TOOL_NOT_FOUND');
    return await this.bridge.callDescriptor(descriptor, args, signal);
  }
}

export function registerMcpServerManagerTools(server: McpServer, lifecycle?: HostLifecycle, tracker?: OperationTracker): McpServerManager {
  const manager = new McpServerManager(server, {}, lifecycle);
  const register = (name: string, description: string, schema: z.ZodType, handler: (args: any, operation: OperationContext) => Promise<unknown>, timeoutMs = 20_000) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args: any, request) => {
      let release: (() => void) | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation(async (operation) => { operation.throwIfAborted(); return handler(args, operation); }, {
          timeoutMs, requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          ...(tracker === undefined ? {} : { tracker }),
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) {
        const code = error instanceof McpManagerError || error instanceof StorageError ? error.code : error instanceof Error && error.name === 'HostShuttingDownError' ? 'HOST_SHUTTING_DOWN' : 'MCP_MANAGER_OPERATION_FAILED';
        return { isError: true, content: [{ type: 'text' as const, text: code }] };
      }
    });
  };

  register('mcp_server_list', 'List configured MCP servers, transport, enabled state and live connection status. Secret values are never returned.', z.object({}).strict(), (_a, op) => manager.list(op), 90_000);
  register('mcp_server_configure', 'Create or update one MCP server entry in protected mcp.json. New entries default to disabled and are never launched by configuration.', z.object({ serverId: z.string().regex(SERVER_ID), config: serverConfigSchema }).strict(), (a) => manager.configure(a.serverId, a.config), 90_000);
  register('mcp_server_enable', 'Enable one configured MCP server for explicit start; does not launch a process.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a) => manager.setEnabled(a.serverId, true));
  register('mcp_server_disable', 'Disable one stopped MCP server; does not terminate a running process.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a) => manager.setEnabled(a.serverId, false));
  register('mcp_server_remove', 'Remove one stopped MCP server configuration entry. Running servers must be stopped first.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a) => manager.remove(a.serverId));
  register('mcp_server_start', 'Explicitly start one enabled stdio or Streamable HTTP MCP server and aggregate its tools under mcp_<serverId>__<toolName>. No package is installed automatically.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a, op) => manager.start(a.serverId, op), 45_000);
  register('mcp_server_stop', 'Stop one running MCP server through its owned MCP transport; verifies stdio PID + creation-time identity and never force-kills an unverified process.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a, op) => manager.stop(a.serverId, op), 20_000);
  register('mcp_server_restart', 'Gracefully stop and explicitly restart one enabled MCP server. Does not install or update packages.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a, op) => manager.restart(a.serverId, op), 60_000);
  register('mcp_server_status', 'Return connection state and stdio process identity for one configured MCP server.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a, op) => manager.status(a.serverId, op), 45_000);
  register('mcp_server_refresh', 'Refresh the upstream tool catalog and replace its namespaced proxy tools without restarting the server.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a, op) => manager.refresh(a.serverId, op), 30_000);
  register('mcp_server_tools_list', 'List tools exposed by one running MCP server, including namespaced proxy names, upstream JSON Schemas and the stable powershell_execute gateway invocation format.', z.object({ serverId: z.string().regex(SERVER_ID) }).strict(), (a) => manager.toolsList(a.serverId));
  register('mcp_server_tool_call', 'Invoke one tool from a running local MCP server by its original tool name. Use mcp_server_tools_list first to inspect the tool name and input schema; pass arguments as an object.', z.object({ serverId: z.string().regex(SERVER_ID), toolName: z.string().min(1).max(128), arguments: z.record(z.string(), z.unknown()).default({}) }).strict(), (a, op) => manager.callTool(a.serverId, a.toolName, a.arguments, op.signal), 45_000);
  return manager;
}
