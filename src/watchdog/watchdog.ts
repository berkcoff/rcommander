import { evaluateTunnelHealth } from './health.js';
import { decideRecovery, type RecoveryState } from './policy.js';
import { DEFAULT_WATCHDOG_CONFIG, type WatchdogAdapter, type WatchdogConfig, type WatchdogObservation, type WatchdogProbe } from './contracts.js';

export class TunnelWatchdog {
  readonly #adapter: WatchdogAdapter;
  readonly #config: WatchdogConfig;
  #recovery: RecoveryState = { consecutiveFailures: 0, restartTimestamps: [] };
  #running = false;
  #lastObservation: WatchdogObservation | undefined;

  constructor(adapter: WatchdogAdapter, config: WatchdogConfig = DEFAULT_WATCHDOG_CONFIG) {
    this.#adapter = adapter;
    this.#config = config;
  }
  get lastObservation(): WatchdogObservation | undefined { return this.#lastObservation; }

  async tick(): Promise<WatchdogObservation> {
    if (this.#running) {
      return this.#lastObservation ?? {
        state: 'DEGRADED', reason: 'A Watchdog check is already in progress.', observedAt: this.#adapter.now(),
        consecutiveFailures: this.#recovery.consecutiveFailures, restartCountInWindow: this.#recovery.restartTimestamps.length
      };
    }

    this.#running = true;
    try {
      const observedAt = this.#adapter.now();
      const network = await this.#adapter.probeNetwork(this.#config.healthTimeoutMs);
      const process = await this.#adapter.inspectProcess();
      const health = network === 'REACHABLE' && process === 'RUNNING'
        ? await this.#adapter.readHealth(this.#config.healthTimeoutMs) : undefined;
      const probe: WatchdogProbe = { network, process, ...(health === undefined ? {} : { health }), observedAt };
      const evaluated = evaluateTunnelHealth(probe, this.#config);
      const decision = decideRecovery(this.#recovery, evaluated.state, observedAt, this.#config);
      this.#recovery = decision.nextState;
      const previousState = this.#lastObservation?.state;

      if (decision.action === 'restart') {
        this.#adapter.emit({ type: 'restart-started', at: observedAt, reason: decision.reason });
        try {
          await this.#adapter.restartTunnel();
          const restartAt = this.#adapter.now();
          this.#recovery = { consecutiveFailures: 0, restartTimestamps: [...this.#recovery.restartTimestamps, restartAt], lastRestartAt: restartAt };
          this.#adapter.emit({ type: 'restart-succeeded', at: restartAt, reason: 'Managed Tunnel Client restart command completed.' });
        } catch {
          const failedAt = this.#adapter.now();
          this.#recovery = { consecutiveFailures: 0, restartTimestamps: [...this.#recovery.restartTimestamps, failedAt], lastRestartAt: failedAt };
          this.#adapter.emit({ type: 'restart-failed', at: failedAt, reason: 'Managed Tunnel Client restart failed; diagnostic details were suppressed.' });
        }
      } else if (evaluated.state !== previousState) {
        if (evaluated.state === 'HEALTHY') {
          this.#adapter.emit({ type: 'healthy', at: observedAt, reason: evaluated.reason });
        } else if (evaluated.state === 'NETWORK_UNAVAILABLE') {
          this.#adapter.emit({ type: 'network-unavailable', at: observedAt, reason: evaluated.reason });
        } else if (evaluated.state === 'BLOCKED' || evaluated.state === 'DEGRADED') {
          this.#adapter.emit({ type: 'recovery-suppressed', at: observedAt, reason: decision.reason });
        } else {
          this.#adapter.emit({ type: 'failure-detected', at: observedAt, reason: evaluated.reason });
        }
      }

      const observation: WatchdogObservation = {
        state: evaluated.state, reason: evaluated.reason, observedAt,
        ...(health === undefined ? {} : { runtimeVersion: health.runtime.version }),
        consecutiveFailures: this.#recovery.consecutiveFailures,
        restartCountInWindow: this.#recovery.restartTimestamps.filter((time) => observedAt - time < this.#config.restartWindowMs).length
      };
      this.#lastObservation = observation;
      return observation;
    } finally {
      this.#running = false;
    }
  }

  async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      await this.tick();
      if (signal.aborted) break;
      try { await this.#adapter.sleep(this.#config.checkIntervalMs, signal); }
      catch { if (!signal.aborted) throw new Error('Watchdog wait failed.'); }
    }
  }
}
