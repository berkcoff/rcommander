import type { TunnelHealthSnapshot, WatchdogConfig, WatchdogHealthState, WatchdogProbe } from './contracts.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function parseTimestamp(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function parseTunnelHealth(value: unknown): TunnelHealthSnapshot | undefined {
  if (!isRecord(value) || value.schema_version !== 1 || typeof value.live !== 'boolean' ||
      typeof value.ready !== 'boolean' || typeof value.snapshot_at !== 'string' ||
      !isRecord(value.runtime) || typeof value.runtime.lifecycle !== 'string' ||
      typeof value.runtime.instance_id !== 'string' || value.runtime.instance_id.length === 0 ||
      typeof value.runtime.version !== 'string' || value.runtime.version.length === 0) return undefined;

  const rawControlPlane = isRecord(value.components) && isRecord(value.components['control-plane'])
    ? value.components['control-plane'] : undefined;
  const rawDetails = rawControlPlane && isRecord(rawControlPlane.details) ? rawControlPlane.details : undefined;
  const failureCount = rawDetails?.consecutive_failures;
  if (rawDetails !== undefined && 'consecutive_failures' in rawDetails &&
      (typeof failureCount !== 'number' || !Number.isSafeInteger(failureCount) || failureCount < 0)) return undefined;
  const components = rawControlPlane === undefined ? undefined : {
    'control-plane': {
      ...(typeof rawControlPlane.status === 'string' ? { status: rawControlPlane.status } : {}),
      ...(typeof rawControlPlane.state === 'string' ? { state: rawControlPlane.state } : {}),
      ...(rawDetails === undefined ? {} : {
        details: {
          ...(typeof rawDetails.last_success === 'string' ? { last_success: rawDetails.last_success } : {}),
          ...(typeof failureCount === 'number' && Number.isSafeInteger(failureCount) && failureCount >= 0 ? { consecutive_failures: failureCount } : {})
        }
      })
    }
  };

  return {
    schema_version: 1, live: value.live, ready: value.ready, snapshot_at: value.snapshot_at,
    runtime: { lifecycle: value.runtime.lifecycle, instance_id: value.runtime.instance_id, version: value.runtime.version },
    ...(components === undefined ? {} : { components })
  };
}

export function evaluateTunnelHealth(probe: WatchdogProbe, config: WatchdogConfig): { state: WatchdogHealthState; reason: string } {
  if (probe.process === 'UNMANAGED' || probe.process === 'UNKNOWN') {
    return { state: 'BLOCKED', reason: 'Tunnel Client process identity is not verified; no recovery action is safe.' };
  }
  if (probe.network === 'UNREACHABLE') {
    return { state: 'NETWORK_UNAVAILABLE', reason: 'Outbound network connectivity is unavailable; recovery is deferred.' };
  }
  if (probe.network === 'UNKNOWN') {
    return { state: 'DEGRADED', reason: 'Network reachability could not be established; automatic restart is deferred.' };
  }
  if (probe.process === 'STOPPED') return { state: 'CLIENT_STOPPED', reason: 'The managed Tunnel Client is not running.' };

  const health = probe.health;
  if (health === undefined) return { state: 'TUNNEL_UNREACHABLE', reason: 'The local Tunnel Client health endpoint did not return a valid response.' };
  if (!health.live || !health.ready || health.runtime.lifecycle !== 'running') {
    return { state: 'TUNNEL_UNREACHABLE', reason: 'Tunnel Client reports that its runtime is not live and ready.' };
  }

  const snapshotAt = parseTimestamp(health.snapshot_at);
  if (snapshotAt === undefined || snapshotAt - probe.observedAt > 30_000) {
    return { state: 'DEGRADED', reason: 'Tunnel Client health snapshot timestamp is invalid or unexpectedly in the future.' };
  }
  if (probe.observedAt - snapshotAt > config.maxControlPlaneSuccessAgeMs) {
    return { state: 'TUNNEL_UNREACHABLE', reason: 'Tunnel Client health snapshot is stale.' };
  }

  const controlPlane = health.components?.['control-plane'];
  if (controlPlane === undefined || controlPlane.status === undefined || controlPlane.state === undefined) {
    return { state: 'DEGRADED', reason: 'Tunnel Client health response does not expose control-plane details.' };
  }
  if (controlPlane.status !== 'ok' || controlPlane.state !== 'polling') {
    return { state: 'TUNNEL_UNREACHABLE', reason: 'Tunnel Client control-plane component is not in the healthy polling state.' };
  }

  const details = controlPlane.details;
  const lastSuccess = parseTimestamp(details?.last_success);
  if (lastSuccess === undefined) return { state: 'DEGRADED', reason: 'Tunnel Client has no verifiable successful control-plane request timestamp.' };
  if (lastSuccess - probe.observedAt > 30_000) {
    return { state: 'DEGRADED', reason: 'Control-plane success timestamp is unexpectedly in the future.' };
  }
  if (probe.observedAt - lastSuccess > config.maxControlPlaneSuccessAgeMs) {
    return { state: 'TUNNEL_UNREACHABLE', reason: 'The last successful control-plane request is stale.' };
  }
  if (typeof details?.consecutive_failures === 'number' && details.consecutive_failures > 0) {
    return { state: 'DEGRADED', reason: 'Tunnel Client reports consecutive control-plane request failures.' };
  }
  return { state: 'HEALTHY', reason: 'Managed process, local health endpoint and remote control-plane polling are healthy.' };
}
