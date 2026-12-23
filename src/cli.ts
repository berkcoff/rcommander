#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { RCOMMANDER_VERSION } from './health.js';
import { CLI_EXIT_CODES, CliError, type CliExitCode } from './cli-contracts.js';
import { parseCliArguments } from './cli-parser.js';
import { collectDiagnostics } from './diagnostics.js';
import { CLI_HELP, renderDiagnostics } from './cli-render.js';
import { initializeUserStorage, inspectUserStorage, StorageError, resolveUserDataLocation, inspectUninstall, uninstallProductData, RUNTIME_CREDENTIAL_TARGET } from './storage/index.js';
import { SetupError, runSetupWizardAt, type SetupPromptPort } from './setup/index.js';
import { createTerminalSetupPrompts } from './setup/terminal.js';
import { openFirstRunGuide, openUserGuide, type GuideOpener } from './setup/guide.js';
import type { UserDataLocation } from './storage/contracts.js';
import { inspectUserStorageAt, loadSetupJournalAt } from './storage/journal.js';
import { CONFIG_FILE_NAME, readProtectedJsonAt } from './storage/secure-json.js';
import { parseRCommanderConfig } from './security/config.js';
import { HostSupervisorError, LocalHostSupervisor, type HostSupervisorContext, type HostSupervisorPort } from './host/supervisor.js';
import { getWatchdogManagerStatus, readWatchdogLogs, startWatchdogDaemon, stopWatchdogDaemon, writeWatchdogEnabled, ensureWatchdogDaemonIfEnabled } from './watchdog/manager.js';

export interface CliIO { stdout(message: string): void; stderr(message: string): void; }
export type TunnelScriptMode = 'start' | 'stop' | 'restart' | 'status' | 'doctor' | 'install' | 'rollback';
export interface TunnelScriptResult { stdout: string; stderr: string; exitCode: number; }
const defaultIO: CliIO = {
  stdout: (message) => console.log(message),
  stderr: (message) => console.error(message)
};
function diagnosticsExitCode(report: Awaited<ReturnType<typeof collectDiagnostics>>): CliExitCode {
  if (report.summary.byState.BLOCKED > 0) return CLI_EXIT_CODES.blocked;
  if (report.summary.overall !== 'READY') return CLI_EXIT_CODES.diagnosticsIncomplete;
  return CLI_EXIT_CODES.success;
}

async function loadHostContext(
  dependencies: CliDependencies,
  requireStartConfiguration: boolean
): Promise<HostSupervisorContext | null> {
  const location = dependencies.hostLocation ?? await resolveUserDataLocation();
  const journal = await loadSetupJournalAt(location);
  if (journal.state === 'MISSING') return null;
  if (journal.state === 'INVALID') throw new StorageError('HOST_JOURNAL_INVALID', 'The protected setup journal is invalid; Host control is blocked.');

  let port = 0;
  if (requireStartConfiguration) {
    const storage = await inspectUserStorageAt(location);
    if (storage.state !== 'READY') {
      throw new StorageError('HOST_STORAGE_NOT_READY', storage.state === 'BLOCKED' ? storage.detail : 'Run rcommander setup before starting the diagnostic Host.');
    }
    const storedConfig = await readProtectedJsonAt(location, CONFIG_FILE_NAME);
    if (storedConfig.state !== 'VALID_JSON') throw new StorageError('HOST_CONFIG_NOT_READY', 'A valid protected HTTP Host configuration is required before Host start.');
    const parsed = parseRCommanderConfig(storedConfig.value);
    if (!parsed.ok) throw new StorageError('HOST_CONFIG_INVALID', 'The protected Host configuration failed strict validation.');
    const config = parsed.config;
    if (
      config.server.transport !== 'http'
      || config.server.http.host !== '127.0.0.1'
      || config.server.http.port < 1
      || config.policy.profiles.length !== 0
      || config.policy.pathRules.length !== 0
      || config.policy.commandProfiles.length !== 0
      || config.policy.secretAccess.enabled !== false
    ) {
      throw new StorageError('HOST_CONFIG_NOT_DIAGNOSTIC', 'Host start is limited to the empty, deny-by-default diagnostic HTTP configuration.');
    }
    port = config.server.http.port;
  }
  return { location, installationId: journal.journal.installationId, port };
}
export interface CliDependencies {
  tunnelScript?: (mode: TunnelScriptMode) => Promise<TunnelScriptResult>;
  setupPrompts?: SetupPromptPort;
  setupLocation?: UserDataLocation;
  guideLocation?: UserDataLocation;
  guideOpener?: GuideOpener;
  hostLocation?: UserDataLocation;
  hostSupervisor?: HostSupervisorPort;
}
const execFileAsync = promisify(execFile);

