import { Body, Controller, Param, Post } from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  type CoreDelegationProposal,
  type DelegatedRideDto,
} from '@ridefleet/shared';
import {
  AcceptDelegationRequest,
  CoreDelegationProposalRequest,
  CorePendingResponse,
  DelegatedRideRequest,
  RideResponse,
  RideStatusNotificationRequest,
} from '../../common/swagger/api-models';
import { CoreClientService } from '../core-client/core-client.service';
import { RidesService } from '../rides/rides.service';

@ApiTags('Delegation')
@Controller('core')
export class DelegationController {
  constructor(
    private readonly rides: RidesService,
    private readonly core: CoreClientService,
  ) {}

  @Post('delegations/incoming')
  @ApiOperation({ summary: 'Receive an incoming delegated ride' })
  @ApiBody({ type: DelegatedRideRequest })
  @ApiCreatedResponse({ type: RideResponse })
  receiveIncomingDelegation(@Body() body: DelegatedRideDto) {
    return this.rides.receiveDelegatedRide(body);
  }

  @Post('delegations/proposal')
  @ApiOperation({ summary: 'Register a core delegation proposal' })
  @ApiBody({ type: CoreDelegationProposalRequest })
  @ApiCreatedResponse({ type: CorePendingResponse })
  receiveProposal(@Body() body: CoreDelegationProposal) {
    return this.core.registerProposal(body);
  }

  @Post('delegations/accepted')
  @ApiOperation({ summary: 'Accept a delegated ride through the core service' })
  @ApiBody({ type: AcceptDelegationRequest })
  @ApiCreatedResponse({ type: CorePendingResponse })
  acceptDelegation(@Body() body: { rideId: string }) {
    return this.core.requestDelegation(body.rideId);
  }

  @Post('rides/:id/status')
  @ApiOperation({ summary: 'Notify the core service about a ride status' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: RideStatusNotificationRequest })
  @ApiCreatedResponse({ type: CorePendingResponse })
  notifyRideStatus(@Param('id') id: string, @Body() body: { status: string }) {
    return this.core.notifyRideStatus(id, body.status);
  }
}
