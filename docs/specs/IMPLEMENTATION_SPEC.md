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

Snapshot atualizado em 02/06/2026, após integração com o Core e Relógios de Lamport da Semana 3.

### 2.1 Stack confirmada

| Camada | Tecnologia | Evidência |
|--------|------------|-----------|
| Monorepo | pnpm 10.15.0 + Turborepo 2.5.x | `package.json:5`, `turbo.json`, `pnpm-workspace.yaml` |
| Linguagem | TypeScript 5.8 | `tsconfig.json`, `packages/tsconfig/*` |
| Backend | NestJS 11 | `apps/api/package.json:19-28` |
| ORM | Prisma 6.8 + PostgreSQL 16 | `apps/api/prisma/schema.prisma`, `infra/compose/docker-compose.yml:2` |
| Fila | BullMQ 5.53 + Redis 7 | `apps/api/src/modules/queues/ride-queue.service.ts`, `infra/compose/docker-compose.yml:18` |
| Frontend | React 19 + Vite 6 | `apps/web/package.json:13-20` |
| WebSocket | `@nestjs/platform-socket.io` (stub) | `apps/api/src/modules/realtime/ride-status.gateway.ts` |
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
│   └── web/              React/Vite — front-end
│       └── src/{App.tsx, api.ts, main.tsx, styles.css}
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
- **`apps/web`** — SPA React 19 com Vite 6, uma única tela (`App.tsx`) usando `lucide-react` para ícones e CSS puro em `styles.css`.

### 2.4 Packages compartilhados

- **`@ridefleet/shared`** — enums (`RideStatus`, `DriverAvailability`, `ServiceHealthStatus`), tipos (`Ride`, `Driver`, `Passenger`, `RideEvent`), DTOs (`CreateRideDto`, `DelegatedRideDto`, `CoreDelegationProposal`) e `HealthResponse`. Reutilizado por API e Web.
- **`@ridefleet/config`** — `SERVICE_ID = 'ridefleet-client'`, `OVERFLOW_THRESHOLDS = { maxPendingRides: 5, degradedAverageLatencyMs: 1000 }`, `QUEUE_NAMES = { inbound: 'ride-inbound', outbound: 'ride-outbound' }`, e `parseEnv()` validando env com zod.
- **`@ridefleet/tsconfig`** — presets TS (`base`, `nest`, `react`).
- **`@ridefleet/eslint-config`** — preset compartilhado.

### 2.5 Infra Docker

- `postgres` 16-alpine — porta 5432, healthcheck `pg_isready`.
- `redis` 7-alpine — porta 6379, append-only on, healthcheck `redis-cli ping`.
- `api-1`, `api-2` — duas instâncias do back-end com mesma config, rodando `db:push && start`, healthcheck via `wget http://localhost:3000/health`.
- `api-lb` — Nginx round-robin entre `api-1:3000` e `api-2:3000`, exposto em `:8080`.
- `prometheus` — coleta `/metrics` da API local (`host.docker.internal:3000`) e da API via compose (`api-lb:8080`, quando disponível), exposto em `:9090`.
- `grafana` — dashboard local provisionado automaticamente, exposto em `:3001`.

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

Worker registrado em `InboundRideProcessor` consome `ride-inbound` e chama `RidesService.processInboundRide`. Worker registrado em `OutboundRideProcessor` consome `ride-outbound`, chama o boundary `CoreClientService.requestDelegation` e dispara compensação em falha final do job.

### 2.8 Observabilidade

- `/health` retorna `HealthResponse` com `availableDrivers`, `inboundQueueSize`, `outboundQueueSize`, `pendingRideQueueSize`, `recentAverageLatencyMs` e `status` (`UP|DEGRADED`). A latência vem da média móvel coletada pelo interceptor HTTP.
- `/metrics` expõe gauges custom (`ridefleet_service_available`, `ridefleet_inbound_queue_size`, `ridefleet_outbound_queue_size`, `ridefleet_recent_average_latency_ms`), counters de domínio (`ridefleet_rides_total{type=local|delegated_out}`, `ridefleet_rides_delegated_in_total` — T-BE5) + métricas default do Node via `prom-client`. O agregado de domínio para a UI ao vivo (robusto a restart) sai em `GET /api/rides/stats`.
- Prometheus local coleta métricas e carrega 7 recording rules + 5 alertas; Grafana local provisiona o dashboard `RideFleet Semana 2 - Observability`.
- Logs estruturados via `StructuredLogger` (pino) com campos `evento`, `corrida_id`, `servico_origem`, `estado_anterior`, `estado_novo`, `motivo`.

