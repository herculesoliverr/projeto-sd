import { Injectable, OnModuleInit } from '@nestjs/common';
import { collectDefaultMetrics, Gauge, Registry } from 'prom-client';

@Injectable()
export class MetricsService implements OnModuleInit {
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

  onModuleInit() {
    collectDefaultMetrics({ register: this.registry, prefix: 'ridefleet_' });
  }

  contentType() {
    return this.registry.contentType;
  }

  render() {
    return this.registry.metrics();
  }
}
