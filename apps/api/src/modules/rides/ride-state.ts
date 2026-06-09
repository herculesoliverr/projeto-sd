import { RideStatus } from '@ridefleet/shared';
import { DomainError } from '../../common/errors/domain-error';

const allowedTransitions: Record<RideStatus, RideStatus[]> = {
  [RideStatus.REQUESTED]: [
    RideStatus.MATCHED,
    RideStatus.DELEGATED_OUT,
    RideStatus.CANCELLED,
    RideStatus.FAILED,
  ],
  [RideStatus.MATCHED]: [
    RideStatus.CONFIRMED,
    RideStatus.CANCELLED,
    RideStatus.FAILED,
  ],
  [RideStatus.CONFIRMED]: [
    RideStatus.IN_TRANSIT,
    RideStatus.CANCELLED,
    RideStatus.FAILED,
  ],
  [RideStatus.IN_TRANSIT]: [
    RideStatus.COMPLETED,
    RideStatus.CANCELLED,
    RideStatus.FAILED,
  ],
  [RideStatus.COMPLETED]: [],
  [RideStatus.CANCELLED]: [],
  // CANCELLED is intentionally NOT reachable from DELEGATED_OUT: the ride is in
  // the Core's custody, so cancelling it requires a Core-coordinated
  // compensation/notification — out of scope for T-BE2 (see T-BE6 / Core
  // contract). Cancellation is allowed only from locally-owned non-terminal
  // states (REQUESTED/MATCHED/CONFIRMED/IN_TRANSIT).
  [RideStatus.DELEGATED_OUT]: [RideStatus.REQUESTED, RideStatus.FAILED],
  [RideStatus.FAILED]: [RideStatus.REQUESTED],
};

export function canTransitionRide(from: RideStatus, to: RideStatus) {
  return allowedTransitions[from].includes(to);
}

export function assertRideTransition(from: RideStatus, to: RideStatus) {
  if (!canTransitionRide(from, to)) {
    throw new DomainError(`Invalid ride transition from ${from} to ${to}`);
  }
}

export function isTerminalRideStatus(status: RideStatus) {
  return [
    RideStatus.COMPLETED,
    RideStatus.CANCELLED,
    RideStatus.FAILED,
  ].includes(status);
}
