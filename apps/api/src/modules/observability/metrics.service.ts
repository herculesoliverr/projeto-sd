import { Injectable, OnModuleInit } from '@nestjs/common';
import { collectDefaultMetrics, Gauge, Registry } from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleInit {
  private readonly recentLatenciesMs: number[] = [];
  private readonly maxRecentLatencySamples = 100;

  readonly registry = new Registry();
  readonly serviceState = new Gauge({
    name: 'ridefleet_service_available',
    help: 'RideFleet service availability: 1 available, 0 congested',
    registers: [this.registry],
  });
  readonly inboundQueueSize = new Gauge({
    name: 'ridefleet_inbound_queue_size',
    help: 'Current ride inbound queue size',
    registers: [this.registry],
  });
  readonly outboundQueueSize = new Gauge({
    name: 'ridefleet_outbound_queue_size',
    help: 'Current ride outbound queue size',
    registers: [this.registry],
  });
  readonly recentAverageLatencyMs = new Gauge({
    name: 'ridefleet_recent_average_latency_ms',
    help: 'Average latency in milliseconds for recent HTTP requests',
    registers: [this.registry],
  });

  onModuleInit() {
    collectDefaultMetrics({ register: this.registry, prefix: 'ridefleet_' });
  }

  recordRequestLatency(latencyMs: number) {
    this.recentLatenciesMs.push(latencyMs);

    if (this.recentLatenciesMs.length > this.maxRecentLatencySamples) {
      this.recentLatenciesMs.shift();
    }

    this.recentAverageLatencyMs.set(this.getRecentAverageLatencyMs());
  }

  getRecentAverageLatencyMs() {
    if (this.recentLatenciesMs.length === 0) {
      return 0;
    }

    const total = this.recentLatenciesMs.reduce(
      (sum, latency) => sum + latency,
      0,
    );

    return Math.round(total / this.recentLatenciesMs.length);
  }

  setServiceAvailability(isAvailable: boolean) {
    this.serviceState.set(isAvailable ? 1 : 0);
  }

  setQueueSizes(inboundQueueSize: number, outboundQueueSize: number) {
    if (inboundQueueSize >= 0) {
      this.inboundQueueSize.set(inboundQueueSize);
    }

    if (outboundQueueSize >= 0) {
      this.outboundQueueSize.set(outboundQueueSize);
    }
  }

  contentType() {
    return this.registry.contentType;
  }

  render() {
    return this.registry.metrics();
  }
}