async function invokeTunnelScript(mode: TunnelScriptMode): Promise<TunnelScriptResult> {
  const scriptPath = fileURLToPath(new URL('../scripts/rcommander-tunnel.ps1', import.meta.url));
  try {
    const result = await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', scriptPath, '-Mode', mode], {
      encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 64 * 1024
    });
    return { stdout: result.stdout, stderr: result.stderr, exitCode: 0 };
  } catch (error) {
    const failure = error as { code?: unknown; stdout?: string; stderr?: string; killed?: boolean };
    return {
      stdout: typeof failure.stdout === 'string' ? failure.stdout : '',
      stderr: typeof failure.stderr === 'string' ? failure.stderr : '',
      exitCode: typeof failure.code === 'number' ? failure.code : failure.killed === true ? CLI_EXIT_CODES.diagnosticsIncomplete : CLI_EXIT_CODES.blocked
    };
  }
}

async function runTunnelCommand(mode: TunnelScriptMode, io: CliIO, dependencies: CliDependencies): Promise<CliExitCode> {
  let verifiedStorage: Awaited<ReturnType<typeof inspectUserStorage>> | undefined;
  if (mode === 'start' && dependencies.tunnelScript === undefined) {
    try {
      verifiedStorage = await inspectUserStorage();
      if (verifiedStorage.state === 'READY') {
        const location = dependencies.guideLocation ?? await resolveUserDataLocation();
        const guide = await openFirstRunGuide(location, dependencies.guideOpener);
        if (guide.opened) io.stdout('Opened the local RCommander first-run guide: ' + guide.guidePath);
      } else {
        const guidePath = await openUserGuide(dependencies.guideOpener);
        io.stdout('Opened the local RCommander first-run guide: ' + guidePath);
      }
    } catch {
      io.stderr('FIRST_RUN_GUIDE_UNAVAILABLE: The local setup guide could not be opened; production startup will continue. Run rcommander guide to retry.');
    }
  }
  if (dependencies.tunnelScript === undefined) {
    const storage = verifiedStorage ?? await inspectUserStorage();
    if (storage.state !== 'READY') throw new StorageError('TUNNEL_STORAGE_NOT_READY', storage.detail);
  }
  const productionAdapter = dependencies.tunnelScript === undefined;
  if (productionAdapter && (mode === 'stop' || mode === 'restart')) await stopWatchdogDaemon();
  const result = productionAdapter ? await invokeTunnelScript(mode) : await dependencies.tunnelScript!(mode);
  if (result.stdout.trim().length > 0) io.stdout(result.stdout.trimEnd());
  if (result.stderr.trim().length > 0) io.stderr(result.stderr.trimEnd());
  if (productionAdapter && ((mode === 'start' && result.exitCode === 0) || mode === 'restart')) {
    try { await ensureWatchdogDaemonIfEnabled(); }
    catch { io.stderr('WATCHDOG_START_FAILED: Tunnel Client lifecycle completed, but the optional Watchdog daemon did not start. Run rcommander watchdog status.'); }
  }
  return result.exitCode === 0 ? CLI_EXIT_CODES.success : result.exitCode === CLI_EXIT_CODES.diagnosticsIncomplete ? CLI_EXIT_CODES.diagnosticsIncomplete : CLI_EXIT_CODES.blocked;
}

