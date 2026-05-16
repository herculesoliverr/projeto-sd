# Runbook

## Local Setup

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

Web: `http://localhost:5173`

Load balancer: `http://localhost:8080`

Postgres: localhost:5432
Database: ridefleet
User: ridefleet
Redis: localhost:6379

## Useful Commands

```bash
pnpm build
pnpm test
pnpm typecheck
pnpm --filter @ridefleet/api db:generate
pnpm --filter @ridefleet/api db:push
```

Prisma commands run from `apps/api`, so keep `apps/api/.env` in sync with the root `.env` when changing database settings.

## Integration Compose

```bash
docker compose -f infra/compose/docker-compose.yml up --build
```

The Core should target `api-lb:8080` inside the compose network, not the individual API instances.
