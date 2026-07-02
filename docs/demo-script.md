# Roteiro de Demonstração — RideBridge

> Deadline: Semana 7 / 02/07/2026
> Branch: `main`
> Apresentador: Julio Cezar (coordenação técnica)

---

## Arquitetura do ambiente de demo

A demo roda a **stack completa em Docker** (`infra/compose/docker-compose.yml`): **duas instâncias** da API (`api-1`, `api-2`) atrás de um **load balancer nginx** (`client-lb`), a web estática, e a stack de observabilidade (**Prometheus + Grafana**). O **Core** (mediador da federação) é **externo** — por padrão na LAN em `http://192.168.1.237:8080` (definido em `docker-compose.yml`; use `http://localhost:8080` se rodar o Core localmente). As duas instâncias registram no Core como **`group-17`**, e o Core as alcança de volta (leilão) pelo `PUBLIC_SERVICE_URL` (`http://192.168.1.125:8081`, via o LB).

---

## Pré-requisitos

```bash
# 1. Subir a stack completa (--build para pegar o código atual)
docker compose -f infra/compose/docker-compose.yml up -d --build

# 2. Aplicar migrations (host → Postgres do compose em :5432)
pnpm --filter @ridefleet/api db:deploy

# 3. Seed de dados — via LB :8081 (a stack NÃO publica :3000 no host)
API_BASE_URL=http://localhost:8081 node scripts/seed-demo.mjs

# 4. Verificar saúde da API pelo LB
curl http://localhost:8081/health
# Esperado: 200 com { "status": "UP" | "DEGRADED", ... }

# 5. Abrir a interface
# → http://localhost:8080
```

**Portas:**

| Serviço             | URL                                       |
| ------------------- | ----------------------------------------- |
| Frontend (web)      | http://localhost:8080                     |
| API (via LB nginx)  | http://localhost:8081                     |
| Load balancer       | http://localhost:8081 (`client-lb`)       |
| Grafana             | http://localhost:3001 (admin/123456)      |
| Prometheus          | http://localhost:9090                     |
| Core (federação)    | http://192.168.1.237:8080 (LAN, externo)  |

> **Swagger:** http://localhost:8081/docs

> ⚠️ Os scripts helper (`seed-demo.mjs`, `inject-fault.sh`) têm default `API_BASE_URL=http://localhost:3000` (modo `pnpm dev`). Na stack compose, **sobrescreva** com `API_BASE_URL=http://localhost:8081`.

---

## Cenário A — Corrida Local Feliz

**Objetivo:** demonstrar o fluxo completo de uma corrida local: solicitação → motorista atribuído → confirmação → em trânsito → conclusão.

**Passos:**

1. Abrir http://localhost:8080 — tela Home.
2. Clicar em **Solicitar corrida** → página `/solicitar`.
3. Definir origem e destino no **mapa (Mapbox)** ou pelos campos de endereço.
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

1. No Painel da Federação (`/federacao`) → **Controle da Frota** → **Tornar todos indisponíveis** (confirmar) → motoristas `OFFLINE`.
   - (Alternativa por script: `API_BASE_URL=http://localhost:8081 bash scripts/inject-fault.sh --drain-fleet`)
2. Observar o banner **"Frota local esgotada — Overflow ativo"**.
3. Ir para `/solicitar` e solicitar uma corrida.
4. Observar: status `DELEGATED_OUT` → corrida enviada ao Core.
5. No painel **Delegação (Leilão)**: mostrar tentativa `SUBMITTED`.
6. Se o Core e um parceiro com frota estiverem no ar: aguardar o badge com o vencedor (`delegatedToService`).
7. Mostrar no **Log causal cross-serviço** os eventos do Core + locais mesclados.

**Pontos de arguição:**

- "Como o preço da proposta é calculado?" → `apps/api/src/modules/delegation/delegation.controller.ts` (haversine; **R$ 1,00 + R$ 0,30/km**, tarifas agressivas para competir)
- "Como o Core escolhe o vencedor?" → menor `estimatedPrice` → menor `estimatedEta` → `groupId` lexicográfico

---

## Cenário C — Falha + Compensação (Circuit Breaker)

**Objetivo:** demonstrar resiliência: Core inalcançável → circuit breaker abre → delegação falha → compensação.

> ⚠️ **Core remoto:** com o Core na LAN, `inject-fault.sh --core-down` **não funciona** (ele faz `docker stop ridefleet-core`, um container que só existe se o Core rodar localmente). Para este cenário: (a) rode o Core **localmente** (`../ridefleet-core`, e aponte `CORE_BASE_URL` para ele) para poder derrubá-lo; ou (b) simule indisponibilidade parando o Core na máquina dele / bloqueando a rota / apontando `CORE_BASE_URL` para um host morto.

**Passos:**

1. Derrubar a frota (como no Cenário B).
2. Tornar o Core inalcançável (ver caveat acima; com Core local: `bash scripts/inject-fault.sh --core-down`).
3. Solicitar corridas → `DELEGATED_OUT`.
4. Observar: cada chamada de saída ao Core falha; após **5 falhas** o breaker abre.
5. No Painel da Federação → **Circuit Breaker**: estado `OPEN`, `failureCount ≥ 5` (`failureThreshold=5`). As corridas pendentes são **compensadas → `FAILED`**.
6. Aguardar **30s** (`cooldownSeconds=30`) → estado `HALF-OPEN` → próxima chamada é um probe.
7. Restaurar o Core (ex.: `bash scripts/inject-fault.sh --core-up`).
8. Solicitar nova corrida → Core responde → breaker fecha (`CLOSED`).

