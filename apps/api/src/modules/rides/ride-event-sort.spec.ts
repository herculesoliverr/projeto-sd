import { describe, expect, it } from 'vitest';
import {
  compareRideEventsByLamport,
  sortRideEventsByLamport,
  type SortableRideEvent,
} from './ride-event-sort';

const ev = (
  logicalTimestamp: string | null,
  createdAtIso: string,
): SortableRideEvent => ({
  logicalTimestamp,
  createdAt: new Date(createdAtIso),
});

describe('compareRideEventsByLamport (T-BE4)', () => {
  it('orders numerically, not lexicographically ("2" before "10")', () => {
    const sorted = sortRideEventsByLamport([
      ev('10', '2026-01-01T00:00:00Z'),
      ev('2', '2026-01-01T00:00:00Z'),
      ev('1', '2026-01-01T00:00:00Z'),
    ]);
    expect(sorted.map((e) => e.logicalTimestamp)).toEqual(['1', '2', '10']);
  });

  it('places clock-bearing events before clock-less (null) ones', () => {
    const sorted = sortRideEventsByLamport([
      ev(null, '2026-01-01T00:00:00Z'),
      ev('5', '2026-01-01T00:00:05Z'),
      ev(null, '2025-12-31T00:00:00Z'),
    ]);
    // o evento com relógio vem primeiro, mesmo tendo createdAt mais novo
    expect(sorted[0].logicalTimestamp).toBe('5');
    expect(sorted.slice(1).every((e) => e.logicalTimestamp === null)).toBe(
      true,
    );
  });

  it('falls back to createdAt when both lack a clock', () => {
    const sorted = sortRideEventsByLamport([
      ev(null, '2026-01-02T00:00:00Z'),
      ev(null, '2026-01-01T00:00:00Z'),
    ]);
    expect(sorted.map((e) => e.createdAt.toISOString())).toEqual([
      '2026-01-01T00:00:00.000Z',
      '2026-01-02T00:00:00.000Z',
    ]);
  });

  it('falls back to createdAt when clocks tie', () => {
    const a = ev('7', '2026-01-01T00:00:01Z');
    const b = ev('7', '2026-01-01T00:00:00Z');
    expect(compareRideEventsByLamport(a, b)).toBeGreaterThan(0);
  });

  it('does not mutate the input array', () => {
    const input = [
      ev('3', '2026-01-01T00:00:00Z'),
      ev('1', '2026-01-01T00:00:00Z'),
    ];
    const snapshot = input.map((e) => e.logicalTimestamp);
    sortRideEventsByLamport(input);
    expect(input.map((e) => e.logicalTimestamp)).toEqual(snapshot);
  });

  it('produces a total order on a realistic mixed list', () => {
    const sorted = sortRideEventsByLamport([
      ev('100', '2026-01-01T00:00:09Z'),
      ev(null, '2026-01-01T00:00:01Z'),
      ev('3', '2026-01-01T00:00:03Z'),
      ev('20', '2026-01-01T00:00:04Z'),
      ev(null, '2026-01-01T00:00:00Z'),
    ]);
    expect(sorted.map((e) => e.logicalTimestamp)).toEqual([
      '3',
      '20',
      '100',
      null,
      null,
    ]);
  });
});
