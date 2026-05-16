import { OVERFLOW_THRESHOLDS } from '@ridefleet/config';

export type OverflowPolicyInput = {
  availableDrivers: number;
  pendingRideQueueSize: number;
  recentAverageLatencyMs?: number;
};

export function shouldOverflow(input: OverflowPolicyInput) {
  if (input.availableDrivers === 0) {
    return true;
  }

  if (input.pendingRideQueueSize >= OVERFLOW_THRESHOLDS.maxPendingRides) {
    return true;
  }

  return (
    (input.recentAverageLatencyMs ?? 0) >=
    OVERFLOW_THRESHOLDS.degradedAverageLatencyMs
  );
}
