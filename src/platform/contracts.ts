export type SupportedPlatform = 'windows' | 'linux' | 'unsupported';
export type CpuArchitecture = 'x64' | 'arm64' | 'ia32' | 'arm' | 'unknown';
export type CapabilityState = 'available' | 'unavailable' | 'unknown';

export type PlatformCapability =
  | 'user_data_storage'
  | 'secure_file_permissions'
  | 'secret_store'
  | 'process_spawn'
  | 'process_inspection'
  | 'process_termination'
  | 'stdio_mcp'
  | 'desktop_automation'
  | 'system_service_manager'
  | 'package_manager'
  | 'secure_mcp_tunnel';

export interface CapabilityStatus {
  readonly state: CapabilityState;
  readonly reasonCode?: string;
  readonly evidence?: string;
  readonly checkedAt: string;
}

export interface PlatformDescriptor {
  readonly os: SupportedPlatform;
  readonly nodePlatform: string;
  readonly architecture: CpuArchitecture;
  readonly nodeArchitecture: string;
  readonly nodeVersion: string;
  readonly osVersion: string;
  readonly isInteractive: boolean;
  readonly shell: 'powershell' | 'cmd' | 'bash' | 'zsh' | 'other' | 'unknown';
  readonly desktopSession: 'available' | 'headless' | 'unknown';
  readonly capabilities: Readonly<Record<PlatformCapability, CapabilityStatus>>;
}

export interface PlatformRuntimeFacts {
  readonly platform: string;
  readonly architecture: string;
  readonly nodeVersion: string;
  readonly osVersion: string;
  readonly stdinIsTTY: boolean;
  readonly stdoutIsTTY: boolean;
  readonly env: NodeJS.ProcessEnv;
}

export const PLATFORM_CAPABILITIES: readonly PlatformCapability[] = [
  'user_data_storage',
  'secure_file_permissions',
  'secret_store',
  'process_spawn',
  'process_inspection',
  'process_termination',
  'stdio_mcp',
  'desktop_automation',
  'system_service_manager',
  'package_manager',
  'secure_mcp_tunnel'
] as const;
