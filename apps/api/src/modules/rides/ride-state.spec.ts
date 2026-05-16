import { describe, expect, it } from 'vitest';
import { RideStatus } from '@ridefleet/shared';
import { DomainError } from '../../common/errors/domain-error';
import { assertRideTransition, canTransitionRide } from './ride-state';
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
