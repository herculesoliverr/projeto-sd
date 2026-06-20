#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# T-CORE-51 — Orquestrador da suíte de integração cliente ↔ Core (nightly/manual).
#
# Roda os `apps/api/test/integration/*.int-spec.ts` contra um Core REAL + o overlay
# de federação (api-a/api-b/mock-partner), recriando o Core ENXUTO entre arquivos
# (a higiene exigida em §10.1/ENV-3: os testes de contrato registram ~40 grupos com
# uniqueGroupId → saturam o scatter; os de federação exigem Core enxuto + o mock no
# modo certo). Coleta /metrics + /audit + logs como artefatos.
#
# Pré-requisitos (ver docs/runbook.md "CI de integração"):
#   - Docker + docker compose no runner.
#   - O repo do Core clonado em $CORE_DIR (no CI: `actions/checkout` com path).
#   - A imagem `ridefleet-api-fixed:int` (api com os gap-fixes). Quando os PRs de GAP
#     entrarem na main, basta `docker build` da própria branch (gaps já presentes);
#     enquanto não, buildar de uma branch/worktree com os 4 fixes mesclados.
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

# Recria o Core ENXUTO + reconfigura o mock + re-registra o overlay para um teste.
# $1 = MOCK_MODE para este arquivo (pass|accept|slow|crash-after-win).
recreate_env() {
  local mode="$1"
  docker compose -f "$CORE_COMPOSE" down -v >/dev/null 2>&1 || true
  docker compose -f "$CORE_COMPOSE" up -d 2>&1 | tail -3
  wait_core_health || return 1
  # Limpa o backlog BullMQ (T-CORE-41 deixa jobs em fila) p/ não poluir o próximo teste.
  docker exec ridefleet-redis-a redis-cli FLUSHALL >/dev/null 2>&1 || true
  docker exec ridefleet-redis-b redis-cli FLUSHALL >/dev/null 2>&1 || true
  # Reconfigura o mock no modo do teste; re-sobe api-a/api-b (re-registram após o Core novo).
  MOCK_MODE="$mode" docker compose -f "$OVERLAY" up -d --force-recreate mock-partner >/dev/null 2>&1
  docker restart ridefleet-api-a ridefleet-api-b >/dev/null 2>&1
  sleep 12
}

run_file() {
  local file="$1" mode="$2"
  log "[$file] mock=$mode — recriando Core enxuto…"
  recreate_env "$mode" || { echo "✗ setup falhou p/ $file"; return 1; }
  log "[$file] rodando…"
  CORE_UP=1 pnpm --filter @ridefleet/api exec vitest run \
    --config vitest.integration.config.ts "$file"
  local rc=$?
  # Artefatos: /metrics do Core (counters globais) por arquivo.
  curl -s -m 5 "$CORE_URL/metrics" > "$ART/core-metrics-$file.txt" 2>/dev/null || true
  return $rc
}

# ── Boot inicial: imagem + Core + overlay ────────────────────────────────────
log "build da imagem da api (requer os gap-fixes na branch — ver pré-requisitos)"
docker build -t ridefleet-api-fixed:int -f apps/api/Dockerfile . || exit 1
log "subindo o Core + overlay"
docker compose -f "$CORE_COMPOSE" up -d --build 2>&1 | tee -a "$ART/core-boot-failure.txt" | tail -5
wait_core_health || exit 1
MOCK_MODE=pass docker compose -f "$OVERLAY" up -d --build >/dev/null 2>&1
sleep 12

# ── Matriz arquivo → mock mode ───────────────────────────────────────────────
# (T-CORE-22 NÃO está aqui: precisa de 6 combinações com MOCK_PRICE/ETA/GROUP_ID
#  distintos → roda manualmente, ver runbook. Os Core-only 30/33 toleram qualquer modo.)
TESTS=(
  "contract-register:pass"
  "contract-rides-auction:pass"
  "contract-locks:pass"
  "contract-transitions:pass"
  "contract-reads:pass"
  "contract-callbacks:pass"
  "fed-outbound-20:pass"
  "fed-inbound-21:pass"
  "fed-compensation-23:pass"
  "mutex-locks-30:pass"
  "fed-compensation-31:crash-after-win"
  "fed-auction-timeout-32:slow"
  "fed-breaker-33:pass"
  "fed-lamport-audit-34:pass"
  "idempotency-42:pass"
  "fed-chaos-40:pass"
  "fed-load-41:pass"
  "fed-metrics-50:pass"
)

FAILED=()
for entry in "${TESTS[@]}"; do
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
