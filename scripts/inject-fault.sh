#!/usr/bin/env bash
# inject-fault.sh — Injeção controlada de falhas para a demo do RideBridge.
# Uso: bash scripts/inject-fault.sh [--core-down|--core-up|--drain-fleet|--restore-fleet|...]

set -euo pipefail

API_BASE_URL="${API_BASE_URL:-http://localhost:3000}"
CORE_CONTAINER="${CORE_CONTAINER:-ridefleet-core}"
PARTNER_CONTAINER="${PARTNER_CONTAINER:-ridefleet-api-b}"

usage() {
  echo "Uso: $0 <opção>"
  echo ""
  echo "Opções:"
  echo "  --core-down           Para o container do Core"
  echo "  --core-up             Inicia o container do Core"
  echo "  --partner-down        Para o container do parceiro (api-b)"
  echo "  --partner-up          Inicia o container do parceiro (api-b)"
  echo "  --drain-fleet         Coloca todos os motoristas OFFLINE"
  echo "  --restore-fleet       Restaura todos os motoristas para AVAILABLE"
  echo ""
  exit 1
}

drain_fleet() {
  echo "Colocando todos os motoristas OFFLINE..."
  DRIVERS=$(curl -sf "$API_BASE_URL/api/drivers" | node -e "
    const d = [];
    process.stdin.on('data', c => d.push(c));
    process.stdin.on('end', () => {
      try { JSON.parse(d.join('')).forEach(d => console.log(d.id)); }
      catch(e) { process.exit(1); }
    });
  ")
  for ID in $DRIVERS; do
    curl -sf -X PATCH "$API_BASE_URL/api/drivers/$ID/availability" \
      -H "Content-Type: application/json" \
      -d '{"availability":"OFFLINE"}' > /dev/null
    echo "  ✓ Motorista $ID → OFFLINE"
  done
  echo "Frota drenada."
}

restore_fleet() {
  echo "Restaurando todos os motoristas para AVAILABLE..."
  DRIVERS=$(curl -sf "$API_BASE_URL/api/drivers" | node -e "
    const d = [];
    process.stdin.on('data', c => d.push(c));
    process.stdin.on('end', () => {
      try { JSON.parse(d.join('')).forEach(d => console.log(d.id)); }
      catch(e) { process.exit(1); }
    });
  ")
  for ID in $DRIVERS; do
    curl -sf -X PATCH "$API_BASE_URL/api/drivers/$ID/availability" \
      -H "Content-Type: application/json" \
      -d '{"availability":"AVAILABLE"}' > /dev/null
    echo "  ✓ Motorista $ID → AVAILABLE"
  done
  echo "Frota restaurada."
}

[[ $# -eq 0 ]] && usage

case "$1" in
  --core-down)
    echo "Derrubando Core ($CORE_CONTAINER)..."
    docker stop "$CORE_CONTAINER"
    echo "Core parado."
    ;;
  --core-up)
    echo "Iniciando Core ($CORE_CONTAINER)..."
    docker start "$CORE_CONTAINER"
    echo "Core iniciado."
    ;;
  --partner-down)
    echo "Derrubando parceiro ($PARTNER_CONTAINER)..."
    docker stop "$PARTNER_CONTAINER"
    echo "Parceiro parado."
    ;;
  --partner-up)
    echo "Iniciando parceiro ($PARTNER_CONTAINER)..."
    docker start "$PARTNER_CONTAINER"
    echo "Parceiro iniciado."
    ;;
  --drain-fleet)
    drain_fleet
    ;;
  --restore-fleet)
    restore_fleet
    ;;
  *)
    echo "Opção inválida: $1"
    usage
    ;;
esac
