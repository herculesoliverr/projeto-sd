# Runbook

## Local Setup

Use this mode for day-to-day development: Postgres and Redis run in Docker, while API/Web run through `pnpm dev`.

```bash
pnpm install
cp .env.example .env
cp .env apps/api/.env
docker compose -f infra/compose/docker-compose.yml up -d postgres redis
pnpm --filter @ridefleet/api db:deploy
pnpm dev
```

> Por padrão o `.env.example` aponta `CORE_BASE_URL` para o Core na LAN (`http://192.168.1.237:8080`) e `PUBLIC_SERVICE_URL`/`PORT` para esta máquina (`http://192.168.1.125:3200`). Ajuste ambos à sua rede; use `http://localhost:8080` se rodar o Core localmente.

API: `http://localhost:3200`

API docs: `http://localhost:3200/docs`

Health: `http://localhost:3200/health`

Metrics: `http://localhost:3200/metrics`

Web: `http://localhost:5173`

Load balancer: `http://localhost:8081`

Postgres: localhost:5432
Database: ridefleet
User: ridefleet
Redis: localhost:6379

## Observability Setup

Prometheus and Grafana can run alongside `pnpm dev`. Prometheus scrapes the local dev API through `host.docker.internal:3200`.

```bash
docker compose -f infra/compose/docker-compose.yml up -d prometheus grafana
```

Prometheus: `http://localhost:9090`

Prometheus targets: `http://localhost:9090/targets`

Prometheus rules: `http://localhost:9090/rules`

Prometheus alerts: `http://localhost:9090/alerts`

Grafana: `http://localhost:3001`

Grafana login: `admin` / `123456`

If an old `ridefleet-grafana` volume already exists, Grafana may keep the previous password. Use the password already set in that volume, or recreate/reset the volume intentionally before the demo.

Dashboard: `Dashboards -> RideFleet -> RideFleet Semana 5 - Observability`

Expected Prometheus targets during local `pnpm dev`:

- `ridefleet-api-dev` should be `UP` (scrapes the dev API at `host.docker.internal:3200`).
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
curl http://localhost:3200/health
curl http://localhost:3200/metrics
curl http://localhost:3200/api/rides/stats
curl http://localhost:3200/api/federation/breakers
```

Create a passenger:

```bash
curl -X POST http://localhost:3200/api/passengers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada Lovelace","phone":"34999990000"}'
```

Create a driver:

```bash
curl -X POST http://localhost:3200/api/drivers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Grace Hopper","vehiclePlate":"SD-1426"}'
```

Request a ride using a real passenger id returned by the passenger creation call. Keep `lat`/`lng` in the payload: local matching can fall back without coordinates, but outbound delegation to the Core now validates coordinates before requesting an auction.

```bash
curl -X POST http://localhost:3200/api/rides \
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
docker compose -f infra/compose/docker-compose.yml logs -f api-1 api-2 client-lb
```

When the API is running through `pnpm dev`, API logs appear in the terminal running `pnpm dev`, not in Docker logs.

## Useful Commands

```bash
pnpm build
pnpm test
pnpm --filter @ridefleet/api test:contract
pnpm typecheck
pnpm --filter @ridefleet/api db:generate
pnpm --filter @ridefleet/api db:deploy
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

O Core alcança o nosso cliente pelo `PUBLIC_SERVICE_URL` registrado — hoje `http://192.168.1.125:8081` (host, via o LB `client-lb`), **não** pelas instâncias `api-1`/`api-2` diretamente. Dentro da rede do compose o LB responde como `client-lb:80`.

## Integração com o Core (testes T-CORE)

Spec completa: [`docs/specs/CORE_INTEGRATION_TEST_SPEC.md`](specs/CORE_INTEGRATION_TEST_SPEC.md). O Core é um repo separado (Python/FastAPI), clonado como irmão deste em `../ridefleet-core`.

### 1. Subir o Core (pré-requisito de tudo)

```bash
cd ../ridefleet-core
docker compose -f infra/docker-compose.core.yml up -d --build
curl http://localhost:8080/api/v1/health          # → {"status":"ok","version":"0.4.0",...}
```

Serviços/portas do Core no host: `core:8080`, `rabbitmq:5672/15672/15692`, `prometheus:9090`, `grafana:3000` (admin/`ridefleet`). O Postgres do Core **não** publica porta no host. Swagger em `http://localhost:8080/docs`; RabbitMQ UI em `http://localhost:15672` (ridefleet/ridefleet). Rodar a suíte interna do Core: `docker compose -f infra/docker-compose.test.yml up --build --abort-on-container-exit` (pytest, SQLite em memória).

**Armadilhas (2026-06-17):**

- **Porta 8080 já alocada:** se um stack antigo do nosso cliente estiver no ar, o serviço `web` (`compose-web-1`) segura `:8080`. Parar antes: `docker compose -f infra/compose/docker-compose.yml stop web` (ou `docker stop compose-web-1`).
- **`core` sobe sem rede:** se o 1º `up` falhar no bind da porta, o container `core` pode ficar criado **sem rede** (crash-loop com `name resolution` no `db`). Corrigir com `docker compose -f infra/docker-compose.core.yml up -d --force-recreate core`.

### 2. Rodar a suíte de integração (nosso cliente ↔ Core)

```bash
pnpm --filter @ridefleet/api test:integration
```