**Pontos de arguição:**

- "Qual o threshold do circuit breaker?" → `failureThreshold=5`, `cooldownSeconds=30` (`apps/api/src/modules/core-client/circuit-breaker.ts`)
- "O que acontece com a corrida durante o OPEN?" → compensada para `FAILED` (Decisão A do GAP-2)
- "É um breaker por parceiro?" → não: **um por dependência remota** (o Core); os breakers por parceiro são do Core.

---

## Cenário C (Alternativa) — Mock-Partner configurável

**Objetivo:** demonstrar comportamentos do parceiro sem depender de outro grupo real. Requer o **overlay** de integração no ar (2ª instância + mock-partner):

```bash
docker compose -f infra/compose/docker-compose.integration.yml up -d --build
```

**Passos:**

1. Derrubar a frota (como no Cenário B).
2. Definir o mock-partner para modo "pass" (recusa participar do leilão):
   ```bash
   bash scripts/inject-fault.sh --mock-mode pass
   ```
3. Solicitar uma corrida → `DELEGATED_OUT` → leilão enviado ao Core; mock recusa (`pass`); Core escolhe outro participante (ou `no_proposals` se ninguém propuser).
4. Para testar falha na aceitação, mudar para `crash-after-win`:
   ```bash
   bash scripts/inject-fault.sh --mock-mode crash-after-win
   ```
5. Solicitar nova corrida → mock vence mas falha ao processar → saga compensada.

**Modos disponíveis:** `accept` (padrão) · `pass` (recusa) · `slow` (estoura o `auctionDeadline`) · `crash-after-win` (vence mas falha).

---

## Load Balancer (nginx `client-lb`)

**Objetivo:** mostrar o balanceamento entre as duas instâncias da API.

```bash
# status do nginx: conexões ativas + total de requisições atendidas (liberado p/ IPs locais/LAN)
curl http://localhost:8081/stub_status

# em um terminal, acompanhar as DUAS instâncias:
docker compose -f infra/compose/docker-compose.yml logs -f api-1 api-2

# em outro, gerar tráfego pelo LB — as requisições alternam entre api-1 e api-2 (round-robin)
for i in $(seq 1 10); do curl -s http://localhost:8081/health > /dev/null; done
```

- O `client-lb` faz **round-robin** entre `api-1:3000` e `api-2:3000` (`infra/docker/nginx/nginx.conf`).
- No Grafana/Prometheus dá para ver o tráfego chegando nas duas instâncias:
  `sum by (instance) (rate(ridefleet_http_requests_total{job="ridefleet-api-compose"}[1m]))`.

**Pontos de arguição:**

- "É round-robin com sticky session?" → round-robin simples, **sem** sticky e **sem** upgrade de WebSocket. Por isso o front, atrás do LB, cai para **polling** (o WS conecta direto na instância só no modo `pnpm dev`).

---

## Observabilidade (Prometheus + Grafana)

**Prometheus** — http://localhost:9090

- **Targets** (http://localhost:9090/targets):
  - `ridefleet-api-compose` → `api-1:3000` e `api-2:3000` devem estar **UP**.
  - `nginx` (`nginx-exporter:9113`) aparece **DOWN** — o exporter não está no compose (esperado; o status do LB vem do `/stub_status`).
  - `ridefleet-api-dev` (`host.docker.internal:3200`) só fica UP se você também estiver rodando `pnpm dev`.
- Queries úteis:
  ```promql
  ridefleet_rides_total
  ridefleet_rides_delegated_in_total
  ridefleet_core_breaker_state          # 0 closed / 1 half-open / 2 open
  ridefleet_inbound_queue_size
  ridefleet_outbound_queue_size
  sum by (instance) (rate(ridefleet_http_requests_total{job="ridefleet-api-compose"}[1m]))
  ```

**Grafana** — http://localhost:3001 (admin / 123456)

- Dashboard: **Dashboards → RideBridge — Observabilidade**.
- Painéis-chave: fluxo de corridas (local vs delegado in/out), estado do **circuit breaker**, filas inbound/outbound, taxa e latência HTTP **por instância** (evidencia o LB distribuindo).
- Roteiro sugerido: rodar os Cenários A/B, chamar `/health` algumas vezes, e mostrar os painéis atualizando ao vivo.

---

## Comandos úteis durante a demo

```bash
# Logs das duas instâncias da API
docker compose -f infra/compose/docker-compose.yml logs -f api-1 api-2

# Health / métricas (via LB)
curl http://localhost:8081/health | jq
curl http://localhost:8081/metrics | grep ridefleet

# Frota (script default aponta :3000 → sobrescreva a base):
API_BASE_URL=http://localhost:8081 bash scripts/inject-fault.sh --drain-fleet
API_BASE_URL=http://localhost:8081 bash scripts/inject-fault.sh --restore-fleet

# Core — só com o Core rodando LOCALMENTE (container `ridefleet-core`):
bash scripts/inject-fault.sh --core-down
bash scripts/inject-fault.sh --core-up

# Mock-partner (requer overlay docker-compose.integration.yml):
bash scripts/inject-fault.sh --mock-mode pass
bash scripts/inject-fault.sh --mock-mode crash-after-win
```
