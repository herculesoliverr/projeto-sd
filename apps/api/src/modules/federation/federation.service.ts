import { Injectable } from '@nestjs/common';
import {
  type CircuitBreakerSnapshot,
  type DelegationAttemptView,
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

  /** Real client-side breaker over the Core dependency (§7.5 / REQ 4). */
  getBreakers(): CircuitBreakerSnapshot[] {
    return this.core.getBreakerState();
  }
}
