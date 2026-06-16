import { Injectable, OnModuleInit } from '@nestjs/common';
import { type CircuitBreakerState } from '@ridefleet/shared';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';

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

  /**
   * HTTP Metrics (Week 5).
   * Throughput and latency histograms for fine-grained observability.
   */
  readonly httpRequestsTotal = new Counter({
    name: 'ridefleet_http_requests_total',
    help: 'Total number of HTTP requests, labelled by method, route and status code',
    labelNames: ['method', 'route', 'status_code'] as const,
    registers: [this.registry],
  });

  readonly httpRequestDurationSeconds = new Histogram({
    name: 'ridefleet_http_request_duration_seconds',
    help: 'Duration of HTTP requests in seconds, labelled by method, route and status code',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });

  /**
   * Domain counters (M4 / T-BE5). Cumulative since process start — Prometheus
   * Counter semantics — so they reset on restart and are not idempotent across
   * retries; the live UI reads a DB-derived aggregate instead (see
   * `RidesService.getRideFlowStats`). `delegated_in` is incremented only on a
   * genuine create in `receiveDelegatedRide` (an `upsert`), never on re-delivery.
   */
  readonly ridesTotal = new Counter({
    name: 'ridefleet_rides_total',
    help: 'Total rides handled, labelled by fulfilment type',
    labelNames: ['type'] as const,
    registers: [this.registry],
  });
  readonly ridesDelegatedInTotal = new Counter({
    name: 'ridefleet_rides_delegated_in_total',
    help: 'Total rides received from partner services via delegation',
    registers: [this.registry],
  });

  /**
   * Client-side circuit breaker over the Core dependency (§7.5 / REQ 4 / T-BE6).
   * The current state is a Gauge (so Grafana can alert on "Core breaker open");
   * the transition counter tracks how often it flips, by target state. These
   * mirror the readable state exposed at `GET /api/federation/breakers`.
   */
  readonly coreBreakerState = new Gauge({
    name: 'ridefleet_core_breaker_state',
    help: 'Client-side circuit breaker over the Core: 0 closed, 1 half-open, 2 open',
    registers: [this.registry],
  });
  readonly coreBreakerTransitionsTotal = new Counter({
    name: 'ridefleet_core_breaker_transitions_total',
    help: 'Circuit breaker transitions over the Core dependency, by target state',
    labelNames: ['to'] as const,
    registers: [this.registry],
  });

  onModuleInit() {
    collectDefaultMetrics({ register: this.registry, prefix: 'ridefleet_' });
    // Pre-initialise the labelled series so both types appear at 0 in /metrics
    // before the first ride flows (labelled counters are otherwise absent).
    this.ridesTotal.inc({ type: 'local' }, 0);
    this.ridesTotal.inc({ type: 'delegated_out' }, 0);
    // The breaker boots closed.
    this.coreBreakerState.set(0);
  }

  incrementLocalRide() {
    this.ridesTotal.inc({ type: 'local' });
  }

  incrementDelegatedOutRide() {
    this.ridesTotal.inc({ type: 'delegated_out' });
  }

  incrementDelegatedInRide() {
    this.ridesDelegatedInTotal.inc();
  }

  /** Reflects the current Core breaker state as a numeric gauge. */
  setCoreBreakerState(state: CircuitBreakerState) {
    const value = state === 'open' ? 2 : state === 'half-open' ? 1 : 0;
    this.coreBreakerState.set(value);
  }

  /** Counts a Core breaker transition by the state it moved into. */
  incrementCoreBreakerTransition(to: CircuitBreakerState) {
    this.coreBreakerTransitionsTotal.inc({ to });
  }

  recordHttpRequest(method: string, route: string, statusCode: number) {
    this.httpRequestsTotal.inc({
      method,
      route,
      status_code: statusCode.toString(),
    });
  }

  recordHttpRequestDuration(
    method: string,
    route: string,
    statusCode: number,
    durationSeconds: number,
  ) {
    this.httpRequestDurationSeconds.observe(
      { method, route, status_code: statusCode.toString() },
      durationSeconds,
    );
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