async function runWatchdogCommand(command: 'watchdog-status' | 'watchdog-enable' | 'watchdog-disable' | 'watchdog-logs', io: CliIO): Promise<CliExitCode> {
  try {
    if (command === 'watchdog-status') {
      const status = await getWatchdogManagerStatus();
      io.stdout('Tunnel Watchdog: ' + (status.enabled ? 'ENABLED' : 'DISABLED') + '.');
      io.stdout('Daemon: ' + status.daemon + (status.pid === undefined ? '' : '; PID=' + status.pid) + '.');
      if (status.lastState !== undefined) io.stdout('Last health state: ' + status.lastState + '.');
      if (status.lastCheckedAt !== undefined) io.stdout('Last check: ' + status.lastCheckedAt + '.');
      return status.daemon === 'STALE' || status.daemon === 'UNKNOWN' ? CLI_EXIT_CODES.diagnosticsIncomplete : CLI_EXIT_CODES.success;
    }
    if (command === 'watchdog-enable') {
      if (process.platform !== 'win32') throw new Error('This platform adapter is not available yet.');
      const storage = await inspectUserStorage();
      if (storage.state !== 'READY') throw new Error('Protected RCommander storage is not ready.');
      await writeWatchdogEnabled(true);
      try { await startWatchdogDaemon(); }
      catch (error) {
        await writeWatchdogEnabled(false).catch(() => undefined);
        await stopWatchdogDaemon().catch(() => undefined);
        throw error;
      }
      io.stdout('Tunnel Watchdog enabled. It will monitor the managed Tunnel Client and start recovery after confirmed failures.');
      return CLI_EXIT_CODES.success;
    }
    if (command === 'watchdog-disable') {
      await writeWatchdogEnabled(false);
      await stopWatchdogDaemon();
      io.stdout('Tunnel Watchdog disabled and its background process stopped.');
      return CLI_EXIT_CODES.success;
    }
    io.stdout(await readWatchdogLogs());
    return CLI_EXIT_CODES.success;
  } catch {
    io.stderr('WATCHDOG_OPERATION_FAILED: The operation could not be completed safely; inspect rcommander watchdog status and logs.');
    return CLI_EXIT_CODES.blocked;
  }
}

