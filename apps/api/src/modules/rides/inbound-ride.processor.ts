import { Injectable, OnModuleInit } from '@nestjs/common';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { RideQueueService } from '../queues/ride-queue.service';
import { RidesService } from './rides.service';

@Injectable()
export class InboundRideProcessor implements OnModuleInit {
  constructor(
    private readonly queues: RideQueueService,
    private readonly rides: RidesService,
    private readonly logger: StructuredLogger,
  ) {}

  onModuleInit() {
    this.queues.registerInboundProcessor(async (job) => {
      this.logger.log('processing inbound ride', {
        evento: 'ride_inbound_processing',
        corrida_id: job.data.rideId,
        motivo: job.data.reason,
      });

      return this.rides.processInboundRide(job.data.rideId);
    });
  }
}
