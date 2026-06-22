import { describe, expect, it } from 'vitest';
import { RideStatus } from '@ridefleet/shared';
import { DomainError } from '../../common/errors/domain-error';
import {
  assertRideTransition,
  canTransitionRide,
  isTerminalRideStatus,
} from './ride-state';
import { shouldOverflow } from './overflow-policy';

describe('ride state machine', () => {
  it('allows the required happy path', () => {
    expect(canTransitionRide(RideStatus.REQUESTED, RideStatus.MATCHED)).toBe(
      true,
    );
    expect(canTransitionRide(RideStatus.MATCHED, RideStatus.CONFIRMED)).toBe(
      true,
    );
    expect(canTransitionRide(RideStatus.CONFIRMED, RideStatus.IN_TRANSIT)).toBe(
      true,
    );
    expect(canTransitionRide(RideStatus.IN_TRANSIT, RideStatus.COMPLETED)).toBe(
      true,
    );
  });

  it('rejects invalid transitions', () => {
    expect(() =>
      assertRideTransition(RideStatus.REQUESTED, RideStatus.COMPLETED),
    ).toThrow(DomainError);
    expect(() =>
      assertRideTransition(RideStatus.COMPLETED, RideStatus.IN_TRANSIT),
    ).toThrow(DomainError);
  });

  it('allows cancellation from every locally-owned non-terminal state', () => {
    for (const from of [
      RideStatus.REQUESTED,
      RideStatus.MATCHED,
      RideStatus.CONFIRMED,
      RideStatus.IN_TRANSIT,
    ]) {
      expect(canTransitionRide(from, RideStatus.CANCELLED)).toBe(true);
    }
  });

  it('does not allow cancellation from DELEGATED_OUT (needs Core compensation)', () => {
    expect(
      canTransitionRide(RideStatus.DELEGATED_OUT, RideStatus.CANCELLED),
    ).toBe(false);
    expect(() =>
      assertRideTransition(RideStatus.DELEGATED_OUT, RideStatus.CANCELLED),
    ).toThrow(DomainError);
  });

  it('does not allow cancellation from terminal states', () => {
    for (const from of [
      RideStatus.COMPLETED,
      RideStatus.CANCELLED,
      RideStatus.FAILED,
    ]) {
      expect(canTransitionRide(from, RideStatus.CANCELLED)).toBe(false);
    }
  });

  it('allows DELEGATED_OUT to compensate back to REQUESTED or fail', () => {
    expect(
      canTransitionRide(RideStatus.DELEGATED_OUT, RideStatus.REQUESTED),
    ).toBe(true);
    expect(canTransitionRide(RideStatus.DELEGATED_OUT, RideStatus.FAILED)).toBe(
      true,
    );
  });

  it('allows a FAILED ride to be re-queued (REQUESTED)', () => {
    expect(canTransitionRide(RideStatus.FAILED, RideStatus.REQUESTED)).toBe(
      true,
    );
  });

  it('treats only COMPLETED/CANCELLED/FAILED as terminal', () => {
    expect(isTerminalRideStatus(RideStatus.COMPLETED)).toBe(true);
    expect(isTerminalRideStatus(RideStatus.CANCELLED)).toBe(true);
    expect(isTerminalRideStatus(RideStatus.FAILED)).toBe(true);
    for (const live of [
      RideStatus.REQUESTED,
      RideStatus.MATCHED,
      RideStatus.CONFIRMED,
      RideStatus.IN_TRANSIT,
      RideStatus.DELEGATED_OUT,
    ]) {
      expect(isTerminalRideStatus(live)).toBe(false);
    }
  });

  it('never leaves a terminal state (matrix sweep)', () => {
    const all = Object.values(RideStatus);
    for (const to of all) {
      expect(canTransitionRide(RideStatus.COMPLETED, to)).toBe(false);
      expect(canTransitionRide(RideStatus.CANCELLED, to)).toBe(false);
    }
  });
});

describe('overflow policy', () => {
  it('overflows when there are no available drivers', () => {
    expect(
      shouldOverflow({ availableDrivers: 0, pendingRideQueueSize: 0 }),
    ).toBe(true);
  });

  it('overflows when the pending queue reaches the configured threshold', () => {
    expect(
      shouldOverflow({ availableDrivers: 2, pendingRideQueueSize: 50 }),
    ).toBe(true);
  });

  it('keeps local processing when capacity is available', () => {
    expect(
      shouldOverflow({ availableDrivers: 2, pendingRideQueueSize: 3 }),
    ).toBe(false);
  });
});