export async function runCli(argv: string[], io: CliIO = defaultIO, dependencies: CliDependencies = {}): Promise<CliExitCode> {
  try {
    const invocation = parseCliArguments(argv);
    switch (invocation.command) {
      case 'help':
        io.stdout(CLI_HELP);
        return CLI_EXIT_CODES.success;
      case 'guide': {
        const guidePath = await openUserGuide(dependencies.guideOpener);
        io.stdout('Opened local RCommander setup guide: ' + guidePath);
        return CLI_EXIT_CODES.success;
      }
      case 'version':
        io.stdout('rcommander ' + RCOMMANDER_VERSION);
        return CLI_EXIT_CODES.success;
      case 'storage-init': {
        const result = await initializeUserStorage();
        io.stdout('Protected user storage ' + (result.created ? 'initialized' : 'already initialized') + '.');
        io.stdout('Setup journal: version ' + result.journal.journalVersion + '; current step ' + result.journal.currentStep + '.');
        return CLI_EXIT_CODES.success;
      }
      case 'storage-status': {
        const result = await inspectUserStorage();
        io.stdout('Protected user storage: ' + result.state + '.');
        if (result.state === 'READY') {
          io.stdout('Setup journal version 1 verified; managed directories and ACLs are valid; updated at ' + result.updatedAt + '.');
          return CLI_EXIT_CODES.success;
        }
        io.stdout(result.detail);
        return result.state === 'BLOCKED' ? CLI_EXIT_CODES.blocked : CLI_EXIT_CODES.diagnosticsIncomplete;
      }
      case 'start':
      case 'stop':
      case 'restart':
      case 'tunnel-doctor':
      case 'tunnel-status':
      case 'tunnel-install':
      case 'tunnel-rollback': {
        const mode = invocation.command === 'tunnel-doctor' ? 'doctor'
          : invocation.command === 'tunnel-status' ? 'status'
          : invocation.command === 'tunnel-install' ? 'install'
          : invocation.command === 'tunnel-rollback' ? 'rollback'
          : invocation.command;
        return await runTunnelCommand(mode, io, dependencies);
      }
      case 'watchdog-status':
      case 'watchdog-enable':
      case 'watchdog-disable':
      case 'watchdog-logs':
        return await runWatchdogCommand(invocation.command, io);
      case 'setup': {
        let prompts = dependencies.setupPrompts;
        let closePrompts: (() => void) | undefined;
        if (prompts === undefined) {
          if (!process.stdin.isTTY || !process.stdout.isTTY) throw new CliError('CLI_INTERACTIVE_REQUIRED', 'The setup wizard requires an interactive terminal. Run it from a local PowerShell window.');
          const terminal = createTerminalSetupPrompts();
          prompts = terminal.prompts;
          closePrompts = terminal.close;
        }
        try {
          const location = dependencies.setupLocation ?? await resolveUserDataLocation();
          const result = await runSetupWizardAt(location, prompts);
          if (result.state === 'CANCELLED') {
            io.stdout('Setup cancelled. Protected user storage remains initialized; no configuration was written.');
            return CLI_EXIT_CODES.diagnosticsIncomplete;
          }
          io.stdout(result.state === 'ALREADY_CONFIGURED' ? 'RCommander local setup is already configured.' : 'RCommander local setup completed.');
          io.stdout('Capability categories are controlled only in the connected ChatGPT plugin settings.');
          io.stdout('Local access runs under the launching Windows account and is bounded by Windows ACL/UAC plus application-level validation and stability safeguards; no separate local consent broker or Security Engine authorization layer is used.');
          io.stdout('The diagnostic HTTP Host can be started separately with "rcommander host start". Remote Device enrollment, relay authentication and protected capabilities remain disabled.');
          return CLI_EXIT_CODES.success;
        } finally { closePrompts?.(); }
      }
      case 'host-start': {
        const context = await loadHostContext(dependencies, true);
        if (context === null) throw new StorageError('HOST_NOT_CONFIGURED', 'Run rcommander setup before starting the diagnostic Host.');
        const supervisor = dependencies.hostSupervisor ?? new LocalHostSupervisor();
        const result = await supervisor.start(context);
        io.stdout('Diagnostic Host: READY at ' + (result.endpoint ?? '127.0.0.1 loopback') + '.');
        io.stdout('Only system_info is exposed. No Remote Device or relay connection is started; HTTP endpoint authentication and remote OAuth remain unimplemented.');
        return CLI_EXIT_CODES.success;
      }
      case 'host-status': {
        const context = await loadHostContext(dependencies, false);
        if (context === null) {
          io.stdout('Diagnostic Host: NOT_CONFIGURED. Run rcommander setup first.');
          return CLI_EXIT_CODES.diagnosticsIncomplete;
        }
        const supervisor = dependencies.hostSupervisor ?? new LocalHostSupervisor();
        const result = await supervisor.status(context);
        io.stdout('Diagnostic Host: ' + result.state + '.');
        if (result.endpoint !== undefined) io.stdout('Endpoint: ' + result.endpoint + '.');
        if (result.detail !== undefined) io.stdout(result.detail);
        return result.state === 'BLOCKED' || result.state === 'STALE'
          ? CLI_EXIT_CODES.blocked
          : result.state === 'STARTING' || result.state === 'STOPPING'
            ? CLI_EXIT_CODES.diagnosticsIncomplete
            : CLI_EXIT_CODES.success;
      }
      case 'host-stop': {
        const context = await loadHostContext(dependencies, false);
        if (context === null) {
          io.stdout('Diagnostic Host: STOPPED (not configured).');
          return CLI_EXIT_CODES.success;
        }
        const supervisor = dependencies.hostSupervisor ?? new LocalHostSupervisor();
        const result = await supervisor.stop(context);
        io.stdout('Diagnostic Host: ' + result.state + '.');
        if (result.detail !== undefined) io.stdout(result.detail);
        return result.state === 'STOPPING' ? CLI_EXIT_CODES.diagnosticsIncomplete : CLI_EXIT_CODES.success;
      }
      case 'uninstall':
      case 'reset': {
        const inventory = await inspectUninstall({ checkCredential: true });
        io.stdout('RCommander ' + invocation.command + ' dry-run inventory:');
        io.stdout('Product root: ' + inventory.root + (inventory.rootExists ? '' : ' (already absent)'));
        for (const item of inventory.items) io.stdout(item.state + ' ' + item.kind + ': ' + item.path + (item.requiresAclProtection ? ' (ACL will be restricted before confirmed deletion)' : ''));
        io.stdout('External tunnel-client.exe: ' + inventory.tunnelClientRunning + '.');
        io.stdout('Credential Manager target ' + RUNTIME_CREDENTIAL_TARGET + ': ' + inventory.credentialPresent + ' (credential value was not read).');
        for (const blocker of inventory.blockers) io.stderr('BLOCKED: ' + blocker);
        if (!invocation.confirm) {
          io.stdout('Dry run only. No product files or credentials were changed.');
          io.stdout('To delete verified product data, run "rcommander ' + invocation.command + ' --confirm".');
          io.stdout('Credential deletion is separate: add "--delete-runtime-credential" only if you explicitly want that exact target removed.');
          return inventory.blockers.length > 0 ? CLI_EXIT_CODES.blocked : CLI_EXIT_CODES.success;
        }
        if (!inventory.canDeleteProductData || inventory.blockers.length > 0) {
          io.stderr('UNINSTALL_BLOCKED: no deletion was performed because inventory verification found blockers.');
          return CLI_EXIT_CODES.blocked;
        }
        const result = await uninstallProductData({ confirmed: true, deleteRuntimeCredential: invocation.deleteRuntimeCredential === true });
        io.stdout('Deleted product entries: ' + result.deleted.length + '.');
        io.stdout('Runtime credential deleted: ' + (result.credentialDeleted ? 'yes' : 'no') + '.');
        for (const remaining of result.remaining) io.stderr('REMAINING: ' + remaining);
        return result.remaining.length === 0 ? CLI_EXIT_CODES.success : CLI_EXIT_CODES.blocked;
      }
      case 'doctor':
      case 'status': {
        const report = await collectDiagnostics();
        io.stdout(invocation.json ? JSON.stringify(report, null, 2) : renderDiagnostics(report, invocation.command === 'status'));
        return diagnosticsExitCode(report);
      }
    }
  } catch (error) {
    if (error instanceof CliError) {
      io.stderr(error.code + ': ' + error.message);
      return error.exitCode;
    }
    if (error instanceof SetupError) {
      io.stderr(error.code + ': ' + error.message);
      return error.code.startsWith('SETUP_INVALID_') || error.code === 'SETUP_DUPLICATE_SELECTION' ? CLI_EXIT_CODES.usageError : CLI_EXIT_CODES.blocked;
    }
    if (error instanceof StorageError) {
      io.stderr(error.code + ': ' + error.message);
      return CLI_EXIT_CODES.blocked;
    }
    if (error instanceof HostSupervisorError) {
      io.stderr(error.code + ': ' + error.message);
      return error.code === 'HOST_SUPERVISOR_TIMEOUT' ? CLI_EXIT_CODES.diagnosticsIncomplete : CLI_EXIT_CODES.blocked;
    }
    io.stderr('CLI_UNEXPECTED_ERROR: The command could not be completed. No diagnostic details were emitted.');
    return CLI_EXIT_CODES.internalError;
  }
}
export function isCliEntrypoint(entryPath: string | undefined, modulePath: string): boolean {
  if (entryPath === undefined) return false;
  try {
    const entryRealPath = realpathSync(entryPath);
    const moduleRealPath = realpathSync(modulePath);
    return process.platform === 'win32'
      ? entryRealPath.toLowerCase() === moduleRealPath.toLowerCase()
      : entryRealPath === moduleRealPath;
  } catch {
    return false;
  }
}
if (isCliEntrypoint(process.argv[1], fileURLToPath(import.meta.url))) {
  void runCli(process.argv.slice(2)).then((exitCode) => { process.exitCode = exitCode; });
}
