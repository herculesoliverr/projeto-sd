#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# T-CORE-51 — Orquestrador da suíte de integração cliente ↔ Core (nightly/manual).
#
# Roda os `apps/api/test/integration/*.int-spec.ts` em DUAS FASES:
#
#   FASE 1 — Contrato (Core-only): recreate_core_only → Core recriado, api-a/api-b
#     NÃO reiniciados → não se registram no Core novo → auction_worker não faz
#     scatter para eles → sem interferência nos testes de contrato.
#
#   FASE 2 — Federação (overlay completo): recreate_env → Core recriado + api-a/api-b
#     reiniciados (re-registram) + health check real (não sleep fixo).
#
# (T-CORE-22 NÃO está aqui: 6 combinações manuais com MOCK_PRICE/ETA/GROUP_ID distintos.)
#
# Pré-requisitos (ver docs/runbook.md "CI de integração"):
#   - Docker + docker compose no runner.
#   - $CORE_DIR aponta para o core-infra/ bundlado (no CI) ou ../ridefleet-core (local).
#
# Uso local: bash scripts/ci-integration.sh   (CORE_DIR=../ridefleet-core por default)
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

CORE_DIR="${CORE_DIR:-../ridefleet-core}"
CORE_COMPOSE="$CORE_DIR/infra/docker-compose.core.yml"
OVERLAY="infra/compose/docker-compose.integration.yml"
CORE_URL="${CORE_BASE_URL:-http://localhost:8080}"
ART="${ARTIFACTS_DIR:-artifacts}"
mkdir -p "$ART"

log() { echo "▶ $*"; }

wait_core_health() {
  for _ in $(seq 1 60); do
    if curl -sf -m 3 "$CORE_URL/api/v1/health" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  echo "✗ Core não ficou saudável em $CORE_URL — capturando logs para diagnóstico" >&2
  docker compose -f "$CORE_COMPOSE" logs --no-color >> "$ART/core-boot-failure.txt" 2>&1 || true
  docker ps -a >> "$ART/core-boot-failure.txt" 2>&1 || true
  return 1
}

# Aguarda o health da api do cliente (GET /health) — mais robusto que sleep fixo.
# $1 = URL base (ex: http://localhost:3100)   $2 = nome para log
wait_api_health() {
  local url="$1" name="$2"
  for _ in $(seq 1 40); do
    if curl -sf -m 3 "$url/health" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  echo "✗ $name não ficou saudável em $url/health" >&2
  return 1
}

# Fase 1 — recria APENAS o Core, sem tocar no overlay.
# api-a/api-b ficam vivos mas com apiKey do Core anterior (inválida para o Core novo)
# → NÃO se registram no novo Core → auction_worker não faz scatter para eles.
recreate_core_only() {
  docker compose -f "$CORE_COMPOSE" down -v >/dev/null 2>&1 || true
  docker compose -f "$CORE_COMPOSE" up -d 2>&1 | tail -3
  wait_core_health || return 1
}

# Fase 2 — recria o Core ENXUTO + reconfigura o mock + reinicia api-a/api-b.
# api-a/api-b se re-registram no Core novo (onModuleInit). Health check real.
# $1 = MOCK_MODE para este arquivo (pass|accept|slow|crash-after-win).
recreate_env() {
  local mode="$1"
  docker compose -f "$CORE_COMPOSE" down -v >/dev/null 2>&1 || true
  docker compose -f "$CORE_COMPOSE" up -d 2>&1 | tail -3
  wait_core_health || return 1
  # Limpa o backlog BullMQ (T-CORE-41 deixa jobs em fila) p/ não poluir o próximo teste.
  docker exec ridefleet-redis-a redis-cli FLUSHALL >/dev/null 2>&1 || true
  docker exec ridefleet-redis-b redis-cli FLUSHALL >/dev/null 2>&1 || true
  # Reconfigura o mock; reinicia api-a/api-b (re-registram após o Core novo).
  MOCK_MODE="$mode" docker compose -f "$OVERLAY" up -d --force-recreate mock-partner >/dev/null 2>&1
  docker restart ridefleet-api-a ridefleet-api-b >/dev/null 2>&1
  # Health check real — NestJS pode demorar >12s no CI (db:push + startup).
  wait_api_health http://localhost:3200 api-a || return 1
  wait_api_health http://localhost:3100 api-b || return 1
}

