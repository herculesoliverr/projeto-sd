import { describe, expect, it } from 'vitest';
import { MetricsService } from './metrics.service';

describe('MetricsService HTTP metrics', () => {
  it('exports throughput and latency histogram labels in Prometheus format', async () => {
    const metrics = new MetricsService();
    metrics.onModuleInit();

    metrics.recordHttpRequest('GET', '/api/rides/:id', 200);
    metrics.recordHttpRequestDuration('GET', '/api/rides/:id', 200, 0.125);

    const output = await metrics.render();
    expect(output).toContain(
      'ridefleet_http_requests_total{method="GET",route="/api/rides/:id",status_code="200"} 1',
    );
    expect(output).toContain(
      'ridefleet_http_request_duration_seconds_count{method="GET",route="/api/rides/:id",status_code="200"} 1',
    );
    expect(output).toContain(
      'ridefleet_http_request_duration_seconds_sum{method="GET",route="/api/rides/:id",status_code="200"} 0.125',
    );
  });
});
