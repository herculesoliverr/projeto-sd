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

Load balancer: `http://localhost:8080`

Postgres: localhost:5432
Database: ridefleet
User: ridefleet
Redis: localhost:6379

## Observability Setup

Prometheus and Grafana can run alongside `pnpm dev`. Prometheus scrapes the local API through `host.docker.internal:3000`.

```bash
docker compose -f infra/compose/docker-compose.yml up -d prometheus grafana
```

Prometheus: `http://localhost:9090`

Prometheus targets: `http://localhost:9090/targets`

Prometheus rules: `http://localhost:9090/rules`

Prometheus alerts: `http://localhost:9090/alerts`

Grafana: `http://localhost:3001`

Grafana login: `admin` / `admin`

Dashboard: `Dashboards -> RideFleet -> RideFleet Semana 2 - Observability`

Expected Prometheus targets during local `pnpm dev`:

- `ridefleet-api-dev` should be `UP`.
- `ridefleet-api-compose` may be `DOWN` unless the full compose stack with `api-lb` is running.

Useful Prometheus queries:

```promql
ridefleet:service_up
ridefleet:latency_ms:avg
ridefleet:queue_size:total
ridefleet_service_available
ridefleet_inbound_queue_size
ridefleet_outbound_queue_size
up{job=~"ridefleet-api.*"}
```

## Generating Dashboard Data

Call health and metrics a few times to create latency samples and update queue gauges:

```bash
curl http://localhost:3000/health
curl http://localhost:3000/metrics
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

Request a ride using a real passenger id returned by the passenger creation call:

```bash
curl -X POST http://localhost:3000/api/rides \
  -H 'Content-Type: application/json' \
  -d '{
    "passengerId":"PASTE_PASSENGER_ID_HERE",
    "origin":{"label":"UFV CRP"},
    "destination":{"label":"Centro"}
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

The Core should target `api-lb:8080` inside the compose network, not the individual API instances.
