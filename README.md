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
pnpm --filter @ridefleet/api db:push
pnpm dev
```

## Verificação

```bash
pnpm build
pnpm test
pnpm typecheck
```
