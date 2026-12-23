import { spawn, execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { UserDataLocation } from '../storage/contracts.js';
import { assertNoReparsePoints } from '../storage/platform.js';

const execFileAsync = promisify(execFile);
const MODULE_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(MODULE_DIRECTORY, '../..');
const DEFAULT_SCRIPT_PATH = path.join(PACKAGE_ROOT, 'scripts', 'rcommander-host-supervisor.ps1');
const DEFAULT_NATIVE_HELPER_PATH = path.join(PACKAGE_ROOT, 'scripts', 'RCommanderSupervisorNative.cs');
const DEFAULT_HOST_SCRIPT_PATH = path.resolve(MODULE_DIRECTORY, '../http.js');

export type HostSupervisorState =
  | 'STOPPED'
  | 'STARTING'
  | 'READY'
  | 'STOPPING'
  | 'STALE'
  | 'BLOCKED';

export interface HostSupervisorStatus {
  readonly state: HostSupervisorState;
  readonly detail?: string;
  readonly installationId?: string;
  readonly supervisorPid?: number;
  readonly hostPid?: number;
  readonly hostInstanceId?: string;
  readonly generation?: string;
  readonly endpoint?: string;
  readonly port?: number;
}

export interface HostSupervisorContext {
  readonly location: UserDataLocation;
  readonly installationId: string;
  readonly port: number;
}

export interface HostSupervisorPort {
  status(context: HostSupervisorContext): Promise<HostSupervisorStatus>;
  start(context: HostSupervisorContext): Promise<HostSupervisorStatus>;
  stop(context: HostSupervisorContext): Promise<HostSupervisorStatus>;
}

export type HostSupervisorErrorCode =
  | 'HOST_SUPERVISOR_UNAVAILABLE'
  | 'HOST_SUPERVISOR_BLOCKED'
  | 'HOST_SUPERVISOR_TIMEOUT'
  | 'HOST_SUPERVISOR_INVALID_RESPONSE';

export class HostSupervisorError extends Error {
  public constructor(
    public readonly code: HostSupervisorErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'HostSupervisorError';
  }
}

interface LocalHostSupervisorOptions {
  readonly scriptPath?: string;
  readonly nativeHelperPath?: string;
  readonly hostScriptPath?: string;
  readonly nodeExe?: string;
  readonly powershellPath?: string;
  readonly runScript?: (mode: 'status' | 'stop', context: HostSupervisorContext, port: number) => Promise<string>;
  readonly launchSupervisor?: (context: HostSupervisorContext) => Promise<void>;
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isWindowsAbsoluteLocalPath(value: string): boolean {
  return path.win32.isAbsolute(value) && !value.startsWith('\\\\') && !value.startsWith('\\\\?\\');
}

function parseStatus(stdout: string): HostSupervisorStatus {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch (error) {
    throw new HostSupervisorError(
      'HOST_SUPERVISOR_INVALID_RESPONSE',
      'The local Host supervisor returned an invalid status response.',
      { cause: error },
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HostSupervisorError(
      'HOST_SUPERVISOR_INVALID_RESPONSE',
      'The local Host supervisor returned an invalid status object.',
    );
  }

  const value = parsed as Record<string, unknown>;
  const states: readonly HostSupervisorState[] = [
    'STOPPED',
    'STARTING',
    'READY',
    'STOPPING',
    'STALE',
    'BLOCKED',
  ];
  if (typeof value.state !== 'string' || !states.includes(value.state as HostSupervisorState)) {
    throw new HostSupervisorError(
      'HOST_SUPERVISOR_INVALID_RESPONSE',
      'The local Host supervisor returned an unknown state.',
    );
  }

  const status: HostSupervisorStatus = {
    state: value.state as HostSupervisorState,
    ...(typeof value.detail === 'string' ? { detail: value.detail } : {}),
    ...(typeof value.installationId === 'string' ? { installationId: value.installationId } : {}),
    ...(typeof value.supervisorPid === 'number' ? { supervisorPid: value.supervisorPid } : {}),
    ...(typeof value.hostPid === 'number' ? { hostPid: value.hostPid } : {}),
    ...(typeof value.hostInstanceId === 'string' ? { hostInstanceId: value.hostInstanceId } : {}),
    ...(typeof value.generation === 'string' ? { generation: value.generation } : {}),
    ...(typeof value.endpoint === 'string' ? { endpoint: value.endpoint } : {}),
    ...(typeof value.port === 'number' ? { port: value.port } : {}),
  };

  if (status.state === 'READY') {
    if (
      status.installationId === undefined
      || status.supervisorPid === undefined
      || status.hostPid === undefined
      || status.hostInstanceId === undefined
      || status.generation === undefined
      || status.port === undefined
      || status.endpoint !== 'http://127.0.0.1:' + status.port + '/mcp'
    ) {
      throw new HostSupervisorError(
        'HOST_SUPERVISOR_INVALID_RESPONSE',
        'The local Host supervisor returned an incomplete READY state.',
      );
    }
  }

  return status;
}

export class LocalHostSupervisor implements HostSupervisorPort {
  readonly #scriptPath: string;
  readonly #nativeHelperPath: string;
  readonly #hostScriptPath: string;
  readonly #nodeExe: string;
  readonly #powershellPath: string;
  readonly #runScriptOverride: LocalHostSupervisorOptions['runScript'];
  readonly #launchOverride: LocalHostSupervisorOptions['launchSupervisor'];
  readonly #sleep: (milliseconds: number) => Promise<void>;

  public constructor(options: LocalHostSupervisorOptions = {}) {
    this.#scriptPath = options.scriptPath ?? DEFAULT_SCRIPT_PATH;
    this.#nativeHelperPath = options.nativeHelperPath ?? DEFAULT_NATIVE_HELPER_PATH;
    this.#hostScriptPath = options.hostScriptPath ?? DEFAULT_HOST_SCRIPT_PATH;
    this.#nodeExe = options.nodeExe ?? process.execPath;
    this.#powershellPath = options.powershellPath
      ?? path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    this.#runScriptOverride = options.runScript;
    this.#launchOverride = options.launchSupervisor;
    this.#sleep = options.sleep ?? delay;
  }

  public async status(context: HostSupervisorContext): Promise<HostSupervisorStatus> {
    await this.#validateRuntimeFiles();
    const stdout = await this.#runScript('status', context, 0);
    return parseStatus(stdout);
  }

  public async start(context: HostSupervisorContext): Promise<HostSupervisorStatus> {
    if (!Number.isInteger(context.port) || context.port < 1 || context.port > 65535) {
      throw new HostSupervisorError('HOST_SUPERVISOR_BLOCKED', 'The configured loopback HTTP port is invalid.');
    }
    await this.#validateRuntimeFiles();

    const before = await this.status(context);
    if (before.state === 'READY') return before;
    if (before.state === 'BLOCKED' || before.state === 'STOPPING') {
      throw new HostSupervisorError(
        'HOST_SUPERVISOR_BLOCKED',
        before.detail ?? 'The local Host cannot be started from state ' + before.state + '.',
      );
    }

    if (before.state === 'STOPPED' || before.state === 'STALE') {
      await this.#launchSupervisor(context);
    }

    const deadline = Date.now() + 30_000;
    let consecutiveStopped = 0;
    while (Date.now() < deadline) {
      await this.#sleep(250);
      const current = await this.status(context);
      if (current.state === 'READY') return current;
      if (current.state === 'BLOCKED' || current.state === 'STOPPING') {
        throw new HostSupervisorError(
          'HOST_SUPERVISOR_BLOCKED',
          current.detail ?? 'The local Host entered ' + current.state + ' while starting.',
        );
      }
      consecutiveStopped = current.state === 'STOPPED' ? consecutiveStopped + 1 : 0;
      if (consecutiveStopped >= 3) {
        throw new HostSupervisorError(
          'HOST_SUPERVISOR_UNAVAILABLE',
          'The Host supervisor exited before publishing a verified rendezvous record.',
        );
      }
    }

    throw new HostSupervisorError(
      'HOST_SUPERVISOR_TIMEOUT',
      'The diagnostic Host did not become ready within 30 seconds.',
    );
  }

  public async stop(context: HostSupervisorContext): Promise<HostSupervisorStatus> {
    await this.#validateRuntimeFiles();
    const stdout = await this.#runScript('stop', context, 0);
    const status = parseStatus(stdout);
    if (status.state === 'BLOCKED' || status.state === 'STALE') {
      throw new HostSupervisorError(
        'HOST_SUPERVISOR_BLOCKED',
        status.detail ?? 'The local Host cannot be stopped automatically from state ' + status.state + '.',
      );
    }
    return status;
  }

  async #validateRuntimeFiles(): Promise<void> {
    if (this.#runScriptOverride && this.#launchOverride) return;
    if (process.platform !== 'win32') {
      throw new HostSupervisorError(
        'HOST_SUPERVISOR_UNAVAILABLE',
        'The local Host supervisor is supported only on the approved Windows 10 target.',
      );
    }

    const files = [
      this.#powershellPath,
      this.#scriptPath,
      this.#nativeHelperPath,
      this.#nodeExe,
      this.#hostScriptPath,
    ];
    for (const file of files) {
      if (!isWindowsAbsoluteLocalPath(file)) {
        throw new HostSupervisorError(
          'HOST_SUPERVISOR_UNAVAILABLE',
          'A required Host supervisor path is not an absolute local Windows path.',
        );
      }
      try {
        await assertNoReparsePoints(file);
        const info = await lstat(file);
        if (!info.isFile() || info.isSymbolicLink()) {
          throw new Error('not a regular file');
        }
      } catch (error) {
        throw new HostSupervisorError(
          'HOST_SUPERVISOR_UNAVAILABLE',
          'A required local Host supervisor component is missing or unsafe.',
          { cause: error },
        );
      }
    }
  }

  async #runScript(
    mode: 'status' | 'stop',
    context: HostSupervisorContext,
    port: number,
  ): Promise<string> {
    if (this.#runScriptOverride) {
      return this.#runScriptOverride(mode, context, port);
    }

    const args = this.#scriptArguments(mode, context, port);
    try {
      const result = await execFileAsync(this.#powershellPath, args, {
        encoding: 'utf8',
        timeout: mode === 'stop' ? 20_000 : 10_000,
        maxBuffer: 16 * 1024,
        windowsHide: true,
        env: process.env,
      });
      return result.stdout;
    } catch (error) {
      throw new HostSupervisorError(
        'HOST_SUPERVISOR_UNAVAILABLE',
        'The local Host supervisor could not verify its protected runtime state.',
        { cause: error },
      );
    }
  }

  async #launchSupervisor(context: HostSupervisorContext): Promise<void> {
    if (this.#launchOverride) {
      await this.#launchOverride(context);
      return;
    }

    const args = this.#scriptArguments('run', context, context.port);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(this.#powershellPath, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        shell: false,
        env: process.env,
      });
      child.once('error', (error) => {
        reject(new HostSupervisorError(
          'HOST_SUPERVISOR_UNAVAILABLE',
          'The local Host supervisor process could not be started.',
          { cause: error },
        ));
      });
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
  }

  #scriptArguments(
    mode: 'run' | 'status' | 'stop',
    context: HostSupervisorContext,
    port: number,
  ): string[] {
    return [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      this.#scriptPath,
      '-Mode',
      mode,
      '-Root',
      context.location.root,
      '-InstallationId',
      context.installationId,
      '-UserSid',
      context.location.userSid,
      '-NodeExe',
      this.#nodeExe,
      '-HostScript',
      this.#hostScriptPath,
      '-Port',
      String(port),
    ];
  }
}