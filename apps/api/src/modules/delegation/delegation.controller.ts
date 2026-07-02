import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  Param,
  Post,
  Res,
} from '@nestjs/common';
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
import { haversineKm, AVERAGE_URBAN_SPEED_KMH } from '../rides/eta';

type CoreMessage = {
  logicalTimestamp?: number | string;
  originServiceId?: string;
  serviceId?: string;
};

type IncomingAuctionRequest = CoreMessage & {
  rideUuid?: string;
  rideId?: string;
  id?: string;
  origin?: { lat?: number; lng?: number; [key: string]: unknown };
  destination?: { lat?: number; lng?: number; [key: string]: unknown };
};

type AssignmentRequest = CoreMessage & {
  passengerId?: string;
  origin?: unknown;
  destination?: unknown;
  [key: string]: unknown;
};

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
    @Body() body: IncomingAuctionRequest,
    @Res() res: Response,
  ) {
    this.updateLamport(body.logicalTimestamp);

    const rideUuid = this.requireString(body, ['rideUuid', 'rideId', 'id']);
    const originServiceId = this.readString(body, [
      'originServiceId',
      'serviceId',
    ]);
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

    // Preço calculado pela heurística haversine (C-BE-08).
    // Tarifas propositalmente AGRESSIVAS para vencer o leilão de entrada do Core
    // (critério: menor estimatedPrice → menor estimatedEta → groupId). Ajuste
    // BASE_RATE/PER_KM_RATE para calibrar competitividade × margem.
    const distKm = haversineKm(
      { label: '', lat: body.origin?.lat, lng: body.origin?.lng },
      { label: '', lat: body.destination?.lat, lng: body.destination?.lng },
    );
    const BASE_RATE = 1.0;
    const PER_KM_RATE = 0.3;
    const estimatedPrice =
      distKm != null
        ? Math.round((BASE_RATE + PER_KM_RATE * distKm) * 100) / 100
        : 5.0;
    const estimatedEta =
      distKm != null
        ? Math.round((distKm / AVERAGE_URBAN_SPEED_KMH) * 3600)
        : 300;

    const proposal = {
      estimatedEta,
      estimatedPrice,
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
  async receiveAssignment(
    @Param('rideUuid') rideUuid: string,
    @Body() body: AssignmentRequest,
  ) {
    this.updateLamport(body.logicalTimestamp);
    const originServiceId = this.requireString(body, [
      'originServiceId',
      'serviceId',
    ]);
    this.requireString(body, ['passengerId']);

    this.logger.log('incoming ride assignment received from Core', {
      evento: 'ride_incoming_assignment_received',
      corrida_id: rideUuid,
      servico_origem: originServiceId,
      motivo: 'core-assignment',
    });

    // GAP-3: the Core hands the auction winner a 60s lock. Reaffirm ownership
    // with the same TTL so we don't shrink it to the 30s default and risk the
    // lock expiring mid-saga (confirm → in_transit → complete).
    const lockAcquired = await this.core.acquireLock(rideUuid, 60);
    if (!lockAcquired) {
      this.logger.warn('incoming ride assignment rejected', {
        evento: 'ride_incoming_assignment_rejected',
        corrida_id: rideUuid,
        servico_origem: originServiceId,
        motivo: 'lock-not-acquired',
      });
      throw new ConflictException(
        `Ride ${rideUuid} assignment rejected because the Core lock was not acquired`,
      );
    }

    try {
      await this.rides.receiveDelegatedRide({
        ...body,
        rideId: rideUuid,
        delegatedFromService: originServiceId,
      });
    } catch (error) {
      await this.core.releaseLock(rideUuid);
      throw error;
    }

    this.logger.log('incoming ride assignment accepted', {
      evento: 'ride_incoming_assignment_accepted',
      corrida_id: rideUuid,
      servico_origem: originServiceId,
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

  private readString(body: object, keys: string[]) {
    const values = body as Record<string, unknown>;
    for (const key of keys) {
      const value = values[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
      }
    }

    return 'unknown';
  }

  private requireString(body: object, keys: string[]) {
    const value = this.readString(body, keys);
    if (value === 'unknown') {
      throw new BadRequestException(
        `Missing required field: ${keys.join(' or ')}`,
      );
    }
    return value;
  }

  private updateLamport(timestamp: number | string | undefined) {
    if (timestamp === undefined) {
      this.lamport.tick();
      return;
    }
    this.lamport.update(timestamp);
  }
}
