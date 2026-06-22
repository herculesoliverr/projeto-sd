# IMPLEMENTATION_SPEC — Estado vivo do grupo RideFleet

> Documento **vivo**. Atualizado a cada nova feature, PR, integração ou decisão arquitetural.
> Para o que a disciplina exige, ver [`PROJECT_SPEC.md`](PROJECT_SPEC.md). Para o template de novos checkpoints, ver [`CHECKPOINT_TEMPLATE.md`](CHECKPOINT_TEMPLATE.md).

---

## 1. Propósito do arquivo

Este documento é a **fonte de verdade viva** do nosso grupo sobre o estado real do projeto. Foi escrito para ser lido tanto por humanos do time quanto por sessões futuras de IA (Claude/Copilot) que precisem retomar o trabalho.

Ele deve responder, a qualquer momento, com base em evidências do repositório:

- O que **já existe** e funciona.
- O que está **pendente** ou em andamento.
- O que foi **decidido** e por quê.
- O que **mudou** desde o último checkpoint.
- Quais **riscos** estão abertos.
- Qual é o **próximo checkpoint** e quem é responsável.

**Regra de ouro:** se uma afirmação aqui não tem evidência no código ou em ata, ela é marcada como `NEEDS_VALIDATION` e não como `DONE`.

**Convenção de status:**

| Status             | Significado                                              |
| ------------------ | -------------------------------------------------------- |
| `DONE`             | Implementado, testado, evidência clara no repo           |
| `PARTIAL`          | Existe esqueleto/parte mas falta complemento             |
| `PENDING`          | Ainda não começou                                        |
| `BLOCKED_BY_CORE`  | Depende de entrega/decisão do Core                       |
| `NEEDS_VALIDATION` | Existe interpretação, falta confirmar com Core/professor |

---

## 2. Estado atual do projeto

Snapshot atualizado em 12/06/2026, após o fechamento técnico da Semana 5 (exceto deploy automático).

### 2.1 Stack confirmada

| Camada           | Tecnologia                                              | Evidência                                                                                  |
| ---------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Monorepo         | pnpm 10.15.0 + Turborepo 2.5.x                          | `package.json:5`, `turbo.json`, `pnpm-workspace.yaml`                                      |
| Linguagem        | TypeScript 5.8                                          | `tsconfig.json`, `packages/tsconfig/*`                                                     |
| Backend          | NestJS 11                                               | `apps/api/package.json:19-28`                                                              |
| ORM              | Prisma 6.8 + PostgreSQL 16                              | `apps/api/prisma/schema.prisma`, `infra/compose/docker-compose.yml:2`                      |
| Fila             | BullMQ 5.53 + Redis 7                                   | `apps/api/src/modules/queues/ride-queue.service.ts`, `infra/compose/docker-compose.yml:18` |
| Frontend         | React 19 + Vite 6                                       | `apps/web/package.json:13-20`                                                              |
| WebSocket        | `@nestjs/platform-socket.io` + `socket.io-client`       | `apps/api/src/modules/realtime/ride-status.gateway.ts`, `apps/web/src/lib/socket.ts`       |
| Relógios Lógicos | Lamport Clock                                           | `apps/api/src/modules/core-client/lamport-clock.service.ts`                                |
| Métricas         | `prom-client` 15.1                                      | `apps/api/src/modules/observability/metrics.service.ts`                                    |
| Prometheus local | `prom/prometheus:v2.55.1`                               | `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/ridefleet.yml`                  |
| Grafana local    | `grafana/grafana:11.3.0`                                | `infra/grafana/provisioning/*`, `infra/grafana/dashboards/ridefleet-overview.json`         |
| Logs             | `pino` 9.7                                              | `apps/api/src/common/logging/structured-logger.service.ts`                                 |
| Doc API          | Swagger via `@nestjs/swagger` 11                        | `apps/api/src/main.ts:16-22`                                                               |
| Validação env    | `zod` (via `@ridefleet/config`)                         | `packages/config/src/index.ts`                                                             |
| Load balancer    | Nginx 1.27-alpine (round-robin)                         | `infra/docker/nginx/nginx.conf`                                                            |
| CI               | GitHub Actions (lint/build/unit/contract/E2E/typecheck) | `.github/workflows/ci.yml`                                                                 |

### 2.2 Estrutura do monorepo

```txt
projeto-sd/
├── apps/
│   ├── api/              NestJS — back-end do serviço cliente
│   │   ├── prisma/schema.prisma
│   │   ├── src/app.module.ts
│   │   ├── src/main.ts
│   │   ├── src/common/{errors,logging,prisma,swagger}
│   │   └── src/modules/{rides,drivers,passengers,queues,
│   │                    core-client,delegation,health,
│   │                    observability,realtime}
│   └── web/              React/Vite — front-end RideBridge
│       └── src/{routes.tsx, api.ts, context, pages, components, lib, styles}
├── packages/
│   ├── shared/           Tipos e enums compartilhados API <-> Web
│   ├── config/           parseEnv (zod), thresholds, queue names
│   ├── tsconfig/         Presets TS (base/nest/react)
│   └── eslint-config/    Preset ESLint compartilhado
├── infra/
│   ├── compose/docker-compose.yml
│   ├── docker/nginx/nginx.conf
│   ├── prometheus/{prometheus.yml,rules/ridefleet.yml}
│   └── grafana/{provisioning,dashboards}
├── .github/workflows/ci.yml
└── docs/
    ├── architecture.md / decisions.md / runbook.md
    ├── client.md / CONTRIBUTIONS.md
    └── specs/  <-- este diretório
```

### 2.3 Apps existentes

- **`apps/api`** — API NestJS com 9 módulos (ver Seção 7). Compila via `prisma generate` + `tsc -p tsconfig.build.json`.
- **`apps/web`** — SPA React 19 com Vite 6, rotas reais (`/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao`), mapa Mapbox GL (`react-map-gl` v8), geocodificação Nominatim, roteamento OSRM, WebSocket com fallback para polling e design system RideBridge.

### 2.4 Packages compartilhados

- **`@ridefleet/shared`** — enums (`RideStatus`, `DriverAvailability`, `ServiceHealthStatus`), tipos (`Ride`, `Driver`, `Passenger`, `RideEvent`), DTOs (`CreateRideDto`, `DelegatedRideDto`, `CoreDelegationProposal`) e `HealthResponse`. Reutilizado por API e Web.
- **`@ridefleet/config`** — `SERVICE_ID = 'group-17'`, `SERVICE_NAME = 'Grupo 17 - Sistemas Distribuídos'`, `SERVICE_CONTACT_EMAIL = 'grupo-17@ufv.br'`, `PUBLIC_SERVICE_URL`, `CORE_HTTP_TIMEOUT_MS` (default 5000), `OVERFLOW_THRESHOLDS = { maxPendingRides: 5, degradedAverageLatencyMs: 1000 }`, `QUEUE_NAMES = { inbound: 'ride-inbound', outbound: 'ride-outbound' }`, e `parseEnv()` validando env com zod. O pacote também carrega `.env` da raiz/apps quando chamado com `process.env`, sem sobrescrever variáveis já definidas.
- **`@ridefleet/tsconfig`** — presets TS (`base`, `nest`, `react`).
- **`@ridefleet/eslint-config`** — preset compartilhado.

### 2.5 Infra Docker

- `postgres` 16-alpine — porta 5432, healthcheck `pg_isready`.
- `redis` 7-alpine — porta 6379, append-only on, healthcheck `redis-cli ping`.
- `api-1`, `api-2` — duas instâncias do back-end com mesma config, rodando `db:push && start`, healthcheck via `wget http://localhost:3000/health`.
- `api-lb` — Nginx round-robin entre `api-1:3000` e `api-2:3000`, exposto no host em `:8081` e acessível dentro da rede Docker como `api-lb:8080`.
- `prometheus` — coleta `/metrics` da API local (`host.docker.internal:3000`), de `api-1:3000` e `api-2:3000` separadamente e do `nginx-exporter:9113`; exposto no host em `:9091`. O `/metrics` não é raspado novamente pelo LB para evitar duplicar counters de uma instância.
- `grafana` — dashboard local da Semana 5 provisionado automaticamente, com throughput, p95/p99, status HTTP, carga por instância, Nginx e fluxo de corridas; exposto em `:3001` (`admin` / `123456` em ambiente novo).

### 2.6 Banco de dados

Schema Prisma (`apps/api/prisma/schema.prisma`):

- `Passenger` — id, name, phone?, timestamps.
- `Driver` — id, name, vehiclePlate, availability (`AVAILABLE|BUSY|OFFLINE`).
- `Ride` — id, passengerId, assignedDriverId?, origin (JSON), destination (JSON), status (`RideStatus` enum), `delegatedToService?`, `delegatedFromService?`, `etaMinutes?`, `priceCents?`.
- `RideEvent` — id, rideId, event (string), previousStatus, nextStatus, **serviceOrigin**, **logicalTimestamp?** (string), payload? (JSON).
- `DelegationAttempt` — id, rideId, targetService?, status, failureReason?, timestamps.

Estado: schema aplicado via `prisma db push`; **sem migrations versionadas**. `db:migrate` está disponível como script mas ainda não foi adotado.

### 2.7 Fila

`RideQueueService` mantém 2 filas BullMQ sobre Redis:

- `ride-inbound` — corridas recebidas por delegação aguardando matching local.
- `ride-outbound` — corridas em overflow aguardando delegação ao Core.

Job carrega apenas `{ rideId, reason }`. Dado durável vive em PostgreSQL.

Worker registrado em `InboundRideProcessor` consome `ride-inbound` e chama `RidesService.processInboundRide`. Worker registrado em `OutboundRideProcessor` consome `ride-outbound`, chama `CoreClientService.requestAuction` e dispara compensação em falha final do job (`DELEGATED_OUT → FAILED`) quando o Core não aceita o leilão após as tentativas.

### 2.8 Observabilidade

- `/health` retorna `HealthResponse` com `availableDrivers`, `inboundQueueSize`, `outboundQueueSize`, `pendingRideQueueSize`, `recentAverageLatencyMs` e `status` (`UP|DEGRADED`). A latência vem da média móvel coletada pelo interceptor HTTP.
- `/metrics` expõe gauges custom, counters de domínio, `ridefleet_http_requests_total{method,route,status_code}`, histogram `ridefleet_http_request_duration_seconds{method,route,status_code}`, sinais do breaker e métricas default do Node via `prom-client`. Rotas usam templates do Express, evitando IDs/query strings como labels; exceções registram o status HTTP real.
- Prometheus local carrega 11 recording rules + 6 alertas. Grafana provisiona o dashboard `RideFleet Semana 5 - Observability` com 20 painéis.
- Logs estruturados via `StructuredLogger` (pino) com campos `evento`, `corrida_id`, `servico_origem`, `estado_anterior`, `estado_novo`, `motivo`.

### 2.9 CI

`.github/workflows/ci.yml`: executa lint; instala com lockfile; faz build e testes unitários; sobe PostgreSQL/Redis; aplica o schema; inicia a API e exige `/health` 2xx; executa os contratos locais do Core e os E2E; finaliza com typecheck. **A única etapa intencionalmente ausente é deploy automático.**

### 2.10 Frontend

Front-end RideBridge em React 19 com:

- Shell roteado em `routes.tsx` e estado global em `RideContext` (`activeRide`, `rides`, `drivers`, `health`, `connection`).
- Tela **Solicitar** com mapa Mapbox GL (`react-map-gl` v8), pinos A/B, campos de endereço com geocodificação Nominatim, passageiro/telefone e pré-aviso de delegação quando a frota está zerada/degradada.
- Tela **Acompanhar** com mapa, stepper da saga, ETA, badge visual de delegação, modo demo segregado e ações reais `confirm/start/complete/cancel`.
- Tela **Histórico** com filtros locais/delegadas, `FleetTag` visual e resumo.
- Tela **Federação** com saúde/frota reais, KPIs de fluxo (`/api/rides/stats`), timeline de Lamport real, tentativas reais de delegação, breaker real do Core e locks marcados honestamente como `[SIM]`.
- Tempo real via Socket.IO (`ride.updated`) com fallback automático para polling quando o socket cai.

---

## 3. Arquitetura atual implementada

Mapa do que **realmente existe**, confirmado pelo código:

```txt
        Web RideBridge (React 19)
          |  fetch /api + Socket.IO direto :3000 (fallback polling)
          v
   +----------------+     +----------------+
   |   api-lb       |---->| api-1, api-2   |---> Prisma -> PostgreSQL
   |   (Nginx RR)   |     | (NestJS 11)    |---> BullMQ  -> Redis
   +----------------+     +----------------+         |
                                  |                  +-> ride-inbound  (consumido)
                                  |                  +-> ride-outbound (consumido)
                                  v
                          CoreClientService (HTTP Real -> Core API)
                                  |
                                  +---> Relógio de Lamport (Ordenação Causal)
                                  +---> Registro de Grupo, Leilões, Locks, Status
                                  v
                            CORE_BASE_URL (Integração Semana 3)

        Prometheus (:9091 host / :9090 container) ---> /metrics
              |
              v
        Grafana (:3001) ---> Dashboard Semana 5
```

### Validação item a item