run_contract_file() {
  local file="$1"
  log "[$file] Core-only — recriando Core enxuto…"
  recreate_core_only || { echo "✗ setup falhou p/ $file"; return 1; }
  log "[$file] rodando…"
  CORE_UP=1 pnpm --filter @ridefleet/api exec vitest run \
    --config vitest.integration.config.ts "$file"
  local rc=$?
  curl -s -m 5 "$CORE_URL/metrics" > "$ART/core-metrics-$file.txt" 2>/dev/null || true
  return $rc
}

run_file() {
  local file="$1" mode="$2"
  log "[$file] mock=$mode — recriando Core enxuto…"
  recreate_env "$mode" || { echo "✗ setup falhou p/ $file"; return 1; }
  log "[$file] rodando…"
  CORE_UP=1 pnpm --filter @ridefleet/api exec vitest run \
    --config vitest.integration.config.ts "$file"
  local rc=$?
  curl -s -m 5 "$CORE_URL/metrics" > "$ART/core-metrics-$file.txt" 2>/dev/null || true
  return $rc
}

# ── Boot inicial: imagem + Core + overlay ────────────────────────────────────
log "build da imagem da api"
docker build -t ridefleet-api-fixed:int -f apps/api/Dockerfile . || exit 1

log "subindo o Core"
docker compose -f "$CORE_COMPOSE" up -d --build 2>&1 | tee -a "$ART/core-boot-failure.txt" | tail -5
wait_core_health || exit 1

log "subindo o overlay (api-a, api-b, mock) e aguardando health"
MOCK_MODE=pass docker compose -f "$OVERLAY" up -d --build >/dev/null 2>&1
wait_api_health http://localhost:3200 api-a || { log "api-a não subiu no boot"; exit 1; }
wait_api_health http://localhost:3100 api-b || { log "api-b não subiu no boot"; exit 1; }

# ── FASE 1: Testes de CONTRATO (Core-only, sem overlay registrado) ────────────
# Os testes de contrato usam CoreSession com serviceUrls fictícias.
# Com Core recriado e api-a/api-b NÃO reiniciados, o auction_worker só faz
# scatter para os grupos da CoreSession (que não respondem) → sem interferência.
CONTRACTS=(
  "contract-register"
  "contract-rides-auction"
  "contract-locks"
  "contract-transitions"
  "contract-reads"
  "contract-callbacks"
  "mutex-locks-30"
  "fed-breaker-33"
)

FAILED=()
for file in "${CONTRACTS[@]}"; do
  if ! run_contract_file "$file"; then FAILED+=("$file"); fi
done

# ── FASE 2: Testes de FEDERAÇÃO (overlay completo, api-a/api-b registrados) ──
FEDERATION=(
  "fed-outbound-20:pass"
  "fed-inbound-21:pass"
  "fed-compensation-23:pass"
  "fed-compensation-31:crash-after-win"
  "fed-auction-timeout-32:slow"
  "fed-lamport-audit-34:pass"
  "idempotency-42:pass"
  "fed-chaos-40:pass"
  "fed-load-41:pass"
  "fed-metrics-50:pass"
)

for entry in "${FEDERATION[@]}"; do
  file="${entry%%:*}"; mode="${entry##*:}"
  if ! run_file "$file" "$mode"; then FAILED+=("$file"); fi
done

# ── Teardown + sumário ───────────────────────────────────────────────────────
docker compose -f "$OVERLAY" logs --no-color > "$ART/overlay-logs.txt" 2>&1 || true
docker compose -f "$OVERLAY" down >/dev/null 2>&1 || true
docker compose -f "$CORE_COMPOSE" down -v >/dev/null 2>&1 || true

if [ "${#FAILED[@]}" -ne 0 ]; then
  echo "✗ FALHARAM: ${FAILED[*]}"
  exit 1
fi
echo "✓ todos os arquivos de integração passaram"
