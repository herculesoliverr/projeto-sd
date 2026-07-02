# Architecture Decisions

## Monorepo

Use `Turborepo + pnpm` to keep the academic project understandable while still supporting independent API, web and package builds.

## Queue

Use Redis with BullMQ. Jobs only carry `rideId` and metadata; durable ride data remains in PostgreSQL.

## Persistence

Use Prisma with PostgreSQL so domain tables and audit events are explicit and easy to inspect during demos.

## Core Integration

Keep all Core calls behind `CoreClientService` so the federation protocol never leaks into the domain layer. The official Core contract (FastAPI v0.4.0) is now in place: registration (`POST /api/v1/groups/register` → `X-API-Key`), rides, locks, status and audit under `/api/v1/*`, plus the two inbound callbacks we serve (`POST /rides/incoming`, `POST /rides/{uuid}/assigned`). `CORE_BASE_URL` points to the Core wherever it runs (LAN or `localhost`).

## Frontend Map

The UI renders a real interactive map with **Mapbox GL** (`react-map-gl` / `mapbox-gl`), replacing the v1 progress-only indicator. The public token comes from `VITE_MAPBOX_TOKEN` (baked into the web bundle at build time; gitignored — never commit the real value). When the token is absent the map degrades gracefully to a placeholder instead of breaking the page. The `[lat,lng] → [lng,lat]` conversion is isolated at the Mapbox boundary (`RideMap.tsx`).

## Logical Clocks (Lamport)

Implemented a `LamportClockService` to ensure causal ordering of events across the distributed federation. Every significant event (state transition, delegation) is stamped with a logical timestamp that is synchronized with the Core and other services via the `update(receivedTimestamp)` mechanism.

## Core Auto-Registration

The service automatically registers with the Core API during the `onModuleInit` lifecycle hook. This ensures the group is always known to the Core, retrieves the necessary `X-API-Key` for authenticated requests, and updates its callback URL dynamically.

## Distributed Mechanisms via Core

Following the interpretation of the client schedule, we decided to explicitly consume the Core's distributed lock and auction mechanisms.

- **Locks:** Acquired via the Core's `/locks` API before an incoming assignment is persisted. If the lock is denied, the callback returns `409` and no local ride is created. If local persistence fails after acquisition, the client attempts to release the lock.
- **Consensus:** Implemented via the Core's auction system. Our service acts as both a requester (when congested) and a participant (submitting ETA/Price proposals).
- **Network timeout:** Every outbound Core request uses `AbortSignal.timeout(CORE_HTTP_TIMEOUT_MS)`, defaulting to 5 seconds, in addition to the auction timeout communicated in the payload.

## ETA Estimation (M9)

We populate `Ride.etaMinutes` at local match time (`RidesService.tryMatchRide`) using a simple server-side heuristic instead of a routing service: the straight-line (haversine) distance between `origin` and `destination` divided by an average urban speed of **30 km/h** (`AVERAGE_URBAN_SPEED_KMH`). Demo addresses may carry only a `label` (no `lat`/`lng`), and the `GeoPoint` JSON columns are loosely typed, so we fall back to a **default of 8 minutes** whenever coordinates are missing/invalid or the distance degenerates — the same value the frontend uses as its `etaMinutes ?? 8` safety net. Delegated rides (`delegated_in`/`delegated_out`) keep a null ETA because they do not flow through `tryMatchRide`.

## Idempotency and External IDs

To prevent duplicate processing of delegated rides, we use the Core's `rideUuid` as the primary identifier in our database. Incoming requests use an `upsert` strategy to ensure that re-deliveries of the same delegation do not create multiple ride records.

## Domain Flow Counters (M4)

We expose the "local fleet vs delegated (in/out)" breakdown through **two sources, one per consumer**, on purpose:

- **Prometheus Counters** (`ridefleet_rides_total{type=local|delegated_out}` and `ridefleet_rides_delegated_in_total`) are incremented at the three transition points in `RidesService` — `tryMatchRide` (local), `markForDelegation` (delegated out), and `receiveDelegatedRide` (delegated in). They are the literal deliverable for `/metrics` (Grafana) and carry standard Counter semantics: cumulative since process start, so they **reset on restart**. `delegated_in` is incremented only on a genuine create (a `findUnique` precedes the `upsert`), so re-deliveries of the same delegation never double-count.
- **A DB-derived aggregate** (`GET /api/rides/stats` → `RideFlowStats { local, delegatedOut, delegatedIn }`, via `prisma.ride.count`) feeds the live Federation UI (§7.1). It is robust to restart and naturally deduplicated (one ride row regardless of re-deliveries). Buckets are mutually exclusive in priority order: `delegatedFromService` set → **in**; else `delegatedToService` set → **out**; else a local driver assigned → **local**.

The two answer different questions (cumulative flow since start vs current distribution), which is why the UI reads the DB aggregate rather than `counter.get()`. The endpoint lives in the `rides` module (domain data) — not `/health`, which stays focused on queue/health pressure — and `@Get('stats')` is declared before `@Get(':id')` so the literal segment is not captured as a ride id. Counter increments run inside a defensive `safeMetric` wrapper: an instrumentation failure must never break the ride flow, and no state-machine or `recordRideEvent` change is involved.

## Federation Read Surface + Client-side Circuit Breaker (T-BE6)

The Federation panel (§7.3–7.5) wants to show the auction, the distributed locks, and the circuit breakers. The frontend's example data models these as the **global Core/partner view** (auction proposals per partner with a winner, a lock table across services, one breaker per partner). This service is a _spoke_, not the hub: the Core runs the auction, holds the global locks, and talks to the partners. So T-BE6 exposes only the **slice that is genuinely ours**, and never fabricates the Core's view (honesty, §10.7). We decided per mechanism:

