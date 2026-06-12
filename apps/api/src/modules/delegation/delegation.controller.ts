import { Body, Controller, HttpCode, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { type CoreDelegationProposal } from '@ridefleet/shared';
import { DelegatedRideRequest } from '../../common/swagger/api-models';
import { CoreClientService } from '../core-client/core-client.service';
import { RidesService } from '../rides/rides.service';
import { LamportClockService } from '../core-client/lamport-clock.service';
import { DriversService } from '../drivers/drivers.service';
import { StructuredLogger } from '../../common/logging/structured-logger.service';

@ApiTags('Delegation')
@Controller('rides')
export class DelegationController {
  constructor(
    private readonly rides: RidesService,
    private readonly core: CoreClientService,
    private readonly lamport: LamportClockService,
    private readonly drivers: DriversService,
    private readonly logger: StructuredLogger,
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

    const rideUuid = this.readString(body, ['rideUuid', 'rideId', 'id']);
    const originServiceId = this.readString(body, ['originServiceId', 'serviceId']);
    const availableDrivers = await this.drivers.countAvailableDrivers();

    this.logger.log('incoming auction received from Core', {
      evento: 'ride_incoming_auction_received',
      corrida_id: rideUuid,
      servico_origem: originServiceId,
      motivo: `available_drivers=${availableDrivers}`,
    });

    if (availableDrivers === 0) {
      this.logger.warn('incoming auction skipped: no available drivers', {
        evento: 'ride_incoming_auction_skipped',
        corrida_id: rideUuid,
        servico_origem: originServiceId,
        motivo: 'no-available-drivers',
      });
      return res.status(204).send();
    }

    // Proposta fixa para o leilão
    const proposal = {
      estimatedEta: 300, // 5 minutos
      estimatedPrice: 25.0,
      logicalTimestamp: this.lamport.tick(),
    };

    this.logger.log('incoming auction proposal returned to Core', {
      evento: 'ride_incoming_proposal_sent',
      corrida_id: rideUuid,
      servico_origem: originServiceId,
      motivo: `eta_seconds=${proposal.estimatedEta};price=${proposal.estimatedPrice}`,
    });

    return res.status(200).json(proposal);
  }

  @Post(':rideUuid/assigned')
  @HttpCode(200)
  @ApiOperation({ summary: 'Core notified that we won the auction' })
  async receiveAssignment(@Param('rideUuid') rideUuid: string, @Body() body: any) {
    this.lamport.update(body.logicalTimestamp);

    this.logger.log('incoming ride assignment received from Core', {
      evento: 'ride_incoming_assignment_received',
      corrida_id: rideUuid,
      servico_origem: this.readString(body, ['originServiceId', 'serviceId']),
      motivo: 'core-assignment',
    });

    // 1. Criar a corrida localmente (se ainda não existir)
    await this.rides.receiveDelegatedRide({
      ...body,
      rideId: rideUuid,
      delegatedFromService: body.originServiceId,
    });

    // 2. Tentar adquirir o lock para confirmar posse
    await this.core.acquireLock(rideUuid);

    this.logger.log('incoming ride assignment accepted', {
      evento: 'ride_incoming_assignment_accepted',
      corrida_id: rideUuid,
      servico_origem: this.readString(body, ['originServiceId', 'serviceId']),
      motivo: 'lock-acquired',
    });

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

  private readString(body: any, keys: string[]) {
    for (const key of keys) {
      const value = body?.[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
      }
    }

    return 'unknown';
  }
}