| Item                      | Status                                                      | Onde verificar                                                                                                         |
| ------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Monorepo pnpm + Turborepo | `DONE`                                                      | `package.json:5`, `pnpm-workspace.yaml`, `turbo.json`                                                                  |
| API NestJS                | `DONE`                                                      | `apps/api/src/app.module.ts`, `apps/api/src/main.ts`                                                                   |
| Web React/Vite            | `DONE`                                                      | `apps/web/src/routes.tsx`, `apps/web/src/pages/*`, `apps/web/vite.config.ts`                                           |
| Prisma + PostgreSQL       | `DONE` (sem migrations)                                     | `apps/api/prisma/schema.prisma`, `infra/compose/docker-compose.yml:2`                                                  |
| Redis + BullMQ            | `DONE` (inbound e outbound consumindo)                      | `apps/api/src/modules/queues/ride-queue.service.ts`, `apps/api/src/modules/rides/{inbound,outbound}-ride.processor.ts` |
| Nginx como LB             | `DONE` (round-robin 2 instâncias)                           | `infra/docker/nginx/nginx.conf`, `infra/compose/docker-compose.yml:91-100`                                             |
| Health check              | `DONE` (latência, filas e service availability reais)       | `apps/api/src/modules/health/health.service.ts`                                                                        |
| Relógio de Lamport        | `DONE`                                                      | `lamport-clock.service.ts`, `rides.service.ts`                                                                         |
| Cliente Core HTTP         | `DONE`                                                      | `core-client.service.ts` (chamadas REAIS)                                                                              |
| Métricas Prometheus       | `DONE`                                                      | `metrics.service.ts`, `http-latency.interceptor.ts`, `infra/prometheus/*`                                              |
| Grafana local             | `DONE` (dashboard Semana 5, 20 painéis)                     | `infra/grafana/dashboards/ridefleet-overview.json`                                                                     |
| Logs estruturados Pino    | `DONE`                                                      | `apps/api/src/common/logging/structured-logger.service.ts`                                                             |
| Swagger                   | `DONE` em `/docs`                                           | `apps/api/src/main.ts:16-22`                                                                                           |
| Docker Compose            | `DONE` (postgres + redis + api-1 + api-2 + api-lb)          | `infra/compose/docker-compose.yml`                                                                                     |
| Pipeline GitHub Actions   | `PARTIAL` somente pelo deploy excluído; CI técnico completo | `.github/workflows/ci.yml`                                                                                             |

---

## 4. Mapeamento de requisitos por semana

Cobrindo o cronograma do cliente (`docs/client.md`).

### Semana 1 — 08/05 a 14/05 — Back-end do serviço de transporte

| Requisito esperado                                                                  | Status                                                                                           | Evidência                                                                                                                                            | Pendências                                                                                                                            | Responsável sugerido |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Máquina de estados da corrida (`request → match → confirm → in_transit → complete`) | `DONE`                                                                                           | `apps/api/src/modules/rides/ride-state.ts`, `ride-state.spec.ts`, `cancel-delegation.e2e-spec.ts`                                                    | Cancelamento real já existe; validar cenários extremos com Core real                                                                  | Hercules             |
| Gestão de motoristas (CRUD, disponibilidade, atribuição)                            | `DONE`                                                                                           | `apps/api/src/modules/drivers/drivers.service.ts`, `drivers.controller.ts`, `apps/web/src/components/federation/FleetTable.tsx`                      | UI já alterna disponibilidade; faltam testes de service/controller                                                                    | Hercules             |
| Gestão de passageiros (criar, lookup)                                               | `DONE`                                                                                           | `apps/api/src/modules/passengers/passengers.service.ts`, `passengers.controller.ts`                                                                  | —                                                                                                                                     | Hercules             |
| Pool de corridas (fila local pendente)                                              | `DONE`                                                                                           | `RidesService.countPendingRides`, `RideQueueService`, `InboundRideProcessor`, `OutboundRideProcessor`                                                | Pool de `REQUESTED` fica no DB; filas BullMQ fazem buffer de entrada/saída                                                            | Luiz                 |
| Política de overflow                                                                | `DONE` (3 critérios: drivers=0, fila ≥ `maxPendingRides`, latência ≥ `degradedAverageLatencyMs`) | `apps/api/src/modules/rides/overflow-policy.ts`, `packages/config/src/index.ts:5-8`, `MetricsService.getRecentAverageLatencyMs()`                    | Validar thresholds com stress real                                                                                                    | Luiz                 |
| Testes unitários no CI                                                              | `PARTIAL` (cobertura cresceu, mas service/domain ainda não está completa)                        | `ride-state.spec.ts`, `eta.spec.ts`, `ride-event-sort.spec.ts`, `circuit-breaker.spec.ts`, `ride-status.gateway.spec.ts`, `apps/web/src/api.spec.ts` | Adicionar testes diretos para `RidesService.requestRide`, `markForDelegation`, `compensateDelegationFailure` e `receiveDelegatedRide` | Hercules / Luiz      |

### Semana 2 — 15/05 a 21/05 — Logging, monitoramento, fila, load balancer

| Requisito esperado                                  | Status                                        | Evidência                                                                                                                 | Pendências                                                                                             | Responsável sugerido |
| --------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------- |
| Logs estruturados JSON                              | `DONE` (campos definidos por `RideLogFields`) | `apps/api/src/common/logging/structured-logger.service.ts`                                                                | Não há nível `DEBUG`; falta correlacionar com `logicalTimestamp` do Core (depende de contrato)         | Luiz                 |
| Endpoint `/health` com status/drivers/fila/latência | `DONE`                                        | `apps/api/src/modules/health/health.service.ts`, `HttpLatencyInterceptor`, `MetricsService`                               | Status `DOWN` explícito ainda não é classificado; hoje fica entre `UP` e `DEGRADED`                    | Luiz                 |
| Alertas básicos                                     | `DONE` (local) / `BLOCKED_BY_CORE` (oficial)  | `infra/prometheus/rules/ridefleet.yml`                                                                                    | Alertas oficiais no Grafana/Alertmanager do Core dependem da stack do Core                             | Luiz                 |
| Healthcheck no Docker Compose                       | `DONE`                                        | `infra/compose/docker-compose.yml:54-58, 84-88`                                                                           | —                                                                                                      | Luiz                 |
| Fila de entrada/saída persistente                   | `DONE`                                        | `infra/compose/docker-compose.yml:24`, `ride-queue.service.ts`, `inbound-ride.processor.ts`, `outbound-ride.processor.ts` | Validar sob restart/carga real                                                                         | Luiz                 |
| Política de descarte/reprocessamento de jobs presos | `DONE` (básica)                               | `ride-queue.service.ts`                                                                                                   | 3 tentativas, backoff exponencial, retenção por idade/contagem; falta teste automatizado               | Luiz                 |
| 2+ instâncias de backend                            | `DONE` (`api-1`, `api-2`)                     | `infra/compose/docker-compose.yml:31-89`                                                                                  | —                                                                                                      | Luiz                 |
| Load balancer (Nginx round-robin)                   | `DONE`                                        | `infra/docker/nginx/nginx.conf`                                                                                           | Considerar least-connections se Core preferir; revisar sticky sessions para WebSocket                  | Luiz                 |
| Observabilidade local Prometheus/Grafana            | `DONE`                                        | `infra/prometheus/*`, `infra/grafana/*`, `docs/runbook.md`                                                                | O target `ridefleet-api-compose` fica `DOWN` quando só `pnpm dev` está rodando; esperado no modo local | Luiz                 |

### Semana 3 — 22/05 a 28/05 — Integração com o Core + Delegação

| Requisito esperado                               | Status                                                  | Evidência                                                                             | Pendências                                              | Responsável sugerido |
| ------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------- | -------------------- |
| Cliente HTTP/gRPC para a API do Core             | `DONE`                                                  | `apps/api/src/modules/core-client/core-client.service.ts`                             | —                                                       | Arthur               |
| Endpoints `/rides/*` de delegação                | `DONE`                                                  | `apps/api/src/modules/delegation/delegation.controller.ts`                            | —                                                       | Arthur               |
| Lógica de delegação de saída                     | `DONE` (Leilão disparado pelo CoreClient)               | `RidesService.processOutboundRide`                                                    | —                                                       | Arthur + Luiz        |
| Lógica de delegação de entrada                   | `DONE` (Idempotência com upsert, submissão de proposta) | `RidesService.receiveDelegatedRide`, `DelegationController.receiveIncomingDelegation` | —                                                       | Arthur + Hercules    |
| Compensação ao falhar delegação                  | `DONE`                                                  | `RidesService.compensateDelegationFailure`                                            | —                                                       | Arthur               |
| Testes de contrato locais                        | `DONE` (consumer/provider local)                        | `core-client.contract.spec.ts`, `delegation.contract.spec.ts`                         | Executar também o bundle oficial quando o Core publicar | Arthur               |
| Containerização para `docker compose up` do Core | `DONE`                                                  | `infra/compose/docker-compose.yml`                                                    | —                                                       | Arthur               |

### Semana 4 — 29/05 a 04/06 — Front-end

| Requisito esperado                              | Status | Evidência                                                                                 | Pendências                                                                                  | Responsável sugerido |
| ----------------------------------------------- | ------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------- |
| Solicitar corrida (origem, destino)             | `DONE` | `apps/web/src/pages/Request.tsx`, `AddressField`, `RideMap`                               | Geocoding externo continua fora de escopo; clique/drag no mapa gera `lat/lng`               | Julio                |
| Status em tempo real                            | `DONE` | `apps/web/src/context/RideContext.tsx`, `apps/web/src/lib/socket.ts`, `RideStatusGateway` | WS conecta direto à instância `:3000`; pelo LB continua fallback polling sem sticky/upgrade | Julio                |
| Indicação de delegação                          | `DONE` | `DelegationBadge`, `FleetTag`, `History.tsx`, `Track.tsx`                                 | Validar delegação de entrada com parceiro real na Semana 6                                  | Julio                |
| Acompanhamento do motorista (mapa ou progresso) | `DONE` | `RideMap` (Mapbox GL), `RideStatusStepper`, `RideStatusHero`, `DriverCard`                | Posição do motorista é `[SIM]`; backend ainda não emite GPS real                            | Julio                |
| Histórico de corridas (desejável)               | `DONE` | `apps/web/src/pages/History.tsx`, `FleetTag`                                              | Paginação já existe via "Carregar mais"; sem busca textual                                  | Julio                |
| Qualidade visual / responsividade               | `DONE` | `ENTREGA_SEMANA4_FRONTEND.md`, `E2E_TEST_SPEC.md`, CSS por tela/componentes               | App é desktop/projetor-first; mobile estreito não é prioridade de avaliação                 | Julio                |
| Feedback visual de espera/erro                  | `DONE` | `Skeleton`, `EmptyState`, `Toast`, estados de erro nas telas de federação/solicitação     | Manter screenshots atualizados se mudar layout                                              | Julio                |

### Semana 5 — 05/06 a 11/06 — Observabilidade + CI/CD

| Requisito esperado                                       | Status                                   | Evidência                                                                                                               | Pendências                                               | Responsável sugerido |
| -------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------- |
| Endpoint `/metrics` Prometheus                           | `DONE`                                   | `apps/api/src/modules/observability/metrics.controller.ts`, `metrics.service.ts`                                        | —                                                        | Luiz                 |
| Métrica: corridas locais vs. delegadas para fora         | `DONE` (T-BE5)                           | `metrics.service.ts` (`ridesTotal{type=local\|delegated_out}`), `rides.service.ts` (`tryMatchRide`/`markForDelegation`) | —                                                        | Luiz                 |
| Métrica: corridas recebidas por delegação                | `DONE` (T-BE5)                           | `metrics.service.ts` (`ridesDelegatedInTotal`), `rides.service.ts` (`receiveDelegatedRide`, só no create)               | —                                                        | Luiz                 |
| Métrica: latência dos endpoints                          | `DONE`                                   | `HttpLatencyInterceptor`, `ridefleet_http_request_duration_seconds`                                                     | —                                                        | Luiz                 |
| Métrica: throughput (rps)                                | `DONE`                                   | `ridefleet_http_requests_total`                                                                                         | —                                                        | Luiz                 |
| Métrica: estado do serviço                               | `DONE`                                   | `HealthService` chama `metrics.setServiceAvailability()`                                                                | —                                                        | Luiz                 |
| Métrica: tamanho das filas                               | `DONE`                                   | `HealthService` chama `metrics.setQueueSizes()`                                                                         | —                                                        | Luiz                 |
| Distribuição de carga entre instâncias                   | `DONE`                                   | Prometheus coleta `api-1`/`api-2` separadamente; painel compara RPS por `instance`; Nginx exporter mede o LB            | —                                                        | Luiz                 |
| Dashboard Grafana local                                  | `DONE` (20 painéis)                      | `infra/grafana/dashboards/ridefleet-overview.json`                                                                      | —                                                        | Luiz                 |
| Métricas no Grafana do Core                              | `BLOCKED_BY_CORE`                        | —                                                                                                                       | Aguardar endpoint/format definido pelo Core              | Arthur               |
| Pipeline build → testes unitários → testes de integração | `DONE`                                   | `.github/workflows/ci.yml`                                                                                              | Deploy mantido fora do escopo desta correção             | Luiz                 |
| Testes de contrato do Core no pipeline                   | `DONE` local / `BLOCKED_BY_CORE` oficial | `test:contract`, `.github/workflows/ci.yml`                                                                             | Trocar/complementar pelo bundle oficial quando publicado | Arthur               |
| Deploy automático na branch principal                    | `PENDING`                                | —                                                                                                                       | Não há ambiente alvo definido                            | Luiz                 |

### Semana 6 — 12/06 a 18/06 — Integração entre grupos + resiliência