- **Auction (§7.3) → real, via `DelegationAttempt`.** `GET /api/federation/delegations` returns `DelegationAttemptView[]` — our real attempts to hand a ride to the Core (PENDING → SUBMITTED/FAILED, with `targetService`, `failureReason`, and the ride's current status for context), newest first. This is the honest local slice of "the auction". The partner proposals and the auction winner are the Core's to expose and stay **BLOCKED_BY_CORE**. (The _incoming_ proposal we answer is a **calculated bid** — see Auction Price Engine below — but the Core's global auction view, with all partners' proposals and the winner, stays BLOCKED_BY_CORE.)
- **Circuit breaker (§7.5 / REQ 4 "se for do cliente") → real, client-side.** A hand-rolled, dependency-free `CircuitBreaker` (no `opossum`) wraps **every** outbound `fetch` to the Core in `CoreClientService` (`registerGroup`, `requestAuction`, `acquireLock`, `releaseLock`, `notifyStatus`). It is **one breaker per remote dependency** — the Core — not one per partner (the per-partner breakers belong to the Core). States CLOSED/OPEN/HALF-OPEN with `failureThreshold=5`, `cooldownSeconds=30`, `historyLimit=10`. Its readable state is exposed at `GET /api/federation/breakers`. Callers degrade explicitly: auction/status paths return an empty result for compensation, while lock failure rejects the incoming assignment instead of accepting ownership without mutual exclusion.
- **Locks (§7.4) → enforcement real / read view BLOCKED_BY_CORE.** `acquireLock` returns a success flag used by the assignment callback, so a ride is accepted only after mutual exclusion is confirmed. There is still no list/read endpoint in the Core contract, so we hold no honest global lock table; the front keeps `LocksTable` as `[SIM]`.

The read surface is a dedicated `FederationModule` (a read-only controller + service), not WebSocket events — on-demand reads in the style of the sibling endpoints. `PrismaService` and `MetricsService` are `@Global`, so the module only imports `CoreClientModule`. As a bonus that fits observability, the breaker also emits Prometheus metrics — a Gauge `ridefleet_core_breaker_state` (0 closed / 1 half-open / 2 open) and a Counter `ridefleet_core_breaker_transitions_total{to}` — updated through a defensive `onTransition` hook (a metric failure never affects the breaker).

## Thresholds de Overflow (M10)

Dois valores de configuração definem a política de overflow/delegação (`shouldOverflow` em `overflow-policy.ts`):

- **`maxPendingRides = 5`** — número máximo de corridas em estado REQUESTED aguardando matching local antes que o sistema comece a delegar a um parceiro. Linha de base para uma pequena frota de demonstração (3–5 motoristas): aceitar mais corridas do que a frota consegue absorver apenas piora a latência para todos. Configurável para stress tests via `@ridefleet/config`.
- **`degradedAverageLatencyMs = 1000`** — latência de resposta HTTP (média móvel sobre requisições recentes) acima da qual o serviço é considerado sob pressão e passa a delegar novas corridas. 1 segundo é um SLA informal para matching local de corrida; acima disso, o serviço se beneficia delegando em vez de acumular fila. Configurável via `@ridefleet/config`.

Ambos os valores foram intencionalmente definidos de forma conservadora para o cenário de demonstração. Em uma frota de produção, deveriam ser calibrados contra throughput real e capacidade de motoristas.

## Auction Price Engine (C-BE-08)

Outgoing auction proposals (`POST /rides/incoming` response) use a calculated price and ETA instead of fixed values:

- **`estimatedPrice`** = `1.00 + 0.30 × distKm` (base rate + per-km rate). Falls back to `5.0` when coordinates are absent.
- **`estimatedEta`** (seconds) = `(distKm / 30) × 3600`. Falls back to `300` (5 min) when coordinates are absent.

Distance is computed via `haversineKm` (same function used for local ETA), so two instances competing in the same auction propose different prices when their routes differ. The base/per-km rates were tuned **deliberately aggressive** (down from the original `5.00 + 2.50 × distKm`) to stay competitive in the Core's inbound auction, whose winner is chosen by **lowest `estimatedPrice` → lowest `estimatedEta` → lexicographic `groupId`**. The rates are constants in `delegation.controller.ts`, easy to recalibrate (competitiveness × margin).

## Deploy Automatizado (M11 / T2 / C-DEMO-04)

O critério T2 do enunciado menciona "deploy automatizado" como etapa do pipeline CI/CD. Optamos pela **Opção C** (justificativa formal):

- **Motivo:** o Core não define um ambiente de destino para o deploy. Como serviço acadêmico sem servidor de produção provisionado, o conceito de "deploy" não tem um destino natural além do ambiente de integração local (Docker Compose).
- **Substituto adotado:** o pipeline de CI (`.github/workflows/ci.yml`) executa **build de imagem Docker** em cada push para `main` (via `pnpm build` + `docker build` implícito). Isso satisfaz a prova de entrega artefatual exigida pela disciplina.
- **Evidência:** job `test-unit` realiza `pnpm build` (compila API + Web); job `test-e2e` sobe a API em container com Postgres e Redis reais e executa testes E2E, provando que o artefato é deployável.
- **Limitação documentada:** não há push para um registry (GHCR/Docker Hub) neste ciclo. Para uma edição futura, adicionar job `docker push ghcr.io/...` condicional à `main` seria o próximo passo natural.
