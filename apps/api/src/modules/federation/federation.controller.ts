import { Controller, Get, Param } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  CircuitBreakerSnapshotResponse,
  DelegationAttemptResponse,
  LockViewResponse,
  RideCausalAuditResponse,
} from '../../common/swagger/api-models';
import { FederationService } from './federation.service';

/**
 * Read-only Federation endpoints (§7.3–7.5 / T-BE6). Exposes the locally-owned,
 * honest slice of the SD mechanisms. Locks (§7.4) are intentionally absent — see
 * the note on this controller — because we hold no readable local lock state.
 */
@ApiTags('Federation')
@Controller('api/federation')
export class FederationController {
  constructor(private readonly federation: FederationService) {}

  @Get('delegations')
  @ApiOperation({
    summary: 'Local delegation attempt history (§7.3)',
    description:
      "Real, locally-owned record of this service's attempts to delegate rides to the Core (PENDING/SUBMITTED/FAILED), newest first. This is the honest slice of the auction we can expose. The partner proposals and the auction winner are the Core's to expose and stay BLOCKED_BY_CORE.",
  })
  @ApiOkResponse({ type: [DelegationAttemptResponse] })
  getDelegations() {
    return this.federation.getDelegationAttempts();
  }

  @Get('breakers')
  @ApiOperation({
    summary: 'Client-side circuit breaker state over the Core (§7.5 / REQ 4)',
    description:
      'Real state of the hand-rolled circuit breaker guarding outbound calls to the Core mediator. One breaker per remote dependency (the Core). Per-partner breakers belong to the Core (BLOCKED_BY_CORE). Also exported as Prometheus metrics (`ridefleet_core_breaker_state`, `ridefleet_core_breaker_transitions_total`).',
  })
  @ApiOkResponse({ type: [CircuitBreakerSnapshotResponse] })
  getBreakers() {
    return this.federation.getBreakers();
  }

  @Get('rides/:uuid/audit')
  @ApiOperation({
    summary: 'Cross-service causal log of a ride (§7 / REQ 5 / GAP-4)',
    description:
      "The Core's `/audit` happened-before for a ride — now CONSUMED by the client (closing GAP-4, where it was BLOCKED_BY_CORE) — MERGED with this node's locally-owned `RideEvent` timeline for side-by-side comparison. `coreEvents` is the Core's cross-service Lamport-ordered log; `localEvents`/`localStatus` is our slice, present only when the Core `rideUuid` correlates to a local ride (delegated-in rides). `coreAvailable=false` means the Core was unreachable (breaker open / down) — the local view still renders.",
  })
  @ApiParam({
    name: 'uuid',
    description: 'The Core ride UUID.',
    format: 'uuid',
  })
  @ApiOkResponse({ type: RideCausalAuditResponse })
  getRideAudit(@Param('uuid') uuid: string) {
    return this.federation.getRideAudit(uuid);
  }

  @Get('locks')
  @ApiOperation({
    summary: 'Lock state for currently delegated rides',
    description:
      'Reads lockHeldBy/lockExpiresAt from the Core ride-status endpoint for each DELEGATED_OUT ride. Best-effort: rides whose Core status is unreachable are omitted. Returns only rides with an active or expired lock.',
  })
  @ApiOkResponse({ type: [LockViewResponse] })
  getLocks() {
    return this.federation.getLocks();
  }
}
