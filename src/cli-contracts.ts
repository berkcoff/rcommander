export const CLI_EXIT_CODES = {
  success: 0,
  diagnosticsIncomplete: 1,
  blocked: 2,
  usageError: 64,
  internalError: 70
} as const;
export type CliExitCode = (typeof CLI_EXIT_CODES)[keyof typeof CLI_EXIT_CODES];
export type ReadinessState = 'READY' | 'NOT_CONFIGURED' | 'NEEDS_USER_ACTION' | 'BLOCKED' | 'UNAVAILABLE' | 'ERROR' | 'NOT_VERIFIED';
export interface DiagnosticCheck {
  id: string;
  state: ReadinessState;
  summary: string;
  evidence: string;
  remediation?: string;
}
export interface DiagnosticReport {
  schemaVersion: 1;
  service: 'rcommander';
  version: string;
  generatedAt: string;
  platform: { os: string; architecture: string; nodeVersion: string };
  summary: {
    total: number;
    ready: number;
    byState: Record<ReadinessState, number>;
    overall: 'READY' | 'INCOMPLETE' | 'BLOCKED';
  };
  checks: DiagnosticCheck[];
}
export type CliCommand = 'help' | 'guide' | 'version' | 'doctor' | 'status' | 'start' | 'stop' | 'restart' | 'storage-init' | 'storage-status' | 'setup' | 'host-start' | 'host-status' | 'host-stop' | 'tunnel-doctor' | 'tunnel-status' | 'tunnel-install' | 'tunnel-rollback' | 'watchdog-status' | 'watchdog-enable' | 'watchdog-disable' | 'watchdog-logs' | 'uninstall' | 'reset';
export interface CliInvocation { command: CliCommand; json: boolean; confirm?: boolean; deleteRuntimeCredential?: boolean; }
export type CliErrorCode = 'CLI_INVALID_ARGUMENTS' | 'CLI_UNKNOWN_COMMAND' | 'CLI_UNEXPECTED_ERROR' | 'CLI_INTERACTIVE_REQUIRED';
export class CliError extends Error {
  constructor(
    public readonly code: CliErrorCode,
    message: string,
    public readonly exitCode: CliExitCode = CLI_EXIT_CODES.usageError
  ) {
    super(message);
    this.name = 'CliError';
  }
}
