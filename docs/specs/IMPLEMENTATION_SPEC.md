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

| Status | Significado |
|--------|-------------|
| `DONE` | Implementado, testado, evidência clara no repo |
| `PARTIAL` | Existe esqueleto/parte mas falta complemento |
| `PENDING` | Ainda não começou |
| `BLOCKED_BY_CORE` | Depende de entrega/decisão do Core |
| `NEEDS_VALIDATION` | Existe interpretação, falta confirmar com Core/professor |

---

## 2. Estado atual do projeto

Snapshot atualizado em 11/06/2026, após a entrega do front-end da Semana 4, QA das fases front/back e varredura da Semana 5.

### 2.1 Stack confirmada

| Camada | Tecnologia | Evidência |
|--------|------------|-----------|
| Monorepo | pnpm 10.15.0 + Turborepo 2.5.x | `package.json:5`, `turbo.json`, `pnpm-workspace.yaml` |
| Linguagem | TypeScript 5.8 | `tsconfig.json`, `packages/tsconfig/*` |
| Backend | NestJS 11 | `apps/api/package.json:19-28` |
| ORM | Prisma 6.8 + PostgreSQL 16 | `apps/api/prisma/schema.prisma`, `infra/compose/docker-compose.yml:2` |
| Fila | BullMQ 5.53 + Redis 7 | `apps/api/src/modules/queues/ride-queue.service.ts`, `infra/compose/docker-compose.yml:18` |
| Frontend | React 19 + Vite 6 | `apps/web/package.json:13-20` |
| WebSocket | `@nestjs/platform-socket.io` + `socket.io-client` | `apps/api/src/modules/realtime/ride-status.gateway.ts`, `apps/web/src/lib/socket.ts` |
| Relógios Lógicos | Lamport Clock | `apps/api/src/modules/core-client/lamport-clock.service.ts` |
| Métricas | `prom-client` 15.1 | `apps/api/src/modules/observability/metrics.service.ts` |
| Prometheus local | `prom/prometheus:v2.55.1` | `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/ridefleet.yml` |
| Grafana local | `grafana/grafana:11.3.0` | `infra/grafana/provisioning/*`, `infra/grafana/dashboards/ridefleet-overview.json` |
| Logs | `pino` 9.7 | `apps/api/src/common/logging/structured-logger.service.ts` |
| Doc API | Swagger via `@nestjs/swagger` 11 | `apps/api/src/main.ts:16-22` |
| Validação env | `zod` (via `@ridefleet/config`) | `packages/config/src/index.ts` |
| Load balancer | Nginx 1.27-alpine (round-robin) | `infra/docker/nginx/nginx.conf` |
| CI | GitHub Actions (build/test/typecheck) | `.github/workflows/ci.yml` |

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
- **`apps/web`** — SPA React 19 com Vite 6, rotas reais (`/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao`), mapa Leaflet/OSM, WebSocket com fallback para polling e design system RideBridge.

### 2.4 Packages compartilhados

- **`@ridefleet/shared`** — enums (`RideStatus`, `DriverAvailability`, `ServiceHealthStatus`), tipos (`Ride`, `Driver`, `Passenger`, `RideEvent`), DTOs (`CreateRideDto`, `DelegatedRideDto`, `CoreDelegationProposal`) e `HealthResponse`. Reutilizado por API e Web.
- **`@ridefleet/config`** — `SERVICE_ID = 'group-17'`, `SERVICE_NAME = 'Grupo 17 - Sistemas Distribuídos'`, `SERVICE_CONTACT_EMAIL = 'grupo-17@ufv.br'`, `PUBLIC_SERVICE_URL`, `OVERFLOW_THRESHOLDS = { maxPendingRides: 5, degradedAverageLatencyMs: 1000 }`, `QUEUE_NAMES = { inbound: 'ride-inbound', outbound: 'ride-outbound' }`, e `parseEnv()` validando env com zod. O pacote também carrega `.env` da raiz/apps quando chamado com `process.env`, sem sobrescrever variáveis já definidas.
- **`@ridefleet/tsconfig`** — presets TS (`base`, `nest`, `react`).
- **`@ridefleet/eslint-config`** — preset compartilhado.

### 2.5 Infra Docker

- `postgres` 16-alpine — porta 5432, healthcheck `pg_isready`.
- `redis` 7-alpine — porta 6379, append-only on, healthcheck `redis-cli ping`.
- `api-1`, `api-2` — duas instâncias do back-end com mesma config, rodando `db:push && start`, healthcheck via `wget http://localhost:3000/health`.
- `api-lb` — Nginx round-robin entre `api-1:3000` e `api-2:3000`, exposto no host em `:8081` e acessível dentro da rede Docker como `api-lb:8080`.
- `prometheus` — coleta `/metrics` da API local (`host.docker.internal:3000`) e da API via compose (`api-lb:8080`, quando disponível), exposto no host em `:9091`.
- `grafana` — dashboard local provisionado automaticamente, exposto em `:3001` (`admin` / `123456` em ambiente novo).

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
- `/metrics` expõe gauges custom (`ridefleet_service_available`, `ridefleet_inbound_queue_size`, `ridefleet_outbound_queue_size`, `ridefleet_recent_average_latency_ms`), counters de domínio (`ridefleet_rides_total{type=local|delegated_out}`, `ridefleet_rides_delegated_in_total` — T-BE5) + métricas default do Node via `prom-client`. O agregado de domínio para a UI ao vivo (robusto a restart) sai em `GET /api/rides/stats`.
- Prometheus local coleta métricas e carrega 7 recording rules + 5 alertas; Grafana local provisiona o dashboard `RideFleet Semana 2 - Observability`.
- Logs estruturados via `StructuredLogger` (pino) com campos `evento`, `corrida_id`, `servico_origem`, `estado_anterior`, `estado_novo`, `motivo`.

### 2.9 CI

`.github/workflows/ci.yml`: setup pnpm 10.15 + Node 22, `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm test`, `pnpm typecheck`. **Sem job de deploy, sem teste de integração com Postgres/Redis, sem teste de contrato.**

