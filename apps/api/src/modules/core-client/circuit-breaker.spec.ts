import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CircuitBreaker,
  CircuitOpenError,
  type CircuitBreakerOptions,
} from './circuit-breaker';

const baseOptions: CircuitBreakerOptions = {
  serviceId: 'core',
  serviceName: 'Core Mediator',
  failureThreshold: 3,
  cooldownSeconds: 30,
  historyLimit: 5,
};

const fail = () => Promise.reject(new Error('boom'));
const ok = () => Promise.resolve('ok');

describe('CircuitBreaker (§7.5 / REQ 4 / T-BE6)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-04T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts closed with no failures', () => {
    const breaker = new CircuitBreaker(baseOptions);
    const snap = breaker.snapshot();
    expect(snap.state).toBe('closed');
    expect(snap.failureCount).toBe(0);
    expect(snap.cooldownSeconds).toBeUndefined();
  });

  it('opens once consecutive failures reach the threshold', async () => {
    const breaker = new CircuitBreaker(baseOptions);
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow('boom');
    }
    const snap = breaker.snapshot();
    expect(snap.state).toBe('open');
    expect(snap.failureCount).toBe(3);
    expect(snap.cooldownSeconds).toBeGreaterThan(0);
  });

  it('short-circuits while open without invoking the wrapped call', async () => {
    const breaker = new CircuitBreaker(baseOptions);
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow();
    }
    const trial = vi.fn(ok);
    await expect(breaker.execute(trial)).rejects.toBeInstanceOf(
      CircuitOpenError,
    );
    expect(trial).not.toHaveBeenCalled();
  });

  it('half-opens after the cooldown and closes on a successful trial', async () => {
    const breaker = new CircuitBreaker(baseOptions);
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow();
    }
    vi.advanceTimersByTime(31_000); // cooldown elapsed
    await expect(breaker.execute(ok)).resolves.toBe('ok');
    const snap = breaker.snapshot();
    expect(snap.state).toBe('closed');
    expect(snap.failureCount).toBe(0);
  });

  it('re-opens if the half-open trial call fails', async () => {
    const breaker = new CircuitBreaker(baseOptions);
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow();
    }
    vi.advanceTimersByTime(31_000);
    await expect(breaker.execute(fail)).rejects.toThrow('boom');
    expect(breaker.snapshot().state).toBe('open');
  });

  it('resets the failure count on success while closed', async () => {
    const breaker = new CircuitBreaker(baseOptions);
    await expect(breaker.execute(fail)).rejects.toThrow();
    await expect(breaker.execute(fail)).rejects.toThrow();
    await expect(breaker.execute(ok)).resolves.toBe('ok');
    const snap = breaker.snapshot();
    expect(snap.state).toBe('closed');
    expect(snap.failureCount).toBe(0);
  });

  it('records transitions in history and fires the onTransition hook', async () => {
    const seen: string[] = [];
    const breaker = new CircuitBreaker({
      ...baseOptions,
      onTransition: (to) => seen.push(to),
    });
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow();
    }
    expect(seen).toContain('open');
    const history = breaker.snapshot().history;
    expect(history.at(-1)).toMatchObject({ from: 'closed', to: 'open' });
  });

  it('never lets a throwing onTransition hook break the breaker', async () => {
    const breaker = new CircuitBreaker({
      ...baseOptions,
      onTransition: () => {
        throw new Error('metrics exploded');
      },
    });
    // Reaching the threshold transitions to open; the hook throws but is swallowed.
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow('boom');
    }
    expect(breaker.snapshot().state).toBe('open');
  });
});
