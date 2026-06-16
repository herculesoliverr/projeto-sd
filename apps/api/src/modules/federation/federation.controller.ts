import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CircuitBreakerSnapshotResponse,
  DelegationAttemptResponse,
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

  // Locks (§7.4) are enforced during assignment, but intentionally not exposed.
  // The Core contract has no list/read endpoint, so there is no honest global
  // lock table to return. The frontend keeps its simulated view until that read
  // surface exists.
}
