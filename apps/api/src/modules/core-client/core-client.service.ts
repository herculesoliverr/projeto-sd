import { Injectable } from '@nestjs/common';
import { parseEnv } from '@ridefleet/config';
import { type CoreDelegationProposal } from '@ridefleet/shared';

@Injectable()
export class CoreClientService {
  private readonly env = parseEnv();

  requestDelegation(rideId: string) {
    return {
      coreBaseUrl: this.env.CORE_BASE_URL,
      rideId,
      status: 'PENDING_CONTRACT',
    };
  }

  registerProposal(proposal: CoreDelegationProposal) {
    return {
      coreBaseUrl: this.env.CORE_BASE_URL,
      proposal,
      status: 'PENDING_CONTRACT',
    };
  }

  notifyRideStatus(rideId: string, status: string) {
    return {
      coreBaseUrl: this.env.CORE_BASE_URL,
      rideId,
      status,
    };
  }
}