### 2.9 CI

`.github/workflows/ci.yml`: setup pnpm 10.15 + Node 22, `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm test`, `pnpm typecheck`. **Sem job de deploy, sem teste de integração com Postgres/Redis, sem teste de contrato.**

### 2.10 Frontend

`App.tsx` em React 19 com:

- Formulário `Solicitar corrida` (passageiro, telefone, origem/destino — apenas labels textuais, sem mapa).
- Painel `Status` com etapa atual, ETA fixo (8 min se não houver), barra de progresso linear, exibição de `delegatedFromService` / `delegatedToService` (transparência de delegação).
- Botões manuais `Confirmar / Iniciar / Concluir` para avançar a state machine.
- Lista `Histórico` simples (clique seleciona corrida ativa).
- Atualização via **polling a cada 2,5 s** (`window.setInterval`) enquanto a corrida não está em estado terminal. WebSocket gateway do backend **não está conectado** no front.

---

## 3. Arquitetura atual implementada

Mapa do que **realmente existe**, confirmado pelo código:

```txt
        Web (React 19)
          |  polling 2.5s / fetch /api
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

        Prometheus (:9090) ---> /metrics
              |
              v
        Grafana (:3001) ---> Dashboard Semana 2
```

### Validação item a item

| Item | Status | Onde verificar |
|------|--------|----------------|
| Monorepo pnpm + Turborepo | `DONE` | `package.json:5`, `pnpm-workspace.yaml`, `turbo.json` |
| API NestJS | `DONE` | `apps/api/src/app.module.ts`, `apps/api/src/main.ts` |
| Web React/Vite | `DONE` | `apps/web/src/App.tsx`, `apps/web/vite.config.ts` |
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
| Máquina de estados da corrida (`request → match → confirm → in_transit → complete`) | `DONE` | `apps/api/src/modules/rides/ride-state.ts`, `ride-state.spec.ts` | Adicionar transição de cancelamento explícito acessível pelo controller/UI | Hercules |
| Gestão de motoristas (CRUD, disponibilidade, atribuição) | `DONE` | `apps/api/src/modules/drivers/drivers.service.ts`, `drivers.controller.ts` | Falta endpoint para colocar driver `OFFLINE`/`AVAILABLE` via UI | Hercules |
| Gestão de passageiros (criar, lookup) | `DONE` | `apps/api/src/modules/passengers/passengers.service.ts`, `passengers.controller.ts` | — | Hercules |
| Pool de corridas (fila local pendente) | `DONE` | `RidesService.countPendingRides`, `RideQueueService`, `InboundRideProcessor`, `OutboundRideProcessor` | Pool de `REQUESTED` fica no DB; filas BullMQ fazem buffer de entrada/saída | Luiz |
| Política de overflow | `DONE` (3 critérios: drivers=0, fila ≥ `maxPendingRides`, latência ≥ `degradedAverageLatencyMs`) | `apps/api/src/modules/rides/overflow-policy.ts`, `packages/config/src/index.ts:5-8`, `MetricsService.getRecentAverageLatencyMs()` | Validar thresholds com stress real | Luiz |
| Testes unitários no CI | `PARTIAL` (state machine + overflow policy cobertos; rides service e drivers service sem testes) | `apps/api/src/modules/rides/ride-state.spec.ts` | Adicionar testes para `RidesService.requestRide`, `markForDelegation`, `compensateDelegationFailure` | Hercules / Luiz |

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
| Solicitar corrida (origem, destino) | `DONE` (campos textuais, sem mapa) | `apps/web/src/App.tsx:179-232` | Validar inputs; trocar por geocoding ou autocomplete | Julio |
| Status em tempo real | `PARTIAL` (polling 2,5 s; WS desconectado) | `apps/web/src/App.tsx:74-93` | Conectar ao `RideStatusGateway` ou manter polling com nota explícita | Julio |
| Indicação de delegação | `DONE` (texto "Motorista vindo de X" / "Delegação via Y" / "Atendimento local") | `apps/web/src/App.tsx:261-267` | Reforçar visualmente (badge, cor) | Julio |
| Acompanhamento do motorista (mapa ou progresso) | `PARTIAL` (barra de progresso linear; ETA fixo 8 min) | `apps/web/src/App.tsx:58-68, 243-250` | Decisão `decisions.md` confirma progress sem mapa para v1; ETA precisa vir do backend | Julio |
| Histórico de corridas (desejável) | `DONE` (lista clicável) | `apps/web/src/App.tsx:301-315` | Paginação se virar muitas corridas | Julio |
| Qualidade visual / responsividade | `NEEDS_VALIDATION` | `apps/web/src/styles.css` (não inspecionado a fundo) | Avaliar em mobile; revisar contraste/acessibilidade | Julio |
| Feedback visual de espera/erro | `PARTIAL` (loading no botão + `<p class="error">`) | `apps/web/src/App.tsx:227-231` | Skeleton / toast para erros assíncronos | Julio |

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
| Distribuição de carga entre instâncias | `NEEDS_VALIDATION` | — | Adicionar label `instance` ou expor via Nginx stub_status | Luiz |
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
| Compensação visível pro cliente | `DONE` (mecanismo existe) | `RidesService.compensateDelegationFailure` | Falta UI/visualização da compensação | Julio + Arthur |