### 2.10 Frontend

Front-end RideBridge em React 19 com:

- Shell roteado em `routes.tsx` e estado global em `RideContext` (`activeRide`, `rides`, `drivers`, `health`, `connection`).
- Tela **Solicitar** com mapa Leaflet/OpenStreetMap, pinos A/B, campos de endereço, passageiro/telefone e pré-aviso de delegação quando a frota está zerada/degradada.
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
        Grafana (:3001) ---> Dashboard Semana 2
```

### Validação item a item

| Item | Status | Onde verificar |
|------|--------|----------------|
| Monorepo pnpm + Turborepo | `DONE` | `package.json:5`, `pnpm-workspace.yaml`, `turbo.json` |
| API NestJS | `DONE` | `apps/api/src/app.module.ts`, `apps/api/src/main.ts` |
| Web React/Vite | `DONE` | `apps/web/src/routes.tsx`, `apps/web/src/pages/*`, `apps/web/vite.config.ts` |
| Prisma + PostgreSQL | `DONE` (sem migrations) | `apps/api/prisma/schema.prisma`, `infra/compose/docker-compose.yml:2` |
| Redis + BullMQ | `DONE` (inbound e outbound consumindo) | `apps/api/src/modules/queues/ride-queue.service.ts`, `apps/api/src/modules/rides/{inbound,outbound}-ride.processor.ts` |
| Nginx como LB | `DONE` (round-robin 2 instâncias) | `infra/docker/nginx/nginx.conf`, `infra/compose/docker-compose.yml:91-100` |
| Health check | `DONE` (latência, filas e service availability reais) | `apps/api/src/modules/health/health.service.ts` |
| Relógio de Lamport | `DONE` | `lamport-clock.service.ts`, `rides.service.ts` |
| Cliente Core HTTP | `DONE` | `core-client.service.ts` (chamadas REAIS) |
| Métricas Prometheus | `PARTIAL` (gauges, runtime e counters de domínio T-BE5 OK; falta histogram por rota/status e throughput) | `apps/api/src/modules/observability/metrics.service.ts`, `infra/prometheus/*` |
| Grafana local | `DONE` (dashboard Semana 2 provisionado) | `infra/grafana/dashboards/ridefleet-overview.json` |
| Logs estruturados Pino | `DONE` | `apps/api/src/common/logging/structured-logger.service.ts` |
| Swagger | `DONE` em `/docs` | `apps/api/src/main.ts:16-22` |
| Docker Compose | `DONE` (postgres + redis + api-1 + api-2 + api-lb) | `infra/compose/docker-compose.yml` |
| Pipeline GitHub Actions | `PARTIAL` (sem deploy, sem teste de contrato) | `.github/workflows/ci.yml` |

---

## 4. Mapeamento de requisitos por semana

Cobrindo o cronograma do cliente (`docs/client.md`).

### Semana 1 — 08/05 a 14/05 — Back-end do serviço de transporte

| Requisito esperado | Status | Evidência | Pendências | Responsável sugerido |
|--------------------|--------|-----------|------------|----------------------|
| Máquina de estados da corrida (`request → match → confirm → in_transit → complete`) | `DONE` | `apps/api/src/modules/rides/ride-state.ts`, `ride-state.spec.ts`, `cancel-delegation.e2e-spec.ts` | Cancelamento real já existe; validar cenários extremos com Core real | Hercules |
| Gestão de motoristas (CRUD, disponibilidade, atribuição) | `DONE` | `apps/api/src/modules/drivers/drivers.service.ts`, `drivers.controller.ts`, `apps/web/src/components/federation/FleetTable.tsx` | UI já alterna disponibilidade; faltam testes de service/controller | Hercules |
| Gestão de passageiros (criar, lookup) | `DONE` | `apps/api/src/modules/passengers/passengers.service.ts`, `passengers.controller.ts` | — | Hercules |
| Pool de corridas (fila local pendente) | `DONE` | `RidesService.countPendingRides`, `RideQueueService`, `InboundRideProcessor`, `OutboundRideProcessor` | Pool de `REQUESTED` fica no DB; filas BullMQ fazem buffer de entrada/saída | Luiz |
| Política de overflow | `DONE` (3 critérios: drivers=0, fila ≥ `maxPendingRides`, latência ≥ `degradedAverageLatencyMs`) | `apps/api/src/modules/rides/overflow-policy.ts`, `packages/config/src/index.ts:5-8`, `MetricsService.getRecentAverageLatencyMs()` | Validar thresholds com stress real | Luiz |
| Testes unitários no CI | `PARTIAL` (cobertura cresceu, mas service/domain ainda não está completa) | `ride-state.spec.ts`, `eta.spec.ts`, `ride-event-sort.spec.ts`, `circuit-breaker.spec.ts`, `ride-status.gateway.spec.ts`, `apps/web/src/api.spec.ts` | Adicionar testes diretos para `RidesService.requestRide`, `markForDelegation`, `compensateDelegationFailure` e `receiveDelegatedRide` | Hercules / Luiz |

### Semana 2 — 15/05 a 21/05 — Logging, monitoramento, fila, load balancer

| Requisito esperado | Status | Evidência | Pendências | Responsável sugerido |
|--------------------|--------|-----------|------------|----------------------|
| Logs estruturados JSON | `DONE` (campos definidos por `RideLogFields`) | `apps/api/src/common/logging/structured-logger.service.ts` | Não há nível `DEBUG`; falta correlacionar com `logicalTimestamp` do Core (depende de contrato) | Luiz |
| Endpoint `/health` com status/drivers/fila/latência | `DONE` | `apps/api/src/modules/health/health.service.ts`, `HttpLatencyInterceptor`, `MetricsService` | Status `DOWN` explícito ainda não é classificado; hoje fica entre `UP` e `DEGRADED` | Luiz |
| Alertas básicos | `DONE` (local) / `BLOCKED_BY_CORE` (oficial) | `infra/prometheus/rules/ridefleet.yml` | Alertas oficiais no Grafana/Alertmanager do Core dependem da stack do Core | Luiz |
| Healthcheck no Docker Compose | `DONE` | `infra/compose/docker-compose.yml:54-58, 84-88` | — | Luiz |
| Fila de entrada/saída persistente | `DONE` | `infra/compose/docker-compose.yml:24`, `ride-queue.service.ts`, `inbound-ride.processor.ts`, `outbound-ride.processor.ts` | Validar sob restart/carga real | Luiz |
| Política de descarte/reprocessamento de jobs presos | `DONE` (básica) | `ride-queue.service.ts` | 3 tentativas, backoff exponencial, retenção por idade/contagem; falta teste automatizado | Luiz |
| 2+ instâncias de backend | `DONE` (`api-1`, `api-2`) | `infra/compose/docker-compose.yml:31-89` | — | Luiz |
| Load balancer (Nginx round-robin) | `DONE` | `infra/docker/nginx/nginx.conf` | Considerar least-connections se Core preferir; revisar sticky sessions para WebSocket | Luiz |
| Observabilidade local Prometheus/Grafana | `DONE` | `infra/prometheus/*`, `infra/grafana/*`, `docs/runbook.md` | O target `ridefleet-api-compose` fica `DOWN` quando só `pnpm dev` está rodando; esperado no modo local | Luiz |

### Semana 3 — 22/05 a 28/05 — Integração com o Core + Delegação

| Requisito esperado | Status | Evidência | Pendências | Responsável sugerido |
|--------------------|--------|-----------|------------|----------------------|
| Cliente HTTP/gRPC para a API do Core | `DONE` | `apps/api/src/modules/core-client/core-client.service.ts` | — | Arthur |
| Endpoints `/rides/*` de delegação | `DONE` | `apps/api/src/modules/delegation/delegation.controller.ts` | — | Arthur |
| Lógica de delegação de saída | `DONE` (Leilão disparado pelo CoreClient) | `RidesService.processOutboundRide` | — | Arthur + Luiz |
| Lógica de delegação de entrada | `DONE` (Idempotência com upsert, submissão de proposta) | `RidesService.receiveDelegatedRide`, `DelegationController.receiveIncomingDelegation` | — | Arthur + Hercules |
| Compensação ao falhar delegação | `DONE` | `RidesService.compensateDelegationFailure` | — | Arthur |
| Testes de contrato locais | `BLOCKED_BY_CORE` | — | Aguardar testes do Core | Arthur |
| Containerização para `docker compose up` do Core | `DONE` | `infra/compose/docker-compose.yml` | — | Arthur |

### Semana 4 — 29/05 a 04/06 — Front-end

| Requisito esperado | Status | Evidência | Pendências | Responsável sugerido |
|--------------------|--------|-----------|------------|----------------------|
| Solicitar corrida (origem, destino) | `DONE` | `apps/web/src/pages/Request.tsx`, `AddressField`, `RideMap` | Geocoding externo continua fora de escopo; clique/drag no mapa gera `lat/lng` | Julio |
| Status em tempo real | `DONE` | `apps/web/src/context/RideContext.tsx`, `apps/web/src/lib/socket.ts`, `RideStatusGateway` | WS conecta direto à instância `:3000`; pelo LB continua fallback polling sem sticky/upgrade | Julio |
| Indicação de delegação | `DONE` | `DelegationBadge`, `FleetTag`, `History.tsx`, `Track.tsx` | Validar delegação de entrada com parceiro real na Semana 6 | Julio |
| Acompanhamento do motorista (mapa ou progresso) | `DONE` | `RideMap`, `RideStatusStepper`, `EtaPill`, `DriverCard` | Posição do motorista é `[SIM]`; backend ainda não emite GPS real | Julio |
| Histórico de corridas (desejável) | `DONE` | `apps/web/src/pages/History.tsx`, `SegTabs`, `FleetTag` | Paginação já existe via "Carregar mais"; sem busca textual | Julio |
| Qualidade visual / responsividade | `DONE` | `ENTREGA_SEMANA4_FRONTEND.md`, `E2E_TEST_SPEC.md`, CSS por tela/componentes | App é desktop/projetor-first; mobile estreito não é prioridade de avaliação | Julio |
| Feedback visual de espera/erro | `DONE` | `Skeleton`, `EmptyState`, `Toast`, estados de erro nas telas de federação/solicitação | Manter screenshots atualizados se mudar layout | Julio |

### Semana 5 — 05/06 a 11/06 — Observabilidade + CI/CD

| Requisito esperado | Status | Evidência | Pendências | Responsável sugerido |
|--------------------|--------|-----------|------------|----------------------|
| Endpoint `/metrics` Prometheus | `PARTIAL` | `apps/api/src/modules/observability/metrics.controller.ts`, `metrics.service.ts` | Gauges, runtime e **counters de domínio (T-BE5)** OK; falta histogram por rota/status e throughput | Luiz |
| Métrica: corridas locais vs. delegadas para fora | `DONE` (T-BE5) | `metrics.service.ts` (`ridesTotal{type=local\|delegated_out}`), `rides.service.ts` (`tryMatchRide`/`markForDelegation`) | Cumulativo desde o start (zera no restart); UI ao vivo lê o agregado do banco em `GET /api/rides/stats` | Luiz |
| Métrica: corridas recebidas por delegação | `DONE` (T-BE5) | `metrics.service.ts` (`ridesDelegatedInTotal`), `rides.service.ts` (`receiveDelegatedRide`, só no create) | `findUnique` prévio ao `upsert` evita dupla contagem em re-entrega | Luiz |
| Métrica: latência dos endpoints | `PARTIAL` | `HttpLatencyInterceptor`, `ridefleet_recent_average_latency_ms` | Média móvel existe; falta histogram por rota/status | Luiz |
| Métrica: throughput (rps) | `PENDING` | — | Counter incrementado por interceptor | Luiz |
| Métrica: estado do serviço | `DONE` | `HealthService` chama `metrics.setServiceAvailability()` | — | Luiz |
| Métrica: tamanho das filas | `DONE` | `HealthService` chama `metrics.setQueueSizes()` | Atualiza quando `/health` é consultado; considerar timer automático na Semana 5 | Luiz |
| Distribuição de carga entre instâncias | `PARTIAL` | Nginx LB com `api-1`/`api-2` no Compose | Falta métrica observável por instância (`instance`/`hostname`) ou `stub_status` do Nginx para demonstrar no Grafana | Luiz |
| Dashboard Grafana local | `DONE` | `infra/grafana/dashboards/ridefleet-overview.json` | Dashboard oficial do Core continua bloqueado | Luiz |
| Métricas no Grafana do Core | `BLOCKED_BY_CORE` | — | Aguardar endpoint/format definido pelo Core | Arthur |
| Pipeline build → testes unitários → testes de integração → deploy | `PARTIAL` | `.github/workflows/ci.yml` | Falta: testes de integração com DB/Redis, deploy automatizado (decidir destino) | Luiz |
| Testes de contrato do Core no pipeline | `BLOCKED_BY_CORE` | — | Esperar pacote de testes do Core | Arthur |
| Deploy automático na branch principal | `PENDING` | — | Não há ambiente alvo definido | Luiz |

### Semana 6 — 12/06 a 18/06 — Integração entre grupos + resiliência

| Requisito esperado | Status | Evidência | Pendências | Responsável sugerido |
|--------------------|--------|-----------|------------|----------------------|
| Sobe via Compose do Core sem intervenção | `NEEDS_VALIDATION` | `infra/compose/docker-compose.yml` | Validar contra Compose final do Core | Arthur |
| Fallback gracioso a partir do Circuit Breaker do Core | `PARTIAL` (T-BE6) | `core-client/circuit-breaker.ts` (+ `.spec.ts`, 8 casos); estado em `GET /api/federation/breakers` + métricas Prometheus | **Breaker client-side sobre o Core DONE** (Req. 4): short-circuita as chamadas ao Core quando a dependência cai e degrada sem quebrar o fluxo. Falta o passo "receber sinal de parceiro fora e **tentar outro**" — depende do contrato do Core (`BLOCKED_BY_CORE`) | Arthur |
| Degradação sob carga | `PARTIAL` (overflow → delegação) | `RidesService.requestRide` | Falta validar com stress real | Luiz |
| Compensação visível pro cliente | `DONE` | `RidesService.compensateDelegationFailure`, `Track.tsx`, `E2E_TEST_SPEC.md` T-E2E8 | Validar a narrativa com Core/parceiro real; sem Core, a UI mostra falha terminal honesta | Julio + Arthur |

### Semana 7 — 19/06 — Apresentação

| Requisito esperado | Status | Pendências | Responsável sugerido |
|--------------------|--------|------------|----------------------|
| Demo cenário feliz | `PENDING` | Roteiro escrito + dados seed | Todos |
| Demo delegação | `PENDING` | Coordenar com pelo menos outro grupo | Arthur |
| Demo de falha | `PENDING` | Cenário reproduzível (script de injeção) | Arthur |
| Dashboards ao vivo | `PARTIAL` | Dashboard local Prometheus/Grafana existe | Dashboard oficial integrado ao Core ainda depende da stack do Core | Arthur / Luiz |
| `CONTRIBUTIONS.md` e peer review | `PENDING` | Preencher na véspera | Todos |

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
- Métricas de domínio ainda incompletas para a Semana 5 (corridas locais/delegadas, throughput e erros).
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

| # | Decisão | Justificativa | Impacto | Risco | Status |
|---|---------|---------------|---------|-------|--------|
| D1 | Monorepo pnpm + Turborepo | "Mantém o projeto acadêmico compreensível e ainda permite builds independentes" (`docs/decisions.md:3-5`) | Build/test/typecheck unificados via Turbo; compartilhamento de tipos sem duplicação | Curva de aprendizado pnpm/workspaces para quem não conhece | `DONE` |
| D2 | Persistência Prisma + Postgres | "Tabelas explícitas para inspeção em demo" (`docs/decisions.md:11-13`) | Demonstrar eventos e estado durante apresentação é trivial via `psql` | `db:push` sem migrations versionadas dificulta evolução em equipe; migrar para `db:migrate` antes da Semana 5 | `DONE` (sem migrations) |
| D3 | Fila Redis + BullMQ, job carrega apenas `rideId` | "Dado durável fica em PostgreSQL" (`docs/decisions.md:7-9`) | Workers idempotentes; fila funciona como sinal, não como storage | BullMQ adiciona dependência operacional do Redis | `DONE` |
| D4 | `CoreClientService` como boundary do protocolo Core | "`/core/*` provisório pode mudar quando o contrato real chegar sem espalhar pelo domínio" (`docs/decisions.md:15-17`) | Domínio (`RidesService`) isolado de mudança de protocolo; hoje registra grupo, pede leilão, adquire/libera lock e notifica status via HTTP real | Contrato final do Core ainda pode mudar payloads/rotas; métodos legados (`requestDelegation`, `registerProposal`) continuam só para compatibilidade/admin | `DONE` |
| D5 | Nginx round-robin como LB com 2 instâncias da API | Atende item explícito do cronograma da Semana 2 | Atende Req. de "Core enxerga apenas o LB"; permite stress test entre instâncias | Round-robin não considera estado; **WS via LB sem sticky** — com T-BE1 pronto, T-FE8 deve conectar direto à instância (`:3000`) ou configurar `ip_hash` no Nginx para a demo | `DONE` |
| D6 | Front-end RideBridge com mapa Leaflet/OSM e fallback sem tokens pagos | Semana 4 evoluiu a decisão inicial sem depender de Mapbox/Google | Cumpre T5 com mapa real, pinos/rota, status e federação visível | GPS do motorista segue `[SIM]`; geocoding externo não foi implementado | `DONE` |
| D7 | Mecanismos de SD são responsabilidade do Core | "Locks, saga, circuit breaker, consenso, relógios lógicos são consumidos via Core" (`docs/architecture.md:3`) | Reduz drasticamente escopo do cliente | **Em conflito com enunciado oficial Seção 6** — pode custar 18 pontos. Ver [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §12.1 | `NEEDS_VALIDATION` |
| D8 | Política de overflow com 3 critérios (drivers, fila, latência) | `apps/api/src/modules/rides/overflow-policy.ts` + `OVERFLOW_THRESHOLDS` em `@ridefleet/config` | Determinística, configurável e testada; latência média agora vem do interceptor HTTP | Validar em stress test real antes da apresentação | `DONE` (precisa validação manual) |
| D9 | `RideEvent.serviceOrigin` e `logicalTimestamp` (string) com Lamport local | Req. 5 exige ordenação causal; LamportClockService já carimba eventos e atualiza com mensagens do Core | Timeline real em `/api/rides/:id/events`, ordenada numericamente por Lamport, alimenta o painel da Federação | Correlação multi-serviço completa ainda depende do formato/endpoint oficial do Core | `DONE` local / `BLOCKED_BY_CORE` global |
| D10 | Logs estruturados pelo padrão definido em `docs/client.md` (`evento`, `corrida_id`, `servico_origem`, `estado_anterior`, `estado_novo`) | Item explícito do cronograma Semana 2 | Logs já estão preparados para correlação com log causal do Core | Sem nível `DEBUG`; sem correlation id global ainda | `DONE` |
| D11 | Jobs BullMQ com 3 tentativas, backoff exponencial e retenção limitada | Evita descarte imediato em falha transitória e impede acúmulo infinito de jobs antigos | `ride-inbound` e `ride-outbound` passam a ter política básica de reprocessamento/descarte | Ainda falta teste automatizado e ajuste fino com carga real | `DONE` (precisa validação manual) |
| D12 | Observabilidade local com Prometheus + Grafana provisionados no compose | Permite testar Semana 2 sem depender da stack oficial do Core | Dashboard local mostra health, filas, latência, runtime Node, targets e alertas; Prometheus carrega recording rules e alertas básicos | Não substitui Grafana/Alertmanager oficial do Core; logs continuam via stdout/Docker, não Loki | `DONE` |
| D13 | Identidade externa do grupo parametrizada (`group-17`) | Core precisa registrar grupo real, nome, contato e URL pública | `.env.example`, `@ridefleet/config` e Compose anunciam `SERVICE_ID`, `SERVICE_NAME`, `SERVICE_CONTACT_EMAIL` e `PUBLIC_SERVICE_URL` | `PUBLIC_SERVICE_URL` precisa bater com IP/porta da rede de integração real no dia da demo | `DONE` / `NEEDS_VALIDATION` em campo |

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
- **O que já faz:** receber leilão de entrada (`POST /rides/incoming` — responde proposta **fixa** `eta 300/price 25` se houver motorista, 204 senão), registrar logs estruturados para leilão/proposta/assignment, receber assignment (`POST /rides/:rideUuid/assigned` — cria/normaliza a corrida delegada + `acquireLock`) e expor endpoints manuais de proposta/status.
- **Leitura (T-BE6):** o histórico **real** das nossas tentativas de delegação (`DelegationAttempt`) é exposto pelo módulo `federation` (`GET /api/federation/delegations`) — ver §7.12.
- **O que falta:** proposta de entrada **calculada** (hoje fixa) e propostas de parceiro/vencedor do leilão dependem do contrato do Core (`BLOCKED_BY_CORE`); validar payloads com zod/DTO.
- **Relação com requisitos:** Semana 3 (integração com o Core).

### 7.6 `core-client`

- **Função:** boundary única para chamar o Core (D4).
- **Arquivos:** `apps/api/src/modules/core-client/{core-client.service.ts, circuit-breaker.ts, circuit-breaker.spec.ts, lamport-clock.service.ts, core-client.module.ts}`.
- **O que já faz:** chamadas HTTP **reais** ao Core — `registerGroup` (`POST /api/v1/groups/register` com `groupId`, `groupName`, `serviceUrl`, `contactEmail` + `X-API-Key` recebido), `requestAuction` (`POST /api/v1/rides` com `originServiceId`, `passengerId`, `origin/destination` normalizados para `lat/lng` e campos de endereço, Lamport e timeout de 10s), `acquireLock` (`POST /api/v1/locks/:id` com TTL 30s), `releaseLock` (`DELETE /api/v1/locks/:id`) e `notifyStatus` (`PATCH /api/v1/rides/:id/status`). Se uma chamada precisa de API key e ela ainda não existe, `ensureRegistered()` tenta registrar novamente. **(T-BE6)** Todas as chamadas passam por um circuit breaker client-side hand-rolled (CLOSED/OPEN/HALF-OPEN, `failureThreshold=5`, `cooldownSeconds=30`) e expõem estado/métricas.
- **O que falta:** timeouts reais de rede via `AbortController`; alinhar formatos de resposta/erro quando o contrato do Core fechar; decidir se `toCoreLocation` deve aceitar payload sem `lat/lng` ou se o contrato oficial exigirá coordenadas.
- **Relação com requisitos:** Semana 3 (consumir API do Core), **Req. 4 (circuit breaker se for do cliente) — DONE (T-BE6)**.

### 7.7 `observability`

- **Função:** expor `/metrics` Prometheus e alimentar sinais básicos de dashboard.
- **Arquivos:** `apps/api/src/modules/observability/{metrics.service.ts, metrics.controller.ts, http-latency.interceptor.ts, observability.module.ts}`, `infra/prometheus/*`, `infra/grafana/*`.
- **O que já faz:** registra `collectDefaultMetrics` (CPU, memória, GC etc.) com prefixo `ridefleet_`; expõe gauges custom (`service_available`, `inbound_queue_size`, `outbound_queue_size`, `recent_average_latency_ms`); **(T-BE5)** Counters de domínio `ridefleet_rides_total{type=local|delegated_out}` e `ridefleet_rides_delegated_in_total` (pré-inicializados em 0 no `onModuleInit` para aparecerem antes da 1ª corrida; incrementados nos pontos de transição de `RidesService`); **(T-BE6)** sinais do circuit breaker do Core — Gauge `ridefleet_core_breaker_state` (0 closed / 1 half-open / 2 open, boot em 0) e Counter `ridefleet_core_breaker_transitions_total{to}`, alimentados pelo `CoreClientService` via hook defensivo; coleta média móvel de latência HTTP; provisiona Prometheus local com 7 recording rules e 5 alertas; provisiona dashboard Grafana local da Semana 2.
- **O que falta:** histogram por rota/status; contador de throughput e erros 4xx/5xx; integração no Grafana oficial do Core. *(Counters de corridas locais/delegadas entregues na T-BE5 — Counter é cumulativo e zera no restart; a UI ao vivo lê o agregado do banco em `GET /api/rides/stats`.)*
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

- **Função:** superfície de **leitura** dos mecanismos de SD da Federação (§7.3–7.5), limitada ao que este nó (um *spoke*) pode expor honestamente — sem fabricar a visão global do Core/parceiros (§10.7).
- **Arquivos:** `apps/api/src/modules/federation/{federation.module.ts, federation.controller.ts, federation.service.ts}`.
- **O que já faz:** `GET /api/federation/delegations` → histórico **real** de `DelegationAttempt` (`DelegationAttemptView[]`: PENDING/SUBMITTED/FAILED + `targetService`/`failureReason`/`rideStatus`, mais recente primeiro); `GET /api/federation/breakers` → estado **real** do breaker client-side sobre o Core (`CircuitBreakerSnapshot[]`, delega ao `CoreClientService.getBreakerState()`). `PrismaService`/`MetricsService` são `@Global`, então só importa `CoreClientModule`.
- **O que falta (BLOCKED_BY_CORE):** **locks (§7.4)** não expostos (sem list/read no Core nem persistência local — `LocksTable` segue `[SIM]`); **propostas de parceiro/vencedor** do leilão (§7.3) são do Core.
- **Relação com requisitos:** §7.3 (leilão/consenso — fatia local), §7.5 / Req. 4 (circuit breaker), Semana 6 (resiliência/integração).

---

## 8. Status do front-end

| Item | Status | Observações |
|------|--------|-------------|
| Shell roteado RideBridge | `DONE` | `routes.tsx`, `AppShell`, header persistente, health-pill e `RideContext` |
| Solicitar corrida | `DONE` | `Request.tsx` + `RideMap` Leaflet/OSM + `AddressField`; exige passageiro e pinos A/B com coordenadas |
| Status da corrida em tempo real | `DONE` | `RideContext` assina `ride.updated`; `Track` desliga polling quando `connection === 'websocket'` |
| Indicação de delegação | `DONE` | `DelegationBadge` na Track e `FleetTag` no Histórico; local/in/out com ícone + cor + texto |
| Acompanhamento — mapa ou progresso | `DONE` | Mapa real + stepper + ETA; posição do motorista é `[SIM]` enquanto não há GPS backend |
| Ações manuais/demo | `DONE` | Confirmar/Iniciar/Concluir/Cancelar reais; simulação visual de delegação segregada |
| Histórico de corridas | `DONE` | Filtros Todas/Locais/Delegadas, resumo e "Carregar mais" |
| Painel Federação | `DONE` / `BLOCKED_BY_CORE` parcial | Saúde/frota/KPIs/timeline/delegações/breaker reais; locks e visão global de propostas/vencedor seguem `[SIM]`/`BLOCKED_BY_CORE` |
| Feedback de erro | `DONE` | `Skeleton`, `EmptyState`, `Toast`, retry em cards de federação e estados vazios por rota |
| Qualidade visual / responsividade | `DONE` | Validado em `ENTREGA_SEMANA4_FRONTEND.md` e `E2E_TEST_SPEC.md`; foco em desktop/projetor |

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

| Verbo | Rota | Função |
|-------|------|--------|
| POST | `/rides/incoming` | Recebe pedido de leilão do Core; responde proposta fixa `estimatedEta=300`, `estimatedPrice=25` quando há motorista disponível, ou `204` quando não há |
| POST | `/rides/:rideUuid/assigned` | Core informa que vencemos o leilão; cria/upserta corrida delegada, normaliza payload e tenta `acquireLock` |
| POST | `/rides/proposal` | Endpoint manual/admin para registrar proposta via método legado |
| POST | `/rides/:id/status/notify` | Endpoint manual/admin para notificar status ao Core |

### 9.2 `CoreClientService`

**Faz chamadas HTTP reais** ao Core (`registerGroup`/`requestAuction`/`acquireLock`/`releaseLock`/`notifyStatus`, com `X-API-Key` e propagação de Lamport). O registro usa a identidade `group-17`, `SERVICE_NAME`, `SERVICE_CONTACT_EMAIL` e `PUBLIC_SERVICE_URL`. `requestAuction` exige `lat/lng` válidos em origem/destino antes de enviar ao Core; isso casa com o front atual, que usa mapa. **(T-BE6)** Todas as chamadas passam por um circuit breaker client-side (`circuit-breaker.ts`, hand-rolled, sem dependência externa): 1 breaker sobre a dependência Core, defensivo, com estado legível via `GET /api/federation/breakers` e métricas Prometheus. Cumpre **Req. 4 (circuit breaker se for do cliente)**. As respostas concretas do leilão/lock ainda dependem do contrato final do Core.

### 9.3 Contratos existentes ou ausentes

- **Existentes (lado do cliente, especulativos/implementados):** `DelegatedRideDto`, `CoreDelegationProposal`, `CircuitBreakerSnapshot`, `DelegationAttemptView` em `packages/shared/src/index.ts`; payload de registro/leilão/lock em `CoreClientService`.
- **Ausentes:** definição oficial final do Core — schema fechado de payloads, headers (correlation id/idempotency key), códigos de erro, política de retry, listagem de locks e visibilidade global de propostas/vencedor.

### 9.4 Dependências para finalizar

- Spec da API do Core (texto + OpenAPI/protobuf/IDL conforme decisão Core).
- Confirmação do formato de `logicalTimestamp` com o Core. Localmente já usamos Lamport numérico persistido como string.
- Endpoint de auditoria do Core (Req. 5).
- Testes de contrato do Core para rodar no nosso CI.

### 9.5 O que Arthur Neto precisa validar

1. **Divergência de escopo dos mecanismos** (ver `PROJECT_SPEC.md` §12.1).
2. Formato e propagação de `logicalTimestamp`.
3. Política de timeout real de rede para `requestAuction` (`auctionTimeoutSeconds=10` hoje só vai no payload; falta abortar fetch).
4. Estratégia de retry e idempotência (`Idempotency-Key` header? `rideUuid` suficiente?).
5. Como o Core notifica o cliente de **falhas em parceiros** (webhook? polling? evento via fila do Core?).

### 9.6 Riscos de quebra futura

- Mudanças de rota no Core (`/api/v1/groups/register`, `/api/v1/rides`, `/api/v1/locks/:id`, `/api/v1/rides/:id/status`) podem forçar refactor.
- Mudança de protocolo (REST → gRPC, p.ex.) quebra `core-client.service.ts` e `CoreClientModule`.
- Formato do `logicalTimestamp` ainda livre — qualquer formato escolhido vai afetar `RideEvent` e o endpoint de auditoria.

---

## 10. Status de observabilidade

| Item | Status | Evidência | Pendência |
|------|--------|-----------|-----------|
| Endpoint `/health` | `DONE` (`UP`/`DEGRADED`) | `apps/api/src/modules/health/{health.controller.ts, health.service.ts}` | Adicionar caminho `DOWN` real |
| Endpoint `/metrics` | `PARTIAL` | `apps/api/src/modules/observability/{metrics.controller.ts, metrics.service.ts,http-latency.interceptor.ts}` | Gauges, runtime e counters de domínio (T-BE5) OK; falta histogram por rota/status e throughput |
| Logs estruturados Pino JSON | `DONE` | `apps/api/src/common/logging/structured-logger.service.ts` | Adicionar `correlation_id` |
| Eventos de corrida persistidos | `DONE` | `recordRideEvent`, `LamportClockService`, `GET /api/rides/:id/events`, `prisma/schema.prisma` | Correlacionar com log causal multi-serviço do Core quando existir |
| Prometheus local | `DONE` | `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/ridefleet.yml` | Host exposto em `:9091`; target compose pode ficar `DOWN` no modo `pnpm dev`, esperado |
| Dashboard Grafana local | `DONE` | `infra/grafana/dashboards/ridefleet-overview.json` | Incorporar histogram/throughput quando forem implementados |
| Dashboards Grafana do Core | `BLOCKED_BY_CORE` | — | Aguardar configuração Core |
| Alertas locais | `DONE` | `infra/prometheus/rules/ridefleet.yml` | Alertmanager/Grafana oficial depende do Core |
| Métricas-chave (rides locais vs. delegadas, throughput, latência endpoint, fila) | `PARTIAL` | Ver Seção 4, Semana 5 | Rides locais/delegadas in/out **DONE (T-BE5)** (`/metrics` + `GET /api/rides/stats`); falta throughput e histogram por rota/status |

### 10.1 Semana 5 — checklist objetivo

Para fechar a Semana 5 com o menor risco de nota, a ordem recomendada é:

1. **Instrumentar HTTP no Prometheus:** adicionar `Counter` de requisições por `method`, `route`, `status_code` e `Histogram` de latência por rota/status no `HttpLatencyInterceptor`/`MetricsService`.
2. **Expor distribuição por instância:** adicionar label de instância (`SERVICE_INSTANCE_ID`/hostname) nas métricas ou habilitar `stub_status` do Nginx para provar balanceamento entre `api-1` e `api-2`.
3. **Atualizar dashboard Grafana local:** incluir throughput, p95/p99 de latência, status codes e carga por instância. Depois alinhar nomes com a stack do Core.
4. **Fortalecer CI:** adicionar `pnpm lint`, `pnpm --filter @ridefleet/api test:e2e` com Postgres/Redis em `services:` e `pnpm format`/`prettier --check` se o time aceitar.
5. **Resolver deploy:** definir alvo real (VM/lab, imagem Docker publicada, ou Compose entregue ao Core). Sem ambiente alvo, o item "deploy automático" segue `PENDING`.

---

## 11. Status de CI/CD

| Item | Status | Evidência | Pendência |
|------|--------|-----------|-----------|
| Workflow de CI no GitHub Actions | `DONE` | `.github/workflows/ci.yml` | — |
| Build via Turbo | `DONE` | `pnpm build` no workflow | — |
| Testes Vitest | `DONE` (unitários atuais) | API: 43 testes; Web: 23 testes (`pnpm test` em 2026-06-11) | Aumentar cobertura direta de `RidesService` e colocar E2E no CI |
| Typecheck | `DONE` | `pnpm typecheck` no workflow | — |
| Lint | `PARTIAL` (existe `pnpm lint` mas não está no CI) | `package.json`, `apps/*/package.json` | Adicionar step `pnpm lint` ao workflow |
| Testes de integração (DB/Redis) | `PENDING` | — | Levantar Postgres+Redis com `services:` no Actions ou usar `docker compose` |
| Testes de contrato do Core | `BLOCKED_BY_CORE` | — | Aguardar bundle do Core |
| Deploy automatizado | `PENDING` | — | Decidir alvo (GitHub Pages? Registry? VM?) |
| Verificação `prettier --check` | `PENDING` | `format` existe no `package.json:12`, não rodado em CI | Adicionar step opcional |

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

| Área | Responsável primário | Apoio | Observações |
|------|----------------------|-------|-------------|
| Core / Integração externa / Contrato Core / `core-client` / `delegation` | **Arthur Neto** | Hercules (para validações de domínio na delegação) | Único representante no subgrupo Core. Responsável por trazer a decisão da divergência §12.1 do `PROJECT_SPEC.md`. |
| Domínio Rides (state machine, overflow, compensação) / Drivers / Passengers / Testes de domínio | **Hercules Oliveira** | Luiz (integração com fila) | Backend 1. Tudo que envolve regra de negócio da corrida e dos atores. |
| Fila (BullMQ) / Workers / Observabilidade (`/metrics`, gauges, counters) / Health (`/health`) / CI/CD / Infra Compose / Nginx LB | **Luiz Davi** | Arthur (quando tocar Core) | Backend 2. Tudo que é infraestrutura distribuída do cliente (Semana 2 inteira é dele em primeira mão). |
| Frontend (`apps/web`) / UX da delegação visível / mapas / WebSocket / telas de demo | **Julio Cezar** | Hercules (para entender estados) | Frontend. Responsável também por demos visuais na Semana 7. |

> Esta matriz é **sugestão inicial** baseada nos papéis informados; cada PR deve confirmar o responsável real. Não atribui contribuição artificial a ninguém — `docs/CONTRIBUTIONS.md` (a preencher) é a fonte final.

---

## 15. Mapa de pendências

Pendências priorizadas. Cada item tem **descrição**, **motivo**, **requisito relacionado**, **responsável sugerido** e **critério de aceite**.

### 15.1 Alta prioridade

| # | Descrição | Motivo | Requisito | Responsável | Critério de aceite |
|---|-----------|--------|-----------|-------------|-------------------|
| H5 | Cobrir `RidesService.requestRide`, `markForDelegation` e `compensateDelegationFailure` com testes | Caminhos críticos sem rede de segurança; arguição individual da apresentação penaliza não saber explicar | Avaliação eixo E1 + I2 | Hercules Oliveira | Vitest com Prisma mock (ou banco em container) verde no CI; cobertura mínima dos 3 métodos |
| H6 | Implementar histogram/throughput HTTP no Prometheus | É a maior lacuna técnica da Semana 5; média móvel não substitui histograma por rota/status | T1 Observabilidade | Luiz Davi | `/metrics` expõe counter de requests e histogram de duração com labels `method`, `route`, `status_code`; dashboard mostra rps e p95/p99 |
| H7 | Levar E2E com Postgres/Redis para o CI | Hoje os E2E existem, mas o workflow só roda `pnpm test`/typecheck; Semana 5 pede integração no pipeline | T2 CI/CD | Luiz Davi | GitHub Actions sobe Postgres/Redis e executa `pnpm --filter @ridefleet/api test:e2e` |

### 15.2 Média prioridade

| # | Descrição | Motivo | Requisito | Responsável | Critério de aceite |
|---|-----------|--------|-----------|-------------|-------------------|
| M3 | Migrar `db:push` para `db:migrate` versionado | Schema vai evoluir; sem migration vira artigo de fé | Boa prática + Semana 5 (deploy) | Hercules Oliveira | Pelo menos 1 migration em `apps/api/prisma/migrations/`; CI roda `prisma migrate deploy` em job de integração futuro |
| M4 | Completar métricas Prometheus de Semana 5 | Counters de corridas já existem; faltam dimensões operacionais para análise de carga | Req. T1 | Luiz Davi | Histogram de latência por rota/status, counter de erros 4xx/5xx, throughput/rps e painel Grafana atualizado |
| M5 | Adicionar `pnpm lint` ao workflow CI | Lint local existe mas não é executado no PR | Req. T2 | Luiz Davi | Job CI falha quando `eslint` quebra |
| M6 | Expor distribuição de carga entre instâncias | Semana 5 pede visibilidade de carga por instância; o LB existe mas a métrica ainda não | Req. T1 | Luiz Davi | Métrica por `instance`/`hostname` ou Nginx `stub_status` visível no Grafana |
| M10 | Documentar em `decisions.md` thresholds atuais e por quê | `maxPendingRides=5` e `degradedAverageLatencyMs=1000` ainda não foram justificados em ata | Boa prática + arguição | Luiz Davi | Entrada nova em `docs/decisions.md` com valores e racional |
| M11 | Definir alvo de deploy automatizado | O CI existe, mas "deploy automático" segue sem destino real | T2 CI/CD | Todos / Luiz | Decisão documentada e job de deploy condicional na `main` ou justificativa formal caso o Core aceite Compose manual |

### 15.3 Baixa prioridade

| # | Descrição | Motivo | Requisito | Responsável | Critério de aceite |
|---|-----------|--------|-----------|-------------|-------------------|
| L2 | Substituir `as any` em `rides.service.ts` por tipos Prisma corretos | Reduz risco de runtime bug | — | Hercules Oliveira | `as any` removido nos `data: {...}` do Prisma |
| L3 | `correlation_id` global propagado nos logs | Facilita arguição/observabilidade fina | Req. T1 | Luiz Davi | Middleware Nest adiciona `req.id`, `StructuredLogger` aceita campo |
| L4 | Tradução total de `docs/architecture.md` para PT-BR ou padronização EN | Mistura de idiomas no repo | — | Julio Cezar | Doc consistente em um idioma |
| L5 | ETA de corrida delegada vindo do Core | Hoje corridas delegadas podem usar fallback visual de 8 min | T5 / Integração | Arthur + Julio | Payload de assignment/status do Core traz ETA ou front explica ausência sem fallback ambíguo |

### 15.4 Bloqueado pelo Core

| # | Descrição | Bloqueio |
|---|-----------|----------|
| BC2 | Testes de contrato do Core no CI | Bundle de testes não disponível |
| BC3 | Dashboards Grafana oficiais do Core | Stack de observabilidade Core não disponível |
| BC6 | Sessão de integração com pelo menos 1 grupo parceiro | Cronograma da Semana 6 |

---

## 16. Como atualizar este arquivo

1. Toda feature nova **deve** atualizar a tabela de status da semana correspondente (Seção 4) **antes do merge**.
2. Toda decisão nova entra na Seção 6 com `Status` inicial — não sobrescrever decisões antigas, marcar `SUPERSEDED` e linkar a substituta.
3. Ao terminar um pedaço de trabalho relevante, abra um novo `## Checkpoint N` na Seção 13 usando o `CHECKPOINT_TEMPLATE.md`.
4. Quando uma pendência for resolvida, removê-la da Seção 15 e referenciar o checkpoint que a fechou.
5. Quando algo permanecer `NEEDS_VALIDATION` por mais de **7 dias corridos**, escalar via Arthur Neto.
