import type { WatchdogConfig, WatchdogHealthState } from './contracts.js';

export interface RecoveryState {
  consecutiveFailures: number;
  restartTimestamps: number[];
  lastRestartAt?: number;
}
export interface RecoveryDecision {
  nextState: RecoveryState;
  action: 'none' | 'restart' | 'wait';
  reason: string;
}

export function decideRecovery(state: RecoveryState, health: WatchdogHealthState, now: number, config: WatchdogConfig): RecoveryDecision {
  const recentRestarts = state.restartTimestamps.filter((timestamp) => now - timestamp < config.restartWindowMs);
  if (health === 'HEALTHY') {
    return {
      nextState: { consecutiveFailures: 0, restartTimestamps: recentRestarts, ...(state.lastRestartAt === undefined ? {} : { lastRestartAt: state.lastRestartAt }) },
      action: 'none', reason: 'Tunnel is healthy.'
    };
  }
  if (health === 'NETWORK_UNAVAILABLE' || health === 'DEGRADED' || health === 'BLOCKED') {
    return {
      nextState: { consecutiveFailures: 0, restartTimestamps: recentRestarts, ...(state.lastRestartAt === undefined ? {} : { lastRestartAt: state.lastRestartAt }) },
      action: 'wait',
      reason: health === 'NETWORK_UNAVAILABLE' ? 'Network is unavailable; do not restart Tunnel Client.'
        : health === 'BLOCKED' ? 'Process identity is not verified; automatic recovery is blocked.'
          : 'Health evidence is insufficient; defer automatic recovery.'
    };
  }

  const failures = state.consecutiveFailures + 1;
  const nextState: RecoveryState = {
    consecutiveFailures: failures, restartTimestamps: recentRestarts,
    ...(state.lastRestartAt === undefined ? {} : { lastRestartAt: state.lastRestartAt })
  };
  if (failures < config.failureThreshold) return { nextState, action: 'wait', reason: 'Failure threshold has not yet been reached.' };
  if (recentRestarts.length >= config.restartLimit) return { nextState, action: 'wait', reason: 'Automatic restart limit for the rolling window has been reached.' };

  const backoffIndex = Math.min(recentRestarts.length, Math.max(0, config.backoffMs.length - 1));
  const delay = config.backoffMs[backoffIndex] ?? 0;
  if (state.lastRestartAt !== undefined && now - state.lastRestartAt < delay) {
    return { nextState, action: 'wait', reason: 'Recovery backoff interval has not elapsed.' };
  }
  return {
    nextState: { consecutiveFailures: 0, restartTimestamps: recentRestarts, ...(state.lastRestartAt === undefined ? {} : { lastRestartAt: state.lastRestartAt }) },
    action: 'restart', reason: 'Tunnel failure was confirmed by consecutive health checks.'
  };
}