### Semana 7 — 19/06 — Apresentação

| Requisito esperado | Status | Pendências | Responsável sugerido |
|--------------------|--------|------------|----------------------|
| Demo cenário feliz | `PENDING` | Roteiro escrito + dados seed | Todos |
| Demo delegação | `PENDING` | Coordenar com pelo menos outro grupo | Arthur |
| Demo de falha | `PENDING` | Cenário reproduzível (script de injeção) | Arthur |
| Dashboards ao vivo | `PARTIAL` | Dashboard local Prometheus/Grafana existe | Dashboard oficial integrado ao Core ainda depende da stack do Core | Arthur / Luiz |
| `CONTRIBUTIONS.md` e peer review | `PENDING` | Preencher na véspera | Todos |

---

## 5. Checkpoint atual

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
- `CoreClientService` ainda stubado cria sucesso aparente de delegação sem chamada real ao Core.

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
| D4 | `CoreClientService` como boundary do protocolo Core | "`/core/*` provisório pode mudar quando o contrato real chegar sem espalhar pelo domínio" (`docs/decisions.md:15-17`) | Domínio (`RidesService`) isolado de mudança de protocolo | Stub atual retorna `PENDING_CONTRACT` — fácil esquecer de plugar de verdade | `DONE` (stub) |
| D5 | Nginx round-robin como LB com 2 instâncias da API | Atende item explícito do cronograma da Semana 2 | Atende Req. de "Core enxerga apenas o LB"; permite stress test entre instâncias | Round-robin não considera estado; **WS via LB sem sticky** — com T-BE1 pronto, T-FE8 deve conectar direto à instância (`:3000`) ou configurar `ip_hash` no Nginx para a demo | `DONE` |
| D6 | Front-end v1 com progresso + ETA, sem mapa real | "Evitar tokens externos durante a integração" (`docs/decisions.md:19-21`) | Reduz dependências externas no demo; perde ponto visual no Req. T5 | Pode soar pobre na arguição se o ETA for sempre 8 min | `DONE` |
| D7 | Mecanismos de SD são responsabilidade do Core | "Locks, saga, circuit breaker, consenso, relógios lógicos são consumidos via Core" (`docs/architecture.md:3`) | Reduz drasticamente escopo do cliente | **Em conflito com enunciado oficial Seção 6** — pode custar 18 pontos. Ver [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §12.1 | `NEEDS_VALIDATION` |
| D8 | Política de overflow com 3 critérios (drivers, fila, latência) | `apps/api/src/modules/rides/overflow-policy.ts` + `OVERFLOW_THRESHOLDS` em `@ridefleet/config` | Determinística, configurável e testada; latência média agora vem do interceptor HTTP | Validar em stress test real antes da apresentação | `DONE` (precisa validação manual) |
| D9 | `RideEvent.serviceOrigin` e `logicalTimestamp` (string) já no schema | Reservar campos para Req. 5 (relógios lógicos) | Não há migração necessária quando o relógio entrar | Formato do `logicalTimestamp` (Lamport int vs. vetor JSON) ainda não definido — depende do Core | `PARTIAL` / `NEEDS_VALIDATION` |
| D10 | Logs estruturados pelo padrão definido em `docs/client.md` (`evento`, `corrida_id`, `servico_origem`, `estado_anterior`, `estado_novo`) | Item explícito do cronograma Semana 2 | Logs já estão preparados para correlação com log causal do Core | Sem nível `DEBUG`; sem correlation id global ainda | `DONE` |
| D11 | Jobs BullMQ com 3 tentativas, backoff exponencial e retenção limitada | Evita descarte imediato em falha transitória e impede acúmulo infinito de jobs antigos | `ride-inbound` e `ride-outbound` passam a ter política básica de reprocessamento/descarte | Ainda falta teste automatizado e ajuste fino com carga real | `DONE` (precisa validação manual) |
| D12 | Observabilidade local com Prometheus + Grafana provisionados no compose | Permite testar Semana 2 sem depender da stack oficial do Core | Dashboard local mostra health, filas, latência, runtime Node, targets e alertas; Prometheus carrega recording rules e alertas básicos | Não substitui Grafana/Alertmanager oficial do Core; logs continuam via stdout/Docker, não Loki | `DONE` |

---

## 7. Status dos módulos do back-end

> Para cada módulo, função, arquivos principais, o que já faz, o que falta e relação com requisitos.

### 7.1 `rides`

- **Função:** núcleo do domínio — solicita, encaminha, transita e completa corridas.
- **Arquivos:** `apps/api/src/modules/rides/{rides.controller.ts, rides.service.ts, ride-state.ts, ride-state.spec.ts, overflow-policy.ts, inbound-ride.processor.ts, outbound-ride.processor.ts, rides.module.ts}`.
- **O que já faz:** criação de ride, decisão de overflow, matching local (driver disponível mais antigo), transições com validação por state machine, compensação ao falhar delegação, processor consumindo `ride-inbound`, processor consumindo `ride-outbound` e chamando o boundary `CoreClientService`. **(T-BE2, DONE)** `cancelRide(id, reason?)` + `POST /api/rides/:id/cancel`: cancela de qualquer estado não-terminal de **posse local** (`REQUESTED/MATCHED/CONFIRMED/IN_TRANSIT`) roteando pelo chokepoint `transitionRide` (herda `RideEvent` `ride_cancelled` + broadcast WS `ride.updated`), libera o motorista (`markAvailable`) e notifica o Core se delegada-in. `DELEGATED_OUT→CANCELLED` é rejeitado de propósito (exige compensação coordenada com o Core — T-BE6); `reason` é só logado (`motivo`), sem migration. **(T-BE4, DONE)** `getRideEvents(id)` + `GET /api/rides/:id/events`: expõe o log causal da corrida — consulta dedicada `rideEvent.findMany({ where: { rideId } })` ordenada **numericamente** por `logicalTimestamp` (Lamport) com fallback `createdAt` para eventos legados sem relógio. Read-only (sem broadcast/transição); 404 se a corrida não existe. Mesmo critério do `sortByLamport` do front (`apps/web/src/lib/sim-data.ts`). **(T-BE3, DONE)** `etaMinutes` populado no **match local** (`tryMatchRide`): `estimateRideEta(id)` → `haversineKm(origin, destination)` ÷ `AVERAGE_URBAN_SPEED_KMH` (30 km/h) × 60, arredondado; **default 8 min** quando faltam `lat/lng` ou a distância degenera. Passado como `extraData` no `transitionRide` existente (sem migration/endpoint/broadcast/state machine novos) e exposto em `GET /api/rides/:id`. Corridas delegadas seguem com ETA nulo (não passam por `tryMatchRide`). **(T-BE5, DONE)** counters de domínio (M4): `RidesService` incrementa, via helper defensivo `safeMetric`, os Counters Prometheus `ridefleet_rides_total{type=local|delegated_out}` (em `tryMatchRide`/`markForDelegation`) e `ridefleet_rides_delegated_in_total` (em `receiveDelegatedRide`, **só no create** — `findUnique` prévio ao `upsert` evita contar 2× em re-entrega). Para a UI ao vivo, `getRideFlowStats()` + `GET /api/rides/stats` devolvem `RideFlowStats { local, delegatedOut, delegatedIn }` **derivado do banco** (`prisma.ride.count`, buckets mutuamente exclusivos in→out→local), robusto a restart. `@Get('stats')` é declarado antes de `@Get(':id')`. Side-effect de instrumentação: sem tocar na state machine nem em `recordRideEvent`.
- **O que ainda falta:** integração real com Core, idempotência completa em `receiveDelegatedRide` (o `upsert` + guard do counter já cobrem a contagem; falta validar o caminho de status/reprocessamento), cobrir caminhos críticos com testes.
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
- **O que já faz:** receber delegação de entrada (`POST /rides/incoming` — responde uma proposta **fixa** `eta 300/price 25` se houver motorista, 204 senão), receber assignment (`POST /rides/:rideUuid/assigned` — cria a corrida delegada + `acquireLock`), além de proposta/status manuais.
- **Leitura (T-BE6):** o histórico **real** das nossas tentativas de delegação (`DelegationAttempt`) é exposto pelo módulo `federation` (`GET /api/federation/delegations`) — ver §7.12.
- **O que falta:** proposta de entrada **calculada** (hoje fixa) e propostas de parceiro/vencedor do leilão dependem do contrato do Core (`BLOCKED_BY_CORE`); validar payloads com zod/DTO.
- **Relação com requisitos:** Semana 3 (integração com o Core).

### 7.6 `core-client`

- **Função:** boundary única para chamar o Core (D4).
- **Arquivos:** `apps/api/src/modules/core-client/{core-client.service.ts, circuit-breaker.ts, circuit-breaker.spec.ts, lamport-clock.service.ts, core-client.module.ts}`.
- **O que já faz:** chamadas HTTP **reais** ao Core — `registerGroup` (auto-registro + `X-API-Key`), `requestAuction` (`POST /api/v1/rides`), `acquireLock` (`POST /api/v1/locks/:id`), `notifyStatus` (`PATCH /api/v1/rides/:id/status`), com atualização do relógio de Lamport. **(T-BE6)** Todas as chamadas passam por um **circuit breaker client-side hand-rolled** (`CircuitBreaker`, sem dependência externa): CLOSED/OPEN/HALF-OPEN, `failureThreshold=5`, `cooldownSeconds=30` — **1 breaker sobre a dependência Core** (não por parceiro). É defensivo (re-lança o erro original → o `try/catch` existente degrada para `null`/`undefined`, fluxo da corrida intacto). `getBreakerState()` expõe a leitura (→ `GET /api/federation/breakers`, §7.12). Instrumentado no Prometheus (Gauge `ridefleet_core_breaker_state`, Counter `ridefleet_core_breaker_transitions_total{to}`) via hook defensivo.
- **O que falta:** retry policy/backoff e timeouts explícitos por chamada; alinhar formatos de resposta quando o contrato do Core fechar.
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
- **O que falta:** front migrar do polling para WS (**T-FE8**, ainda `PENDING`); cuidar do LB sem sticky session na demo (ver D5 / §8).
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
| Tela única `App.tsx` | `DONE` | SPA com formulário + status + histórico |
| Solicitar corrida | `DONE` (campos textuais) | `apps/web/src/App.tsx:179-232` — sem mapa, sem autocomplete |
| Status da corrida em tempo real | `PARTIAL` | Front ainda em polling 2,5 s; **backend WS já pronto (T-BE1 DONE)** — gateway conectado, emite `ride.updated` por transição e aceita `ride.subscribe`. Falta o front migrar (**T-FE8**, `PENDING`) |
| Indicação de delegação | `DONE` | Texto "Motorista vindo de X" / "Delegação via Y" / "Atendimento local" (`apps/web/src/App.tsx:261-267`) |
| Acompanhamento — mapa ou progresso | `PARTIAL` | Barra de progresso linear; ETA hardcoded em 8 min quando ausente (`apps/web/src/App.tsx:243`) |
| Ações manuais (Confirmar/Iniciar/Concluir) | `DONE` | Botões desabilitam conforme `canAdvanceRide` (`apps/web/src/App.tsx:42-48`) |
| Histórico de corridas | `DONE` | Lista clicável seleciona a corrida ativa |
| Polling vs. WS | `DECIDED` | **WS + fallback para polling.** Backend habilitado em T-BE1; front consome em T-FE8 (com fallback automático ao polling se o socket cair) |
| Feedback de erro | `PARTIAL` | `<p class="error">` simples |
| Qualidade visual / responsividade | `NEEDS_VALIDATION` | `styles.css` não revisado em profundidade |

**Limitações atuais conhecidas:**

- Não há autenticação (qualquer um pode criar passageiro e solicitar).
- Não há separação visual entre "ride do meu serviço" e "ride delegada de outro serviço" no histórico.
- ETA: `etaMinutes` agora é populado no match local (T-BE3 — haversine ÷ 30 km/h, default 8 min sem coords); o front mantém `?? 8` como rede de segurança até o passe de fiação (T-FE4). Corridas delegadas ainda ficam com ETA nulo.
- Sem `cancelar corrida` na UI, apesar de `CANCELLED` existir na state machine.

---

## 9. Status da integração com Core

### 9.1 Rotas provisórias encontradas

`apps/api/src/modules/delegation/delegation.controller.ts` expõe sob prefixo `/core`:

| Verbo | Rota | Função |
|-------|------|--------|
| POST | `/core/delegations/incoming` | Recebe ride delegada de outro serviço (cria local com `delegatedFromService`) |
| POST | `/core/delegations/proposal` | Registra proposta de delegação (atual: stub) |
| POST | `/core/delegations/accepted` | Aceita delegação por id (atual: stub) |
| POST | `/core/rides/:id/status` | Notifica status de corrida ao Core (atual: stub) |

### 9.2 `CoreClientService`

**Faz chamadas HTTP reais** ao Core (`registerGroup`/`requestAuction`/`acquireLock`/`notifyStatus`, com `X-API-Key` e propagação de Lamport) — não é mais stub. **(T-BE6)** Todas as chamadas passam por um **circuit breaker client-side** (`circuit-breaker.ts`, hand-rolled, sem dependência externa): 1 breaker sobre a dependência Core, defensivo (re-lança o erro original → callers degradam para `null`/`undefined`), com estado legível via `getBreakerState()` (exposto em `GET /api/federation/breakers`) e métricas Prometheus. Cumpre **Req. 4 (circuit breaker se for do cliente)**. As respostas concretas do leilão/lock ainda dependem do contrato final do Core.

### 9.3 Contratos existentes ou ausentes

- **Existentes (lado do cliente, especulativos):** `DelegatedRideDto`, `CoreDelegationProposal` em `packages/shared/src/index.ts`.
- **Ausentes:** definição oficial do Core — schema final de payloads, headers (correlation id, logical timestamp), códigos de erro, política de retry.

### 9.4 Dependências para finalizar

- Spec da API do Core (texto + OpenAPI/protobuf/IDL conforme decisão Core).
- Schema de eventos para `logicalTimestamp` (formato Lamport int vs. vetorial JSON).
- Endpoint de auditoria do Core (Req. 5).
- Testes de contrato do Core para rodar no nosso CI.

### 9.5 O que Arthur Neto precisa validar

1. **Divergência de escopo dos mecanismos** (ver `PROJECT_SPEC.md` §12.1).
2. Formato e propagação de `logicalTimestamp`.
3. Política de timeout para `requestDelegation` (quantos ms até desistir e tentar outro).
4. Estratégia de retry e idempotência (`Idempotency-Key` header? `externalRideId` suficiente?).
5. Como o Core notifica o cliente de **falhas em parceiros** (webhook? polling? evento via fila do Core?).

### 9.6 Riscos de quebra futura

- Mudanças de rota no Core (`/core/delegations/proposal` é nosso, não dele) podem forçar refactor.
- Mudança de protocolo (REST → gRPC, p.ex.) quebra `core-client.service.ts` e `CoreClientModule`.
- Formato do `logicalTimestamp` ainda livre — qualquer formato escolhido vai afetar `RideEvent` e o endpoint de auditoria.

---

## 10. Status de observabilidade

| Item | Status | Evidência | Pendência |
|------|--------|-----------|-----------|
| Endpoint `/health` | `DONE` (`UP`/`DEGRADED`) | `apps/api/src/modules/health/{health.controller.ts, health.service.ts}` | Adicionar caminho `DOWN` real |
| Endpoint `/metrics` | `PARTIAL` | `apps/api/src/modules/observability/{metrics.controller.ts, metrics.service.ts,http-latency.interceptor.ts}` | Gauges, runtime e counters de domínio (T-BE5) OK; falta histogram por rota/status e throughput |
| Logs estruturados Pino JSON | `DONE` | `apps/api/src/common/logging/structured-logger.service.ts` | Adicionar `correlation_id` |
| Eventos de corrida persistidos | `DONE` (com `serviceOrigin`, `logicalTimestamp?`) | `apps/api/src/modules/rides/rides.service.ts:272-297` (recordRideEvent), `prisma/schema.prisma:74-88` | Popular `logicalTimestamp` de verdade (Req. 5) |
| Prometheus local | `DONE` | `infra/prometheus/prometheus.yml`, `infra/prometheus/rules/ridefleet.yml` | Target compose pode ficar `DOWN` no modo `pnpm dev`, esperado |
| Dashboard Grafana local | `DONE` | `infra/grafana/dashboards/ridefleet-overview.json` | Evoluir com métricas de domínio na Semana 5 |
| Dashboards Grafana do Core | `BLOCKED_BY_CORE` | — | Aguardar configuração Core |
| Alertas locais | `DONE` | `infra/prometheus/rules/ridefleet.yml` | Alertmanager/Grafana oficial depende do Core |
| Métricas-chave (rides locais vs. delegadas, throughput, latência endpoint, fila) | `PARTIAL` | Ver Seção 4, Semana 5 | Rides locais/delegadas in/out **DONE (T-BE5)** (`/metrics` + `GET /api/rides/stats`); falta throughput e histogram por rota/status |

---

## 11. Status de CI/CD

| Item | Status | Evidência | Pendência |
|------|--------|-----------|-----------|
| Workflow de CI no GitHub Actions | `DONE` | `.github/workflows/ci.yml` | — |
| Build via Turbo | `DONE` | `pnpm build` no workflow | — |
| Testes Vitest | `DONE` (estreito) | `apps/api/src/modules/rides/ride-state.spec.ts`; `apps/web` usa `--passWithNoTests` | Aumentar cobertura |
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
- **Evidências:** Prometheus em `http://localhost:9090`; Grafana em `http://localhost:3001`; target `ridefleet-api-dev` fica `UP` quando a API roda via `pnpm dev`.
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
| Frontend (`apps/web`) / UX da delegação visível / Cancelamento na UI / Conectar (ou não) ao WebSocket gateway | **Julio Cezar** | Hercules (para entender estados) | Frontend. Responsável também por demos visuais na Semana 7. |

> Esta matriz é **sugestão inicial** baseada nos papéis informados; cada PR deve confirmar o responsável real. Não atribui contribuição artificial a ninguém — `docs/CONTRIBUTIONS.md` (a preencher) é a fonte final.

---

## 15. Mapa de pendências

Pendências priorizadas. Cada item tem **descrição**, **motivo**, **requisito relacionado**, **responsável sugerido** e **critério de aceite**.

### 15.1 Alta prioridade

| # | Descrição | Motivo | Requisito | Responsável | Critério de aceite |
|---|-----------|--------|-----------|-------------|-------------------|
| H5 | Cobrir `RidesService.requestRide`, `markForDelegation` e `compensateDelegationFailure` com testes | Caminhos críticos sem rede de segurança; arguição individual da apresentação penaliza não saber explicar | Avaliação eixo E1 + I2 | Hercules Oliveira | Vitest com Prisma mock (ou banco em container) verde no CI; cobertura mínima dos 3 métodos |

### 15.2 Média prioridade

| # | Descrição | Motivo | Requisito | Responsável | Critério de aceite |
|---|-----------|--------|-----------|-------------|-------------------|
| M1 | Decidir polling vs. WebSocket no front e implementar/documentar | `RideStatusGateway` existe mas não é injetado nem consumido | Semana 4 (status em tempo real) | Julio Cezar | ✅ **Backend resolvido (T-BE1):** gateway injetado em `RidesService`, emite após cada transição, `ride.subscribe` adicionado. Resta o front conectar (**T-FE8**) |
| M3 | Migrar `db:push` para `db:migrate` versionado | Schema vai evoluir; sem migration vira artigo de fé | Boa prática + Semana 5 (deploy) | Hercules Oliveira | Pelo menos 1 migration em `apps/api/prisma/migrations/`; CI roda `prisma migrate deploy` em job de integração futuro |
| M4 | Implementar counters / histograms de domínio Prometheus | Métricas-chave da Semana 5 ainda não existem | Req. T1 | Luiz Davi | `ridefleet_rides_total{type=local|delegated_out|delegated_in}`, histogram de latência por rota, counter de erros 4xx/5xx |
| M5 | Adicionar `pnpm lint` ao workflow CI | Lint local existe mas não é executado no PR | Req. T2 | Luiz Davi | Job CI falha quando `eslint` quebra |
| M6 | Testes de integração com Postgres+Redis no CI | Hoje só state machine é testada | Req. T2 | Luiz Davi | Step do CI levanta `services: postgres` e `services: redis` e roda um teste e2e contra `/api/rides` |
| M7 | UI: badge/cor para corridas delegadas no histórico | Transparência da delegação fica fraca como texto pequeno | Req. T5 (Front-end) | Julio Cezar | Card do histórico mostra origem visualmente (cor/ícone) quando `delegatedFromService` está preenchido |
| M8 | UI: ação de cancelar corrida | State machine suporta `CANCELLED` mas UI não usa | Req. T5 + Semana 1 | Julio Cezar + Hercules Oliveira | ✅ **Backend resolvido (T-BE2):** `POST /api/rides/:id/cancel` + `cancelRide` + `IN_TRANSIT→CANCELLED` (não-terminais locais; `DELEGATED_OUT` fora de propósito → T-BE6). Resta o **passe de fiação no front (T-FE4):** habilitar o botão "Cancelar" e ligar à rota |
| M9 | ETA dinâmico no backend | `etaMinutes` nunca é populado — front faz fallback hardcoded de 8 min | Req. T5 / arguição | Hercules Oliveira | ✅ **Resolvido (T-BE3):** `tryMatchRide` grava `etaMinutes` via heurística haversine ÷ 30 km/h (`AVERAGE_URBAN_SPEED_KMH`), default 8 min sem coords, passado no `transitionRide`. Exposto em `GET /api/rides/:id`. Resta o **passe de fiação no front (T-FE4):** remover o `?? 8` onde já vier real |
| M10 | Documentar em `decisions.md` thresholds atuais e por quê | `maxPendingRides=5` e `degradedAverageLatencyMs=1000` ainda não foram justificados em ata | Boa prática + arguição | Luiz Davi | Entrada nova em `docs/decisions.md` com valores e racional |

### 15.3 Baixa prioridade

| # | Descrição | Motivo | Requisito | Responsável | Critério de aceite |
|---|-----------|--------|-----------|-------------|-------------------|
| L1 | Limpar módulo `realtime` se decisão M1 for "manter polling" | Código órfão polui repo | — | Julio Cezar | `realtime.module.ts` removido ou marcado como reservado |
| L2 | Substituir `as any` em `rides.service.ts` por tipos Prisma corretos | Reduz risco de runtime bug | — | Hercules Oliveira | `as any` removido nos `data: {...}` do Prisma |
| L3 | `correlation_id` global propagado nos logs | Facilita arguição/observabilidade fina | Req. T1 | Luiz Davi | Middleware Nest adiciona `req.id`, `StructuredLogger` aceita campo |
| L4 | Tradução total de `docs/architecture.md` para PT-BR ou padronização EN | Mistura de idiomas no repo | — | Julio Cezar | Doc consistente em um idioma |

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