Com o Core no ar, roda `test/integration/**/*.int-spec.ts`. Sem o Core, o `global-setup` marca `CORE_UP=0` e as suítes se **auto-pulam** (verde). Override do alvo: `CORE_BASE_URL=http://host:8080`.

**Rodar SÓ um arquivo** (ex.: um teste de federação) — usar pattern nu, **não** `-- <path>\*\* (este não filtra o vitest):

```bash
pnpm --filter @ridefleet/api exec vitest run --config vitest.integration.config.ts fed-inbound-21
```

> ⚠️ **Higiene do Core (importante).** As suítes de **contrato** (`contract-*.int-spec.ts`) registram grupos com `uniqueGroupId` → cada `test:integration` completo adiciona ~40 grupos ao Core. O leilão faz _scatter_ paralelo a TODOS os grupos registrados e **satura já com ~42 grupos** (propostas dão timeout, leilão fecha `no_proposals`). Portanto: os testes de **federação** (`fed-*.int-spec.ts`) exigem **Core enxuto** — recriá-lo pelo ciclo de vida dele **antes** (`cd ../ridefleet-core && docker compose -f infra/docker-compose.core.yml down -v && up -d`, depois re-subir o overlay) e rodar **só o arquivo alvo**. Nunca mutar o DB do Core (ele é imutável; só se recria pelo ciclo de vida). No CI o Core é fresh por execução, então o problema não ocorre lá.

### 3. Federação local: 2ª instância (group-17b) + mock-partner

Para testar delegação entre serviços sem outro grupo (ver spec §5). Requer o Core no ar (cria a rede externa `ridefleet-net`).

```bash
# overlay completo (2ª instância real + parceiro-stub)
docker compose -f infra/compose/docker-compose.integration.yml up -d --build
# só o parceiro leve (rápido), com comportamento configurável:
MOCK_MODE=accept   docker compose -f infra/compose/docker-compose.integration.yml up -d --build mock-partner
#   MODE: accept | pass | slow | crash-after-win ; MOCK_PRICE / MOCK_ETA / MOCK_GROUP_ID
```

Debug a partir do host: `api-b` em `http://localhost:3100`, `mock-partner` em `http://localhost:8090/health`. Verificar que registraram: `GET /api/v1/groups` (com `X-API-Key`) deve listar `group-17b` e `mock-partner`.

> O overlay e o `docker-compose.yml` base compartilham o nome de projeto `compose`; ao subir o overlay aparece um aviso de _orphan containers_ (containers da base). É cosmético — ou use `-p ridefleet-it` para isolar.

### 4. Teardown

```bash
docker compose -f infra/compose/docker-compose.integration.yml down            # 2ª instância + mock
cd ../ridefleet-core && docker compose -f infra/docker-compose.core.yml down    # Core (use -v para apagar volumes)
```

### 5. CI de integração (T-CORE-51 — nightly/manual)

Workflow `.github/workflows/integration.yml` (gatilhos: `workflow_dispatch` + `schedule` nightly 06:00 UTC). **NÃO é gate de PR** — é caro (~25–30min), sobe o Core + overlay, recria o Core ENXUTO entre arquivos (higiene §10.1/ENV-3) e inclui o teste de caos (T-CORE-40) que para/sobe o Core. A orquestração vive em `scripts/ci-integration.sh` (rodável localmente: `CORE_DIR=../ridefleet-core bash scripts/ci-integration.sh`).

O script: builda `ridefleet-api-fixed:int`, sobe Core+overlay, e p/ CADA `*.int-spec.ts` recria o Core fresh + flush do backlog BullMQ (`redis-cli FLUSHALL`) + reconfigura o mock no modo do teste (mapa arquivo→modo: a maioria `pass`; `fed-compensation-31`=crash-after-win; `fed-auction-timeout-32`=slow) + roda só aquele arquivo + coleta `/metrics` do Core. Ao fim: logs do overlay + teardown. `fed-auction-22` fica de FORA (precisa de 6 combinações com `MOCK_PRICE/ETA/GROUP_ID` distintos → roda manualmente).

**Pré-requisitos p/ ficar verde no Actions real:**

1. Secret `CORE_REPO_TOKEN` — PAT com leitura no repo do Core (`Matt1211/ridefleet-core-sin142`; owner distinto → o `GITHUB_TOKEN` não alcança). Criar em: **Settings → Secrets and variables → Actions → New repository secret** com o nome `CORE_REPO_TOKEN`.
2. A imagem `ridefleet-api-fixed:int` precisa conter os **gap-fixes (GAP-1/2/3/4)**. Enquanto os PRs de GAP não entrarem na `main`, o `docker build` da branch NÃO os inclui → os testes de federação que dependem deles (ex.: 20/21 dependem de GAP-1/2/3) falhariam. Depois do merge dos GAPs, o build da `main` já os traz. (Ver §10.2 da spec.)

**Executar `fed-auction-22` manualmente** (6 combinações com `MOCK_PRICE`/`ETA`/`GROUP_ID` distintos — fora do CI automático):

```bash
pnpm --filter @ridefleet/api test:integration -- fed-auction-22
```

Ou via vitest diretamente (requer Core + overlay no ar):

```bash
pnpm --filter @ridefleet/api exec vitest run --config vitest.integration.config.ts fed-auction-22
```

Artefatos publicados: `core-metrics-<arquivo>.txt` (counters do Core por teste) + `overlay-logs.txt`. As cadeias de `/audit` aparecem no output dos próprios testes (capturado no log do job).
