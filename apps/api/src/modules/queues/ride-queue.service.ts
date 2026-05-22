import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { parseEnv, QUEUE_NAMES } from '@ridefleet/config';
import { JobsOptions, Job, Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';

type RideQueueJob = {
  rideId: string;
  reason?: string;
};

@Injectable()
export class RideQueueService implements OnModuleDestroy {
  private readonly connection: IORedis;
  private readonly inbound: Queue<RideQueueJob>;
  private readonly outbound: Queue<RideQueueJob>;
  private readonly workers: Worker<RideQueueJob>[] = [];
  private readonly defaultJobOptions: JobsOptions = {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 86400 },
  };

  constructor() {
    const env = parseEnv();
    this.connection = new IORedis({
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      maxRetriesPerRequest: null,
    });
    this.inbound = new Queue<RideQueueJob>(QUEUE_NAMES.inbound, {
      connection: this.connection,
    });
    this.outbound = new Queue<RideQueueJob>(QUEUE_NAMES.outbound, {
      connection: this.connection,
    });
  }

  enqueueInboundRide(rideId: string, reason = 'delegated-in') {
    return this.inbound.add(
      'ride-inbound',
      { rideId, reason },
      this.defaultJobOptions,
    );
  }

  enqueueOutboundRide(rideId: string, reason = 'overflow') {
    return this.outbound.add(
      'ride-outbound',
      { rideId, reason },
      this.defaultJobOptions,
    );
  }

  registerInboundProcessor(
    processor: (job: Job<RideQueueJob>) => Promise<unknown>,
  ) {
    const worker = new Worker<RideQueueJob>(QUEUE_NAMES.inbound, processor, {
      connection: this.connection,
    });
    this.workers.push(worker);
    return worker;
  }

  registerOutboundProcessor(
    processor: (job: Job<RideQueueJob>) => Promise<unknown>,
  ) {
    const worker = new Worker<RideQueueJob>(QUEUE_NAMES.outbound, processor, {
      connection: this.connection,
    });
    this.workers.push(worker);
    return worker;
  }

  async countInboundJobs() {
    const counts = await this.inbound.getJobCounts(
      'waiting',
      'delayed',
      'active',
    );
    return counts.waiting + counts.delayed + counts.active;
  }

  async countOutboundJobs() {
    const counts = await this.outbound.getJobCounts(
      'waiting',
      'delayed',
      'active',
    );
    return counts.waiting + counts.delayed + counts.active;
  }

  async onModuleDestroy() {
    await Promise.all([
      ...this.workers.map((worker) => worker.close()),
      this.inbound.close(),
      this.outbound.close(),
    ]);
    this.connection.disconnect();
  }
}
