export type WatchdogHealthState = 'HEALTHY' | 'NETWORK_UNAVAILABLE' | 'CLIENT_STOPPED' | 'TUNNEL_UNREACHABLE' | 'DEGRADED' | 'BLOCKED';
export type NetworkReachability = 'REACHABLE' | 'UNREACHABLE' | 'UNKNOWN';
export type TunnelProcessState = 'RUNNING' | 'STOPPED' | 'UNMANAGED' | 'UNKNOWN';

export interface WatchdogConfig {
  enabled: boolean;
  checkIntervalMs: number;
  healthTimeoutMs: number;
  failureThreshold: number;
  restartLimit: number;
  restartWindowMs: number;
  backoffMs: readonly number[];
  maxControlPlaneSuccessAgeMs: number;
}

export const DEFAULT_WATCHDOG_CONFIG: WatchdogConfig = Object.freeze({
  enabled: false,
  checkIntervalMs: 30_000,
  healthTimeoutMs: 5_000,
  failureThreshold: 3,
  restartLimit: 3,
  restartWindowMs: 15 * 60_000,
  backoffMs: Object.freeze([15_000, 30_000, 60_000]),
  maxControlPlaneSuccessAgeMs: 120_000
});

export interface TunnelHealthSnapshot {
  schema_version: 1;
  live: boolean;
  ready: boolean;
  snapshot_at: string;
  runtime: { lifecycle: string; instance_id: string; version: string };
  components?: {
    'control-plane'?: {
      status?: string;
      state?: string;
      details?: { last_success?: string; consecutive_failures?: number };
    };
  };
}

export interface WatchdogProbe {
  network: NetworkReachability;
  process: TunnelProcessState;
  health?: TunnelHealthSnapshot | undefined;
  observedAt: number;
}

export interface WatchdogObservation {
  state: WatchdogHealthState;
  reason: string;
  observedAt: number;
  runtimeVersion?: string;
  consecutiveFailures: number;
  restartCountInWindow: number;
}

export interface WatchdogEvent {
  type: 'healthy' | 'network-unavailable' | 'failure-detected' | 'restart-started' | 'restart-succeeded' | 'restart-failed' | 'recovery-suppressed';
  at: number;
  reason: string;
}

export interface WatchdogAdapter {
  probeNetwork(timeoutMs: number): Promise<NetworkReachability>;
  inspectProcess(): Promise<TunnelProcessState>;
  readHealth(timeoutMs: number): Promise<TunnelHealthSnapshot | undefined>;
  restartTunnel(): Promise<void>;
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  emit(event: WatchdogEvent): void;
}
