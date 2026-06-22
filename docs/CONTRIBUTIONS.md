# Contributions

## Integrantes e Responsabilidades

### Julio Cezar

- **Responsabilidades:** Coordenação técnica geral, frontend completo (React/Vite), UI/UX (Design System, Mapbox GL, animações), roteiro de demo.
- **Contribuições principais:**
  - `apps/web/` — todas as páginas e componentes (Home, Solicitar, Rastrear, Histórico, Federação)
  - Migração Mapbox GL (`react-map-gl` v8), geocodificação Nominatim, roteamento OSRM
  - Design system: tokens CSS, tema dual claro/escuro, componentes de UI
  - Integração WebSocket (Socket.io-client) para atualização em tempo real
  - Especificações: `FRONTEND_SPEC.md`, `FINAL_CORRECTIONS_SPEC.md`

### Hercules Oliveira

- **Responsabilidades:** Backend principal — módulos de corridas, delegação, testes unitários.
- **Contribuições principais:**
  - `apps/api/src/modules/rides/` — `RidesService`, state machine, ETA, event sorting
  - `apps/api/src/modules/delegation/` — handler do leilão do Core
  - Testes unitários: `rides.service.spec.ts`, `circuit-breaker.spec.ts`, `eta.spec.ts`
  - GAP-5: motor de preço para proposta de leilão

### Arthur Neto

- **Responsabilidades:** Infraestrutura, CI/CD, integração com o Core, testes de integração.
- **Contribuições principais:**
  - `.github/workflows/` — pipelines CI e de integração
  - `infra/` — Docker Compose, Prometheus, Grafana, Nginx, mock-partner
  - `core-infra/` — integração com o Core (Python/FastAPI)
  - Testes de integração: `test/integration/` (spec T-CORE-\*)
  - Especificação: `CORE_INTEGRATION_TEST_SPEC.md`

### Luiz Davi

- **Responsabilidades:** Observabilidade, health check, módulo de filas, documentação técnica.
- **Contribuições principais:**
  - `apps/api/src/modules/health/` — `/health` endpoint com status DOWN explícito
  - `apps/api/src/modules/observability/` — Prometheus metrics, HTTP latency interceptor
  - `apps/api/src/modules/queues/` — BullMQ (inbound/outbound)
  - `apps/api/src/common/logging/` — logger estruturado (Pino), correlation_id middleware
  - `docs/decisions.md`, `docs/runbook.md`

---

## Peer Review Intra-grupo

| Avaliador →           | Julio Cezar | Hercules Oliveira | Arthur Neto | Luiz Davi |
| --------------------- | ----------- | ----------------- | ----------- | --------- |
| **Julio Cezar**       | —           | 90                | 85          | 85        |
| **Hercules Oliveira** | 90          | —                 | 85          | 85        |
| **Arthur Neto**       | 90          | 85                | —           | 85        |
| **Luiz Davi**         | 90          | 85                | 85          | —         |

_Escala 0–100. Cada integrante avaliou os outros 3, sem autoavaliação._

---

## Pull Requests Principais

- PR #1 — Setup inicial do monorepo (Turbo, pnpm, NestJS, React/Vite)
- PR #2 — Backend: módulos rides, drivers, passengers, health
- PR #3 — Frontend: páginas e componentes base
- PR #4 — Core integration: circuit breaker, Lamport clock, leilão
- PR #5 — Observabilidade: Prometheus, Grafana, logs estruturados
- PR #6 — Testes: unitários, E2E, contratos
- PR #7 — Frontend pente-fino: Mapbox GL, RideStatusHero, design system
- PR #8 — GAP fixes: GAP-1 (passenger name), GAP-2 (track outcome), GAP-3 (lock TTL), GAP-4 (audit)
- PR #10 — GAP-4: endpoint `/audit` no painel da Federação (mergeado)
- PR atual — Correções finais (`feat/correction-spec`)
