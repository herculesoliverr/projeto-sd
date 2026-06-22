import { Injectable } from '@nestjs/common';
import { ServiceHealthStatus, type HealthResponse } from '@ridefleet/shared';
import { DriversService } from '../drivers/drivers.service';
import { MetricsService } from '../observability/metrics.service';
import { RideQueueService } from '../queues/ride-queue.service';
import { RidesService } from '../rides/rides.service';

@Injectable()
export class HealthService {
  constructor(
    private readonly drivers: DriversService,
    private readonly rides: RidesService,
    private readonly queues: RideQueueService,
    private readonly metrics: MetricsService,
  ) {}

  async getHealth(): Promise<{ response: HealthResponse; statusCode: number }> {
    try {
      const availableDrivers = await this.drivers.countAvailableDrivers();
      const pendingRideQueueSize = await this.rides.countPendingRides();
      const [inboundQueueSize, outboundQueueSize] = await Promise.all([
        this.safeQueueCount(() => this.queues.countInboundJobs()),
        this.safeQueueCount(() => this.queues.countOutboundJobs()),
      ]);

      const status =
        availableDrivers === 0 || pendingRideQueueSize >= 50
          ? ServiceHealthStatus.DEGRADED
          : ServiceHealthStatus.UP;
      this.metrics.setServiceAvailability(status === ServiceHealthStatus.UP);
      this.metrics.setQueueSizes(inboundQueueSize, outboundQueueSize);

      return {
        statusCode: 200,
        response: {
          status,
          availableDrivers,
          inboundQueueSize,
          outboundQueueSize,
          pendingRideQueueSize,
          recentAverageLatencyMs: this.metrics.getRecentAverageLatencyMs(),
        },
      };
    } catch {
      return {
        statusCode: 503,
        response: {
          status: ServiceHealthStatus.DOWN,
          availableDrivers: 0,
          inboundQueueSize: -1,
          outboundQueueSize: -1,
          pendingRideQueueSize: 0,
          recentAverageLatencyMs: 0,
        },
      };
    }
  }

  private async safeQueueCount(count: () => Promise<number>) {
    try {
      return await count();
    } catch {
      return -1;
    }
  }
}
