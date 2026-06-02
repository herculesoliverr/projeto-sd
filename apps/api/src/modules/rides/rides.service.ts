import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { parseEnv } from '@ridefleet/config';
import {
  RideStatus,
  type CreateRideDto,
  type DelegatedRideDto,
} from '@ridefleet/shared';
import { DomainError } from '../../common/errors/domain-error';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CoreClientService } from '../core-client/core-client.service';
import { LamportClockService } from '../core-client/lamport-clock.service';
import { DriversService } from '../drivers/drivers.service';
import { MetricsService } from '../observability/metrics.service';
import { RideQueueService } from '../queues/ride-queue.service';
import { assertRideTransition } from './ride-state';
import { shouldOverflow } from './overflow-policy';

@Injectable()
export class RidesService {
  private readonly env = parseEnv();

  constructor(
    private readonly prisma: PrismaService,
    private readonly drivers: DriversService,
    private readonly queues: RideQueueService,
    private readonly logger: StructuredLogger,
    private readonly coreClient: CoreClientService,
    private readonly metrics: MetricsService,
    private readonly lamport: LamportClockService,
  ) {}

  async requestRide(data: CreateRideDto) {
    const availableDrivers = await this.drivers.countAvailableDrivers();
    const pendingRideQueueSize = await this.countPendingRides();
    const congested = shouldOverflow({
      availableDrivers,
      pendingRideQueueSize,
      recentAverageLatencyMs: this.metrics.getRecentAverageLatencyMs(),
    });

    const ride = await this.prisma.ride.create({
      data: {
        passengerId: data.passengerId,
        origin: data.origin as any,
        destination: data.destination as any,
        status: RideStatus.REQUESTED as any,
      },
    });

    await this.recordRideEvent(
      ride.id,
      'ride_requested',
      null,
      RideStatus.REQUESTED,
    );

    if (congested) {
      return this.markForDelegation(ride.id, 'overflow');
    }

    return this.tryMatchRide(ride.id);
  }

  async receiveDelegatedRide(data: any) {
    const rideId = data.rideId || data.rideUuid;
    
    const ride = await this.prisma.ride.upsert({
      where: { id: rideId },
      create: {
        id: rideId,
        passengerId: data.passengerId,
        origin: data.origin as any,
        destination: data.destination as any,
        status: RideStatus.REQUESTED as any,
        delegatedFromService: data.delegatedFromService,
      },
      update: {
        // Se já existe, apenas atualizamos o status se necessário ou mantemos
        delegatedFromService: data.delegatedFromService,
      },
    });

    await this.recordRideEvent(
      ride.id,
      'ride_delegated_in',
      null,
      RideStatus.REQUESTED,
      data.logicalTimestamp?.toString(),
    );
    await this.queues.enqueueInboundRide(ride.id);

    return ride;
  }

  findAll() {
    return this.prisma.ride.findMany({
      orderBy: { createdAt: 'desc' },
      include: { assignedDriver: true, passenger: true },
    });
  }

  async findById(id: string) {
    const ride = await this.prisma.ride.findUnique({
      where: { id },
      include: {
        assignedDriver: true,
        passenger: true,
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!ride) {
      throw new NotFoundException(`Ride ${id} not found`);
    }

    return ride;
  }

  async confirmRide(id: string) {
    const ride = await this.transitionRide(id, RideStatus.CONFIRMED, 'ride_confirmed');
    
    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'confirm');
    }
    
    return ride;
  }

