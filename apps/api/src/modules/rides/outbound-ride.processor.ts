import { Injectable, OnModuleInit } from '@nestjs/common';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { RideQueueService } from '../queues/ride-queue.service';
import { RidesService } from './rides.service';

@Injectable()
export class OutboundRideProcessor implements OnModuleInit {
  constructor(
    private readonly queues: RideQueueService,
    private readonly rides: RidesService,
    private readonly logger: StructuredLogger,
  ) {}

  onModuleInit() {
    const worker = this.queues.registerOutboundProcessor(async (job) => {
      this.logger.log('processing outbound ride', {
        evento: 'ride_outbound_processing',
        corrida_id: job.data.rideId,
        motivo: job.data.reason,
      });

      return this.rides.processOutboundRide(job.data.rideId, job.data.reason);
    });

    worker.on('failed', async (job, error) => {
      if (!job) {
        return;
      }

      const maxAttempts = Number(job.opts.attempts ?? 1);
      if (job.attemptsMade < maxAttempts) {
        return;
      }

      this.logger.error('outbound ride processing failed', error.stack, {
        evento: 'ride_outbound_failed',
        corrida_id: job.data.rideId,
        motivo: error.message,
      });

      await this.rides.compensateDelegationFailure(
        job.data.rideId,
        error.message,
      );
    });
  }
}
