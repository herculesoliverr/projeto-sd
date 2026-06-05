import {
  type CircuitBreakerSnapshot,
  type CircuitBreakerState,
  type CircuitBreakerTransition,
} from '@ridefleet/shared';

/** Thrown when a call is short-circuited because the breaker is open. */
export class CircuitOpenError extends Error {
  constructor(serviceName: string) {
    super(`Circuit breaker is open for ${serviceName}`);
    this.name = 'CircuitOpenError';
  }
}

export interface CircuitBreakerOptions {
  /** Stable id of the guarded dependency (e.g. `core`). */
  serviceId: string;
  /** Human-readable dependency name (e.g. `Core Mediator`). */
  serviceName: string;
  /** Consecutive failures that trip the breaker open. Default 5. */
  failureThreshold?: number;
  /** Seconds the breaker stays open before probing (half-open). Default 30. */
  cooldownSeconds?: number;
  /** Most recent transitions retained for the readable history. Default 10. */
  historyLimit?: number;
  /**
   * Defensive side-effect on each state transition (e.g. metrics). Invoked in a
   * try/catch by the breaker — it must never affect breaker behaviour.
   */
  onTransition?: (to: CircuitBreakerState, from: CircuitBreakerState) => void;
}

const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_COOLDOWN_SECONDS = 30;
const DEFAULT_HISTORY_LIMIT = 10;

/**
 * Hand-rolled, dependency-free circuit breaker (§7.5 / REQ 4 / T-BE6). Wraps the
 * outbound calls to the Core mediator. Three states:
 *   - CLOSED    — calls flow; consecutive failures count up to the threshold.
 *   - OPEN      — calls short-circuit (`CircuitOpenError`) until the cooldown ends.
 *   - HALF_OPEN — a single trial call is allowed; success closes, failure re-opens.
 *
 * Defensive by construction: `execute` only adds a fast-fail path plus
 * bookkeeping. It returns the wrapped result untouched on success and re-throws
 * the *original* error on failure, so the caller's existing try/catch keeps
 * degrading gracefully (returning null/undefined). A short-circuit is therefore
 * indistinguishable, from the caller's side, from a failed Core call.
 */
export class CircuitBreaker {
  private state: CircuitBreakerState = 'closed';
  private failureCount = 0;
  private openedAtMs: number | null = null;
  private readonly history: CircuitBreakerTransition[] = [];
  private readonly failureThreshold: number;
  private readonly cooldownSeconds: number;
  private readonly historyLimit: number;

  constructor(private readonly options: CircuitBreakerOptions) {
    this.failureThreshold =
      options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    this.cooldownSeconds = options.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS;
    this.historyLimit = options.historyLimit ?? DEFAULT_HISTORY_LIMIT;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      if (this.cooldownRemainingSeconds() > 0) {
        throw new CircuitOpenError(this.options.serviceName);
      }
      // Cooldown elapsed: allow a single trial call before deciding.
      this.transition('half-open');
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  snapshot(): CircuitBreakerSnapshot {
    return {
      serviceId: this.options.serviceId,
      serviceName: this.options.serviceName,
      state: this.state,
      failureCount: this.failureCount,
      failureThreshold: this.failureThreshold,
      ...(this.state === 'open'
        ? { cooldownSeconds: this.cooldownRemainingSeconds() }
        : {}),
      history: [...this.history],
    };
  }

  private onSuccess() {
    this.failureCount = 0;
    if (this.state !== 'closed') {
      this.transition('closed');
    }
  }

  private onFailure() {
    this.failureCount += 1;
    const shouldOpen =
      this.state === 'half-open' ||
      this.failureCount >= this.failureThreshold;
    if (shouldOpen && this.state !== 'open') {
      this.transition('open'); // also stamps `openedAtMs`
    }
  }

  private transition(to: CircuitBreakerState) {
    const from = this.state;
    if (from === to) {
      return;
    }
    this.state = to;
    if (to === 'open') {
      this.openedAtMs = Date.now();
    }
    this.history.push({ at: new Date().toISOString(), from, to });
    if (this.history.length > this.historyLimit) {
      this.history.shift();
    }
    try {
      this.options.onTransition?.(to, from);
    } catch {
      // Instrumentation must never break the breaker.
    }
  }

  private cooldownRemainingSeconds(): number {
    if (this.state !== 'open' || this.openedAtMs == null) {
      return 0;
    }
    const elapsedSeconds = (Date.now() - this.openedAtMs) / 1000;
    return Math.max(0, Math.ceil(this.cooldownSeconds - elapsedSeconds));
  }
}