  async startRide(id: string) {
    const ride = await this.transitionRide(id, RideStatus.IN_TRANSIT, 'ride_started');
    
    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'in_transit');
    }
    
    return ride;
  }

  async completeRide(id: string) {
    const ride = await this.transitionRide(
      id,
      RideStatus.COMPLETED,
      'ride_completed',
    );
    if (ride.assignedDriverId) {
      await this.drivers.markAvailable(ride.assignedDriverId);
    }

    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'complete');
    }

    return ride;
  }

  async compensateDelegationFailure(id: string, reason: string) {
    const ride = await this.findById(id);
    await this.prisma.delegationAttempt.create({
      data: {
        rideId: id,
        status: 'FAILED',
        failureReason: reason,
      },
    });

    assertRideTransition(ride.status as RideStatus, RideStatus.REQUESTED);
    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: RideStatus.REQUESTED as any,
        delegatedToService: null,
      },
    });
    await this.recordRideEvent(
      id,
      'delegation_compensated',
      ride.status as RideStatus,
      RideStatus.REQUESTED,
    );

    return updated;
  }

  countPendingRides() {
    return this.prisma.ride.count({
      where: { status: RideStatus.REQUESTED as any },
    });
  }

  async processInboundRide(id: string) {
    const ride = await this.findById(id);
    if (ride.status !== RideStatus.REQUESTED) {
      return ride;
    }

    return this.tryMatchRide(id);
  }

  async processOutboundRide(id: string, reason = 'overflow') {
    const ride = await this.findById(id);
    if (ride.status !== RideStatus.DELEGATED_OUT) {
      return ride;
    }

    const delegation = await this.coreClient.requestAuction(id, ride);
    
    await this.prisma.delegationAttempt.updateMany({
      where: { rideId: id, status: 'PENDING' },
      data: {
        status: delegation ? 'SUBMITTED' : 'FAILED',
        failureReason: reason,
        targetService: this.env.CORE_BASE_URL,
      },
    });

    await this.recordRideEvent(
      id,
      'ride_outbound_dispatched',
      RideStatus.DELEGATED_OUT,
      RideStatus.DELEGATED_OUT,
    );

    return {
      ride,
      delegation,
    };
  }

  private async tryMatchRide(id: string) {
    const driver = await this.drivers.findAvailableDriver();

    if (!driver) {
      return this.markForDelegation(id, 'no-available-driver');
    }

    const ride = await this.transitionRide(
      id,
      RideStatus.MATCHED,
      'ride_matched',
      {
        assignedDriverId: driver.id,
      },
    );
    await this.drivers.markBusy(driver.id);

    return ride;
  }

  private async markForDelegation(id: string, reason: string) {
    const ride = await this.findById(id);
    const from = ride.status as RideStatus;

    try {
      assertRideTransition(from, RideStatus.DELEGATED_OUT);
    } catch (error) {
      if (error instanceof DomainError) {
        this.logger.warn(
          'invalid transition while marking ride for delegation',
          {
            evento: 'invalid_transition',
            corrida_id: id,
            servico_origem: this.env.SERVICE_ID,
            estado_anterior: from,
            estado_novo: RideStatus.DELEGATED_OUT,
          },
        );
      }
      throw new BadRequestException((error as Error).message);
    }

    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: RideStatus.DELEGATED_OUT as any,
        delegatedToService: 'core-pending',
      },
    });
    await this.prisma.delegationAttempt.create({
      data: { rideId: id, status: 'PENDING', failureReason: reason },
    });
    await this.queues.enqueueOutboundRide(id, reason);
    await this.recordRideEvent(
      id,
      'ride_delegated_out',
      from,
      RideStatus.DELEGATED_OUT,
    );

    return updated;
  }

  private async transitionRide(
    id: string,
    nextStatus: RideStatus,
    event: string,
    extraData: Record<string, unknown> = {},
  ) {
    const ride = await this.findById(id);
    const previousStatus = ride.status as RideStatus;

    try {
      assertRideTransition(previousStatus, nextStatus);
    } catch (error) {
      if (error instanceof DomainError) {
        this.logger.warn('invalid ride state transition', {
          evento: 'invalid_transition',
          corrida_id: id,
          servico_origem: this.env.SERVICE_ID,
          estado_anterior: previousStatus,
          estado_novo: nextStatus,
        });
      }
      throw new BadRequestException((error as Error).message);
    }

    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: nextStatus as any,
        ...extraData,
      },
    });
    await this.recordRideEvent(id, event, previousStatus, nextStatus);

    return updated;
  }

  private async recordRideEvent(
    rideId: string,
    event: string,
    previousStatus: RideStatus | null,
    nextStatus: RideStatus | null,
    logicalTimestamp?: string,
  ) {
    const timestamp = logicalTimestamp || this.lamport.tick().toString();

    this.logger.log(event, {
      evento: event,
      corrida_id: rideId,
      servico_origem: this.env.SERVICE_ID,
      estado_anterior: previousStatus,
      estado_novo: nextStatus,
    });

    return this.prisma.rideEvent.create({
      data: {
        rideId,
        event,
        previousStatus: previousStatus as any,
        nextStatus: nextStatus as any,
        serviceOrigin: this.env.SERVICE_ID,
        logicalTimestamp: timestamp,
      },
    });
  }
}
