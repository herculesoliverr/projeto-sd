# Runbook

## Local Setup

Use this mode for day-to-day development: Postgres and Redis run in Docker, while API/Web run through `pnpm dev`.

```bash
pnpm install
cp .env.example .env
cp .env apps/api/.env
docker compose -f infra/compose/docker-compose.yml up -d postgres redis
pnpm --filter @ridefleet/api db:push
pnpm dev
```

API: `http://localhost:3000`

API docs: `http://localhost:3000/docs`

Health: `http://localhost:3000/health`

Metrics: `http://localhost:3000/metrics`

Web: `http://localhost:5173`

Load balancer: `http://localhost:8081`

Postgres: localhost:5432
Database: ridefleet
User: ridefleet
Redis: localhost:6379

## Observability Setup

Prometheus and Grafana can run alongside `pnpm dev`. Prometheus scrapes the local API through `host.docker.internal:3000`.

```bash
docker compose -f infra/compose/docker-compose.yml up -d prometheus grafana
```

Prometheus: `http://localhost:9091`

Prometheus targets: `http://localhost:9091/targets`

Prometheus rules: `http://localhost:9091/rules`

Prometheus alerts: `http://localhost:9091/alerts`

Grafana: `http://localhost:3001`

Grafana login: `admin` / `123456`

If an old `ridefleet-grafana` volume already exists, Grafana may keep the previous password. Use the password already set in that volume, or recreate/reset the volume intentionally before the demo.

Dashboard: `Dashboards -> RideFleet -> RideFleet Semana 5 - Observability`

Expected Prometheus targets during local `pnpm dev`:

- `ridefleet-api-dev` should be `UP`.
- `ridefleet-api-compose` has one target for `api-1:3000` and one for `api-2:3000`; both require the full compose stack.
- `nginx` scrapes `nginx-exporter:9113` and requires the full compose stack.

Useful Prometheus queries:

```promql
ridefleet:service_up
ridefleet:latency_ms:avg
ridefleet:queue_size:total
ridefleet_service_available
ridefleet_inbound_queue_size
ridefleet_outbound_queue_size
ridefleet_rides_total
ridefleet_rides_delegated_in_total
ridefleet_core_breaker_state
ridefleet_core_breaker_transitions_total
ridefleet:http_requests:rate1m
ridefleet:http_errors:rate1m
ridefleet:http_latency:p95_seconds
ridefleet:http_latency:p99_seconds
sum by (instance) (rate(ridefleet_http_requests_total{job="ridefleet-api-compose"}[1m]))
rate(nginx_http_requests_total[1m])
up{job=~"ridefleet-api.*"}
```

## Generating Dashboard Data

Call health and metrics a few times to create latency samples and update queue gauges:

```bash
curl http://localhost:3000/health
curl http://localhost:3000/metrics
curl http://localhost:3000/api/rides/stats
curl http://localhost:3000/api/federation/breakers
```

Create a passenger:

```bash
curl -X POST http://localhost:3000/api/passengers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada Lovelace","phone":"34999990000"}'
```

Create a driver:

```bash
curl -X POST http://localhost:3000/api/drivers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Grace Hopper","vehiclePlate":"SD-1426"}'
```

Request a ride using a real passenger id returned by the passenger creation call. Keep `lat`/`lng` in the payload: local matching can fall back without coordinates, but outbound delegation to the Core now validates coordinates before requesting an auction.

```bash
curl -X POST http://localhost:3000/api/rides \
  -H 'Content-Type: application/json' \
  -d '{
    "passengerId":"PASTE_PASSENGER_ID_HERE",
    "origin":{"label":"UFV CRP","lat":-19.2045,"lng":-46.2366},
    "destination":{"label":"Centro","lat":-19.1906,"lng":-46.2454}
  }'
```

To force overflow/delegation for visual testing, make all drivers unavailable or remove drivers, then request another ride. The outbound queue and health/latency panels should update after `/health` is called.

## Docker Logs

All compose services:

```bash
docker compose -f infra/compose/docker-compose.yml logs -f
```

Database and queue:

```bash
docker compose -f infra/compose/docker-compose.yml logs -f postgres redis
```

Observability:

```bash
docker compose -f infra/compose/docker-compose.yml logs -f prometheus grafana
```

Full compose API stack:

```bash
docker compose -f infra/compose/docker-compose.yml logs -f api-1 api-2 api-lb
```

When the API is running through `pnpm dev`, API logs appear in the terminal running `pnpm dev`, not in Docker logs.

## Useful Commands

```bash
pnpm build
pnpm test
pnpm --filter @ridefleet/api test:contract
pnpm typecheck
pnpm --filter @ridefleet/api db:generate
pnpm --filter @ridefleet/api db:push
```

Prisma commands run from `apps/api`, so keep `apps/api/.env` in sync with the root `.env` when changing database settings.

Validate observability configuration:

```bash
docker compose -f infra/compose/docker-compose.yml config
docker run --rm --entrypoint promtool \
  -v "$PWD/infra/prometheus:/etc/prometheus:ro" \
  prom/prometheus:v2.55.1 \
  check config /etc/prometheus/prometheus.yml
node -e "JSON.parse(require('fs').readFileSync('infra/grafana/dashboards/ridefleet-overview.json','utf8')); console.log('dashboard json ok')"
```

## Integration Compose

```bash
docker compose -f infra/compose/docker-compose.yml up --build
```

The Core should target `api-lb:8080` inside the compose network, or `http://10.226.0.121:8081`/host `:8081` from outside the compose network, not the individual API instances.
