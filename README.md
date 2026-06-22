# RideFleet

Monorepo TypeScript para o cliente RideFleet da disciplina SIN 142, com API NestJS, web React/Vite, contratos compartilhados, PostgreSQL, Redis/BullMQ, health check, métricas Prometheus e load balancer Nginx.

## Estrutura

```txt
apps/api      NestJS API
apps/web      React/Vite frontend
packages      Tipos, configuração e presets compartilhados
infra         Docker Compose e Nginx
docs          Arquitetura, decisões e runbook
```

## Primeiro Uso

```bash
pnpm install
cp .env.example .env
docker compose -f infra/compose/docker-compose.yml up -d postgres redis
pnpm --filter @ridefleet/api db:deploy
pnpm dev
```

## Observabilidade Local

Com a API rodando via `pnpm dev`, suba Prometheus e Grafana:

```bash
docker compose -f infra/compose/docker-compose.yml up -d prometheus grafana
```

Prometheus: `http://localhost:9091`

Grafana: `http://localhost:3001` (`admin` / `123456`)

Prometheus rules/alerts: `http://localhost:9091/rules` e `http://localhost:9091/alerts`

Dashboard provisionado: `RideFleet / RideFleet Semana 5 - Observability`.

## Verificação

```bash
pnpm build
pnpm test
pnpm typecheck
```