| Requisito esperado                                    | Status                           | Evidência                                                                                                                | Pendências                                                                                                                                                                                                                                                         | Responsável sugerido |
| ----------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| Sobe via Compose do Core sem intervenção              | `NEEDS_VALIDATION`               | `infra/compose/docker-compose.yml`                                                                                       | Validar contra Compose final do Core                                                                                                                                                                                                                               | Arthur               |
| Fallback gracioso a partir do Circuit Breaker do Core | `PARTIAL` (T-BE6)                | `core-client/circuit-breaker.ts` (+ `.spec.ts`, 8 casos); estado em `GET /api/federation/breakers` + métricas Prometheus | **Breaker client-side sobre o Core DONE** (Req. 4): short-circuita as chamadas ao Core quando a dependência cai e degrada sem quebrar o fluxo. Falta o passo "receber sinal de parceiro fora e **tentar outro**" — depende do contrato do Core (`BLOCKED_BY_CORE`) | Arthur               |
| Degradação sob carga                                  | `PARTIAL` (overflow → delegação) | `RidesService.requestRide`                                                                                               | Falta validar com stress real                                                                                                                                                                                                                                      | Luiz                 |
| Compensação visível pro cliente                       | `DONE`                           | `RidesService.compensateDelegationFailure`, `Track.tsx`, `E2E_TEST_SPEC.md` T-E2E8                                       | Validar a narrativa com Core/parceiro real; sem Core, a UI mostra falha terminal honesta                                                                                                                                                                           | Julio + Arthur       |

### Semana 7 — 19/06 — Apresentação

| Requisito esperado               | Status    | Pendências                                | Responsável sugerido                                               |
| -------------------------------- | --------- | ----------------------------------------- | ------------------------------------------------------------------ | ------------- |
| Demo cenário feliz               | `PENDING` | Roteiro escrito + dados seed              | Todos                                                              |
| Demo delegação                   | `PENDING` | Coordenar com pelo menos outro grupo      | Arthur                                                             |
| Demo de falha                    | `PENDING` | Cenário reproduzível (script de injeção)  | Arthur                                                             |
| Dashboards ao vivo               | `PARTIAL` | Dashboard local Prometheus/Grafana existe | Dashboard oficial integrado ao Core ainda depende da stack do Core | Arthur / Luiz |
| `CONTRIBUTIONS.md` e peer review | `PENDING` | Preencher na véspera                      | Todos                                                              |

---

## 5. Checkpoint inicial histórico

> Este bloco preserva o checkpoint inicial que originou a spec viva. O estado atual consolidado está nas Seções 2, 4, 8, 10, 11 e 15.

### Checkpoint 000 — Estado inicial documentado após Semana 1

- **Data de criação:** 2026-05-19
- **Branch atual:** `docs/intial-spec`
- **Último commit relevante:** `eecd2e8 — feat: create initial repository`
- **Responsável pela criação do checkpoint:** Julio Cezar (com apoio da sessão SDD)
- **Semana do cronograma:** Final da Semana 1 / início da Semana 2

#### Resumo técnico do estado do repositório

Existe um monorepo TypeScript funcional com API NestJS + Web React, infra Docker (Postgres, Redis, 2 instâncias da API atrás de um Nginx round-robin), Prisma como ORM, BullMQ para fila de corridas (entrada e saída), Swagger em `/docs`, logging estruturado JSON via Pino, endpoint `/health` com sinais reais (drivers disponíveis, tamanho das filas) e `/metrics` Prometheus com gauges custom **declarados mas não atualizados**. O front é uma SPA de tela única com formulário de solicitação, polling de status, transparência de delegação textual e botões manuais para avançar a state machine.

#### Funcionalidades detectadas

- State machine de corrida com transições explícitas e validadas por testes Vitest.
- Política de overflow com três critérios (drivers=0, fila ≥ `maxPendingRides=5`, latência ≥ `degradedAverageLatencyMs=1000`).
- Delegação de saída: marca `DELEGATED_OUT`, registra `DelegationAttempt(PENDING)`, enfileira `ride-outbound`.
- Delegação de entrada: cria ride com `delegatedFromService`, enfileira em `ride-inbound`, processor consome e tenta matching local.
- Compensação de falha de delegação que zera `delegatedToService` e volta status para `REQUESTED`.
- CRUD de motoristas, passageiros e corridas via REST documentado em Swagger.
- Eventos de corrida persistidos com `serviceOrigin` e campo `logicalTimestamp` (string) já reservado no schema.
- Health endpoint compondo status `UP`/`DEGRADED`/`DOWN` baseado em drivers e fila.
- LB Nginx round-robin entre `api-1` e `api-2`, ambos com healthcheck no compose.
- CI roda build, test e typecheck no GitHub Actions.

#### Decisões detectadas (mais detalhes na Seção 6)

- Mecanismos de SD são **consumidos do Core, não reimplementados localmente** (`docs/architecture.md:3`). **Em conflito com o enunciado oficial.**
- Persistência via Prisma/Postgres para "tornar tabelas explícitas em demos" (`docs/decisions.md`).
- Fila em Redis/BullMQ com job carregando apenas `rideId`/metadata (durabilidade no DB).
- Core atrás de `CoreClientService` para isolar o protocolo final do domínio.
- Front-end usa indicador de progresso e ETA, não mapa real, na v1 — para evitar tokens externos.

#### Pendências críticas

1. **Resolver a divergência de escopo dos mecanismos de SD** (Seção 12 do `PROJECT_SPEC.md`). Bloqueia Reqs. 1, 3, 4 e parte do 2 e 5.
2. **Adicionar testes para `RidesService`** — caminhos críticos (overflow, compensação, delegação de entrada) sem cobertura.
3. **Validar manualmente observabilidade/fila sob carga real** — gauges, worker outbound e latência já foram implementados nos Checkpoints 001/002, mas ainda precisam de exercício de stress.

#### Riscos abertos

- Spec do Core não publicada → bloqueia Reqs. 1, 3, 4 e parte de 2 e 5.
- Avaliador pode aplicar a régua do enunciado oficial em vez do cronograma do cliente, custando até 18 pontos.
- **SUPERSEDED após Checkpoint 005:** métricas de domínio/HTTP e dashboards locais da Semana 5 estão completos.
- **SUPERSEDED após Checkpoint 003:** `CoreClientService` era stubado neste checkpoint inicial; hoje chama o Core via HTTP real, com circuit breaker.

#### Próximas ações recomendadas (prioridade)

1. **Arthur Neto:** levar a divergência da Seção 12 do `PROJECT_SPEC.md` ao Core/professor e trazer decisão antes de 22/05.
2. **Luiz Davi:** usar o runbook para validar `/health`, `/metrics`, Prometheus e Grafana local com fluxo real de corrida/overflow.
3. **Hercules Oliveira:** cobrir `RidesService.requestRide`, `markForDelegation` e `compensateDelegationFailure` com testes Vitest tocando Prisma via mock ou banco em container.
4. **Julio Cezar:** decidir se vai conectar ao WebSocket gateway ou manter polling explícito, e documentar a escolha aqui (vai aparecer no `decisions.md` também).

#### Arquivos relevantes analisados

- `SIN142_Projeto1_2026_1.md` (raiz `SI/SD/`) — enunciado oficial.
- `README.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/runbook.md`, `docs/client.md`, `docs/CONTRIBUTIONS.md`.
- `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.env.example`.
- `apps/api/package.json`, `apps/api/Dockerfile`, `apps/api/prisma/schema.prisma`, `apps/api/src/main.ts`, `apps/api/src/app.module.ts`.
- `apps/api/src/common/logging/structured-logger.service.ts`.
- `apps/api/src/modules/rides/{rides.controller.ts, rides.service.ts, ride-state.ts, ride-state.spec.ts, overflow-policy.ts, inbound-ride.processor.ts}`.
- `apps/api/src/modules/{drivers, passengers, queues, core-client, delegation, health, observability, realtime}` (controladores, serviços e módulos principais).
- `apps/web/package.json`, `apps/web/src/{App.tsx, api.ts}`.
- `packages/shared/src/index.ts`, `packages/config/src/index.ts`.
- `infra/compose/docker-compose.yml`, `infra/docker/nginx/nginx.conf`.
- `.github/workflows/ci.yml`.

---

## 6. Decisões arquiteturais atuais

> Tabela viva. Atualizar a cada nova decisão. Decisões antigas que foram revertidas devem ficar como `SUPERSEDED` e linkar para a substituta.

