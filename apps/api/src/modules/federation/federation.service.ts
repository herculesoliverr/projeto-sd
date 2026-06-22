import { Injectable } from '@nestjs/common';
import {
  type CircuitBreakerSnapshot,
  type DelegationAttemptView,
  type LockView,
  type RideCausalAuditView,
  type RideEvent,
  type RideStatus,
} from '@ridefleet/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CoreClientService } from '../core-client/core-client.service';

/**
 * Read-only surface for the Federation panel's distributed-systems mechanisms
 * (§7.3–7.5 / T-BE6), scoped to what this node can honestly expose:
 *   - delegations (§7.3): our real `DelegationAttempt` history;
 *   - breakers   (§7.5): the real client-side breaker over the Core;
 *   - locks      (§7.4): NOT exposed — no readable local state (BLOCKED_BY_CORE).
 * It never fabricates the Core/partner-side view (auction proposals, winner,
 * global lock table) — those stay BLOCKED_BY_CORE and `[SIM]` on the front.
 */
@Injectable()
export class FederationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly core: CoreClientService,
  ) {}

  /**
   * Real, locally-owned delegation history (§7.3), newest first. This is the
   * honest slice of "the auction": OUR attempts to hand rides to the Core, with
   * their lifecycle. Includes the ride's current status for context.
   */
  async getDelegationAttempts(): Promise<DelegationAttemptView[]> {
    const attempts = await this.prisma.delegationAttempt.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { ride: { select: { status: true } } },
    });

    return attempts.map((attempt) => ({
      id: attempt.id,
      rideId: attempt.rideId,
      status: attempt.status,
      targetService: attempt.targetService,
      failureReason: attempt.failureReason,
      rideStatus: (attempt.ride?.status as RideStatus | undefined) ?? null,
      createdAt: attempt.createdAt.toISOString(),
      updatedAt: attempt.updatedAt.toISOString(),
    }));
  }

  /** Real client-side breaker over the Core dependency. */
  getBreakers(): CircuitBreakerSnapshot[] {
    return this.core.getBreakerState();
  }

  /**
   * Real lock state for rides currently DELEGATED_OUT. Reads `lockHeldBy` and
   * `lockExpiresAt` from the Core's ride-status endpoint for each delegated ride.
   * Best-effort: rides whose Core status is unreachable are omitted silently.
   */
  async getLocks(): Promise<LockView[]> {
    const rides = await this.prisma.ride.findMany({
      where: {
        status: 'DELEGATED_OUT' as RideStatus,
        coreRideUuid: { not: null },
      },
      select: { id: true, coreRideUuid: true },
      take: 20,
    });

    const now = Date.now();
    const results = await Promise.all(
      rides.map(async (ride) => {
        const coreRideUuid = ride.coreRideUuid as string;
        const snapshot = await this.core
          .getRideStatus(coreRideUuid)
          .catch(() => null);
        if (!snapshot) return null;

        const expiresAt = snapshot.lockExpiresAt;
        const remainingSeconds = expiresAt
          ? Math.max(
              0,
              Math.round((new Date(expiresAt).getTime() - now) / 1000),
            )
          : 0;
        const state: LockView['state'] =
          snapshot.lockHeldBy && remainingSeconds > 0
            ? 'held'
            : snapshot.lockHeldBy
              ? 'expired'
              : 'none';

        return {
          rideId: ride.id,
          coreRideUuid,
          lockHeldBy: snapshot.lockHeldBy,
          lockExpiresAt: expiresAt,
          remainingSeconds,
          state,
        } satisfies LockView;
      }),
    );

    return results.filter(
      (r): r is LockView => r !== null && r.state !== 'none',
    );
  }

  /**
   * Cross-service CAUSAL LOG for a ride (REQ 5 / GAP-4): the Core's `/audit`
   * `happened-before`, now CONSUMED by the client, MERGED with our locally-owned
   * timeline so the Federation panel can compare the two. This is honest: `coreEvents`
   * is the Core's to expose and we just relay it; `localEvents`/`localStatus` is OUR
   * `RideEvent` history, present only when the Core `rideUuid` correlates to a local ride
   * (delegated-IN rides persist with `id === rideUuid`). `coreAvailable=false` degrades the
   * panel gracefully (breaker open / Core down) without breaking the local view.
   */
  async getRideAudit(rideUuid: string): Promise<RideCausalAuditView> {
    const coreEvents = await this.core.getRideAudit(rideUuid);

    const localRide = await this.prisma.ride.findUnique({
      where: { id: rideUuid },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });

    const localEvents: RideEvent[] = (localRide?.events ?? []).map((event) => ({
      id: event.id,
      rideId: event.rideId,
      event: event.event,
      previousStatus: (event.previousStatus as RideStatus | null) ?? null,
      nextStatus: (event.nextStatus as RideStatus | null) ?? null,
      serviceOrigin: event.serviceOrigin,
      logicalTimestamp: event.logicalTimestamp ?? null,
      createdAt: event.createdAt.toISOString(),
    }));

    return {
      rideUuid,
      coreEvents: coreEvents ?? [],
      coreAvailable: coreEvents !== undefined,
      localEvents,
      localStatus: (localRide?.status as RideStatus | undefined) ?? null,
    };
  }
}
