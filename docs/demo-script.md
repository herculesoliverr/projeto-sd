# Roteiro de Demonstração — RideBridge

> Deadline: Semana 7 / 02/07/2026
> Branch: `main`
> Apresentador: Julio Cezar (coordenação técnica)

---

## Pré-requisitos

```bash
# 1. Subir o ambiente completo (Postgres, Redis, API, Web, Grafana, Prometheus)
docker compose -f infra/compose/docker-compose.yml up -d

# 2. Aplicar migrations do banco
pnpm --filter @ridefleet/api db:deploy

# 3. Seed de dados para demo
node scripts/seed-demo.mjs

# 4. Verificar que a API está saudável
curl http://localhost:3000/health
# Esperado: { "status": "UP", ... }

# 5. Abrir a interface
# → http://localhost:5173
```

**Portas:**

| Serviço    | URL                                  |
| ---------- | ------------------------------------ |
| Frontend   | http://localhost:5173                |
| API        | http://localhost:3000                |
| Grafana    | http://localhost:3001 (admin/123456) |
| Prometheus | http://localhost:9091                |

---

## Cenário A — Corrida Local Feliz

**Objetivo:** demonstrar o fluxo completo de uma corrida local: solicitação → motorista atribuído → confirmação → em trânsito → conclusão.

**Passos:**

1. Abrir http://localhost:5173 — tela Home.
2. Clicar em **Solicitar corrida** → página `/solicitar`.
3. Preencher origem e destino (ex: "Av. Paulista, São Paulo" → "Aeroporto de Congonhas").
4. Clicar **Confirmar solicitação**.
5. Observar: corrida criada com status `REQUESTED` → `MATCHED` (motorista atribuído automaticamente).
6. Mostrar **ETA estimado** no card de rastreio (heurística haversine ÷ 30 km/h).
7. Clicar **Confirmar** → status `CONFIRMED`.
8. Clicar **Iniciar corrida** → `IN_TRANSIT`.
9. Clicar **Concluir** → `COMPLETED`.
10. No Painel da Federação (`/federacao`) → **Linha causal**: mostrar os eventos `ride_requested → ride_matched → ride_confirmed → ride_started → ride_completed` ordenados por relógio de Lamport.

**Pontos de arguição:**

- "Como funciona a máquina de estados?" → `apps/api/src/modules/rides/ride-state.ts`
- "Como o ETA é calculado?" → `apps/api/src/modules/rides/eta.ts` (haversine ÷ 30 km/h)

---

## Cenário B — Delegação Feliz

**Objetivo:** demonstrar delegação ao Core via leilão: frota esgotada → leilão → parceiro vence → badge "Motorista da Frota X".

**Passos:**

1. No Painel da Federação (`/federacao`) → **Controle da Frota**.
2. Clicar **Tornar todos indisponíveis** (confirmar) → todos os motoristas ficam `OFFLINE`.
3. Observar o banner **"Frota local esgotada — Overflow ativo"**.
4. Ir para `/solicitar` e solicitar uma corrida.
5. Observar: status `DELEGATED_OUT` → corrida enviada ao Core.
6. No painel **Delegação (Leilão)**: mostrar tentativa `SUBMITTED`.
7. Se o Core e api-b estiverem no ar: aguardar o badge "Motorista da Frota group-17b".
8. Se usando mock-partner: mostrar o vencedor no `delegatedToService`.
9. Mostrar no **Log causal cross-serviço** os eventos do Core + locais mesclados.

**Pontos de arguição:**

- "Como o preço da proposta é calculado?" → `apps/api/src/modules/delegation/delegation.controller.ts` (haversine, R$ 5,00 + R$ 2,50/km)
- "Como o Core escolhe o vencedor?" → menor `estimatedPrice` entre as propostas

---

## Cenário C — Falha + Compensação (Circuit Breaker)

**Objetivo:** demonstrar resiliência: Core fora → circuit breaker abre → delegação falha → compensação.

**Passos:**

1. Derrubar a frota (como no Cenário B).
2. Derrubar o Core:
   ```bash
   bash scripts/inject-fault.sh --core-down
   ```
3. Solicitar uma corrida → `DELEGATED_OUT`.
4. Observar: `processOutboundRide` falha → retry × 3 → `FAILED`.
5. No Painel da Federação → **Circuit Breaker**: estado `OPEN`, `failureCount ≥ 3`.
6. Aguardar 30s → estado `HALF-OPEN` → tentativa de probe.
7. Restaurar o Core:
   ```bash
   bash scripts/inject-fault.sh --core-up
   ```
8. Solicitar nova corrida → Core responde → breaker fecha (`CLOSED`).

**Pontos de arguição:**

- "Qual o threshold do circuit breaker?" → `failureThreshold=2` (abre na 3ª falha, pois condição é `> threshold`)
- "O que acontece com a corrida durante o OPEN?" → compensada para `FAILED` (Decisão A do GAP-2)

---

## Cenário C (Alternativa) — Mock-Partner em Modo "Pass"

**Objetivo:** demonstrar comportamento configurável do mock-partner sem depender do Core em tempo real.

**Passos:**

1. Derrubar a frota (como no Cenário B).
2. Definir o mock-partner para modo "pass" (recusa participar do leilão):
   ```bash
   bash scripts/inject-fault.sh --mock-mode pass
   ```
3. Solicitar uma corrida → `DELEGATED_OUT`.
4. Observar: leilão enviado ao Core, mock-partner recusa (`pass`), Core escolhe outro participante.
5. Para testar falha na aceitação, mudar para `crash-after-win`:
   ```bash
   bash scripts/inject-fault.sh --mock-mode crash-after-win
   ```
6. Solicitar nova corrida → mock-partner vence mas falha no processamento → saga compensada.

**Modos disponíveis:**

- `accept` — participa normalmente do leilão (padrão)
- `pass` — recusa participar (declina a proposta)
- `slow` — proposta atrasada (estoura o auctionDeadline)
- `crash-after-win` — vence o leilão mas falha ao processar a corrida

---

## Comandos úteis durante a demo

```bash
# Ver logs da API em tempo real
docker compose -f infra/compose/docker-compose.yml logs -f api

# Verificar health
curl http://localhost:3000/health | jq

# Ver métricas Prometheus
curl http://localhost:3000/metrics | grep ridefleet

# Injetar falha / restaurar
bash scripts/inject-fault.sh --core-down
bash scripts/inject-fault.sh --core-up
bash scripts/inject-fault.sh --drain-fleet
bash scripts/inject-fault.sh --restore-fleet

# Configurar mock-partner
bash scripts/inject-fault.sh --mock-mode accept        # padrão: participa normalmente
bash scripts/inject-fault.sh --mock-mode pass          # recusa o leilão
bash scripts/inject-fault.sh --mock-mode slow          # proposta atrasada
bash scripts/inject-fault.sh --mock-mode crash-after-win  # vence mas falha
```