| #   | Decisão                                                                                                                                                                              | Justificativa                                                                                                                                                                                        | Impacto                                                                                                                                         | Risco                                                                                                                                                                        | Status                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| D1  | Monorepo pnpm + Turborepo                                                                                                                                                            | "Mantém o projeto acadêmico compreensível e ainda permite builds independentes" (`docs/decisions.md:3-5`)                                                                                            | Build/test/typecheck unificados via Turbo; compartilhamento de tipos sem duplicação                                                             | Curva de aprendizado pnpm/workspaces para quem não conhece                                                                                                                   | `DONE`                                  |
| D2  | Persistência Prisma + Postgres                                                                                                                                                       | "Tabelas explícitas para inspeção em demo" (`docs/decisions.md:11-13`)                                                                                                                               | Demonstrar eventos e estado durante apresentação é trivial via `psql`                                                                           | `db:push` sem migrations versionadas dificulta evolução em equipe; migrar para `db:migrate` antes da Semana 5                                                                | `DONE` (sem migrations)                 |
| D3  | Fila Redis + BullMQ, job carrega apenas `rideId`                                                                                                                                     | "Dado durável fica em PostgreSQL" (`docs/decisions.md:7-9`)                                                                                                                                          | Workers idempotentes; fila funciona como sinal, não como storage                                                                                | BullMQ adiciona dependência operacional do Redis                                                                                                                             | `DONE`                                  |
| D4  | `CoreClientService` como boundary do protocolo Core                                                                                                                                  | "`/core/*` provisório pode mudar quando o contrato real chegar sem espalhar pelo domínio" (`docs/decisions.md:15-17`)                                                                                | Domínio (`RidesService`) isolado de mudança de protocolo; hoje registra grupo, pede leilão, adquire/libera lock e notifica status via HTTP real | Contrato final do Core ainda pode mudar payloads/rotas; métodos legados (`requestDelegation`, `registerProposal`) continuam só para compatibilidade/admin                    | `DONE`                                  |
| D5  | Nginx round-robin como LB com 2 instâncias da API                                                                                                                                    | Atende item explícito do cronograma da Semana 2                                                                                                                                                      | Atende Req. de "Core enxerga apenas o LB"; permite stress test entre instâncias                                                                 | Round-robin não considera estado; **WS via LB sem sticky** — com T-BE1 pronto, T-FE8 deve conectar direto à instância (`:3000`) ou configurar `ip_hash` no Nginx para a demo | `DONE`                                  |
| D6  | Front-end RideBridge com mapa Mapbox GL via `react-map-gl` v8 (migração de Leaflet/OSM em 2026-06-16)                                                                                | Mapbox GL oferece melhor suporte a roteamento OSRM e geocodificação Nominatim; token configurável via `VITE_MAPBOX_TOKEN` (sem token renderiza modo degradado honesto)                               | Cumpre T5 com mapa real, pinos/rota OSRM, status e federação visível                                                                            | GPS do motorista segue `[SIM]`                                                                                                                                               | `DONE`                                  |
| D14 | Geocodificação via Nominatim + roteamento OSRM (open-source)                                                                                                                         | Alternativa sem custo a Google Maps/Mapbox Directions; `lib/geocode.ts` e `lib/osrm.ts`                                                                                                              | Campos de endereço com autocomplete real; rotas em `RideMap` seguem ruas reais (não linha reta)                                                 | Latência Nominatim pode variar; endereços fora do Brasil podem não ser encontrados                                                                                           | `DONE`                                  |
| D7  | Mecanismos de SD são responsabilidade do Core                                                                                                                                        | "Locks, saga, circuit breaker, consenso, relógios lógicos são consumidos via Core" (`docs/architecture.md:3`)                                                                                        | Reduz drasticamente escopo do cliente                                                                                                           | **Em conflito com enunciado oficial Seção 6** — pode custar 18 pontos. Ver [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §12.1                                                        | `NEEDS_VALIDATION`                      |
| D8  | Política de overflow com 3 critérios (drivers, fila, latência)                                                                                                                       | `apps/api/src/modules/rides/overflow-policy.ts` + `OVERFLOW_THRESHOLDS` em `@ridefleet/config`. Ver justificativa em [decisions.md — Thresholds de Overflow](../decisions.md#thresholds-de-overflow) | Determinística, configurável e testada; latência média agora vem do interceptor HTTP                                                            | Validar em stress test real antes da apresentação                                                                                                                            | `DONE` (precisa validação manual)       |
| D9  | `RideEvent.serviceOrigin` e `logicalTimestamp` (string) com Lamport local                                                                                                            | Req. 5 exige ordenação causal; LamportClockService já carimba eventos e atualiza com mensagens do Core                                                                                               | Timeline real em `/api/rides/:id/events`, ordenada numericamente por Lamport, alimenta o painel da Federação                                    | Correlação multi-serviço completa ainda depende do formato/endpoint oficial do Core                                                                                          | `DONE` local / `BLOCKED_BY_CORE` global |
| D10 | Logs estruturados pelo padrão definido em `docs/client.md` (`evento`, `corrida_id`, `servico_origem`, `estado_anterior`, `estado_novo`) + `correlation_id` por requisição (C-OBS-01) | Item explícito do cronograma Semana 2; `correlation_id` via `AsyncLocalStorage` + `CorrelationIdMiddleware` (header `X-Correlation-Id`)                                                              | Logs preparados para correlação com log causal do Core; `correlation_id` propagado ao Core em chamadas outbound                                 | Sem nível `DEBUG`                                                                                                                                                            | `DONE`                                  |
| D11 | Jobs BullMQ com 3 tentativas, backoff exponencial e retenção limitada                                                                                                                | Evita descarte imediato em falha transitória e impede acúmulo infinito de jobs antigos                                                                                                               | `ride-inbound` e `ride-outbound` passam a ter política básica de reprocessamento/descarte                                                       | Ainda falta teste automatizado e ajuste fino com carga real                                                                                                                  | `DONE` (precisa validação manual)       |
| D12 | Observabilidade local com Prometheus + Grafana provisionados no compose                                                                                                              | Permite testar Semana 2 sem depender da stack oficial do Core                                                                                                                                        | Dashboard local mostra health, filas, latência, runtime Node, targets e alertas; Prometheus carrega recording rules e alertas básicos           | Não substitui Grafana/Alertmanager oficial do Core; logs continuam via stdout/Docker, não Loki                                                                               | `DONE`                                  |
| D13 | Identidade externa do grupo parametrizada (`group-17`)                                                                                                                               | Core precisa registrar grupo real, nome, contato e URL pública                                                                                                                                       | `.env.example`, `@ridefleet/config` e Compose anunciam `SERVICE_ID`, `SERVICE_NAME`, `SERVICE_CONTACT_EMAIL` e `PUBLIC_SERVICE_URL`             | `PUBLIC_SERVICE_URL` precisa bater com IP/porta da rede de integração real no dia da demo                                                                                    | `DONE` / `NEEDS_VALIDATION` em campo    |
| D15 | Deploy "automatizado" = build CI sem push para registry (M11 / T2)                                                                                                                   | Core não define ambiente de destino; sem servidor provisionado, o deploy não tem destino natural além do Compose local                                                                               | CI faz `pnpm build` + E2E em container com Postgres/Redis reais, provando que o artefato é deployável                                           | Não há `docker push` para registry neste ciclo; para uma edição futura adicionaríamos job condicional à `main`. Justificativa formal em `docs/decisions.md`                  | `DONE` (formal)                         |

---

## 7. Status dos módulos do back-end

> Para cada módulo, função, arquivos principais, o que já faz, o que falta e relação com requisitos.

### 7.1 `rides`

- **Função:** núcleo do domínio — solicita, encaminha, transita e completa corridas.
- **Arquivos:** `apps/api/src/modules/rides/{rides.controller.ts, rides.service.ts, ride-state.ts, ride-state.spec.ts, overflow-policy.ts, inbound-ride.processor.ts, outbound-ride.processor.ts, rides.module.ts}`.
- **O que já faz:** criação de ride, decisão de overflow, matching local (driver disponível mais antigo), transições com validação por state machine, compensação ao falhar delegação, processor consumindo `ride-inbound`, processor consumindo `ride-outbound` e chamando `CoreClientService.requestAuction`. **(T-BE2, DONE)** `cancelRide(id, reason?)` + `POST /api/rides/:id/cancel`: cancela estados não-terminais de **posse local** (`REQUESTED/MATCHED/CONFIRMED/IN_TRANSIT`), libera motorista e, se a corrida foi delegada para nós, notifica o Core como `cancelled` e chama `releaseLock`. **(T-BE4, DONE)** `getRideEvents(id)` + `GET /api/rides/:id/events`: expõe log causal ordenado numericamente por Lamport. **(T-BE3, DONE)** `etaMinutes` é calculado no match local por heurística haversine / 30 km/h, com fallback 8 min quando faltam coordenadas. **(T-BE5, DONE)** counters Prometheus de fluxo local/delegado e agregado DB em `GET /api/rides/stats`. **Integração Semana 5:** `receiveDelegatedRide` valida `rideUuid`/`passengerId`, cria passageiro delegado se necessário, normaliza payloads do Core (`street/number/city/state` ou `lat/lng`) para `GeoPoint` local e devolve rides normalizadas em `findAll`/`findById`.
- **O que ainda falta:** testes diretos de `RidesService` com Prisma mock/container; validar idempotência e reprocessamento com Core real/parceiro real; definir se corridas delegadas receberão ETA do Core.
- **Relação com requisitos:** REQ 2 (Saga light — state machine + compensação), parte de REQ 5 (campo `logicalTimestamp` reservado), Semana 1 inteira, Semana 3 (delegação de entrada/saída).

### 7.2 `drivers`

- **Função:** CRUD de motoristas e gestão de disponibilidade.
- **Arquivos:** `apps/api/src/modules/drivers/{drivers.controller.ts, drivers.service.ts, drivers.module.ts}`.
- **O que já faz:** CRUD completo, `findAvailableDriver` (mais antigo `AVAILABLE` primeiro), `markBusy/markAvailable`, `countAvailableDrivers`.
- **O que falta:** endpoint para colocar motorista `OFFLINE` por iniciativa do próprio (saída de turno). Testes.
- **Relação com requisitos:** Semana 1 (gestão de motoristas).

### 7.3 `passengers`

- **Função:** criação e lookup de passageiros.
- **Arquivos:** `apps/api/src/modules/passengers/{passengers.controller.ts, passengers.service.ts, passengers.module.ts}`.
- **O que já faz:** create / find — usado pelo front para criar passageiro antes da corrida.
- **O que falta:** validação de telefone, histórico de corridas por passageiro (rota).
- **Relação com requisitos:** Semana 1 (gestão de passageiros).

### 7.4 `queues`

- **Função:** abstrair BullMQ + Redis para as filas `ride-inbound` e `ride-outbound`.
- **Arquivos:** `apps/api/src/modules/queues/{ride-queue.service.ts, queues.module.ts}`.
- **O que já faz:** publicar em entrada/saída, registrar processors de entrada e saída, contar jobs por fila, encerrar conexões no shutdown, configurar 3 tentativas com backoff exponencial e retenção limitada de jobs completos/falhos.
- **O que falta:** teste automatizado de retry/falha final; validar persistência e reprocessamento sob restart real.
- **Relação com requisitos:** Semana 2 (fila persistente entrada/saída).

### 7.5 `delegation`

- **Função:** endpoints de delegação `/rides/*` (entrada do leilão, assignment, status) que integram com o Core.
- **Arquivos:** `apps/api/src/modules/delegation/{delegation.controller.ts, delegation.module.ts}`.
- **O que já faz:** receber leilão de entrada (`POST /rides/incoming` — responde proposta **fixa** `eta 300/price 25` se houver motorista, 204 senão), registrar logs estruturados para leilão/proposta/assignment e receber assignment (`POST /rides/:rideUuid/assigned`). O assignment exige lock do Core antes de persistir; falha de lock retorna 409 sem criar corrida, e falha local após lock tenta liberá-lo.
- **Leitura (T-BE6):** o histórico **real** das nossas tentativas de delegação (`DelegationAttempt`) é exposto pelo módulo `federation` (`GET /api/federation/delegations`) — ver §7.12.
- **O que falta:** proposta de entrada **calculada** (hoje fixa) e propostas de parceiro/vencedor do leilão dependem do contrato do Core (`BLOCKED_BY_CORE`); validar payloads com zod/DTO.
- **Relação com requisitos:** Semana 3 (integração com o Core).

### 7.6 `core-client`

- **Função:** boundary única para chamar o Core (D4).
- **Arquivos:** `apps/api/src/modules/core-client/{core-client.service.ts, circuit-breaker.ts, circuit-breaker.spec.ts, lamport-clock.service.ts, core-client.module.ts}`.
- **O que já faz:** chamadas HTTP **reais** ao Core — registro, leilão, aquisição/liberação de lock e notificação de status. Todas usam `X-API-Key` quando autenticadas, circuit breaker e timeout real via `AbortSignal.timeout(CORE_HTTP_TIMEOUT_MS)`, default 5s. A suíte `core-client.contract.spec.ts` fixa rotas, métodos, headers e payloads consumidos.
- **O que falta:** alinhar formatos de resposta/erro e idempotência quando o contrato oficial do Core fechar; decidir se `toCoreLocation` deve aceitar payload sem `lat/lng`.
- **Relação com requisitos:** Semana 3 (consumir API do Core), **Req. 4 (circuit breaker se for do cliente) — DONE (T-BE6)**.

### 7.7 `observability`

- **Função:** expor `/metrics` Prometheus e alimentar sinais básicos de dashboard.
- **Arquivos:** `apps/api/src/modules/observability/{metrics.service.ts, metrics.controller.ts, http-latency.interceptor.ts, observability.module.ts}`, `infra/prometheus/*`, `infra/grafana/*`.
- **O que já faz:** registra métricas default, gauges de serviço/filas, counters de domínio, breaker, throughput HTTP e histogram de latência por método/rota/status. O interceptor usa templates de rota e registra corretamente exceções 4xx/5xx. Prometheus coleta as duas APIs separadamente e o Nginx exporter; possui 11 recording rules e 6 alertas. Grafana local possui 20 painéis da Semana 5.
- **O que falta:** somente integração no Grafana oficial do Core (`BLOCKED_BY_CORE`). Counters de domínio zeram no restart; a UI ao vivo usa o agregado persistido em `GET /api/rides/stats`.
- **Relação com requisitos:** Semana 2 (monitoramento/alertas locais) e Semana 5 (observabilidade — 3,0 pts).

### 7.8 `health`

- **Função:** snapshot de saúde para Docker e Core.
- **Arquivos:** `apps/api/src/modules/health/{health.controller.ts, health.service.ts, health.module.ts}`.
- **O que já faz:** retorna `availableDrivers`, `inboundQueueSize`, `outboundQueueSize`, `pendingRideQueueSize`, `recentAverageLatencyMs`; classifica `UP/DEGRADED`; atualiza gauges Prometheus de disponibilidade e filas.
- **O que falta:** classificar `DOWN` explicitamente e alinhar thresholds do health com os thresholds de overflow se o Core exigir consistência estrita.
- **Relação com requisitos:** Semana 2 (health check).

### 7.9 `realtime`

- **Função:** gateway WebSocket (Socket.IO) para empurrar atualizações de corrida.
- **Arquivos:** `apps/api/src/modules/realtime/{ride-status.gateway.ts, realtime.module.ts}`.
- **O que já faz (T-BE1, DONE):** `RideStatusGateway` com `emitRideUpdated(rideId, payload)` (emite `ride.updated` na sala `ride:${rideId}`) **e** handlers `@SubscribeMessage('ride.subscribe'|'ride.unsubscribe')` para o cliente entrar/sair da sala. `RealtimeModule` é importado em `RidesModule` e o gateway é **injetado em `RidesService`**, que faz broadcast do `Ride` completo (mesma forma do `GET /api/rides/:id`) após **cada transição** (`match/confirm/start/complete/delegated_out/delegated_in/compensate`). Broadcast é defensivo: falha de emit não quebra a transição HTTP.
- **Nota de tipagem:** `socket.io` é dependência apenas transitiva (via `@nestjs/platform-socket.io`), por isso o gateway usa **tipos estruturais** para `server`/cliente em vez de importar de `'socket.io'` (evita falha de resolução sob o pnpm estrito).
- **O que falta:** nada no caminho básico; para WS via `api-lb` ainda seria necessário configurar upgrade/sticky session. Hoje o front conecta direto à instância `:3000` e cai para polling se isso não estiver disponível.
- **Relação com requisitos:** Semana 4 (status em tempo real).

### 7.10 `common`

- **`common/prisma`** — `PrismaService` (cliente compartilhado); módulo.
- **`common/logging`** — `StructuredLogger` (pino) com campos padronizados.
- **`common/errors`** — `DomainError` (usada pela state machine).
- **`common/swagger`** — `api-models.ts` com classes DTO decoradas para Swagger.

### 7.11 Swagger

Configurado em `apps/api/src/main.ts:16-22`, exposto em `/docs`. Models em `apps/api/src/common/swagger/api-models.ts` (não inspecionado em detalhe; provavelmente espelha tipos de `@ridefleet/shared`).

### 7.12 `federation` (T-BE6)

- **Função:** superfície de **leitura** dos mecanismos de SD da Federação (§7.3–7.5), limitada ao que este nó (um _spoke_) pode expor honestamente — sem fabricar a visão global do Core/parceiros (§10.7).
- **Arquivos:** `apps/api/src/modules/federation/{federation.module.ts, federation.controller.ts, federation.service.ts}`.
- **O que já faz:** `GET /api/federation/delegations` → histórico **real** de `DelegationAttempt` (`DelegationAttemptView[]`: PENDING/SUBMITTED/FAILED + `targetService`/`failureReason`/`rideStatus`, mais recente primeiro); `GET /api/federation/breakers` → estado **real** do breaker client-side sobre o Core (`CircuitBreakerSnapshot[]`, delega ao `CoreClientService.getBreakerState()`). `PrismaService`/`MetricsService` são `@Global`, então só importa `CoreClientModule`.
- **O que falta (BLOCKED_BY_CORE):** **locks (§7.4)** não expostos (sem list/read no Core nem persistência local — `LocksTable` segue `[SIM]`); **propostas de parceiro/vencedor** do leilão (§7.3) são do Core.
- **Relação com requisitos:** §7.3 (leilão/consenso — fatia local), §7.5 / Req. 4 (circuit breaker), Semana 6 (resiliência/integração).

---

## 8. Status do front-end

| Item                               | Status                             | Observações                                                                                                                     |
| ---------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Shell roteado RideBridge           | `DONE`                             | `routes.tsx`, `AppShell`, header persistente, health-pill e `RideContext`                                                       |
| Solicitar corrida                  | `DONE`                             | `Request.tsx` + `RideMap` (Mapbox GL) + `AddressField` (Nominatim); exige passageiro e pinos A/B com coordenadas                |
| Status da corrida em tempo real    | `DONE`                             | `RideContext` assina `ride.updated`; `Track` desliga polling quando `connection === 'websocket'`                                |
| Indicação de delegação             | `DONE`                             | `DelegationBadge` na Track e `FleetTag` no Histórico; local/in/out com ícone + cor + texto                                      |
| Acompanhamento — mapa ou progresso | `DONE`                             | Mapa real + stepper + ETA; posição do motorista é `[SIM]` enquanto não há GPS backend                                           |
| Ações manuais/demo                 | `DONE`                             | Confirmar/Iniciar/Concluir/Cancelar reais; simulação visual de delegação segregada                                              |
| Histórico de corridas              | `DONE`                             | Filtros Todas/Locais/Delegadas, resumo e "Carregar mais"                                                                        |
| Painel Federação                   | `DONE` / `BLOCKED_BY_CORE` parcial | Saúde/frota/KPIs/timeline/delegações/breaker reais; locks e visão global de propostas/vencedor seguem `[SIM]`/`BLOCKED_BY_CORE` |
| Feedback de erro                   | `DONE`                             | `Skeleton`, `EmptyState`, `Toast`, retry em cards de federação e estados vazios por rota                                        |
| Qualidade visual / responsividade  | `DONE`                             | Validado em `ENTREGA_SEMANA4_FRONTEND.md` e `E2E_TEST_SPEC.md`; foco em desktop/projetor                                        |

**Limitações atuais conhecidas:**

- Não há autenticação (qualquer um pode criar passageiro e solicitar).
- Geocoding externo não existe; texto digitado vira rótulo, coordenadas vêm do mapa.
- Posição contínua do motorista é simulação visual; backend não emite GPS.
- Corridas delegadas ainda podem ficar sem ETA vindo do Core e usam fallback visual.
- Delegação de entrada real e visão global de leilão/locks dependem do Core/parceiros.

---

## 9. Status da integração com Core

### 9.1 Rotas de delegação expostas ao Core

`apps/api/src/modules/delegation/delegation.controller.ts` expõe rotas sem prefixo global `/api`:

| Verbo | Rota                        | Função                                                                                                                                                 |
| ----- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST  | `/rides/incoming`           | Recebe pedido de leilão do Core; responde proposta fixa `estimatedEta=300`, `estimatedPrice=25` quando há motorista disponível, ou `204` quando não há |
| POST  | `/rides/:rideUuid/assigned` | Core informa que vencemos; exige lock antes do upsert e retorna 409 se a posse não for confirmada                                                      |
| POST  | `/rides/proposal`           | Endpoint manual/admin para registrar proposta via método legado                                                                                        |
| POST  | `/rides/:id/status/notify`  | Endpoint manual/admin para notificar status ao Core                                                                                                    |

### 9.2 `CoreClientService`

**Faz chamadas HTTP reais** ao Core com `X-API-Key`, Lamport, circuit breaker e timeout configurável (`CORE_HTTP_TIMEOUT_MS`). O registro usa a identidade `group-17` e a URL pública do LB. `requestAuction` exige coordenadas válidas. A aquisição de lock retorna um booleano usado pelo callback de assignment, impedindo persistência sem posse confirmada.

### 9.3 Contratos existentes ou ausentes

- **Existentes (lado do cliente, especulativos/implementados):** `DelegatedRideDto`, `CoreDelegationProposal`, `CircuitBreakerSnapshot`, `DelegationAttemptView` em `packages/shared/src/index.ts`; payload de registro/leilão/lock em `CoreClientService`.
- **Ausentes:** definição oficial final do Core — schema fechado de payloads, headers (correlation id/idempotency key), códigos de erro, política de retry, listagem de locks e visibilidade global de propostas/vencedor.

### 9.4 Dependências para finalizar

- Spec da API do Core (texto + OpenAPI/protobuf/IDL conforme decisão Core).
- Confirmação do formato de `logicalTimestamp` com o Core. Localmente já usamos Lamport numérico persistido como string.
- Endpoint de auditoria do Core (Req. 5).
- Bundle oficial de testes de contrato do Core para complementar a suíte local já executada no CI.

### 9.5 O que Arthur Neto precisa validar

1. **Divergência de escopo dos mecanismos** (ver `PROJECT_SPEC.md` §12.1).
2. Formato e propagação de `logicalTimestamp`.
3. Confirmar com o Core se o timeout HTTP local de 5s e o `auctionTimeoutSeconds=10` do protocolo devem permanecer diferentes.
4. Estratégia de retry e idempotência (`Idempotency-Key` header? `rideUuid` suficiente?).
5. Como o Core notifica o cliente de **falhas em parceiros** (webhook? polling? evento via fila do Core?).

### 9.6 Riscos de quebra futura

- Mudanças de rota no Core (`/api/v1/groups/register`, `/api/v1/rides`, `/api/v1/locks/:id`, `/api/v1/rides/:id/status`) podem forçar refactor.
- Mudança de protocolo (REST → gRPC, p.ex.) quebra `core-client.service.ts` e `CoreClientModule`.
- Formato do `logicalTimestamp` ainda livre — qualquer formato escolhido vai afetar `RideEvent` e o endpoint de auditoria.

---

## 10. Status de observabilidade

| Item                                                                           | Status                   | Evidência                                                                                                    | Pendência                                                         |
| ------------------------------------------------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Endpoint `/health`                                                             | `DONE` (`UP`/`DEGRADED`) | `apps/api/src/modules/health/{health.controller.ts, health.service.ts}`                                      | Adicionar caminho `DOWN` real                                     |
| Endpoint `/metrics`                                                            | `DONE`                   | `apps/api/src/modules/observability/{metrics.controller.ts, metrics.service.ts,http-latency.interceptor.ts}` | —                                                                 |
| Logs estruturados Pino JSON                                                    | `DONE`                   | `apps/api/src/common/logging/structured-logger.service.ts`                                                   | Adicionar `correlation_id`                                        |
| Eventos de corrida persistidos                                                 | `DONE`                   | `recordRideEvent`, `LamportClockService`, `GET /api/rides/:id/events`, `prisma/schema.prisma`                | Correlacionar com log causal multi-serviço do Core quando existir |
| Prometheus local                                                               | `DONE`                   | `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/ridefleet.yml`                                    | Alvos compose ficam `DOWN` no modo `pnpm dev`, esperado           |
| Dashboard Grafana local                                                        | `DONE` (20 painéis)      | `infra/grafana/dashboards/ridefleet-overview.json`                                                           | —                                                                 |
| Dashboards Grafana do Core                                                     | `BLOCKED_BY_CORE`        | —                                                                                                            | Aguardar configuração Core                                        |
| Alertas locais                                                                 | `DONE`                   | `infra/prometheus/rules/ridefleet.yml`                                                                       | Alertmanager/Grafana oficial depende do Core                      |
| Métricas-chave (rides, throughput, latência, status, filas, instâncias, Nginx) | `DONE`                   | Ver Seção 4, Semana 5                                                                                        | —                                                                 |

### 10.1 Semana 5 — checklist objetivo

Estado objetivo em 12/06/2026:

1. **Métricas HTTP:** `DONE`.
2. **Distribuição por instância e Nginx:** `DONE`.
3. **Dashboard Grafana local:** `DONE`.
4. **CI com lint, contratos e E2E:** `DONE` no código; execução completa do E2E depende de runner com Docker/services.
5. **Deploy automático:** `PENDING`, explicitamente fora do escopo desta correção.

---

## 11. Status de CI/CD

| Item                             | Status                                   | Evidência                                                  | Pendência                                   |
| -------------------------------- | ---------------------------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| Workflow de CI no GitHub Actions | `DONE`                                   | `.github/workflows/ci.yml`                                 | —                                           |
| Build via Turbo                  | `DONE`                                   | `pnpm build` no workflow                                   | —                                           |
| Testes Vitest                    | `DONE`                                   | API: 56 testes; Web: 23 testes (`pnpm test` em 2026-06-12) | Aumentar cobertura direta de `RidesService` |
| Typecheck                        | `DONE`                                   | `pnpm typecheck` no workflow                               | —                                           |
| Lint                             | `DONE`                                   | Job `lint` em `.github/workflows/ci.yml`                   | —                                           |
| Testes de integração (DB/Redis)  | `DONE` no workflow                       | Services PostgreSQL/Redis + `db:push` + API + E2E          | Validar uma execução remota do Actions      |
| Testes de contrato do Core       | `DONE` local / `BLOCKED_BY_CORE` oficial | `test:contract` no workflow                                | Adicionar bundle oficial quando publicado   |
| Deploy automatizado              | `PENDING`                                | —                                                          | Decidir alvo (GitHub Pages? Registry? VM?)  |
| Verificação `prettier --check`   | `PENDING`                                | `format` existe no `package.json:12`, não rodado em CI     | Adicionar step opcional                     |

---

## 12. Critérios de aceite do estado atual

Critérios da própria criação desta documentação SDD (não dos requisitos do projeto).

- [x] O repositório possui uma especificação oficial do projeto em `docs/specs/PROJECT_SPEC.md`.
- [x] O repositório possui uma especificação viva do estado atual em `docs/specs/IMPLEMENTATION_SPEC.md`.
- [x] A Semana 1 está documentada com status real, com evidência em arquivos (Seção 4 deste documento).
- [x] A divergência entre o enunciado oficial e `docs/client.md` está registrada (PROJECT_SPEC §12.1; D7 da Seção 6).
- [x] Os 4 responsáveis do grupo estão mapeados com áreas concretas (Seção 14).
- [x] Há pelo menos 5 pendências críticas listadas com responsável sugerido e critério de aceite (Seção 15).
- [x] Existe um template reutilizável de checkpoint em `docs/specs/CHECKPOINT_TEMPLATE.md`.

---

## 13. Próximos checkpoints

> Use [`CHECKPOINT_TEMPLATE.md`](CHECKPOINT_TEMPLATE.md) ao registrar cada checkpoint novo. Mantenha em ordem cronológica decrescente abaixo desta linha (mais recente no topo).

### Checkpoint 011 — T-CORE-51 DONE: 18/18 arquivos verdes em CI (PR #13 mergeado)

- **Data:** 2026-06-20
- **Responsável:** Julio Cezar
- **Branch:** `feat/core-integration-tests` → mergeado na `main` via PR #13 (2026-06-20T17:55Z).
- **Contexto:** Fechar T-CORE-51: primeiro `green` real do job de integração no GitHub Actions.

**O que foi entregue:**

- **Run `27878546471` (13m34s) → ✅ verde:** 18/18 arquivos de integração passaram (8 contrato + 10 federação) em CI.
- **Fixes de race com `auction_worker`** (URLs fictícias → connection refused instantâneo → worker fecha leilão em <100ms e deleta o lock):
  - `core-helpers.ts`: `waitForAuctionDone(session, rideUuid)` — polling de `/status` até `state !== 'request'`.
  - `contract-locks.int-spec.ts`: aguarda fechamento antes de `A.acquireLock` no teste de 403 (sem espera: worker deletava o lock → `B.releaseLock` retornava 404).
  - `mutex-locks-30.int-spec.ts`: `freshHeldRide()` agora chama `waitForAuctionDone` + `owner.acquireLock` após o fechamento para lock estável.
  - `contract-transitions.int-spec.ts`: assert `updatedAt >= updatedAtAfterFirst` (Core retorna estado ATUAL; `auction_worker` aciona `onupdate` concorrentemente).
  - `idempotency-42.int-spec.ts`: 3 asserts de `logicalTimestamp` e 2 de `updatedAt` relaxados para `toBeGreaterThanOrEqual` / `>=` (`auction_worker` chama `lamport_clock.tick()` → `core_logical_ts` avança; replay retorna estado ATUAL).
- **PR #13 mergeado** na main. `core-infra/app/` segue bundled (temporário — remover antes de produção).
- **CORE_INTEGRATION_TEST_SPEC.md §10** row 51 atualizado para `DONE`.

**Impacto — No Core:** nenhum (imutável). **No back-end:** nenhuma mudança de produção. **CI:** job `integration.yml` verde e funcionando como nightly + manual.

**Pendências:** remover `core-infra/app/` antes da entrega final de produção. GAP-5/front-end = follow-up FRONTEND_SPEC.

### Checkpoint 010 — Fases 3, 4 e 5: mecanismos SD + resiliência/caos/carga + observabilidade/CI

- **Data:** 2026-06-20
- **Responsável:** Julio Cezar (sessão SDD — modelo HÍBRIDO: condução firsthand sequencial + verificação adversarial)
- **Semana do cronograma:** Semana 6 (12/06–18/06) — Integração entre grupos + resiliência
- **Branch:** `feat/core-integration-tests`. **Fonte de verdade detalhada:** `CORE_INTEGRATION_TEST_SPEC.md` §10 (rows 30–34, 40–42, 50 `DONE`; 51 `PARTIAL`), §10.1 (achados firsthand de cada task).
- **Contexto:** Fechar as Fases 3 (mecanismos de SD via Core, REQ 1–5), 4 (resiliência/caos/carga, T4) e 5 (observabilidade + CI, T1/T2). Encerra a cobertura das 20 tasks T-CORE.

**O que foi entregue (DONE, firsthand, com hardening adversarial):**

- **Fase 3 (REQ 1–5):** `mutex-locks-30` (exclusão mútua sob concorrência real + achado de não-atomicidade de lock LIVRE do Core), `fed-compensation-31` (saga+compensação por lock expirado: `crash-after-win`→`lock_expired`→re-leilão→recuperação), `fed-auction-timeout-32` (parceiro `slow` cortado no timeout HTTP de scatter ~7s), `fed-breaker-33` (ciclo CLOSED→OPEN→HALF_OPEN→CLOSED do breaker do Core; threshold real=3, não 2), `fed-lamport-audit-34` (log causal entre 3 serviceId via `/audit`; fecha GAP-4).
- **Fase 4 (T4):** **`idempotency-42`** (`/assigned` duplicado→upsert por rideUuid; counter `delegated_in` +1/+0 = a real superfície do gate; PATCH replay dedup por `(serviceId,ts)` ignora `newState`), **`fed-chaos-40`** (Core fora→breaker do CLIENTE abre em fc=5→corridas compensam FAILED sem perda/crash→Core volta→recupera; orquestra `docker stop/start ridefleet-core` com `finally` que re-sobe o Core incondicionalmente), **`fed-load-41`** (100 concorrentes→sem perda/duplicação no ingresso, Δcounter/Δstat=+100; drain SERIAL pelo concurrency=1).
- **Fase 5 (T1/T2):** **`fed-metrics-50`** (reconciliação: stat==counter no cliente; `rides_local_total{service=core}`≥K correlaciona com as delegações — NÃO `rides_delegated_total`, que é compensation-only; breaker coerente em 2 superfícies), **T-CORE-51 wiring** (`.github/workflows/integration.yml` nightly/manual + `scripts/ci-integration.sh`: por arquivo recria Core enxuto + flush BullMQ + mock no modo certo + coleta `/metrics`).
- **Arquivos novos:** `apps/api/test/integration/{mutex-locks-30,fed-compensation-31,fed-auction-timeout-32,fed-breaker-33,fed-lamport-audit-34,idempotency-42,fed-chaos-40,fed-load-41,fed-metrics-50}.int-spec.ts`, `.github/workflows/integration.yml`, `scripts/ci-integration.sh`. **Alterados:** `CORE_INTEGRATION_TEST_SPEC.md` (§10/§10.1), `docs/runbook.md` (§"CI de integração"), `apps/api/src/modules/core-client/core-client.contract.spec.ts` (parte-b do T-CORE-33). (Sem mudança de produção — Core intocado; os 4 fixes de GAP seguem em branches próprias.)

**Achados firsthand que corrigem premissas (em §10.1):** breaker do Core trip = `counter>2` (3 falhas, não 2); `compensation_triggered` é RabbitMQ (não `/audit`); o worker de saída é SERIAL (concurrency=1 default) → carga é bounded; **counters do Core são labeled `service` — `rides_local_total` = corridas aceitas (counterpart de delegação), `rides_delegated_total` = SÓ compensação/re-leilão**; `docker stop/start` do Core preserva o DB (apiKeys válidas).

**Verificação adversarial:** T-CORE-42 revisada por sub-agent cético (achou H1: o gate de idempotência só é visível no counter `/metrics`, não no `/api/rides/stats` DB-derived → corrigido). **O general-purpose sub-agent MISFIROU 2× depois** (0 tool uses, retorno inválido) → 40/41/50 receberam **auto-review adversarial rigoroso** (causação via `history` do breaker + `finally` incondicional na 40; deltas+escopo-por-passageiro na 41; `≥K` em counter global na 50).

**Resultado dos testes:** cada arquivo `PASS` isolado em Core enxuto (40 ~53s, 41 ~48s, 42 ~12s, 50 ~5s; 30–34 conforme §10). Suíte inteira NÃO roda junta de propósito (contrato satura o scatter — ENV-3; o `ci-integration.sh` recria o Core por arquivo).

**Impacto — No Core:** nenhum (intocado; só recriado pelo lifecycle). **No back-end:** nenhuma mudança de produção. **CI:** novo workflow de integração nightly/manual (não-gate).

**Pendências:** **T-CORE-51 `green-on-Actions`** depende de (1) merge dos PRs de GAP na main (a imagem precisa dos fixes), (2) secret `CORE_REPO_TOKEN` (Core é de outro owner), (3) um run disparado. **4 PRs de fix prontos p/ abrir** (gap-1/2/3/4, locais/sem push). GAP-5 a decidir (mock-partner já cobre a variação). Render do painel `/audit` no front = follow-up FRONTEND_SPEC.

**Próximo passo:** abrir os 4 PRs de GAP quando o usuário pedir; após o merge, trocar `image:`→`build:` no overlay e disparar o workflow de integração p/ a 1ª execução verde no Actions (fecha T-CORE-51).

### Checkpoint 009 — T-CORE-22/23: determinismo do leilão + sem-propostas→compensação (fim da Fase 2)

- **Data:** 2026-06-19
- **Responsável:** Julio Cezar (sessão SDD / dynamic workflow de sub-agents + verificação adversarial firsthand)
- **Semana do cronograma:** Semana 6 (12/06–18/06) — Integração entre grupos + resiliência
- **Branch:** `feat/core-integration-tests`. **Fonte de verdade detalhada:** `CORE_INTEGRATION_TEST_SPEC.md` §10 (rows T-CORE-22 e 23 `DONE`), §10.1 (achados firsthand T-CORE-22/23).
- **Contexto:** Fechar os dois cenários adversariais da Fase 2 que dependem do **mock-partner configurável** (não da 2ª instância sozinha): seleção determinística de vencedor (T-CORE-22, REQ 3) e cancelamento-sem-propostas com compensação local (T-CORE-23, REQ 2/T4). Encerra a **Fase 2 (federação E2E)** — 20, 21, 22, 23 todos `DONE`.

**O que foi entregue (DONE, red→green, verificado firsthand):**

- **`apps/api/test/integration/fed-auction-22.int-spec.ts`** — determinismo provado em **6 combinações verdes** (Core fresh por leilão). A regra **menor-preço → menor-ETA → groupId lexicográfico** é demonstrada como **experimento controlado** com pares-espelho que invertem só o campo decisivo (preço, ETA, groupId) com topologia constante → **descarta `responseTimeMs`** como explicação (em c2 e c3b o vencedor foi o **mais lento**; em c4↔c5 o vencedor VIRA com a ordem lexicográfica). Asserção dupla: regra recomputada sobre as propostas REAIS == `proposals.winner` + vencedor NOMEADO obrigatório (`AUCTION_EXPECT`).
- **`apps/api/test/integration/fed-compensation-23.int-spec.ts`** — **1/1 verde**: api-a delega → 0 propostas → Core `cancelled` (`/proposals status:no_proposals`, winner null, parceiros `passed`) → compensação local **`DELEGATED_OUT→FAILED`** (`delegatedToService` segue `core-pending`, evento `delegation_failed` 1×, **1 `DelegationAttempt` `SUBMITTED`/rideStatus `FAILED`** via `GET /api/federation/delegations`).
- **Arquivos alterados:** `docs/specs/CORE_INTEGRATION_TEST_SPEC.md` (§10/§10.1), `docs/specs/IMPLEMENTATION_SPEC.md` (este checkpoint). Novos: os 2 `*.int-spec.ts`. (Sem mudança de produção — Core intocado, fixes inalterados.)

**Verificação adversarial firsthand (Core v0.4.0 vivo):**

- **Sub-agent cético por arquivo** (review de falso-positivo). **T-CORE-22:** apontou o confound de latência no desempate (H1) → respondido com os pares-espelho; AUCTION_EXPECT obrigatório (H2); `accepted≥2` vira falha dura, não skip (H3); rejeição de preço/ETA não-finito (M1); ler `/proposals` após `match` (M2). **T-CORE-23:** re-verificar api-b com 0 AVAILABLE (H2); `status` exatamente `SUBMITTED` (M1); parceiros `passed` p/ distinguir de all-error (M2, já aplicado antes da review); `delegation_failed` exatamente 1× (H3); timeout 180s + dependência de `CORE_STATUS_POLL_ATTEMPTS=40` (M3).
- **Premissa da spec corrigida ao REAL:** `/proposals` de leilão sem propostas usa `status:"no_proposals"` (não `"closed"`) — o teste falhou primeiro nisso e foi ajustado ao Core vivo (princípio: asserir o REAL, não a premissa).

**Decisões / achados (replicados na §10.1):**

- **Core fresh por leilão** (lifecycle `down -v && up` do Core + `docker restart` de api-a/api-b p/ re-registrar — `apiKey` é em-memória, `onModuleInit` re-POSTa — + `--force-recreate mock-partner` com env do caso) elimina carry-over de breaker/lock-expirado entre combinações. `MOCK_GROUP_ID` permite variar a ordem lexicográfica (c5).
- T-CORE-22 origina via `CoreSession` (só importa a seleção); T-CORE-23 origina via **api-a** (fluxo de saída real) p/ exercitar o polling do GAP-2.

**Resultado dos testes:** Integração `PASS` (T-CORE-22 6/6 combinações; T-CORE-23 1/1). Não rodei a suíte de contrato inteira de propósito (usa `uniqueGroupId` → poluiria o scatter — ENV-3).

**Impacto — No Core:** Nenhum (intocado; só recriado pelo lifecycle). **No back-end:** nenhuma mudança de produção neste checkpoint; os 3 PRs de fix (GAP-1/2/3) seguem pendentes de abrir. **Observabilidade:** `/api/federation/delegations` confirmado como leitura honesta da tentativa de delegação (status PENDING/SUBMITTED/FAILED + rideStatus).

**Pendências:** Fase 3 (T-CORE-30..34 mecanismos SD; 34 fecha GAP-4 consumindo `/audit` no painel Federação), Fase 4 (40–42 resiliência/caos/carga), Fase 5 (50–51 métricas + CI). Abrir os 3 PRs de fix quando o usuário pedir. Decidir GAP-5.

**Riscos / atenção:** os `*.int-spec.ts` de federação DEVEM rodar isolados em Core enxuto (filtro `vitest run … <pattern>`; o `-- <path>` não filtra). T-CORE-23 depende do `CORE_STATUS_POLL_ATTEMPTS=40` do overlay (default do config = 15s não observaria o terminal a tempo).

**Próximo passo:** Fase 3 — T-CORE-30 (locks concorrentes/exclusão mútua, REQ 1), T-CORE-31 (saga+compensação por expiração de lock — usar mock `crash-after-win`), T-CORE-32 (leilão sob latência/timeout — mock `slow`), T-CORE-33 (circuit breaker do Core por grupo, REQ 4), T-CORE-34 (Lamport/log causal entre serviços + consumir `/audit` = fecha GAP-4).

### Checkpoint 008 — T-CORE-20: federação de SAÍDA E2E verde; GAP-1+GAP-2+GAP-3 exercitados ponta-a-ponta

- **Data:** 2026-06-18
- **Responsável:** Julio Cezar (sessão SDD / dynamic workflow de sub-agents + verificação adversarial firsthand)
- **Semana do cronograma:** Semana 6 (12/06–18/06) — Integração entre grupos + resiliência
- **Branch:** `feat/core-integration-tests`. **Fonte de verdade detalhada:** `CORE_INTEGRATION_TEST_SPEC.md` §10 (row T-CORE-20 `DONE`), §10.1 (achado firsthand T-CORE-20), §10.2 (validação conjunta dos 3 fixes).
- **Contexto:** Fechar a delegação de **SAÍDA** ponta-a-ponta (T-CORE-20), que exigia uma 2ª instância originadora (ENV-2) e os fixes GAP-1/GAP-2 ativos no originador. Era o passo que prova o GAP-2 (crítico) de verdade — origem aprende o vencedor e o desfecho.

**O que foi entregue (DONE, red→green, verificado firsthand):**

- **`apps/api/test/integration/fed-outbound-20.int-spec.ts`** — E2E de saída **1/1 verde, 2× consecutivo** (6.9s; e 5.5s num Core não-pristino → robusto). api-a (`group-17`, sem frota) delega → Core leiloa → **api-b (`group-17b`) vence e dirige a saga** → Core `complete`; api-a captura o vencedor (`delegatedToService`: `core-pending`→`group-17b`) e o desfecho (`ride_outbound_assigned`+`ride_outbound_completed`).
- **Overlay estendido** (`infra/compose/docker-compose.integration.yml`): adicionada a 2ª instância originadora `api-a`+`pg-a`+`redis-a` (host `:3200`, `CORE_STATUS_POLL_ATTEMPTS=40` → janela de polling ~60s). api-a e api-b passam a rodar de uma **imagem combinada `ridefleet-api-fixed:int`** = `main` + `fix/gap-1`+`fix/gap-2`+`fix/gap-3` (merge sem conflito num worktree), p/ exercitar os 3 fixes juntos. **Core intocado** (só recriado pelo ciclo de vida).
- **Arquivos alterados:** `infra/compose/docker-compose.integration.yml`, `docs/specs/CORE_INTEGRATION_TEST_SPEC.md` (§10/§10.1/§10.2), `docs/specs/IMPLEMENTATION_SPEC.md` (este checkpoint). Novo: `apps/api/test/integration/fed-outbound-20.int-spec.ts`.

**Verificação adversarial firsthand (Core v0.4.0 vivo):**

- `/status` da corrida: `state=complete`, `assignedServiceId=group-17b`. `/proposals`: `winner=group-17b` (api-b `accepted` price25/eta300; mock `passed`; observador morto `error`). `/audit`: `group-17(ride_created@4) → core(auction_closed@9) → group-17b(lock_acquired×2, state_transition×3)`, `logicalTimestamp` estritamente crescente; origem precede o vencedor.
- **Originador (api-a):** corrida local `DELEGATED_OUT` com `delegatedToService=group-17b`; timeline `ride_requested→ride_delegated_out→ride_outbound_dispatched→ride_outbound_assigned(ts11)→ride_outbound_completed(ts25)`.

**Decisões / achados (replicar na §10.1):**

- **Timing (refina FED-1):** run automatizado dirige a saga em segundos, DENTRO do lock de 60s (GAP-3) → sem `lock_expired`. Run pausado manualmente deixa o lock expirar → `lock_expired`→compensação→`cancelled`. O teste não pausa.
- **Correlação de saída:** id local da api-a ≠ `rideUuid` do Core; `GET /rides` é paginado e não ecoa `passengerId` → correlação por diff de snapshot de `rideUuid`. Originador é excluído do próprio leilão.

**Resultado dos testes:** Integração `PASS` (T-CORE-20 1/1, 2 execuções). Não rodei a suíte de contrato inteira de propósito (usa `uniqueGroupId` → poluiria o scatter — ENV-3).

**Impacto — No Core:** Nenhum (intocado; recriado pelo lifecycle). **No back-end:** os 3 PRs de fix (GAP-1/2/3) seguem pendentes de abrir (sem push); nenhum quebra contrato HTTP público. **Observabilidade:** confirma os eventos de timeline `ride_outbound_assigned`/`ride_outbound_completed` (GAP-2).

**Pendências:** T-CORE-22/23 (determinismo de leilão por preço/ETA com mock; sem-propostas→compensação), Fase 3 (30–34 mecanismos SD; T-CORE-34 fecha GAP-4), Fase 4 (40–42 resiliência/caos), Fase 5 (50–51 métricas + CI). Abrir os 3 PRs de fix quando o usuário pedir. Decidir GAP-5.

**Riscos / atenção:** A imagem `ridefleet-api-fixed:int` é temporária (fixes não mergeados); quando os PRs entrarem na `main`, trocar `image:` por `build:` no overlay. Re-rodar suítes de contrato re-polui o Core → recriar enxuto antes de federação.

**Próximo passo:** T-CORE-22 (mock com `PRICE/ETA` distintos → seleção determinística por menor-preço→ETA→groupId) e T-CORE-23 (todos passam → `cancelled` + compensação local), rodados isolados em Core enxuto.

### Checkpoint 007 — GAP-2 (crítico) fechado: rastreio de desfecho de corrida delegada de saída

- **Data:** 2026-06-18
- **Responsável:** Julio Cezar (sessão SDD / dynamic workflow de sub-agents)
- **Semana do cronograma:** Semana 6 (12/06–18/06) — Integração entre grupos + resiliência
- **Branch de fix:** `fix/gap-2-track-outcome` (`289059b`, em worktree isolado off `main`, **sem push**, pronto p/ PR). **Fonte de verdade detalhada:** `CORE_INTEGRATION_TEST_SPEC.md` §10.2 (linha GAP-2) + §10.1 (validação firsthand de `/status`).
- **Contexto:** GAP-2 era o pendente crítico — a corrida de SAÍDA marcava `delegatedToService:'core-pending'` e nunca consultava o Core, então a origem nunca sabia o vencedor nem o desfecho.

**O que foi entregue (DONE, red→green, verificado):**

- **Novo `CoreClientService.getRideStatus(uuid)`** — `GET /rides/{uuid}/status` no idioma existente (circuit breaker + `lamport.update`; `undefined` em falha/timeout/HTTP-erro).
- **`processOutboundRide` agora faz polling leve** do `/status` após o dispatch: grava o **vencedor real** (`assignedServiceId` → sai de `core-pending`); `complete` → evento de conclusão mantendo `DELEGATED_OUT` (custódia do parceiro); `cancelled`/`compensating` → `compensateDelegationFailure` (`DELEGATED_OUT→FAILED`, transição já legal). **Sem migração** (rideUuid usado no escopo do job). 2 envs novas em `@ridefleet/config`: `CORE_STATUS_POLL_ATTEMPTS`×`CORE_STATUS_POLL_INTERVAL_MS` (default 10×1500ms = 15s > auction 10s).
- **Testes:** contrato `getRideStatus` (2 casos) + **nova suíte `rides.service.spec.ts`** (vencedor / complete / cancelled→FAILED / breaker aberto não quebra o job) — antes inexistente p/ `RidesService`. **63/63 unit verdes, typecheck limpo.** Diff: 5 arq +400.

**Verificação adversarial firsthand (Core v0.4.0 vivo):** o shape de `/status` bate 1:1 com `CoreRideStatus`. Corrida-sonda (`gap2-probe`, auction 5s): `request`→ (sem propostas) →**`cancelled`**. Logo o caminho terminal `cancelled` é REAL → a branch de compensação está validada contra o Core, não só a spec. `assignedServiceId`/`complete` exigem proponente (driver semeado / `MOCK_MODE=accept`) = escopo do T-CORE-20.

**Decisão de domínio em aberto (registrada, não decidida):** promover `DELEGATED_OUT→COMPLETED` quando o Core reporta `complete` (hoje proibido em `ride-state.ts`). MVP mantém `DELEGATED_OUT` + evento de conclusão.

**Limite conhecido (follow-up):** o polling é janela limitada; conclusões muito posteriores não são capturadas — canal definitivo = evento RabbitMQ `ride_status_changed` (exchange `ridefleet.core.events`) ou persistir `coreRideUuid` + poller recorrente. Avaliar com T-CORE-20.

**Impacto — No Core:** Nenhum (intocado; só uma sonda transitória `gap2-probe`). **No back-end:** +1 PR pendente (agora 3: GAP-1/GAP-2/GAP-3); nenhum quebra contrato HTTP público. **Observabilidade:** novos eventos de timeline `ride_outbound_assigned`/`ride_outbound_completed`.

**Próximo passo:** **T-CORE-20** (saída E2E — exige 2ª instância originadora `api-a`; fecha GAP-1+GAP-2 ponta-a-ponta), recriando o Core enxuto antes (sobrou `fed-origin-a` morto). Depois T-CORE-22/23 e fases 3–5. Abrir os 3 PRs de fix quando o usuário pedir.

### Checkpoint 006 — Testes de integração com o Core (Semana 6): Fase 1 + fixes de GAP + 1º E2E de federação

- **Data:** 2026-06-17
- **Responsável:** Julio Cezar (com sessão SDD / dynamic workflow de sub-agents)
- **Semana do cronograma:** Semana 6 (12/06–18/06) — Integração entre grupos + resiliência
- **Branch:** `feat/core-integration-tests`. **Fonte de verdade detalhada:** `docs/specs/CORE_INTEGRATION_TEST_SPEC.md` §10 (status por task), §10.1 (achados de verificação adversarial), §10.2 (branches de fix de GAP).
- **Contexto:** Cobrir a única dimensão sem testes — a integração real com o Core (mediador). Core agora sobe localmente (Python/FastAPI v0.4.0). Executado como dynamic workflow delegando tasks `T-CORE-xx` a sub-agents, com verificação adversarial firsthand de cada achado.

**O que foi entregue (DONE, verificado):**

- **T-CORE-02:** 2ª instância live — `api-b` (group-17b) buildada/registrada no Core; overlay `infra/compose/docker-compose.integration.yml` + `infra/mock-partner/`. Core alcança api-b e mock no scatter.
- **Fase 1 (contrato) COMPLETA — T-CORE-10..15:** `apps/api/test/integration/{contract-register,contract-rides-auction,contract-locks,contract-transitions,contract-reads,contract-callbacks}.int-spec.ts`. **55 testes de integração verdes** (verificado rodando a suíte). Cada asserção reflete o comportamento REAL do Core (não a premissa da spec).
- **T-CORE-21 (federação ENTRADA E2E) — provado firsthand + codificado** (`fed-inbound-21.int-spec.ts`): com Core enxuto + mock=pass + motorista semeado na api-b, api-b VENCE o leilão (assigned=group-17b) e, ao simular o motorista (`POST /api/rides/:id/confirm|start|complete`), a saga chega a **`complete`** no Core; `/audit` mostra cadeia causal correta (origem precede vencedor, logicalTimestamp crescente). Exercita GAP-3. (Teste tem guards de precondição: pula limpo se Core poluído ou mock≠pass.)

**Fixes de conformidade (client-side, branches locais p/ PR separado — Core INTOCADO; sem trailer Co-Authored-By; ver §10.2):**

- **GAP-1** `fix/gap-1-passenger-name` (commit 9f9d0bd): `requestAuction` passa a enviar `passengerName` (de `Ride.passenger.name`; sem migração). Red→green; 57/57 unit.
- **GAP-3** `fix/gap-3-lock-ttl` (commit fd047e4): `acquireLock(rideUuid, ttlSeconds=30)` parametrizado; `/assigned` pede 60s (não encurta o lock do vencedor). Red→green; 57/57 unit.

**Achados de verificação adversarial (firsthand, registrados em CORE_INTEGRATION_TEST_SPEC §10.1):**

- **GAP-1 não é runtime-422:** Core v0.4.0 aceita `POST /rides` sem `passengerName` (→202), embora o openapi (`openapi.yaml:786`) o exija. É gap de **conformidade de contrato** (forward-compat com v0.4.1), não de runtime.
- **ENV-3:** ~42 grupos registrados já SATURAM o scatter do leilão (fica `open`/0 propostas). Federação exige Core enxuto + testes que reusem groupIds estáveis. A poluição vem dos nossos próprios fixtures (`uniqueGroupId`).
- **FED-1:** corrida delegada-de-ENTRADA **não é auto-dirigida** pela api-b (só adquire lock + persiste); sem ação do motorista o lock expira → Core compensa/cancela. Decisão de produto a discutir.

**Decisões tomadas (replicar na §6):**

- **D-Core-Imutável:** o Core é externo e imutável; só adaptamos o nosso cliente. Para limpar estado poluído do Core, vale apenas **recriar pelo ciclo de vida dele** (`down -v && up`), nunca mutar seu DB. Justificativa: é fonte de verdade compartilhada da federação. Status: DONE (aplicado em ENV-1).
- **D-Fix-Client-Side:** correções de GAP são sempre no nosso cliente, em PR próprio por GAP. Status: DONE p/ GAP-1/GAP-3.

**Resultado dos testes:** Integração `PASS` (55 verdes, suíte completa contra Core vivo). Unit (com fixes GAP) `PASS` (57/57). Pré-req p/ rodar: `pnpm --filter @ridefleet/config --filter @ridefleet/shared build` + `prisma generate`.

**Impacto — No Core:** Nenhum (intocado). **No back-end:** 2 PRs pendentes de abrir (GAP-1/GAP-3); nenhum quebra contrato HTTP público. **Na observabilidade:** Nenhum novo agora.

**Pendências novas (replicar na §15):** GAP-2 (crítico — consumir `/status` p/ rastrear desfecho de saída), GAP-4 (consumir `/audit` no painel Federação), GAP-5 (proposta fixa — avaliar se precisa fix); **T-CORE-20** (saída E2E — exige 2ª instância nossa, ver ENV-2), **T-CORE-22/23** (determinismo de leilão / compensação), **Fase 3** (30–34 mecanismos SD), **Fase 4** (40–42 resiliência), **Fase 5** (50–51 observabilidade/CI). Correção de runbook: filtro de arquivo único do vitest é `vitest run --config vitest.integration.config.ts <pattern>` (o `-- <path>` NÃO filtra → roda a suíte toda e polui o Core).

**Riscos / atenção:** Re-rodar a suíte de contrato (que usa `uniqueGroupId`) re-polui o Core → recriar enxuto antes de federação. Branches de fix ainda não deployados na imagem viva da api-b (TTL do lock segue 30s lá → dirigir saga rápido nos E2E até os fixes serem mergeados). Worktrees temporários em `.claude/worktrees/agent-*` podem ser removidos (`git worktree remove`) preservando os branches.

**Próximo passo:** Retomar pela §10 de `CORE_INTEGRATION_TEST_SPEC.md` (tasks `PENDING`): GAP-2 (crítico), depois T-CORE-20 (subir 2ª instância originadora) e o restante das fases 2–5, sempre com Core enxuto + IDs estáveis, checkpointando por fase.

**Notas para sessões futuras:** Antes de qualquer E2E de federação: (1) `cd ../ridefleet-core && docker compose -f infra/docker-compose.core.yml down -v && up -d`; (2) re-subir overlay (com `MOCK_MODE` conforme cenário); (3) rodar SÓ o arquivo alvo via pattern nu. api-b exposta no host em `:3100`; mock em `:8090`. Seed de motorista: `POST :3100/api/drivers {name,vehiclePlate}`. Id local da corrida na api-b === rideUuid do Core.

### Checkpoint 005 — Fechamento técnico da Semana 5 sem deploy

- **Data:** 2026-06-12
- **Responsável:** Codex + Hercules Oliveira
- **Semana do cronograma:** Semana 5 (05/06-11/06)
- **Contexto:** O CI já havia sido corrigido para iniciar a API antes dos E2E; restavam dashboard das novas métricas, prova de carga por instância, testes locais do contrato Core, timeout HTTP real e garantia de lock antes do aceite de assignment.
- **Alterações implementadas:** Prometheus passou a coletar `api-1` e `api-2` separadamente e o Nginx exporter, sem duplicar counters via LB; Grafana recebeu painéis de throughput, p95/p99, status HTTP, distribuição por instância, Nginx e corridas; CoreClient ganhou timeout configurável; assignment exige lock antes da persistência e libera o lock em falha local; CI executa `test:contract` e usa healthcheck HTTP estrito.
- **Testes adicionados:** contratos consumer/provider do Core (10 casos), exportação das métricas HTTP e comportamento do interceptor em sucesso/erro.
- **Validação:** `PASS` — build, lint e typecheck do monorepo; `PASS` — 79 testes (API 56, Web 23); `PASS` — parse do dashboard (20 IDs únicos); `PASS` — YAML e `docker compose config`.
- **Pendência intencional:** deploy automático, retirado do escopo por decisão do solicitante. O bundle oficial de contrato e o dashboard oficial continuam dependentes do Core, mas a suíte local e o dashboard local estão completos.
- **Próximo passo:** executar o workflow no GitHub Actions e realizar a sessão da Semana 6 com o Core/parceiros reais.

### Checkpoint 004 — Varredura Semana 5 e sincronização das specs

- **Data:** 2026-06-11
- **Responsável:** Codex + Hercules Oliveira
- **Semana do cronograma:** Semana 5 (05/06-11/06)
- **Contexto:** O código já continha a entrega de front-end, QA, identidade `group-17`, ajustes de CoreClient/delegação e fiação WebSocket, mas partes das specs ainda descreviam o estado antigo (`App.tsx`, polling, `ridefleet-client`, Prometheus `:9090`, LB `:8080` no host).
- **Alterações implementadas:** `IMPLEMENTATION_SPEC.md` atualizado como fonte viva; `FRONTEND_SPEC.md` reconciliado com T-FE/T-BE atuais; relatório da Semana 4 corrigido para porta/identidade atuais; `runbook.md` e `README.md` sincronizados com Prometheus `:9091`, LB host `:8081` e Grafana `admin/123456`; Compose passou a usar `GF_SECURITY_ADMIN_PASSWORD=123456`.
- **Arquivos alterados:** `docs/specs/IMPLEMENTATION_SPEC.md`, `docs/specs/FRONTEND_SPEC.md`, `docs/specs/ENTREGA_SEMANA4_FRONTEND.md`, `docs/runbook.md`, `README.md`, `infra/compose/docker-compose.yml`.
- **Decisões tomadas:** manter `PROJECT_SPEC.md` e `docs/client.md` como referências oficiais/cronograma; documentar estado real no `IMPLEMENTATION_SPEC`; preservar logs históricos de E2E mesmo quando citam dados/portas antigas.
- **Testes executados:** `PASS` — `pnpm typecheck`; `PASS` — `pnpm test` (API 43 testes, Web 23 testes); `PASS` — `pnpm lint`; `PASS` — `docker compose -f infra/compose/docker-compose.yml config`.
- **Evidências:** status Git mostra apenas alterações esperadas; `docker compose config` confirma `api-lb` publicado em `8081`, Prometheus em `9091` e Grafana com senha inicial `123456`.
- **Pendências:** Semana 5 ainda precisa de histogram/throughput HTTP, distribuição de carga por instância, E2E no CI e definição de deploy automático.
- **Riscos:** Grafana guarda credencial em volume; se o volume antigo já existe com senha anterior, a variável `GF_SECURITY_ADMIN_PASSWORD` só vale para ambiente novo ou volume recriado.
- **Próximo passo:** implementar H6/H7 do mapa de pendências antes da integração da Semana 6.

### Checkpoint 003 — Integração com Core e Relógios de Lamport

- **Data:** 2026-06-02
- **Responsável:** Arthur Neto
- **Semana do cronograma:** Semana 4 (29/05-04/06)
- **Contexto:** Necessidade de sair dos stubs e realizar integração real com a API do Core para leilões, locks e ordenação causal.
- **Alterações implementadas:** Criado `LamportClockService` para ordenação causal; `CoreClientService` refatorado para usar `fetch` real; implementado registro automático do grupo no Core; implementada solicitação de leilão em `processOutboundRide`; implementada aquisição de lock no `DelegationController`; `RidesService` agora notifica o Core em cada mudança de estado de corridas delegadas.
- **Arquivos alterados:** `apps/api/src/modules/core-client/*`, `apps/api/src/modules/delegation/*`, `apps/api/src/modules/rides/rides.service.ts`, `infra/compose/docker-compose.yml`.
- **Decisões tomadas:** Usar HTTP/JSON para integração com Core; Relógio de Lamport persistido no log de eventos; Idempotência via `upsert` baseada no `rideUuid` do Core.
- **Testes executados:** `PASS` — build e typecheck; Validação manual de registros no log com timestamps lógicos incrementais.
- **Evidências:** Logs estruturados mostram `logicalTimestamp`; endpoints `/rides/incoming` e `/rides/:rideUuid/assigned` funcionais.
- **Pendências:** Testes de contrato do Core; dashboard oficial do Core.
- **Riscos:** Dependência de conectividade com a `CORE_BASE_URL` para o serviço subir (registro no `onModuleInit`).
- **Próximo passo:** Evoluir o front-end para mostrar os timestamps lógicos e status reais vindos do leilão.

### Checkpoint 002 — Observabilidade local Prometheus/Grafana

- **Data:** 2026-05-25
- **Responsável:** Hercules Oliveira (execução assistida)
- **Semana do cronograma:** Semana 2 (15/05-21/05)
- **Contexto:** O projeto já expunha `/metrics`, mas faltava uma stack local para visualizar gráficos e validar alertas sem depender do Core.
- **Alterações implementadas:** adicionados serviços `prometheus` e `grafana` ao compose; criado `infra/prometheus/prometheus.yml`; criadas 7 recording rules e 5 alertas em `infra/prometheus/rules/ridefleet.yml`; provisionado datasource Prometheus e dashboard Grafana `RideFleet Semana 2 - Observability`; atualizado `docs/runbook.md` com comandos de teste, links, queries e logs.
- **Arquivos alterados:** `infra/compose/docker-compose.yml`, `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/ridefleet.yml`, `infra/grafana/provisioning/datasources/prometheus.yml`, `infra/grafana/provisioning/dashboards/dashboards.yml`, `infra/grafana/dashboards/ridefleet-overview.json`, `README.md`, `docs/runbook.md`.
- **Decisões tomadas:** usar Prometheus local para métricas/alertas e Grafana local para visualização; manter logs estruturados via stdout/Docker por enquanto, sem Loki.
- **Testes executados:** `PASS` — `docker compose -f infra/compose/docker-compose.yml config`; `PASS` — `promtool check config`; `PASS` — parse JSON do dashboard; `PASS` — Prometheus carregou `ridefleet-recording-rules:7` e `ridefleet-alerts:5`.
- **Evidências:** Prometheus em `http://localhost:9091`; Grafana em `http://localhost:3001`; target `ridefleet-api-dev` fica `UP` quando a API roda via `pnpm dev`.
- **Pendências:** métricas de domínio da Semana 5 ainda faltam (`rides_total`, throughput, erros e histogram por rota/status); dashboard oficial do Core continua bloqueado.
- **Riscos:** target `ridefleet-api-compose` aparece `DOWN` no modo local sem `api-lb`; isso é esperado mas pode confundir na apresentação se não for explicado.
- **Próximo passo:** usar o runbook para gerar dados de health, filas e latência antes da demo; depois evoluir métricas de domínio na Semana 5.

### Checkpoint 001 — Observabilidade e worker de saída

- **Data:** 2026-05-21
- **Responsável:** Luiz Davi
- **Semana do cronograma:** Semana 2 (15/05-21/05)
- **Contexto:** Métricas Prometheus estavam expostas sem `.set()`, `/health` retornava latência fixa `0` e a fila `ride-outbound` não tinha consumidor.
- **Alterações implementadas:** criado interceptor HTTP para média móvel de latência; `/health` passou a retornar latência real e atualizar gauges Prometheus; `RidesService.requestRide` passou a usar a latência real no overflow; `ride-outbound` ganhou worker; jobs BullMQ agora têm tentativas, backoff e retenção; falha final no worker dispara compensação.
- **Arquivos alterados:** `apps/api/src/modules/observability/metrics.service.ts`, `apps/api/src/modules/observability/http-latency.interceptor.ts`, `apps/api/src/modules/observability/observability.module.ts`, `apps/api/src/modules/health/health.service.ts`, `apps/api/src/modules/queues/ride-queue.service.ts`, `apps/api/src/modules/rides/rides.service.ts`, `apps/api/src/modules/rides/outbound-ride.processor.ts`, `apps/api/src/modules/rides/rides.module.ts`.
- **Decisões tomadas:** usar média móvel em memória das últimas 100 requisições; configurar jobs BullMQ com 3 tentativas e backoff exponencial; manter integração com Core atrás de `CoreClientService`.
- **Testes executados:** `PASS` — `pnpm --filter @ridefleet/api typecheck` sem erros; `pnpm --filter @ridefleet/api test` com 1 arquivo e 5 testes passando.
- **Evidências:** `recentAverageLatencyMs` agora vem de `MetricsService`; gauges `ridefleet_service_available`, `ridefleet_inbound_queue_size`, `ridefleet_outbound_queue_size` são atualizados pelo `HealthService`; `OutboundRideProcessor` registra consumer de `ride-outbound`.
- **Pendências:** validação manual com Redis/Postgres; implementar counters/histograms de domínio continua pendência da Semana 5.
- **Riscos:** média em memória é por instância da API; em produção com 2 instâncias, cada uma expõe sua própria média.
- **Próximo passo:** subir compose local, criar corrida em overflow, verificar `/health`, `/metrics` e consumo da fila `ride-outbound`.

### Checkpoint N — Título (modelo de bloco)

- **Data:**
- **Responsável:**
- **Semana do cronograma:**
- **Contexto:**
- **Alterações implementadas:**
- **Arquivos alterados:**
- **Decisões tomadas:**
- **Testes executados:**
- **Evidências:**
- **Pendências:**
- **Riscos:**
- **Próximo passo:**

---

## 14. Responsabilidades por membro

| Área                                                                                                                             | Responsável primário  | Apoio                                              | Observações                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Core / Integração externa / Contrato Core / `core-client` / `delegation`                                                         | **Arthur Neto**       | Hercules (para validações de domínio na delegação) | Único representante no subgrupo Core. Responsável por trazer a decisão da divergência §12.1 do `PROJECT_SPEC.md`. |
| Domínio Rides (state machine, overflow, compensação) / Drivers / Passengers / Testes de domínio                                  | **Hercules Oliveira** | Luiz (integração com fila)                         | Backend 1. Tudo que envolve regra de negócio da corrida e dos atores.                                             |
| Fila (BullMQ) / Workers / Observabilidade (`/metrics`, gauges, counters) / Health (`/health`) / CI/CD / Infra Compose / Nginx LB | **Luiz Davi**         | Arthur (quando tocar Core)                         | Backend 2. Tudo que é infraestrutura distribuída do cliente (Semana 2 inteira é dele em primeira mão).            |
| Frontend (`apps/web`) / UX da delegação visível / mapas / WebSocket / telas de demo                                              | **Julio Cezar**       | Hercules (para entender estados)                   | Frontend. Responsável também por demos visuais na Semana 7.                                                       |

> Esta matriz é **sugestão inicial** baseada nos papéis informados; cada PR deve confirmar o responsável real. Não atribui contribuição artificial a ninguém — `docs/CONTRIBUTIONS.md` (a preencher) é a fonte final.

---

## 15. Mapa de pendências

Pendências priorizadas. Cada item tem **descrição**, **motivo**, **requisito relacionado**, **responsável sugerido** e **critério de aceite**.

### 15.1 Alta prioridade

| #   | Descrição                                                                                         | Motivo                                                                                                   | Requisito              | Responsável       | Critério de aceite                                                                         |
| --- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------- | ----------------- | ------------------------------------------------------------------------------------------ |
| H5  | Cobrir `RidesService.requestRide`, `markForDelegation` e `compensateDelegationFailure` com testes | Caminhos críticos sem rede de segurança; arguição individual da apresentação penaliza não saber explicar | Avaliação eixo E1 + I2 | Hercules Oliveira | Vitest com Prisma mock (ou banco em container) verde no CI; cobertura mínima dos 3 métodos |

### 15.2 Média prioridade

| #   | Descrição                                                | Motivo                                                                                    | Requisito                       | Responsável       | Critério de aceite                                                                                                   |
| --- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| M3  | Migrar `db:push` para `db:migrate` versionado            | Schema vai evoluir; sem migration vira artigo de fé                                       | Boa prática + Semana 5 (deploy) | Hercules Oliveira | Pelo menos 1 migration em `apps/api/prisma/migrations/`; CI roda `prisma migrate deploy` em job de integração futuro |
| M10 | Documentar em `decisions.md` thresholds atuais e por quê | `maxPendingRides=5` e `degradedAverageLatencyMs=1000` ainda não foram justificados em ata | Boa prática + arguição          | Luiz Davi         | Entrada nova em `docs/decisions.md` com valores e racional                                                           |
| M11 | Definir alvo de deploy automatizado                      | O CI existe, mas "deploy automático" segue sem destino real                               | T2 CI/CD                        | Todos / Luiz      | Decisão documentada e job de deploy condicional na `main` ou justificativa formal caso o Core aceite Compose manual  |

### 15.3 Baixa prioridade

| #   | Descrição                                                              | Motivo                                                      | Requisito       | Responsável       | Critério de aceite                                                                           |
| --- | ---------------------------------------------------------------------- | ----------------------------------------------------------- | --------------- | ----------------- | -------------------------------------------------------------------------------------------- |
| L2  | Substituir `as any` em `rides.service.ts` por tipos Prisma corretos    | Reduz risco de runtime bug                                  | —               | Hercules Oliveira | `as any` removido nos `data: {...}` do Prisma                                                |
| L3  | `correlation_id` global propagado nos logs                             | Facilita arguição/observabilidade fina                      | Req. T1         | Luiz Davi         | Middleware Nest adiciona `req.id`, `StructuredLogger` aceita campo                           |
| L4  | Tradução total de `docs/architecture.md` para PT-BR ou padronização EN | Mistura de idiomas no repo                                  | —               | Julio Cezar       | Doc consistente em um idioma                                                                 |
| L5  | ETA de corrida delegada vindo do Core                                  | Hoje corridas delegadas podem usar fallback visual de 8 min | T5 / Integração | Arthur + Julio    | Payload de assignment/status do Core traz ETA ou front explica ausência sem fallback ambíguo |

### 15.4 Bloqueado pelo Core

| #   | Descrição                                            | Bloqueio                                                             |
| --- | ---------------------------------------------------- | -------------------------------------------------------------------- |
| BC2 | Bundle oficial de testes de contrato do Core         | Bundle não disponível; a suíte consumer/provider local já roda no CI |
| BC3 | Dashboards Grafana oficiais do Core                  | Stack de observabilidade Core não disponível                         |
| BC6 | Sessão de integração com pelo menos 1 grupo parceiro | Cronograma da Semana 6                                               |

---

## 16. Como atualizar este arquivo

1. Toda feature nova **deve** atualizar a tabela de status da semana correspondente (Seção 4) **antes do merge**.
2. Toda decisão nova entra na Seção 6 com `Status` inicial — não sobrescrever decisões antigas, marcar `SUPERSEDED` e linkar a substituta.
3. Ao terminar um pedaço de trabalho relevante, abra um novo `## Checkpoint N` na Seção 13 usando o `CHECKPOINT_TEMPLATE.md`.
4. Quando uma pendência for resolvida, removê-la da Seção 15 e referenciar o checkpoint que a fechou.
5. Quando algo permanecer `NEEDS_VALIDATION` por mais de **7 dias corridos**, escalar via Arthur Neto.
