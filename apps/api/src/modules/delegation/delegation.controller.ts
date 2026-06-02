import { Body, Controller, HttpCode, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  type CoreDelegationProposal,
  type DelegatedRideDto,
} from '@ridefleet/shared';
import {
  CoreDelegationProposalRequest,
  CorePendingResponse,
  DelegatedRideRequest,
  RideResponse,
  RideStatusNotificationRequest,
} from '../../common/swagger/api-models';
import { CoreClientService } from '../core-client/core-client.service';
import { RidesService } from '../rides/rides.service';
import { LamportClockService } from '../core-client/lamport-clock.service';
import { DriversService } from '../drivers/drivers.service';

@ApiTags('Delegation')
@Controller('rides')
export class DelegationController {
  constructor(
    private readonly rides: RidesService,
    private readonly core: CoreClientService,
    private readonly lamport: LamportClockService,
    private readonly drivers: DriversService,
  ) {}

  @Post('incoming')
  @ApiOperation({ summary: 'Receive an incoming auction request from Core' })
  @ApiBody({ type: DelegatedRideRequest })
  @ApiCreatedResponse({ description: 'Proposal submitted' })
  @ApiNoContentResponse({ description: 'No drivers available, passing leilão' })
  async receiveIncomingDelegation(
    @Body() body: any, // Usando any para facilitar o match com o body dinâmico do Core
    @Res() res: Response,
  ) {
    this.lamport.update(body.logicalTimestamp);
    
    const availableDrivers = await this.drivers.countAvailableDrivers();
    
    if (availableDrivers === 0) {
      return res.status(204).send();
    }

    // Proposta fixa para o leilão
    const proposal = {
      estimatedEta: 300, // 5 minutos
      estimatedPrice: 25.0,
      logicalTimestamp: this.lamport.tick(),
    };

    return res.status(200).json(proposal);
  }

  @Post(':rideUuid/assigned')
  @HttpCode(200)
  @ApiOperation({ summary: 'Core notified that we won the auction' })
  async receiveAssignment(@Param('rideUuid') rideUuid: string, @Body() body: any) {
    this.lamport.update(body.logicalTimestamp);
    
    // 1. Criar a corrida localmente (se ainda não existir)
    await this.rides.receiveDelegatedRide({
      ...body,
      rideId: rideUuid,
      delegatedFromService: body.originServiceId,
    });

    // 2. Tentar adquirir o lock para confirmar posse
    await this.core.acquireLock(rideUuid);

    return { status: 'accepted' };
  }

  // Métodos de compatibilidade ou admin (opcional)
  @Post('proposal')
  @ApiOperation({ summary: 'Manual proposal registration' })
  receiveProposal(@Body() body: CoreDelegationProposal) {
    return this.core.registerProposal(body);
  }

  @Post(':id/status/notify')
  @ApiOperation({ summary: 'Manually notify core about status' })
  notifyRideStatus(@Param('id') id: string, @Body() body: { status: string }) {
    return this.core.notifyStatus(id, body.status);
  }
}
