import os from 'node:os';
import {
  PLATFORM_CAPABILITIES,
  type CapabilityStatus,
  type CpuArchitecture,
  type PlatformDescriptor,
  type PlatformRuntimeFacts,
  type SupportedPlatform
} from './contracts.js';

function normalizeArchitecture(value: string): CpuArchitecture {
  switch (value) {
    case 'x64': return 'x64';
    case 'arm64': return 'arm64';
    case 'ia32': return 'ia32';
    case 'arm': return 'arm';
    default: return 'unknown';
  }
}

function normalizePlatform(value: string): SupportedPlatform {
  if (value === 'win32') return 'windows';
  if (value === 'linux') return 'linux';
  return 'unsupported';
}

function detectShell(env: NodeJS.ProcessEnv): PlatformDescriptor['shell'] {
  const value = (env.SHELL ?? env.ComSpec ?? '').toLowerCase();
  if (value.includes('powershell') || value.endsWith('pwsh.exe')) return 'powershell';
  if (value.endsWith('cmd.exe')) return 'cmd';
  if (value.endsWith('/bash') || value === 'bash') return 'bash';
  if (value.endsWith('/zsh') || value === 'zsh') return 'zsh';
  return value.length > 0 ? 'other' : 'unknown';
}

function createUnknownCapabilities(now: string): Readonly<Record<(typeof PLATFORM_CAPABILITIES)[number], CapabilityStatus>> {
  return Object.fromEntries(PLATFORM_CAPABILITIES.map((capability) => [
    capability,
    {
      state: 'unknown',
      reasonCode: 'CAPABILITY_PROBE_NOT_RUN',
      checkedAt: now
    } satisfies CapabilityStatus
  ])) as Readonly<Record<(typeof PLATFORM_CAPABILITIES)[number], CapabilityStatus>>;
}

/**
 * Detects runtime identity only. It intentionally performs no filesystem writes,
 * package installation, privilege elevation or service startup. OS capabilities
 * remain unknown until their owning adapter performs a bounded verification.
 */
export function detectPlatform(facts: PlatformRuntimeFacts = {
  platform: process.platform,
  architecture: process.arch,
  nodeVersion: process.version,
  osVersion: os.release(),
  stdinIsTTY: Boolean(process.stdin.isTTY),
  stdoutIsTTY: Boolean(process.stdout.isTTY),
  env: process.env
}): PlatformDescriptor {
  const platform = normalizePlatform(facts.platform);
  const isInteractive = facts.stdinIsTTY && facts.stdoutIsTTY;
  const hasDisplayEnvironment = Boolean(facts.env.DISPLAY || facts.env.WAYLAND_DISPLAY);
  const desktopSession: PlatformDescriptor['desktopSession'] = platform === 'linux'
    ? (hasDisplayEnvironment ? 'unknown' : 'headless')
    : 'unknown';

  return {
    os: platform,
    nodePlatform: facts.platform,
    architecture: normalizeArchitecture(facts.architecture),
    nodeArchitecture: facts.architecture,
    nodeVersion: facts.nodeVersion,
    osVersion: facts.osVersion,
    isInteractive,
    shell: detectShell(facts.env),
    desktopSession,
    capabilities: createUnknownCapabilities(new Date().toISOString())
  };
}
