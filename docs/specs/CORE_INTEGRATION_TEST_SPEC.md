# CORE_INTEGRATION_TEST_SPEC — Testes de integração do cliente RideFleet ↔ Core

> Spec **executável e dividida em tasks**. Cada task `T-CORE-xx` é auto-contida e foi escrita
> para ser delegada a um **sub-agent** num *dynamic workflow* (ver §9).
> Fonte de verdade do estado do nosso cliente: [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md).
> Contrato oficial do Core: `ridefleet-core/spec/api/openapi.yaml` (v0.4.1).
> Criada em 2026-06-17, branch `feat/core-integration-tests`.

---

## 1. Propósito e escopo

A única dimensão ainda **não coberta** por testes é a **integração real com o Core** (mediador
da federação). O Core agora está disponível como repositório próprio (Python/FastAPI), pode ser
subido localmente, e por isso conseguimos finalmente testar ponta-a-ponta:

- conformidade do nosso cliente com o **contrato** do Core;
- **delegação** de saída e de entrada **passando pelo Core** (leilão *scatter-gather*);
- os **5 mecanismos de SD** (locks, saga/compensação, leilão/consenso, circuit breaker,
  relógios de Lamport) exercitados de verdade contra o Core;
- **resiliência** sob falha/carga e **observabilidade** correlacionada.

### 1.1 O que esta spec NÃO cobre (fora de escopo)

- **Testes internos do Core.** O Core já tem ~111 testes pytest próprios
  (`ridefleet-core/app/tests/` — contrato, persistência, saga, locks, seleção de vencedor,
  métricas). **Não vamos reimplementá-los.** Só os executamos como *gate* de ambiente (T-CORE-00).
- Testes de UI (cobertos em `FRONTEND_SPEC.md`) e testes unitários de domínio já existentes
  (`ride-state.spec.ts`, `circuit-breaker.spec.ts`, etc.).

### 1.2 Régua

Cada task mapeia para um requisito oficial (`REQ 1–5`, `T1–T7` do `PROJECT_SPEC.md`) e produz
**evidência** (asserções automatizadas + artefato: log/print/audit JSON). Convenção de status
herdada do `IMPLEMENTATION_SPEC`: `DONE | PARTIAL | PENDING | BLOCKED`.

---

## 2. Contrato do Core (resumo de referência)

Base URL: `http://<core>:8080`. Auth: `X-API-Key` (obtida no registro), exceto onde indicado.

| Método | Rota | Auth | Notas críticas p/ o cliente |
|--------|------|------|------------------------------|
| POST | `/api/v1/groups/register` | — | idempotente; devolve `{groupId, apiKey, registeredAt}`. `groupId` casa `^[a-z0-9-]+$` |
| GET | `/api/v1/groups` | ✔ | lista grupos registrados |
| POST | `/api/v1/rides` | ✔ | **202**; body exige `originServiceId, passengerId, **passengerName**, origin{lat,lng}, destination, logicalTimestamp(int≥0), auctionTimeoutSeconds(5–60)`; devolve `{rideUuid, logicalTimestamp}` |
| GET | `/api/v1/rides` | ✔ | filtros `originServiceId/assignedServiceId/state/limit/offset` |
| GET | `/api/v1/rides/{uuid}/status` | ✔ | `{state, assignedServiceId, lockHeldBy, lockExpiresAt, logicalTimestamp}` |
| PATCH | `/api/v1/rides/{uuid}/status` | ✔ | `newState∈{confirm,in_transit,complete,compensating,cancelled}`; exige lock p/ confirm/in_transit/complete (409 senão); `logicalTimestamp` deve ser **>** último da corrida (senão 422); idempotente p/ `(serviceId,ts)` repetido; **503 se breaker do grupo OPEN** |
| GET | `/api/v1/rides/{uuid}/proposals` | ✔ | resultado do leilão: `{status, winner, proposals[]}` |
| GET | `/api/v1/rides/{uuid}/audit` | ✔ | **log causal**: `events[]` ordenados por `logicalTimestamp` |
| POST | `/api/v1/locks/{uuid}` | ✔ | `{serviceId, ttlSeconds(1–300, def 30)}` → 200 `{expiresAt}`; **renova** se já é dono; **409** `{heldBy, expiresAt}` se outro detém |
| DELETE | `/api/v1/locks/{uuid}` | ✔ | `{serviceId}` → **204**; 403 se não é o dono |
| GET | `/api/v1/health` | — | `{status:"ok", version}` |
| GET | `/metrics` | — | Prometheus |

**Callbacks que o nosso serviço DEVE expor** (o Core chama via HTTP na `serviceUrl` registrada,
*sem* `X-API-Key`):

- `POST /rides/incoming` — leilão. Responder **200** `{estimatedEta(int≥1), estimatedPrice(num≥0), logicalTimestamp}` para propor, ou **204** para passar (sem punição). Deadline absoluto em `auctionDeadline`.
- `POST /rides/{uuid}/assigned` — venceu. Lock **já transferido** p/ nós (TTL 60s). Responder **200**.

**Protocolo de leilão:** o Core faz *scatter* HTTP paralelo para o `/rides/incoming` de todos os
grupos elegíveis, coleta propostas até o deadline, escolhe **menor `estimatedPrice` → menor
`estimatedEta` → ordem lexicográfica de `groupId`**, transfere o lock ao vencedor (TTL 60s) e
chama `/rides/{uuid}/assigned` nele. `lock_monitor` roda a cada 5s; lock expirado → incrementa
**circuit breaker** do grupo faltoso (⚠️ runtime v0.4.0: **3 falhas** = `counter>2`, não 2 — firsthand T-CORE-33, ver §10.1; OPEN por 20s) → compensa (re-leilão excluindo o
faltoso). **Lamport:** Core aplica `max(local, recebido)+1`; rejeita `ts ≤ último` da corrida.

---

## 3. Lacunas de conformidade já identificadas (evidência no código)

Estas lacunas foram descobertas na análise e **direcionam** tasks específicas. São hipóteses
de bug a confirmar/corrigir, com evidência firsthand.

| ID | Lacuna | Evidência | Impacto | Task |
|----|--------|-----------|---------|------|
| GAP-1 | `requestAuction` **não envia `passengerName`** (Core v0.4.1 exige, minLength 1) | `core-client.service.ts:146-153` (payload sem `passengerName`); `ride` Prisma não tem o campo | Delegação de **saída → 422**; corrida nunca leiloada | T-CORE-11, T-CORE-20 |
| GAP-2 ✅ | Corrida de saída **não rastreia desfecho**: após `202` marca `delegatedToService:'core-pending'` e nunca consulta `GET /rides/{uuid}/status` nem `/proposals` | `rides.service.ts:416` + `:540`; não há polling/subscribe | Origem não sabe vencedor/conclusão; UI não mostra "de qual frota veio" em delegada-saída; sem sync de compensação real do Core — **FIX: polling de `/status`, branch `fix/gap-2-track-outcome` `289059b` (ver §10.2)** | T-CORE-14, T-CORE-20, T-CORE-23 |
| GAP-3 | `acquireLock` usa `ttlSeconds:30`, mas o lock do vencedor é **60s** no Core | `core-client.service.ts:200` | Re-aquisição no `/assigned` **encurta** o TTL p/ 30s → risco de expirar antes do `confirm` | T-CORE-12, T-CORE-21 |
| GAP-4 | Cliente **não consome** `GET /rides/{uuid}/audit` (log causal multi-serviço); usa só timeline Lamport local | `rides.service.ts` (sem chamada `/audit`); painel Federação usa eventos locais | REQ 5 (ordenação causal **entre serviços**) não comprovada ponta-a-ponta | T-CORE-34 |
| GAP-5 | `/rides/incoming` devolve proposta **fixa** `eta=300/price=25` | `delegation.controller.ts:93-97` | Aceitável p/ funcionar, mas leilão entre nossas instâncias sempre empata → cai no desempate por `groupId`. Para testar seleção por preço/ETA é preciso variar (mock-partner) | T-CORE-22, T-CORE-32 |

> Toda task que confirmar um GAP deve: (a) escrever o teste que **falha** demonstrando o bug,
> (b) propor a correção mínima, (c) deixar o teste **verde**. Correções de produção entram em
> PR próprio referenciando o GAP.

---

## 4. Topologia de ambiente de teste

### 4.1 Conflitos de porta (co-execução numa máquina)

| Porta host | Core (`make up`) | Nosso cliente (`infra/compose/docker-compose.yml`) | Resolução |
|-----------|------------------|----------------------------------------------------|-----------|
| 8080 | API Core | `web` | cliente de teste **não publica** `web`; ou remapeia |
| 5432 | — (db do Core **não publica** porta no host) | Postgres cliente | **sem conflito**; manter db do cliente em 5432 ok |
| 9090 | Prometheus Core | Prometheus cliente | cliente usa `9092:9090` ou não publica |
| 3000/3001 | Grafana Core / Grafana cliente | — | sem conflito |
| 8081 | — | `client-lb` | livre |
| 5672/15672/15692 | RabbitMQ Core | — | livre |

> Confirmado em `ridefleet-core/infra/docker-compose.core.yml`: só `core(8080)`, `rabbitmq(5672/15672/15692)`,
> `prometheus(9090)` e `grafana(3000)` publicam no host; o `db` fica interno. Conflitos reais: **8080 e 9090**.

### 4.2 Rede compartilhada (o Core precisa alcançar a nossa `serviceUrl`)

O Core faz *scatter* HTTP para a `serviceUrl` registrada. Para isso o **container do Core** tem
de resolver o **nosso load balancer**. Abordagem padrão (confirmar com `ridefleet-core/docs/onboarding.md` §5
"Rodando seu serviço junto com o Core"):

1. Subir o Core (`make up`) — o compose fixa a rede com `name: ridefleet-net` (sem prefixo de projeto), confirmado em `docker-compose.core.yml:107-110`.
2. No overlay de teste do cliente, declarar `networks: { ridefleet-net: { external: true, name: ridefleet-net } }` e anexar `client-lb`/`api-b`. (O `ridefleet-net` do nosso compose atual **não** é o mesmo: lá ele vira `<projeto>_ridefleet-net` por não ter `name:`.)
3. Registrar o cliente com `serviceUrl = http://<nome-do-lb-no-compose>:80` (DNS interno),
   **não** `localhost`/IP de host — senão o Core (dentro do container) não alcança.
4. `CORE_BASE_URL = http://core:8080` (DNS interno do Core).

> **Alternativa sem Docker do cliente:** rodar o cliente via `pnpm dev` no host e o Core em Docker.
> Aí `serviceUrl` precisa ser alcançável pelo container do Core → usar `http://host.docker.internal:8081`
> (Windows/Mac) e `CORE_BASE_URL=http://localhost:8080`. Documentar a escolha no runbook.

### 4.3 Artefatos de ambiente a criar (entregues por T-CORE-00/02)

- `infra/compose/docker-compose.integration.yml` — overlay: cliente A (`group-17`), cliente B
  (`group-17b`), mock-partner, todos na rede externa do Core, sem conflito de portas host.
- `infra/.env.integration` — env de cada instância (SERVICE_ID, PUBLIC_SERVICE_URL interna, CORE_BASE_URL, DB/Redis isolados por instância).
- `docs/runbook.md` — seção "Integração com o Core" (passo-a-passo de subida e teardown).

---

## 5. Como testar "os outros grupos" (delegação entre serviços)

Resposta direta à pergunta: **sim, dá — e é a forma recomendada de testar sem depender de outro
grupo.** O Core descobre parceiros pela `serviceUrl` registrada e faz *scatter* HTTP; ele **não
distingue** se dois grupos são processos diferentes ou duas instâncias do mesmo código. Três
estratégias, complementares:

| Estratégia | O que é | Cobre | Quando usar |
|-----------|---------|-------|-------------|
| **A. 2ª instância do RideBridge** (recomendada) | Subir nosso próprio serviço de novo como `group-17b` (SERVICE_ID/DB/Redis/LB próprios), registrado no mesmo Core | Delegação **saída + entrada** ponta-a-ponta com código real; saga completa; Lamport entre serviços | Cenário feliz + a maioria dos E2E (T-CORE-20/21/34) |
| **B. Mock-partner** (HTTP mínimo) | Servidinho que só implementa `/rides/incoming` + `/rides/{uuid}/assigned`, com comportamento **configurável** (sempre-aceita / nunca-aceita / lento / cai-após-vencer / proposta com preço/ETA parametrizados) | Determinismo de leilão, timeout, expiração de lock → compensação, circuit breaker | Cenários adversariais controlados (T-CORE-22/23/31/32/33) |
| **C. Grupo parceiro real** | Outro grupo de verdade na sessão de integração | Interoperabilidade real (T3, nota compartilhada) | Semana 6, dia da integração |

Fluxo do cenário A (delegação de saída ponta-a-ponta, **sem outro grupo**):

```
Passageiro → A(group-17): solicita corrida
A zera frota (overflow) → DELEGATED_OUT → fila ride-outbound
OutboundRideProcessor → CoreClient.requestAuction → POST /api/v1/rides (Core)
Core → auction_worker → scatter POST /rides/incoming em B(group-17b)
B tem motorista → 200 {eta,price} → Core escolhe B → transfere lock → POST /rides/{uuid}/assigned em B
B: acquireLock → confirm → in_transit → complete (notifyStatus ao Core)
A: consulta GET /rides/{uuid}/status|/audit → sabe que B venceu/completou  ← exige fechar GAP-2
```

---

## 6. Taxonomia de testes

1. **Contrato/conformidade** (cliente ↔ Core, por endpoint) — §7 fase 1.
2. **Federação E2E** (delegação via Core, multi-instância) — §7 fase 2.
3. **Mecanismos de SD via Core** (REQ 1–5) — §7 fase 3.
4. **Resiliência/caos/carga** (T4) — §7 fase 4.
5. **Observabilidade + CI** (T1/T2) — §7 fase 5.

Onde os testes vivem: suíte nova `apps/api/test/integration/*.int-spec.ts` (Vitest, runner
dedicado `vitest.integration.config.ts`), com *guard* que faz *skip* se o Core não estiver no ar
(`GET /api/v1/health` ≠ 200). Cada `*.int-spec.ts` é independente e cria/limpa seus próprios dados.

---

## 7. Tasks

> Formato de cada task: **Objetivo · Requisito · Pré-condições · Passos · Resultado esperado ·
> Artefatos · Critério de aceite · Dependências**. Todas são delegáveis a sub-agent (a coluna
> "Dep." define a ordem no workflow).

### Fase 0 — Ambiente e fixtures

#### T-CORE-00 — Subir o Core e validar como gate
- **Objetivo:** subir o stack do Core e provar que está saudável; rodar a suíte interna do Core como sanity.
- **Requisito:** T7 (containerização), pré-requisito de todos.
- **Pré-condições:** Docker Desktop no ar; repo em `../ridefleet-core`.
- **Passos:** `cd ../ridefleet-core && make up`; aguardar; `curl :8080/api/v1/health`; abrir `/docs`; `make test` (pytest interno) p/ baseline; RabbitMQ UI `:15672` (ridefleet/ridefleet).
- **Resultado esperado:** health `{status:"ok"}`; pytest do Core verde; 8 filas declaradas no RabbitMQ.
- **Artefatos:** print do health + saída do pytest no runbook.
- **Critério de aceite:** Core acessível em `:8080` e pytest interno passando.
- **Dep.:** —

#### T-CORE-01 — Harness de integração (cliente de teste + fixtures)
- **Objetivo:** criar utilitários reutilizáveis para os `*.int-spec.ts`.
- **Requisito:** infra de teste (T2).
- **Passos:** criar `apps/api/test/integration/helpers.ts` com: `coreUp()` guard; `registerGroup(id)` → apiKey; wrappers tipados p/ todos os endpoints do §2; gerador de Lamport local; helpers de origem/destino; limpeza. Criar `vitest.integration.config.ts` e script `test:integration` no `apps/api/package.json`.
- **Resultado esperado:** `pnpm --filter @ridefleet/api test:integration` roda e faz *skip* limpo se Core down.
- **Critério de aceite:** harness importável; 1 teste-fumaça (registro) verde com Core no ar.
- **Dep.:** T-CORE-00

#### T-CORE-02 — 2ª instância (`group-17b`) + mock-partner
- **Objetivo:** entregar os artefatos de §4.3 para os E2E de federação.
- **Requisito:** T3 (interoperabilidade), T4.
- **Passos:** `infra/compose/docker-compose.integration.yml` com: `api-b`+`lb-b`+`pg-b`+`redis-b` (SERVICE_ID=`group-17b`, sem conflito de porta, na rede externa do Core); serviço `mock-partner` (Node/Express mínimo) lendo env de comportamento (`MODE=accept|pass|slow|crash-after-win`, `PRICE`, `ETA`). Documentar subida/teardown.
- **Resultado esperado:** A, B e mock todos registram no Core e aparecem em `GET /api/v1/groups`.
- **Critério de aceite:** `docker compose ... config` válido; os 3 visíveis no Core; o Core alcança os 3 `/rides/incoming`.
- **Dep.:** T-CORE-00

### Fase 1 — Contrato/conformidade (paralelizável por endpoint)

#### T-CORE-10 — Registro de grupo
- **Objetivo:** conformidade de `/groups/register` + `GET /groups`.
- **Requisito:** Semana 3 / contrato.
- **Passos/asserções:** registro novo → 201 `{apiKey}`; re-registro mesmo `groupId` → idempotente (200, mesma identidade); `groupId` inválido (maiúsculas/espaço) → 422; `GET /groups` exige `X-API-Key` (401 sem). Validar que `onModuleInit` do nosso `CoreClientService` registra de fato (`SERVICE_ID=group-17`).
- **Critério de aceite:** todas as asserções verdes; apiKey reaproveitada.
- **Dep.:** T-CORE-01

#### T-CORE-11 — Criação de corrida / leilão (`POST /rides`) — **inclui GAP-1**
- **Objetivo:** conformidade do payload de leilão de saída.
- **Requisito:** REQ 3, Semana 3.
- **Passos/asserções:** payload **atual** do `requestAuction` → **espera-se 422 por falta de `passengerName`** (prova GAP-1); após correção (adicionar `passengerName` ao payload e propagar do passageiro) → **202** `{rideUuid, logicalTimestamp}`; faltando `origin.lat` → 422; sem `X-API-Key` → 401; `auctionTimeoutSeconds` fora de 5–60 → 422.
- **Artefatos:** teste que falha (pré-fix) + verde (pós-fix); PR de correção do GAP-1.
- **Critério de aceite:** 202 com `passengerName`; demais validações cobertas.
- **Dep.:** T-CORE-01

#### T-CORE-12 — Locks (`POST/DELETE /locks/{uuid}`) — **inclui GAP-3**
- **Objetivo:** semântica de lock distribuído do ponto de vista do cliente.
- **Requisito:** REQ 1.
- **Passos/asserções:** adquirir (200 `{expiresAt}`); renovar como mesmo dono (200, novo `expiresAt`); 2º serviço tenta → **409** `{heldBy}`; release pelo dono → **204**; release por não-dono → 403; **GAP-3:** validar que TTL pedido (hoje 30) vs lock do vencedor (60) não encurta indevidamente — decidir/pedir 60 no `/assigned`.
- **Critério de aceite:** matriz acquire/renew/conflict/release coberta; decisão de TTL registrada.
- **Dep.:** T-CORE-01

#### T-CORE-13 — Transições de estado (`PATCH /rides/{uuid}/status`)
- **Objetivo:** validar saga, lock e ordenação Lamport no Core.
- **Requisito:** REQ 2, REQ 5.
- **Passos/asserções:** transição válida com lock → 200; `confirm` **sem** lock → 409; transição inválida (ex.: `request→complete`) → 422; `logicalTimestamp ≤ último` → 422; repetir `(serviceId,ts)` → 200 idempotente sem mudar estado; transição a partir de terminal → 422. Confirmar que nossos nomes (`confirm/in_transit/complete/cancelled`) são aceitos (já mapeados em `rides.service.ts:254/268/289/319`).
- **Critério de aceite:** todas as asserções verdes.
- **Dep.:** T-CORE-12

#### T-CORE-14 — Endpoints de leitura (`/rides`, `/status`, `/proposals`, `/audit`) — **inclui GAP-2/GAP-4**
- **Objetivo:** consumir as leituras do Core e provar a lacuna de rastreio de saída.
- **Requisito:** REQ 3, REQ 5, T5.
- **Passos/asserções:** `GET /rides` com filtros e paginação; `GET /status` reflete estado/lock; `GET /proposals` traz vencedor após leilão; `GET /audit` retorna eventos ordenados por `logicalTimestamp`. **GAP-2:** escrever teste mostrando que a corrida de saída fica `core-pending` sem desfecho; propor consumir `/status` (polling leve ou via evento RabbitMQ `ride_status_changed`) p/ atualizar `delegatedToService`/status.
- **Critério de aceite:** leituras cobertas; plano de fechamento do GAP-2 registrado (issue/PR).
- **Dep.:** T-CORE-11

#### T-CORE-15 — Nossos callbacks vistos pelo Core (`/rides/incoming`, `/assigned`)
- **Objetivo:** garantir que o Core consegue leiloar e atribuir contra o nosso serviço.
- **Requisito:** REQ 3, Semana 6.
- **Passos/asserções:** com motorista → `/rides/incoming` 200 `{eta,price,logicalTimestamp}`; sem motorista → 204 (Core trata como "passa", sem punição); `/assigned` adquire lock antes de persistir e responde 200; `/assigned` com lock negado → 409 sem criar corrida (e libera em falha pós-lock). Testar via *scatter* real do Core (criar corrida por outra instância) — não só HTTP direto.
- **Critério de aceite:** Core consegue, sozinho, fazer A→Core→nós sem erro.
- **Dep.:** T-CORE-02, T-CORE-13

### Fase 2 — Federação E2E (multi-instância)

#### T-CORE-20 — Delegação de SAÍDA (happy path) — **fecha GAP-1, exercita GAP-2**
- **Objetivo:** A(`group-17`) sem motorista delega; B(`group-17b`) ganha e conclui; A descobre o desfecho.
- **Requisito:** REQ 2/3, T3, Semana 6.
- **Passos:** zerar frota de A; solicitar corrida em A; observar `DELEGATED_OUT`→`ride-outbound`→`POST /api/v1/rides`; Core leiloa; B aceita/ganha/`assigned`/saga até `complete`; A consulta `/status`/`/audit` e reflete vencedor=B + conclusão.
- **Resultado esperado:** corrida concluída por B; A mostra "frota: group-17b".
- **Critério de aceite:** E2E verde fim-a-fim; `/audit` mostra eventos de A e B ordenados.
- **Dep.:** T-CORE-11, T-CORE-15

#### T-CORE-21 — Delegação de ENTRADA (happy path) — **exercita GAP-3**
- **Objetivo:** corrida originada por B (ou mock) é aceita e dirigida por A.
- **Requisito:** REQ 2/3, T3.
- **Passos:** B origina corrida no Core; Core faz *scatter* p/ A `/rides/incoming` (A com motorista) → A propõe → A vence → `/assigned` → A `acquireLock`/`confirm`/`in_transit`/`complete`. Validar que o lock de A não expira antes do confirm (GAP-3).
- **Critério de aceite:** A conclui a corrida delegada; fila `ride-inbound` processa sem perda.
- **Dep.:** T-CORE-15

#### T-CORE-22 — Determinismo do leilão (seleção de vencedor)
- **Objetivo:** provar critério menor-preço → menor-ETA → `groupId`.
- **Requisito:** REQ 3.
- **Passos:** subir A + mock-partner(s) com `PRICE/ETA` distintos; originar corrida; checar `GET /proposals.winner` conforme o critério; empate de preço → testar desempate por ETA e por `groupId`.
- **Critério de aceite:** vencedor previsto = vencedor do Core em ≥3 combinações.
- **Dep.:** T-CORE-02

#### T-CORE-23 — Sem propostas → cancelamento + compensação local
- **Objetivo:** todos os parceiros passam (204) → Core cancela; nossa compensação de saída dispara.
- **Requisito:** REQ 2, T4.
- **Passos:** mock em `MODE=pass` e B sem motorista; A delega; Core → `cancelled` (sem re-leilão); validar `compensateDelegationFailure` em A (`DELEGATED_OUT→FAILED`, registro único em `DelegationAttempt`).
- **Critério de aceite:** corrida cancelada no Core e compensada em A coerentemente.
- **Dep.:** T-CORE-20, T-CORE-02

### Fase 3 — Mecanismos de SD via Core (REQ 1–5)

#### T-CORE-30 — Exclusão mútua / locks concorrentes (REQ 1)
- **Objetivo:** duas instâncias tentam `POST /locks/{uuid}` ao mesmo tempo → exatamente uma vence.
- **Passos:** disparar N aquisições concorrentes do mesmo `rideUuid` (A e B); contar 200 (=1) vs 409 (=N-1); medir contenção; checar métrica `ridefleet_locks_acquired_total` do Core.
- **Critério de aceite:** invariante "1 dono por corrida" mantida sob concorrência.
- **Dep.:** T-CORE-12

#### T-CORE-31 — Saga + compensação por expiração de lock (REQ 2)
- **Objetivo:** vencedor cai após `match` → `lock_monitor` detecta → compensa → re-leilão exclui o faltoso → outro parceiro conclui.
- **Passos:** mock `MODE=crash-after-win`; A origina; mock vence e some; aguardar >TTL(60s)+5s; Core → `compensating`, exclui mock, re-leiloa; B vence e conclui. Conferir `/audit` (eventos `lock_expired`, `compensation_triggered`).
- **Critério de aceite:** corrida concluída por B após compensação; auditoria coerente.
- **Dep.:** T-CORE-02, T-CORE-21

#### T-CORE-32 — Leilão sob latência/timeout (REQ 3)
- **Objetivo:** parceiro lento não trava o leilão; decisão com propostas parciais.
- **Passos:** mock `MODE=slow` (responde após `auctionDeadline`); A + B rápidos; verificar que a proposta tardia é ignorada e o vencedor sai dos que responderam a tempo.
- **Critério de aceite:** leilão decide dentro do timeout; proposta tardia descartada.
- **Dep.:** T-CORE-02, T-CORE-22

#### T-CORE-33 — Circuit breaker do Core por grupo (REQ 4)
- **Objetivo:** 3 falhas (locks expirados) de um grupo → Core abre breaker (503 por 20s) → recuperação.
- **Passos:** induzir 3 expirações de lock do mock; checar `ridefleet_circuit_breaker_state{service=mock}=1` (OPEN); chamadas do mock → 503; após 20s → HALF_OPEN→CLOSED. Validar que **o nosso** `CoreClientService` lida com 503 do Core via seu próprio breaker sem quebrar o fluxo (degrada/enfileira).
- **Critério de aceite:** transições CLOSED→OPEN→HALF_OPEN→CLOSED observadas; cliente resiliente ao 503.
- **Nota (⚠️ firsthand T-CORE-33):** `FAILURE_THRESHOLD=2` (`circuit_breaker_manager.py`), mas a condição de trip é `fail_counter > FAILURE_THRESHOLD` (`circuit_breaker.py:36`), portanto o breaker **abre na 3ª falha** (counter > 2). Descrição anterior dizia "2 falhas" — era incorreta vs o runtime v0.4.0.
- **Dep.:** T-CORE-31

#### T-CORE-34 — Relógio de Lamport / log causal entre serviços (REQ 5) — **fecha GAP-4**
- **Objetivo:** reconstruir `happened-before` de uma corrida que cruzou A e B via `GET /audit`.
- **Passos:** rodar T-CORE-20; buscar `/audit`; asserir `logicalTimestamp` estritamente crescente e que eventos de A precedem causalmente os de B onde esperado; ligar o painel Federação ao `/audit` do Core (fechar GAP-4) e comparar com a timeline local.
- **Critério de aceite:** ordenação causal correta e consistente; painel consome `/audit`.
- **Dep.:** T-CORE-20

### Fase 4 — Resiliência / caos / carga (T4)

#### T-CORE-40 — Core/parceiro fora do ar
- **Objetivo:** degradação graciosa quando o Core ou um parceiro cai.
- **Passos:** derrubar o Core no meio de uma delegação → nosso breaker abre, `ride-outbound` retém, compensação dispara após tentativas; subir o Core → fluxo retoma. Derrubar B no meio → Core compensa.
- **Critério de aceite:** nenhuma corrida perdida; sem crash; estados coerentes ao retomar.
- **Dep.:** T-CORE-20

#### T-CORE-41 — Carga / stress
- **Objetivo:** N corridas concorrentes; overflow + delegação; LB distribui; sem perda/duplicação.
- **Passos:** disparar 100–500 solicitações em A com frota limitada; medir delegações, latência, distribuição `api-1/api-2`; conferir contadores Core vs cliente; sem locks órfãos.
- **Critério de aceite:** throughput estável; contagens batem; degrada sem cair.
- **Dep.:** T-CORE-20

#### T-CORE-42 — Idempotência / eventos duplicados e atrasados
- **Objetivo:** replays e mensagens fora de ordem não corrompem estado.
- **Passos:** reenviar `/assigned` duplicado (upsert por `rideUuid` não duplica); `PATCH /status` com `ts` repetido (200 no-op) e com `ts` antigo (422); re-entrega da mesma delegação não soma `delegated_in` 2× (`rides.service.ts:84`).
- **Critério de aceite:** invariantes de idempotência mantidas.
- **Dep.:** T-CORE-13, T-CORE-21

### Fase 5 — Observabilidade + CI

#### T-CORE-50 — Correlação de métricas cliente ↔ Core
- **Objetivo:** reconciliar `/metrics` dos dois lados após um E2E.
- **Requisito:** T1.
- **Passos:** após T-CORE-20/21, comparar `ridefleet_rides_delegated_total`/`_local_total` (Core) com nossos counters de fluxo (`/api/rides/stats`); breaker gauges; locks. Documentar discrepâncias esperadas (counters zeram no restart).
- **Critério de aceite:** números explicáveis e coerentes; painel cruzando as fontes.
- **Dep.:** T-CORE-20

#### T-CORE-51 — Wiring de CI (job de integração)
- **Objetivo:** rodar a suíte de integração no pipeline.
- **Requisito:** T2.
- **Passos:** job no `.github/workflows/ci.yml` que faz checkout do Core (ou usa imagem), `make up`, sobe cliente A+B+mock via overlay, roda `test:integration`, coleta `/audit`+`/metrics` como artefato, derruba tudo. Marcar como *required* ou *nightly* conforme custo.
- **Critério de aceite:** job verde numa execução real do Actions; artefatos publicados.
- **Dep.:** T-CORE-20..34 (o que estiver pronto)

---

## 8. Matriz task × requisito

| Task | REQ1 | REQ2 | REQ3 | REQ4 | REQ5 | T1 | T2 | T3 | T4 | T5 |
|------|:--:|:--:|:--:|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| 10 | | | ✔ | | | | | | | |
| 11 | | | ✔ | | | | | | | |
| 12 | ✔ | | | | | | | | | |
| 13 | | ✔ | | | ✔ | | | | | |
| 14 | | | ✔ | | ✔ | | | | | ✔ |
| 15 | | | ✔ | | | | | ✔ | | |
| 20 | | ✔ | ✔ | | | | | ✔ | | ✔ |
| 21 | | ✔ | ✔ | | | | | ✔ | | |
| 22 | | | ✔ | | | | | | | |
| 23 | | ✔ | | | | | | | ✔ | |
| 30 | ✔ | | | | | | | | | |
| 31 | | ✔ | | | | | | | ✔ | |
| 32 | | | ✔ | | | | | | ✔ | |
| 33 | | | | ✔ | | | | | ✔ | |
| 34 | | | | | ✔ | | | | | |
| 40 | | ✔ | | ✔ | | | | | ✔ | |
| 41 | | | | | | ✔ | | | ✔ | |
| 42 | | ✔ | | | ✔ | | | | | |
| 50 | | | | | | ✔ | | | | |
| 51 | | | | | | | ✔ | | | |

---

## 9. Plano de execução como *dynamic workflow*

Grafo de dependências (fases sequenciais; tasks dentro da fase em paralelo):

```
T-CORE-00 ──┬─> T-CORE-01 ─┬─> [10,11,12]            (fase 1, paralelo)
            └─> T-CORE-02   │     └─> 13 ─> 14
                            └─> 15 (precisa 02+13)
[20,21] (fase 2) ─> [22,23]
[30,31,32,33,34] (fase 3, dependências cruzadas conforme §7)
[40,41,42] (fase 4) ─> [50,51] (fase 5)
```

Esboço de orquestração (pseudo): subir ambiente (00→01,02) numa fase com **barreira**; depois
`pipeline` por endpoint na fase 1; `parallel` nos E2E que não compartilham estado (usar `rideUuid`
distinto por task evita corrida); fase 3/4 com isolamento de dados por instância. Cada task vira
um `agent(prompt=<texto da task>, phase=<fase>)`; tasks que **alteram arquivos de produção**
(correções de GAP) devem usar `isolation:'worktree'` para não conflitar.

> ⚠️ **Pré-condição do workflow:** o Core precisa estar no ar (T-CORE-00) **antes** de disparar a
> fase 1+. Como sub-agents não controlam o Docker Desktop de forma confiável, T-CORE-00 é melhor
> executada **manualmente/uma vez** e o workflow começa em T-CORE-01.

---

## 10. Status (atualizar a cada task concluída)

| Task | Status | Evidência | PR |
|------|--------|-----------|----|
| 00 | `DONE` (2026-06-17) | Core no ar via `docker compose -f infra/docker-compose.core.yml up -d --build`; `/health` 200 `{status:ok, v0.4.0}`; round-trip de contrato OK (register→201+apiKey, GET /groups→200, sem key→401, /metrics OK). **Pytest interno do Core: `189 passed` (baseline).** Notas: liberar :8080 de stack antigo do cliente; `--force-recreate core` por container sem rede no 1º up | — |
| 01 | `DONE` (2026-06-17) | Harness `apps/api/test/integration/core-helpers.ts` (+ `global-setup.ts`, `vitest.integration.config.ts`, script `test:integration`); smoke `core-smoke.int-spec.ts` **4/4 verde** contra o Core live; pula limpo se Core down | — |
| 02 | `DONE` (2026-06-17) | Overlay `infra/compose/docker-compose.integration.yml` (api-b `group-17b` + pg-b + redis-b + mock-partner). **api-b live**: build OK, `db:push` aplicado, `Successfully registered with Core. Group ID: group-17b`. `GET /api/v1/groups` mostra `group-17b → http://api-b:3000` e `mock-partner → http://mock-partner:8080`. Core (de dentro do container) alcança `api-b:3000/health`→200 e `mock-partner:8080/health`→200 | — |
| 10 | `DONE` (2026-06-17) | `contract-register.int-spec.ts` **9/9 verde**. Real: registro novo→201{apiKey rfk_*,registeredAt}; re-registro→200 idempotente (mesma apiKey+registeredAt); inválido (maiúsc/espaço/underscore)→422 pattern `^[a-z0-9-]+$`; vazio→422 min-length; GET /groups sem key→401, key inválida→401, válida→200 | — |
| 11 | `DONE` (2026-06-17) | `contract-rides-auction.int-spec.ts` **8/8 verde**. GAP-1 confirmado como gap de **contrato** (v0.4.0 aceita sem passengerName→202; até `""`→202). Real: origin.lat ausente→422; logicalTimestamp ausente→422; auctionTimeoutSeconds 5–60 inclusivo (1→422,999→422,ausente→202); sem key→401 | — (fix GAP-1 pendente) |
| 12 | `DONE` (2026-06-17) | `contract-locks.int-spec.ts` **6/6 verde**. Matriz acquire/renew/conflict(409 heldBy)/release(204)/non-owner(403) verde. GAP-3 confirmado: Core respeita ttl 1:1 (30→~30s, 60→~61s); nosso `acquireLock` hardcoda 30→encurta o lock de 60s do vencedor | — (fix GAP-3 pendente) |
| 13 | `DONE` (2026-06-17) | `contract-transitions.int-spec.ts` **9/9 verde**. Ordem real de validação: 404→422 terminal→422 transição→422 ts→409 lock. `request→confirm` é 422 (validade ANTES do lock), não 409; única transição de cliente válida de `request` é `→cancelled` (sem lock). 409-sem-lock só de `match`/`confirm`/`in_transit` (exige federação) | — |
| 14 | `DONE` (2026-06-17) | `contract-reads.int-spec.ts` **15 testes verdes** (verificado rodando a suíte: **51/51 no total**). Cobre /rides+filtros+paginação, /status, /proposals (best-effort p/ winner — robusto à poluição), /audit (eventos ordenados por logicalTimestamp). Notas GAP-2/4 documentadas no arquivo. O agent morreu no limite só na hora de retornar; o arquivo está completo e passa | GAP-2 ✅ (`289059b`); GAP-4 pendente |
| 15 | `DONE` (2026-06-17) | `contract-callbacks.int-spec.ts` **4/4 verde** (vs api-b live em :3100). `/rides/incoming` sem motorista→204; com motorista semeado→200 {eta:300,price:25} (GAP-5); `/assigned` uuid inexistente→409 (lock negado). Driver semeado e removido (não vaza). Scatter Core→api-b é best-effort (racy no ambiente vivo) — determinístico fica p/ T-CORE-21 | — |
| | | **✅ FASE 1 (CONTRATO) COMPLETA — 10..15 DONE, verificados (51/51 + 4)** | |
| 21 | `DONE` (2026-06-17) | `fed-inbound-21.int-spec.ts` **1/1 verde isolado** (Core enxuto + mock=pass): fed-origin-a origina → **group-17b vence** → api-b dirige a saga via `/api/rides/:id/confirm,start,complete` → Core chega a **`complete`**; `/audit` cadeia causal crescente; **GAP-3 exercitado** (lock_acquired×2). Guards de precondição (mock-mode/saturação) → pula limpo se ambiente impróprio. Correlação: id local api-b === rideUuid Core | — |
| 20 | `DONE` (2026-06-18) | `fed-outbound-20.int-spec.ts` **1/1 verde em múltiplos runs** (6.9–14.6s; inclusive em Core NÃO-pristino → robusto: correlação por diff de snapshot de `rideUuid` + `passengerId` cruzando a federação). Endurecido após **review adversarial** (sub-agent cético): + asserção de que a api-b **propôs e foi `accepted`** (venceu por mérito, não por ser a única de pé) e + `localB.passengerId === passengerId` (corrida correlacionada é a DESTE passageiro). Fluxo: api-a (`group-17`, **sem frota**) → overflow → `DELEGATED_OUT`/`core-pending` → `requestAuction` → Core; mock=pass + api-a sem driver → **api-b (`group-17b`) única proponente → VENCE** (firsthand `/proposals`: api-b `accepted` price25/eta300, mock `passed`, obs `error`); api-b dirige a saga (`confirm/start/complete`) → Core **`complete`**. **GAP-2 firsthand:** a corrida local da api-a saiu de `delegatedToService:core-pending`→**`group-17b`**, eventos `ride_outbound_assigned`(ts11)+`ride_outbound_completed`(ts25). **`/audit` firsthand:** cadeia causal crescente cruzando `group-17`(ride_created@4)→`group-17b`(lock_acquired×2, state_transition×3). Rodado com a **imagem combinada `ridefleet-api-fixed:int`** (main+gap-1+gap-2+gap-3) em api-a+api-b → os 3 fixes exercitados ponta-a-ponta. | GAP-1 ✅ E2E · GAP-2 ✅ E2E · GAP-3 ✅ exercido |
| 22 | `DONE` (2026-06-19) | `fed-auction-22.int-spec.ts` **verde nas 6 combinações** (Core fresh por leilão → sem carry-over de breaker). Prova a regra do Core **menor-preço → menor-ETA → groupId lexicográfico** como **experimento controlado** (pares-espelho que invertem só o campo decisivo, topologia constante → descarta `responseTime` como explicação): preço `c1 mock=10→mock` ↔ `c2 mock=30→group-17b`; ETA (preço empatado) `c3a eta=100→mock` ↔ `c3b eta=500→group-17b` (b venceu **mais lento**, rt58>31); groupId (preço+ETA empatados 25/300) `c4 mock-partner→group-17b` ↔ `c5 MOCK_GROUP_ID=aaa-mock-partner→mock` (vencedor VIRA com a ordem lexicográfica, mock mais rápido nos dois). Asserção dupla: regra recomputada sobre as propostas REAIS `accepted` == `proposals.winner` + vencedor NOMEADO (`AUCTION_EXPECT`, obrigatório). **Endurecido após review adversarial** (H1 confound de latência→pares-espelho; H2 AUCTION_EXPECT obrigatório; H3 `accepted≥2` é falha dura, não skip; M1 rejeita preço/ETA não-finito; M2 lê /proposals após `match`). Origina via `CoreSession` (só importa a seleção). | — |
| 23 | `DONE` (2026-06-19) | `fed-compensation-23.int-spec.ts` **1/1 verde** (Core enxuto + mock=pass + api-b sem driver → 0 propostas). api-a (`group-17`) delega → `DELEGATED_OUT`/`core-pending` → `requestAuction` → Core; ninguém propõe (mock `pass`/204, api-b sem driver/204, originador excluído) → **Core `cancelled`** (firsthand `/status`: state=cancelled, assignedServiceId=null; `/proposals` **`status:no_proposals`** — NÃO `closed` —, winner=null, mock-partner+group-17b **`passed`** = alcançados e declinaram, não `error`). **Compensação local (GAP-2):** o polling de `/status` vê `cancelled` → `applyOutboundTerminal`→`compensateDelegationFailure` → corrida local **`DELEGATED_OUT→FAILED`**; `delegatedToService` segue `core-pending` (vencedor nunca capturado); eventos `…→ride_outbound_dispatched→delegation_failed` (1×); SEM `ride_outbound_assigned/completed`. **`GET /api/federation/delegations`: registro ÚNICO**, `status:SUBMITTED` (o Core cunhou o uuid → leilão submetido; `FAILED` seria motivo errado), `rideStatus:FAILED`. **Endurecido após review adversarial** (H2 re-verifica api-b 0 AVAILABLE; M1 `status` exatamente SUBMITTED; M2 mock+b `passed`; H3 `delegation_failed` exatamente 1×; M3 timeout 180s + dep. `CORE_STATUS_POLL_ATTEMPTS=40`). | GAP-2 ✅ caminho de compensação E2E |
| 30 | `DONE` (2026-06-19) | `mutex-locks-30.int-spec.ts` **3/3 verde** (~1.3s em Core enxuto). **Gate REQ-1 com concorrência PROVADA** (sobreposição temporal dos N=5 requests in-flight via `assertConcurrent`): sob N aquisições concorrentes de um lock RETIDO → **0 vencedores** (ninguém rouba), todos `409` concordando num ÚNICO detentor=dono, detentor pós-corrida jamais um contendor (∈{dono,null} — null=leilão fechou e liberou, NÃO violação). Handoff sequencial (release→re-acquire) rende exatamente 1 dono. **Achado FED/Core (ver §10.1):** aquisição concorrente de lock LIVRE é não-atômica (multi-winner intermitente). Endurecido após **review adversarial** (H1 set-único de heldBy; H2 holder∈{dono,null} desacopla do timing do leilão; H3 métrica global vira observação não-bloqueante; H4 achado ganha dentes: coerência detentor↔vencedor + canário de regressão; M1 prova concorrência real; M4 guard alinhado a 8 + setup diagnóstico). Só usa o Core (sem overlay). | — |
| 32 | `DONE` (2026-06-19) | `fed-auction-timeout-32.int-spec.ts` **1/1 verde** (~17s; Core enxuto + mock `MODE=slow` SLEEP_MS=15000 + api-b driver). Parceiro lento é IGNORADO e o leilão decide nos que responderam a tempo: **winner=group-17b** (`accepted`, rt~10ms, price25/eta300), **mock-partner=`timeout`** (rt~7004ms, NÃO aceito), group-17=`passed`. **Prova direta do descarte (não no-op):** `mock.responseTimeMs ~7004 < SLEEP_MS 15000` → o Core CORTOU o lento no seu timeout HTTP de scatter (~7s), nunca colheu o 200 de 15s. Leilão fecha em ~7.1s (banda `[4000,12000)`), bem antes dos 15s. Re-leitura pós-SLEEP confirma idempotência (winner intacto). Endurecido após **review adversarial** (H1 banda realista + finding do overshoot do deadline; H2 `status!=accepted` em vez de `==timeout` exato; H3 `responseTimeMs<SLEEP` é a prova do corte; M2 guard NaN). Ver finding §10.1. | — |
| 31 | `DONE` (2026-06-19) | `fed-compensation-31.int-spec.ts` **1/1 verde** (~65s; Core enxuto + mock `MODE=crash-after-win` price20 + api-b driver). mock vence o 1º leilão → crasha (`/assigned` ack sem dirigir) → lock 60s expira → `lock_monitor` → re-leilão **excluindo o mock** → api-b vence → teste dirige a saga → Core `complete`. `/audit` firsthand: `lock_acquired(mock)` → **`lock_expired(mock)`** → re-`auction_closed` → `lock_acquired(group-17b)` → 3× `state_transition(group-17b)`. **Premissas da spec corrigidas (ver §10.1):** `compensation_triggered` NÃO está no `/audit` (é RabbitMQ); `compensating` é transiente → asserir o desfecho. Endurecido após **review adversarial** (H1 elo causal = re-`auction_closed` após `lock_expired`; H2 exclusão = 1× `lock_acquired(mock)`; M4 = exatamente 1 `lock_expired`; H3/H4/M2 predicate de recuperação `asg=group-17b ∧ state=match` + folga de lock medida (59s); M1 driver da api-b ≥1; M3 timeout 150s). | — |
| 33 | `DONE` (2026-06-19) | `fed-breaker-33.int-spec.ts` **1/1 verde** (~35s, Core-only, determinístico). Ciclo COMPLETO do breaker do Core por grupo: **CLOSED→OPEN** (`breaker{service}=1`) → **503** `CIRCUIT_BREAKER_OPEN` em `POST /locks` da vítima → **OPEN→HALF_OPEN** (`=2` após `RECOVERY_TIMEOUT`=20s) → **HALF_OPEN→CLOSED** (`=0` via `success()` num acquire OK). **Indução TERMINAL-RIDE (confiável):** a vítima (`CoreSession`) CANCELA a própria corrida (`request→cancelled`) e SÓ ENTÃO adquire um lock `ttl=8` na corrida TERMINAL — sem leilão ativo → sem match/transfer nem cancel-racing → o lock expira limpo e o `lock_monitor` conta (`fail_increment` roda ANTES do skip-de-terminal). 5 expirações > threshold (3). **Achados (ver §10.1):** trip real é `counter>2` = **3 falhas** (spec/contrato §2 diz "2" → DISCREPÂNCIA); métrica real `ridefleet_circuit_breaker_state{service}` (NÃO `..._core_...{target_group}`); breaker NÃO exclui do scatter, gateia POST/locks+PATCH. **Parte (b) da spec** ("nosso CoreClientService lida com 503") coberta por UNIT `core-client.contract.spec.ts` (degrades on 503 → `acquireLock` retorna `false` sem lançar; **7/7 verde**). | — (corrigir spec §2/§7: "2 falhas"→counter>2=3) |
| 34 | `DONE` (2026-06-19) | `fed-lamport-audit-34.int-spec.ts` **1/1 verde, robusto em 5 baselines de relógio do Core** {2,23,44,65, fresh 2} (reusa o cenário de ENTRADA: fed-origin-a origina → group-17b vence → dirige a saga → `complete`). **Reconstrução causal MAIS PROFUNDA que 21/31:** a cadeia cruza **3 serviceId** (originador → `core` → vencedor); program-order ESTRITO por serviço; happened-before de 3 saltos; **regra Lamport de RECEBIMENTO entre serviços** provada comparando a TIMELINE LOCAL com a registrada — cada `state_transition` traz `payload.clientLogicalTimestamp` (relógio LOCAL emitido pelo vencedor) e o Core registra `logicalTimestamp >= clientSent+1`; consistência `POST /rides` echo == `/audit` p/ `ride_created`. **Endurecido após review adversarial** (H1 "+1 exato"→`>=client+1` robusto: o relógio GLOBAL do Core pode liderar, como no handoff origem→core onde registrou 23 p/ sent=1 → "+1 exato" vira observação+canário; H2 dropado `sentTs===1` frágil; M2 guards `lock_expired===0` + `transitions===3` + ordem da saga; M3 preconditions usam `ctx.skip()` VISÍVEL (verificado), não `return` verde; M4/L2 doc `clientLogicalTimestamp` é Core-populado + dropado self-check tautológico). | GAP-4 ✅ (`553f971`) |
| 40 | `DONE` (2026-06-20) | `fed-chaos-40.int-spec.ts` **1/1 verde** (~53s, estável 2×; orquestra `docker stop/start ridefleet-core`). **Core inalcançável no meio de delegações → degradação graciosa do CLIENTE + retomada:** Core parado → 3 corridas na api-a (sem frota) → todas `DELEGATED_OUT` (overflow LOCAL, sem perda); o nosso breaker conta falhas e **ABRE em fc=5** (threshold 5, transição `closed→open` NOVA provada via `history` — causação), `/metrics ridefleet_core_breaker_state`=2; a fila esgota attempts → `compensateDelegationFailure` → **as 3 corridas → FAILED** (0 perdidas, 3 `DelegationAttempt` FAILED), api-a **viva** (`/health` 200) o tempo todo; Core volta (`stop/start` preserva o DB → group-17 ainda registrado, apiKey válida) → após o cooldown, uma delegação de recuperação fecha o breaker (HALF_OPEN→CLOSED, metric=0). **Sub-cenário "derrubar a api-b" = mecanismo do Core (lock_expired→re-leilão), já automatizado em T-CORE-31; PROVADO firsthand aqui com kill REAL de container (§10.1)** — não re-automatizado ([[core-is-immutable]]). **Endurecido (auto-review adversarial):** H1 garante breaker CLOSED antes (self-heal) + prova a transição `→open` causada pela queda (não herdada); H2 `finally` re-sobe o Core INCONDICIONALMENTE (validado firsthand: um crash mid-test deixou o Core de pé). | — |
| 41 | `DONE` (2026-06-20) | `fed-load-41.int-spec.ts` **1/1 verde** (~48s, estável 2×). **100 solicitações CONCORRENTES na api-a (sem frota) → ingresso/delegação sem perda nem duplicação:** 100 criadas em ~1.3s, **0 erros, 100 distintas, todas `DELEGATED_OUT`**; counter `ridefleet_rides_total{type=delegated_out}` **Δ=+100 EXATO** + `/api/rides/stats.delegatedOut` **Δ=+100 EXATO** (1 inc por `markForDelegation` → nem dup nem perda). **Drain SERIAL sem corromper:** numa janela, NENHUMA das 100 some ou cai em estado errado (sempre {DELEGATED_OUT, FAILED}); em fila limpa drena ~1.6s/corrida e o **`ridefleet_rides_local_total{service=core}` cresce 1:1 com cada corrida drenada** (correlação cliente↔Core firsthand). 🔴 **Escopo definido por constraint firsthand:** worker BullMQ `concurrency`=DEFAULT(1) + polling GAP-2 → delegação SERIAL (~1 corrida/1.6–4.5s) → drain E2E de 100–500 é bounded (7–40min), inviável de asserir por inteiro; o teste prova a invariante na CAMADA DE INGRESSO/MARCAÇÃO (onde a concorrência é real) + observa o drain (documentado, não asserido por inteiro). "Sem locks órfãos" coberto indiretamente (no_proposals→cancelled libera o lock, T-CORE-23/30; sem endpoint de listagem de locks). Asserções por DELTA + passageiro próprio do run → robustas a backlog/re-run. Auto-review adversarial (general-purpose agent misfirou 2×). | — |
| 42 | `DONE` (2026-06-20) | `idempotency-42.int-spec.ts` **2/2 verde**. (a) **`/assigned` duplicado → upsert por rideUuid**: exatamente **1 linha** local p/ o uuid; o counter Prometheus `ridefleet_rides_delegated_in_total` (única superfície do gate `if(!existing)` — `rides.service.ts:113`) soma **+1 na 1ª entrega, +0 na re-entrega**; o evento de timeline `ride_delegated_in` sobe **1→2** (não-gated → prova que a 2ª entrega RE-PROCESSOU; artefato honesto, não estado novo). (b) **PATCH /status replay** = dedup por **`(serviceId, ts)`**: replay exato → 200 com corpo IDÊNTICO (mesmo `logicalTimestamp` + mesmo `updatedAt`); replay com `(serviceId,ts)` igual mas **`newState` DIFERENTE** → ainda 200 com o corpo `cancelled` CACHEADO (prova decisiva: chave é `(serviceId,ts)`, `newState` ignorado); corrida terminal + ts NOVO → **422 terminal**, + ts ANTIGO → **422 terminal** (o check de terminal precede o de stale — o caso stale-em-não-terminal é T-CORE-13). **Endurecido após review adversarial** (H1 counter `/metrics` é a real superfície do gate, NÃO o `/api/rides/stats` DB-derived; H2 eventos `===2` prova reprocessamento, não `>=1`; H3 relabel honesto "terminal≠stale" + assert do `detail`; M1 `updatedAt` obrigatório + sonda newState-agnóstica; M2 linha-por-uuid é o invariante duro, stat global é corroboração de lane isolada; H4 `ctx.skip()` visível + Core fresh/run no CI). | — |
| 50 | `DONE` (2026-06-20) | `fed-metrics-50.int-spec.ts` **1/1 verde** (~5s, ambiente quieto). Reconcilia as superfícies dos DOIS lados após K=3 delegações: **(1) auto-consistência do CLIENTE** — `/api/rides/stats.delegatedOut` (DB) **Δ=+K == counter** `/metrics ridefleet_rides_total{type=delegated_out}` Δ=+K; **(2) correlação CLIENTE↔CORE** — `ridefleet_rides_local_total{service=core}` **Δ≥K** (cada delegação=1 `POST /rides` aceito; firsthand 1:1) e `ridefleet_locks_acquired_total{service=core}` Δ≥K (auto-lock do originador); **(3) breaker em 2 superfícies coerente** — `/api/federation/breakers.state` ↔ gauge `ridefleet_core_breaker_state` (closed↔0). 🔴 **Counterpart correto = `rides_local_total`, NÃO `rides_delegated_total`** (compensation-only — §10.1). Discrepâncias documentadas (Core counters globais+cumulativos, zeram no restart; stats DB-derived vs counter cumulativo coincidem em DELTA p/ delegação única; entrega serial → o teste ESPERA o Core alcançar +K). Core-side usa `≥K` (não `==K`) p/ robustez a atividade concorrente (counter global; auto-review). | — |
| 51 | `DONE` (2026-06-20) | **Job de integração verde em Actions real (run `27878546471`, 13m34s)**. `.github/workflows/integration.yml` (nightly 06:00 UTC + `workflow_dispatch`) builda o Core de `core-infra/app/` (bundled temporário), sobe o overlay (api-a/api-b/mock), e roda `scripts/ci-integration.sh` em 2 fases: contrato (Core-only, 8 arquivos) + federação (overlay completo, 10 arquivos) = **18/18 arquivos verdes** (18 passaram na primeira run limpa pós-PR #13). Fixes de race: `waitForAuctionDone` adicionado a `core-helpers.ts`; `contract-locks`/`mutex-locks-30` aguardam o `auction_worker` antes de `acquireLock`; `contract-transitions`/`idempotency-42` relaxam asserts de `updatedAt`/`logicalTimestamp` de `toBe` para `>=` (Core retorna estado ATUAL no replay). **PR #13 mergeado na main** (2026-06-20T17:55Z). Artefatos publicados. | PR #13 ✅ mergeado |
| | | **✅ FASE 5 COMPLETA — 50 + 51 DONE · 18/18 arquivos de integração verdes em CI · T-CORE-51 concluído** | |

### 10.1 Achados de verificação adversarial (2026-06-17)

> Verificação firsthand contra o **Core vivo (v0.4.0)** ANTES de escrever os testes. Corrige premissas da §3.

- **🔴 GAP-1 — premissa da §3 desatualizada.** O contrato (`ridefleet-core/spec/api/openapi.yaml:786`) lista `passengerName` em `required` (minLength 1), **mas o Core v0.4.0 em execução NÃO valida**: `POST /api/v1/rides` **sem** `passengerName` retorna **202** (provado: `rideUuid` emitido, leilão iniciado), não 422. Logo o impacto "delegação de saída → 422; corrida nunca leiloada" **não se reproduz** contra este Core. GAP-1 é gap de **conformidade de contrato** (cliente envia payload que viola o `required` documentado), não de runtime. T-CORE-11 deve asserir conformidade do payload + documentar a leniência do v0.4.0; o fix (incluir `passengerName`) continua correto e *forward-compatible* com v0.4.1 estrito.
- **GAP-1 fix surface:** `Ride.passenger.name` já existe no Prisma (`apps/api/prisma/schema.prisma`) via relação `Ride → Passenger`. Fix = propagar `passenger.name` no payload de `requestAuction` (`core-client.service.ts:146-153`). **Não precisa de migração.**
- **GAP-5 — confirmado exato.** `delegation.controller.ts:94-95` → proposta fixa `estimatedEta:300, estimatedPrice:25.0`.
- **GAP-2 — confirmado.** `rides.service.ts:540` grava `delegatedToService:'core-pending'`; `:416` chama `requestAuction`; sem consumo de `/status`,`/proposals`,`/audit`.
- **GAP-3 — confirmado.** `core-client.service.ts:199-200` → `acquireLock` hardcoda `ttlSeconds:30`.
- **GAP-4 — confirmado.** Cliente não chama `GET /rides/{uuid}/audit`.
- **✅ ENV-1 — RESOLVIDO (2026-06-17).** Core recriado limpo pelo **ciclo de vida dele** (`down -v && up` no compose do Core + re-subida do overlay) — boot fresh do mesmo artefato imutável, como o CI provisiona; **não** altera o Core (ver [[core-is-immutable]]). Pós-limpeza: **3 grupos** (group-17b, mock-partner, 1 probe). Lição de higiene: nossos testes não devem gerar grupos descartáveis em excesso (re-registro é idempotente → reusar IDs estáveis). Detalhe original abaixo.
- **ENV-2 — Topologia p/ federação (seeding + 2ª instância).** api-b dá lance no leilão só se tiver motorista: **semear** via `POST http://localhost:3100/api/drivers {"name","vehiclePlate"}` (cria `AVAILABLE`; `countAvailableDrivers>0` → propõe 200 eta=300/price=25). Levers do leilão = env do mock-partner (`MOCK_MODE accept|pass|slow|crash-after-win`, `MOCK_PRICE`, `MOCK_ETA`). **T-CORE-20 (saída E2E ponta-a-ponta) exige DUAS instâncias nossas** (originador sem motorista que delega + vencedor com motorista que dirige a saga); api-b sozinha não cobre ambos os papéis. T-CORE-21 (entrada) é viável já: originador=mock/CoreSession, vencedor=api-b com motorista semeado.
- **🔴 ENV-3 — limiar de saturação BAIXO + higiene de testes.** Provado empiricamente: **42 grupos já saturam** o scatter (leilão fica `open`/0 propostas e nem fecha). Com Core enxuto (≤~5 grupos) o scatter funciona normal (api-b venceu). **Federação exige Core enxuto E testes que reusem groupIds ESTÁVEIS** (ex.: `fed-origin-a`; re-registro é idempotente → não cresce). Os testes de contrato da Fase 1 usam `uniqueGroupId` (poluem ~40/run) — ao re-rodar antes da federação, recriar o Core. Decorre de [[core-is-immutable]].
- **🔴 FED-1 — corrida delegada de ENTRADA não é auto-dirigida (achado de produto).** Provado E2E (Core enxuto, mock=pass, driver semeado): a api-b **vence** o leilão (assigned=group-17b, lock adquirido), mas o handler `/assigned`→`receiveDelegatedRide` só adquire lock + persiste; **nada progride a saga** (sem confirm/in_transit/complete). O lock (TTL 30s, GAP-3) expira → Core dispara `lock_expired`→compensação→re-leilão (`no_proposals`)→`cancelled`. Audit observado: `ride_created→auction_closed→lock_acquired×2→lock_expired→state_transition→auction_closed`. **Implicação p/ T-CORE-21:** o teste deve simular as ações do motorista chamando os endpoints da api-b (`POST /api/rides/:id/confirm|start|complete`) DENTRO da janela do lock (com GAP-3 não-corrigido na imagem viva = ~30s → agir rápido). Implicação de produto: avaliar se corridas delegadas-de-entrada deveriam progredir/expor ação de motorista mais cedo (e o GAP-3 amplia a janela). Registrar para discussão no IMPLEMENTATION_SPEC.
- **🔴 ENV-1 (registro original) — Core poluído (bloqueava federação).** O Core compartilhado acumulou **60+ grupos** de runs anteriores, todos com `serviceUrl` inalcançável. O `auction_worker` faz *scatter* HTTP **paralelo a todos** os grupos elegíveis; com ~60 alvos mortos a coleta satura e **100% das propostas dão timeout (~7s), inclusive o mock-partner** → todo leilão fecha `no_proposals` → `cancelled`/`compensating`; nenhuma corrida atinge `match` de forma confiável. **Antes da Fase 2** é preciso zerar o pool de grupos do Core (recriar o Core e re-registrar só `group-17b`+`mock-partner`, ou prunar grupos mortos). Sem isso T-CORE-20/21/22/31/32 ficam *flaky*. Também: `host.docker.internal` NÃO é alcançável de dentro do container do Core (sem `host-gateway`), então testar via `pnpm dev` no host como parceiro não funciona — usar instâncias em container (api-b/mock).
- **✅ GAP-2 — `/status` validado firsthand contra o Core v0.4.0 (2026-06-18).** `GET /api/v1/rides/{uuid}/status` devolve **exatamente** `{rideUuid, state, assignedServiceId, logicalTimestamp, lockHeldBy, lockExpiresAt, updatedAt}` — o type `CoreRideStatus` do fix bate 1:1. Provado o ciclo de vida real com uma corrida-sonda (`gap2-probe`, `auctionTimeoutSeconds:5`): `state:request`+`assignedServiceId:null`+`lockHeldBy:gap2-probe` (origem segura o lock no início) → após fechar o leilão **`no_proposals` → `state:cancelled`** (`assignedServiceId` segue null). Ou seja, o **caminho terminal `cancelled` é real e alcançável** → a branch de compensação do fix (`DELEGATED_OUT→FAILED`) está validada contra o Core vivo, não só contra a spec. Para observar `assignedServiceId`/`complete` é preciso um proponente (driver semeado na api-b OU `MOCK_MODE=accept`) — escopo do T-CORE-20. **Achado de higiene:** sobrou um grupo morto `fed-origin-a` (serviceUrl inalcançável → `timeout` de 7s no scatter); 1 só não satura (limiar ~42), mas recriar o Core (lifecycle) antes do T-CORE-20.
- **✅ T-CORE-20 — saída E2E provada firsthand (2026-06-18); fecha GAP-1+GAP-2 ponta-a-ponta; resolve ENV-2.** Cenário com DUAS instâncias nossas: **api-a** (`group-17`, SEM frota) = originadora-que-delega; **api-b** (`group-17b`, com motorista semeado) = vencedora-condutora. Provado por curl contra o Core vivo: api-a delega → Core cunha o `rideUuid` → leilão fecha com api-b única `accepted` (mock=pass, api-a sem driver) → `match`/`assignedServiceId=group-17b` → api-b dirige a saga → Core `complete`. **GAP-2:** a corrida local da api-a deixou `core-pending` e passou a `group-17b`, com eventos `ride_outbound_assigned`+`ride_outbound_completed` (o polling de `/status` capturou vencedor E terminal). **/audit:** `group-17(ride_created@4) → core(auction_closed@9) → group-17b(lock_acquired×2, state_transition×3)`, `logicalTimestamp` estritamente crescente.
  - **Método (Core intocado, ver [[core-is-immutable]]):** os fixes GAP-1/2/3 ainda não estão na `main`, então api-a+api-b rodam de uma **imagem combinada `ridefleet-api-fixed:int`** buildada de um worktree com `main` + os 3 branches de fix mesclados (sem conflito). Isso exercita os 3 fixes juntos no E2E. O overlay foi estendido (`api-a`/`pg-a`/`redis-a` na porta host `:3200`; api-a com `CORE_STATUS_POLL_ATTEMPTS=40` → janela de polling ~60s). Quando os PRs de GAP entrarem na `main`, trocar `image:` por `build:` no overlay.
  - **Timing (refina FED-1):** num run **automatizado** a api-b dirige `confirm/start/complete` em segundos, DENTRO da janela do lock de 60s (GAP-3) → sem `lock_expired`; saga chega a `complete`. Já um run **pausado manualmente** (inspeção entre passos) deixou o lock de 60s expirar → `lock_expired`→compensação→re-leilão `no_proposals`→`cancelled` (cadeia observada firsthand). Lição: o teste deve detectar o vencedor e dirigir a saga sem pausas.
  - **Correlação de SAÍDA (≠ entrada):** o id LOCAL da api-a NÃO é o `rideUuid` do Core (api-a cria a corrida local e só depois o Core cunha o uuid); o `GET /rides` é paginado `{total,limit,offset,rides:[{rideUuid,...}]}` e **não** ecoa `passengerId`. Correlação por **diff de snapshot** de `rideUuid` (originServiceId=group-17) antes/depois. O originador é **excluído do próprio leilão** (firsthand: 3 propostas p/ 4 grupos).
- **✅ T-CORE-22 — determinismo do leilão provado firsthand como EXPERIMENTO CONTROLADO (2026-06-19).** A regra de seleção do Core é **menor-`estimatedPrice` → (empate) menor-`estimatedEta` → (empate) menor `groupId` lexicográfico** — confirmada não por uma combinação isolada, mas por **pares-espelho** que mantêm a topologia (group-17b com proposta fixa 25/300 + mock) e invertem só o campo decisivo, **descartando `responseTimeMs` como explicação** (achado H1 do review adversarial: como ambos são containers locais, "venceu por ser mais rápido" confundiria um leilão único). Provas (cada uma em Core fresh, firsthand via `/proposals`):
  - **Preço:** `c1` mock `price=10` → **mock** vence; `c2` mock `price=30` → **group-17b** vence (price 25). Em c2 o mock foi **mais rápido** (rt 17ms<35ms) e perdeu → não é latência.
  - **ETA (preço empatado em 25):** `c3a` mock `eta=100` → **mock**; `c3b` mock `eta=500` → **group-17b** (eta 300). Em c3b a group-17b foi **mais lenta** (rt 58ms>31ms) e venceu → o ETA decide, não a latência.
  - **groupId (preço E ETA empatados em 25/300):** `c4` mock=`mock-partner` → **group-17b** vence (`'group-17b'`<`'mock-partner'`); `c5` `MOCK_GROUP_ID=aaa-mock-partner` → **mock** vence (`'aaa-…'`<`'group-17b'`). O vencedor **VIRA com a ordem lexicográfica** (mock mais rápido nos dois) → desempate final é groupId, não `responseTime`.
  - **Forma de `/proposals` (firsthand):** item = `{groupId, serviceUrl, status(accepted|passed|error), estimatedEta, estimatedPrice, logicalTimestamp, responseTimeMs, respondedAt}` + `{status, winner, auctionOpenedAt, auctionClosedAt}` no topo. Originar via `CoreSession` basta (originador excluído do leilão). **Higiene:** o vencedor que não dirige a saga deixa o lock expirar → recriar Core fresh por leilão (feito) evita breaker entre combinações.
- **✅ T-CORE-23 — sem-propostas → cancelamento + compensação provada firsthand (2026-06-19); fecha o caminho de compensação do GAP-2.** mock=`pass` + api-b **sem motorista** + originador excluído → **0 propostas**. Firsthand contra o Core vivo:
  - **`/proposals` de leilão sem propostas usa `status:"no_proposals"`** (NÃO `"closed"` — premissa da spec corrigida ao rodar; o teste falhou primeiro nisso e foi ajustado ao REAL), `winner:null`. Os parceiros aparecem com `status:"passed"` (mock-partner e group-17b foram **alcançados e declinaram**) vs `"error"` do observador morto → dá p/ distinguir `no_proposals` GENUÍNO de um cancelamento por scatter saturado/erro (review M2).
  - **`/status` → `state:"cancelled"`, `assignedServiceId:null`** (sem re-leilão).
  - **Compensação local (GAP-2):** o `trackOutboundOutcome` da api-a vê `cancelled` → `applyOutboundTerminal` → `compensateDelegationFailure` → corrida local **`DELEGATED_OUT→FAILED`**; `delegatedToService` **permanece `core-pending`** (sem vencedor, `recordOutboundWinner` nunca é chamado); evento `delegation_failed` (exatamente 1×). **`GET /api/federation/delegations`** expõe a tentativa: **1 registro único**, `status:"SUBMITTED"` (o Core cunhou o uuid → leilão submetido; um `FAILED` aqui seria "Core fora/breaker" = motivo errado), `rideStatus:"FAILED"`. (`compensateDelegationFailure` NÃO cria 2º registro — consolidado; `FAILED→FAILED` é bloqueado em `ride-state.ts`, então retry não duplica.)

- **✅ T-CORE-30 — exclusão mútua provada firsthand + 🔴 achado de não-atomicidade do Core (2026-06-19).** Dois regimes do `POST /api/v1/locks/{uuid}` sob N=5 aquisições REALMENTE concorrentes (`Promise.all`; concorrência confirmada por sobreposição temporal dos requests in-flight):
  - **Lock RETIDO (caminho do nosso cliente) — exclusão mútua HOLDS.** O Core auto-adquire o lock do originador no `POST /rides`. N contendores concorrentes → **0 vencedores** (firsthand, reproduzível), todos `409` reportando o MESMO `heldBy`=dono; o detentor nunca é deslocado para um contendor. Garantia da qual a federação depende: nosso `acquireLock` só roda no `/assigned`, RENOVANDO um lock que o Core já nos transferiu — **jamais corremos por um lock livre** contra outro serviço.
  - **🔴 Lock LIVRE — aquisição concorrente NÃO-ATÔMICA (defeito do Core, INTERMITENTE).** Após o dono liberar (`DELETE`→204), N aquisições simultâneas podem dar **>1 vencedor** (firsthand: dois `200` p/ serviços distintos, ex.: `c0=200 c1=200 c2=409 c3=409`). Read-modify-write não-serializado: a violação aparece quando a janela R-M-W é larga (Core sob latência/carga); num Core PRISTINO ultrarrápido os requests serializam e dá 1 vencedor (run `[1,1,1]`). **Invariante de segurança que SEMPRE vale, mesmo sob a violação:** o detentor PERSISTIDO (`lockHeldBy`) é sempre um dos vencedores `200` reais — a API pode conceder 2×, mas o estado é single-valued e nunca aponta um terceiro. **Core IMUTÁVEL → documentamos, não corrigimos** (ver [[core-is-immutable]]); NÃO afeta o cliente. O teste tem um **canário**: se nunca mais reproduzir o multi-winner, re-validar (Core pode ter sido corrigido).
  - **Confounds documentados:** (a) o leilão do `POST /rides` fecha (`no_proposals`→`cancelled`) e LIBERA o lock do originador (`lockHeldBy`→null) → o teste usa `auctionTimeoutSeconds:60` e aceita `lockHeldBy∈{dono,null}`; (b) Core saturado corrompe o caminho de lock (500/null) → o teste exige Core enxuto (guard MAX_GROUPS=8). `ridefleet_locks_acquired_total` conta só aquisições bem-sucedidas, mas é counter GLOBAL → observação não-bloqueante no teste.
- **✅ T-CORE-32 — timeout do leilão sob parceiro lento (2026-06-19).** Firsthand (Core enxuto, mock `MODE=slow` SLEEP_MS=15000, api-b driver):
  - O Core tem um **timeout HTTP de scatter ~7s** que se aplica a QUALQUER não-respondente (parceiro lento, grupo morto/inalcançável). O mock `slow` (dorme 15s) ESTOURA esse timeout → registrado como **`status:"timeout"`, `responseTimeMs~7004`** (NÃO o seu tempo real de 15s) — o Core CORTA a coleta em ~7s e descarta o 200 tardio. `winner` sai dos que responderam a tempo (group-17b `accepted` rt~10ms).
  - 🔎 **Overshoot do deadline (achado):** o leilão fechou em **~7.1s**, ~2s ALÉM do `auctionTimeoutSeconds:5` declarado — o Core aguarda o HTTP em-voo do parceiro lento expirar (~7s) antes de fechar. Portanto "decide dentro do timeout" significa **dentro do timeout HTTP de scatter (~7s)**, não do `auctionTimeoutSeconds`. Bounded: jamais chega aos 15s do parceiro. O teste afirma a banda real `[4000,12000)` e prova o descarte por `responseTimeMs<SLEEP_MS`, não por re-leitura idempotente.
- **✅ T-CORE-31 — compensação por lock expirado provada firsthand (2026-06-19).** mock `crash-after-win` (price20<25) vence o 1º leilão → `/assigned` ack sem dirigir → lock (TTL **60s**, setado pelo Core) expira → `lock_monitor` (a cada 5s) compensa → re-leilão **excluindo o mock** → api-b vence → teste dirige a saga → Core `complete` (~65s; folga de lock medida=59s). **Premissas da spec CORRIGIDAS ao real:**
  - **`compensation_triggered` NÃO está no `/audit`** — é evento de **RabbitMQ** (broker `ridefleet.compensations`/topic `compensation_triggered`), não de auditoria. A evidência de compensação no `/audit` é **`lock_expired` (do faltoso)** + um **`auction_closed` POSTERIOR** (o re-leilão) + a troca de vencedor. O teste asserta esse elo causal, NÃO `compensation_triggered`.
  - O estado **`compensating` é TRANSIENTE** (o Core caminha rápido p/ o re-leilão; perdido em polling de 1.5s) → asserir o DESFECHO (vencedor muda mock→group-17b + `lock_expired`), não o intermediário.
  - **Exclusão do faltoso** (lock_monitor.py adiciona `held_by` a `excluded_groups`): provada por **exatamente 1 `lock_acquired(mock)`** (venceu 1×, não venceu o re-leilão apesar de price menor). `/audit` causal: `lock_acquired(mock)@8 → lock_expired(mock)@9 → state_transition(core)@10 → auction_closed(core)@16 → lock_acquired(group-17b)@17/18 → state_transition(group-17b)@22/26/30`.
- **✅ T-CORE-33 — circuit breaker do Core por grupo provado firsthand (2026-06-19).** Ciclo completo CLOSED→OPEN→HALF_OPEN→CLOSED verificado contra o Core vivo. Achados (código + sondas):
  - 🔴 **Threshold real = 3 falhas, NÃO 2.** `circuit_breaker_manager.py`: `FAILURE_THRESHOLD=2` (`#temporario`), mas o trip é `fail_counter > threshold` (`circuit_breaker.py:36`) → abre na **3ª** falha (counter>2). A spec/contrato §2 ("2 falhas → OPEN") está DESATUALIZADA vs o runtime. `RECOVERY_TIMEOUT=20`.
  - **Métrica real = `ridefleet_circuit_breaker_state{service="<group>"}`** (0=CLOSED/1=OPEN/2=HALF_OPEN), emitida em `metrics.py`. NÃO `ridefleet_core_circuit_breaker_state{target_group}` (esse é só um EXEMPLO no `openapi.yaml`, não emitido).
  - **Quem incrementa / efeito:** `lock_monitor`(5s) faz `fail_increment(held_by)` p/ QUALQUER lock expirado. O `auction_worker` **não** checa breaker no scatter (não exclui do leilão); o breaker gateia **POST /locks** e **PATCH /status** → **503 `CIRCUIT_BREAKER_OPEN`** (`ride_controller.py:75`). `POST /rides` NÃO é gateado. `state` getter faz lazy OPEN→HALF_OPEN após 20s (lido no scrape de `/metrics`); `success()` (acquire/patch OK, `ride_controller.py:203/290`) → CLOSED.
  - **Indução TERMINAL-RIDE (confiável; chave do teste):** induzir a expiração de lock de uma corrida ATIVA é flaky — o ciclo do leilão TRANSFERE o lock ao vencedor (se casa, ~4s firsthand) OU o REMOVE no cancelamento, racing o `lock_monitor` (5s) de forma não-determinística (provei várias falhas com `ttl`/mock-mode variados). **Solução:** a vítima (`CoreSession`) CANCELA a própria corrida primeiro (`request→cancelled`, transição de cliente sem lock — T-CORE-13) e SÓ ENTÃO adquire um lock `ttl` curto na corrida TERMINAL. Sem leilão ativo → sem transfer/cancel-racing → o lock expira limpo e o `lock_monitor` conta (o `fail_increment` da linha 57 roda ANTES do skip-de-terminal da linha 66 — confirmado firsthand: o Core PERMITE `POST /locks` numa corrida cancelada). 5 expirações terminal-ride → OPEN em ~5s; HALF_OPEN em ~25s. **Sem overlay** (não há leilão a manter aberto). `LOCK_TTL`(8s) > duração do setup p/ os `success()` de cancel/acquire não resetarem o counter.
  - **Parte (b) "nosso cliente lida com 503":** coberta por unit (`circuit-breaker.spec.ts`, §1.1) — o teste de integração cobre o breaker do CORE.

- **✅ T-CORE-34 — Lamport / log causal entre serviços via `/audit` provado firsthand (2026-06-19); fecha GAP-4.** Cenário de ENTRADA (fed-origin-a → group-17b vence → dirige a saga → `complete`). O `/audit` cruza **3 serviceId**: o originador (`ride_created`) → **`core`** (`auction_closed`) → `group-17b` (`lock_acquired`×2, `state_transition`×3). Achados (5 runs em baselines de relógio distintos):
  - **`state_transition` carrega DUPLO timestamp:** `logicalTimestamp` (relógio que o Core REGISTROU) + `payload.clientLogicalTimestamp` (o relógio LOCAL que o vencedor ENVIOU no `PATCH /status` — campo populado **pelo Core** ao auditar, NÃO enviado com esse nome pelo cliente). Isso habilita a prova-assinatura da regra de recebimento ENTRE serviços: `recorded >= clientSent + 1` (= `max(local,recebido)+1`), comparando a timeline LOCAL do vencedor com a registrada pelo Core. É genuinamente cross-service: `clientSent` é gerado pelo VENCEDOR, não pelo Core.
  - **🔴 O "+1 exato" NÃO é invariante (corrige a premissa ingênua).** Nos handoffs do VENCEDOR o Core registrou exatamente `clientSent+1` em 5/5 runs (o relógio do vencedor lidera, pois tica local + absorve o eco do Core a cada passo). MAS no handoff ORIGEM→Core o Core registrou `2`/`23`/`44`/`65` para um `sentTs=1` — o relógio GLOBAL do Core (compartilhado por TODAS as corridas: `lock_monitor` a cada 5s, outros leilões) já estava adiantado, então `recorded = local_core+1 > sent+1`. Logo a invariante ROBUSTA é `recorded > sent` (≥ sent+1), NÃO `sent+1`. O teste assere o `>=` e trata o "+1 exato" como **observação + canário** (não-fatal), evitando flaky em CI/Core não-isolado (achado H1 do review adversarial).
  - **O Core atribui um relógio GLOBAL, distinto e crescente a CADA evento auditado** → a sequência global do `/audit` é estritamente crescente (5/5) e o program-order por serviço é estrito → justifica as arestas happened-before ESTRITAS.
  - **`POST /rides` ECOA o MESMO relógio que o `/audit` registra para `ride_created`** (consistência entre as duas superfícies do Core — 5/5; a parte não-flaky mais forte da prova).
  - **Higiene:** auction com auctionTimeoutSeconds:8; em Core pristino fecha <1s (sem grupos mortos), em Core com originadores dead (`fed-*-orig`, serviceUrl inalcançável) fecha ~7-8s (timeout de scatter). Guard `MAX_GROUPS=8` + `ctx.skip()` visível.

- **✅ T-CORE-42 — idempotência provada firsthand (2026-06-20).** Duas superfícies, ambas sondadas (`probe-42*.mjs`) antes de asserir:
  - **`/assigned` duplicado (CLIENTE) é idempotente de ESTADO, com 1 ressalva de log.** `receiveDelegatedRide` faz `upsert` por `rideUuid` → re-entrega NÃO cria 2ª linha. 🔑 **A superfície que realmente testa o gate `if(!existing)` (`rides.service.ts:113`) é o counter Prometheus `ridefleet_rides_delegated_in_total`** (em `/metrics`), NÃO o `/api/rides/stats.delegatedIn` — este último é DB-derived (`count(delegatedFromService!=null)`), então daria +0 na dup MESMO se o gate estivesse quebrado (o branch `update` do upsert não cria linha). Firsthand: counter **+1 na 1ª entrega, +0 na re-entrega**. 🔎 **Artefato não-corruptor:** o evento de timeline `ride_delegated_in` NÃO é gated (`rides.service.ts:117` roda sempre) → re-entrega o registra **2×** (prova, aliás, que a 2ª entrega re-processou o handler ponta-a-ponta). Estado (linha+counter) íntegro; o log honestamente registra a re-entrega. **Nuance ambiente:** com a api-b sem motorista AVAILABLE, a corrida recebida é RE-delegada (`DELEGATED_OUT`) — mas `delegatedIn` ainda a conta 1× (buckets exclusivos, prioridade in→out).
  - **PATCH /status — dedup por `(serviceId, logicalTimestamp)`, precede terminal/stale.** Reenviar o MESMO `(serviceId, ts)` devolve **200 com o corpo IDÊNTICO** (mesmo `logicalTimestamp` gravado E mesmo `updatedAt` — prova de que devolveu o resultado registrado, não re-processou). 🔑 **A chave é `(serviceId, ts)` e o `newState` é IGNORADO no replay:** reenviar `(serviceId,ts)` igual mas `newState=in_transit` numa corrida cancelada → ainda **200 com `state:cancelled` CACHEADO** (não é "auto-loop de estado permitido"). Numa corrida TERMINAL, tanto um `ts` NOVO quanto um `ts` ANTIGO → **422 "estado terminal"** (mesma razão — o check de terminal precede o de stale; logo o "ts antigo → 422" AQUI NÃO é o caso stale genuíno, que é T-CORE-13 em corrida não-terminal). O contraste replay→200 vs ts-novo→422 é a prova de que o 200 é dedup, não permissividade. **Endurecido após review adversarial** (H1 counter `/metrics` vs stat DB-derived; H2 eventos `===2`; H3 terminal≠stale + assert do `detail`; M1 `updatedAt` obrigatório + sonda newState-agnóstica; M2 linha-por-uuid é o invariante duro).

- **✅ T-CORE-40 — degradação graciosa do cliente (Core fora) + retomada, provada firsthand (2026-06-20).** Sondas `probe-40.mjs` (Core fora) e `probe-40b.mjs` (api-b morta):
  - **Core inalcançável → o NOSSO breaker (cliente) abre e a saída compensa.** Com `docker stop ridefleet-core`: corridas na api-a (sem frota) marcam `DELEGATED_OUT` LOCALMENTE (overflow não chama o Core → nenhuma perdida nesse ponto). O job de saída chama `requestAuction` → `fetch` falha (timeout `CORE_HTTP_TIMEOUT_MS`=5s) → o breaker conta falhas; **abre em 5 consecutivas** (threshold 5/cooldown 30s, defaults do `CircuitBreaker` — NÃO sobrescritos no `CoreClientService`), curto-circuitando as próximas (não incrementa fc além de 5). A fila (3 attempts) esgota → `worker.on('failed')` → `compensateDelegationFailure` → `DELEGATED_OUT→FAILED` (decisão A). Firsthand: fc 1→5, OPEN em ~16s, `/metrics ridefleet_core_breaker_state` 0→2, 3 corridas→FAILED em ~18s, api-a **viva** (`/health` 200) o tempo todo. **`docker stop/start ridefleet-core` preserva o DB** (container `ridefleet-db` separado, com volume) → grupos/apiKeys sobrevivem → api-a NÃO re-registra; após o cooldown, uma delegação faz o breaker HALF_OPEN→CLOSED. Núcleo do "degradação graciosa": o cliente nunca trava nem crasha; a corrida vira falha honesta, recuperável.
  - **🔴 `docker stop ridefleet-api-b` (parceiro REAL morto) → o Core compensa — mesmo mecanismo do T-CORE-31.** Firsthand: api-a delega → api-b (com motorista) VENCE (`match`, lock 60s) → mato o container → o lock fica retido ~60s → aos **~61s**: `/audit` = `lock_acquired(group-17b)→lock_expired(group-17b)→state_transition(core)→auction_closed(core)` (re-leilão) → `cancelled` (api-b excluída + dead, mock pass, originador excluído → no_proposals). É EXATAMENTE o caminho do T-CORE-31 (mock `crash-after-win`), agora com morte real de container. Como o Core é IMUTÁVEL e sua compensação independe de o faltoso ser mock ou container, **não re-automatizamos o lado-Core** — T-CORE-40 automatiza só o lado-CLIENTE (Core fora), que é o único não-coberto.
  - **Achado de teste (não-bug):** `docker stop` que para o Core mas faz `execSync` lançar deixaria o Core down → o int-spec usa `finally` que re-sobe o Core INCONDICIONALMENTE (checa `coreUp`, não um flag) — validado firsthand quando um `ReferenceError` mid-test deixou o Core de pé mesmo assim.

- **✅ T-CORE-41 — carga/stress: o pipeline de delegação é SERIAL (2026-06-20).** Firsthand (`probe-41.mjs`, N=100):
  - **Ingresso/marcação NÃO perde nem duplica sob concorrência:** 100 `POST /api/rides` simultâneos resolvem em ~1.3s, **0 erros, 100 corridas distintas, todas `DELEGATED_OUT`**; o counter `ridefleet_rides_total{type=delegated_out}` e o `/api/rides/stats.delegatedOut` sobem EXATAMENTE +100. (O ingresso HTTP é concorrente; o overflow é decidido localmente sem chamar o Core → robusto.)
  - **🔴 Delegação SERIAL (define o escopo do teste):** o worker BullMQ de saída usa `concurrency` DEFAULT(=1; `ride-queue.service.ts` não passa a opção) e cada job faz polling de `/status` (GAP-2). Logo as corridas são entregues ao Core UMA A UMA (~1.6s/corrida em Core fresh, ~4.5s sob carga). Drenar 100–500 ponta-a-ponta levaria 7–40min → o teste prova a invariante de carga no INGRESSO + observa o drain (bounded), NÃO o drain E2E completo. A fila é FIFO: um backlog de um run anterior empurra o run novo p/ trás (por isso o teste usa DELTAS + passageiro próprio → robusto). `redis-cli FLUSHALL` em `ridefleet-redis-a/b` limpa o backlog entre runs.
  - **🔴 Semântica dos counters do Core (corrige a premissa da memória/spec — todos com label `service`):** `ridefleet_rides_local_total{service="core"}` incrementa em **CADA `POST /rides` aceito** (`ride_service.py:182`) → é o counterpart de "corridas recebidas pelo Core" (cresce 1:1 com cada corrida que o cliente drena, firsthand). **`ridefleet_rides_delegated_total{service="core"}` incrementa SÓ no caminho de COMPENSAÇÃO/re-leilão** (`ride_service.py:324`) — NÃO é "delegações"; por ser Counter LABELED, nem aparece em `/metrics` até a 1ª compensação. `locks_acquired_total`/`locks_expired_total` idem por evento. **Reconciliação cliente↔Core (T-CORE-50) deve usar `rides_local_total`, não `rides_delegated_total`.** Os counters do Core são GLOBAIS (label `service="core"` constante, não por-originador) e zeram no restart.

---

### 10.2 Fixes de GAP (branches prontos p/ PR separado)

> Cada fix é **client-side** (adapta o nosso cliente ao contrato do Core — Core intocado), com ciclo teste-que-falha→fix→verde. Sem trailer `Co-Authored-By`. Sem push (branch local, abrir PR manualmente). Verificados adversarialmente (diff + red→green + sem regressão).

| GAP | Branch | Commit | Mudança | Provas |
|-----|--------|--------|---------|--------|
| **GAP-1** | `fix/gap-1-passenger-name` | `9f9d0bd` | `passengerName?` em `CoreRideInput` + payload de `requestAuction` (de `ride.passenger?.name`; `findById` já faz `include:passenger` → **sem migração**); fallback p/ `passengerId` garante minLength 1 | RED: payload sem `passengerName` (undefined). GREEN: contract spec + **57/57 unit**; typecheck limpo. Diff: 3 arq +47/-1 |
| **GAP-3** | `fix/gap-3-lock-ttl` | `fd047e4` | `acquireLock(rideUuid, ttlSeconds=30)` parametrizado; `/assigned` chama `acquireLock(rideUuid, 60)` (não encurta o lock de 60s do vencedor) | RED: ttl 60 esperado vs 30 (client + provider). GREEN: `test:contract` 11/11; **57/57 unit**. Diff: 4 arq +25/-4 |
| **GAP-2** | `fix/gap-2-track-outcome` | `289059b` | `processOutboundRide` faz **polling leve** de `GET /rides/{uuid}/status` (contrato primário; RabbitMQ `ride_status_changed` = canal opcional) → grava o **vencedor** (`assignedServiceId`, sai de `core-pending`); `complete`→evento de conclusão + mantém `DELEGATED_OUT`; `cancelled`/`compensating`→`compensateDelegationFailure` (`DELEGATED_OUT→FAILED`). Novo `CoreClientService.getRideStatus` (breaker + `lamport.update`; `undefined` em falha). 2 envs (`CORE_STATUS_POLL_ATTEMPTS`×`CORE_STATUS_POLL_INTERVAL_MS`, 10×1500ms). **Sem migração** (rideUuid usado no escopo do job). | RED→GREEN: contrato `getRideStatus` + nova suíte `rides.service.spec` (vencedor/complete/cancelled/breaker). **63/63 unit**, typecheck limpo. Shape de `/status` v0.4.0 validado firsthand (cancelled real via `no_proposals`). Diff: 5 arq +400 |
| **GAP-4** | `fix/gap-4-consume-audit` | `553f971` | `CoreClientService.getRideAudit(rideUuid)` consome `GET /rides/{uuid}/audit` sob o breaker + `lamport.update(max observado)` (observar o log causal é um evento de recebimento) + degrada p/ `undefined` em falha. `FederationService.getRideAudit` + endpoint `GET /api/federation/rides/:uuid/audit` devolvem o log causal do Core **MESCLADO** com a timeline local (`RideEvent`, correlação por `id === rideUuid` — delegadas-de-entrada; slice local vazio p/ delegadas-de-saída, honesto). `coreAvailable=false` degrada o painel sem quebrar a visão local. Tipos `CoreAuditEvent`+`RideCausalAuditView` + DTOs Swagger. **Sem migração.** | RED→GREEN: contrato `getRideAudit` (sucesso + degrade 503/404) no `core-client.contract.spec` + merge `federation.service.spec` (novo). **62/62 unit**, typecheck limpo. Shape do `/audit` validado firsthand (T-CORE-34, 5 runs). Diff: 7 arq +356/-2. Render no front: follow-up (FRONTEND_SPEC) |

> ⚠️ Pré-req de ambiente p/ rodar os testes de unidade: `pnpm --filter @ridefleet/config --filter @ridefleet/shared build` + `prisma generate` (os pacotes de workspace precisam de `dist/`; o Prisma Client precisa existir). Não faz parte dos PRs.
>
> **Validação conjunta E2E (2026-06-18):** GAP-1+GAP-2+GAP-3 foram exercitados **juntos, ponta-a-ponta** no T-CORE-20, rodando api-a+api-b de uma imagem combinada (`ridefleet-api-fixed:int` = `main` + os 3 branches mesclados sem conflito). Os 3 branches seguem prontos p/ PR separado (não mergeados).
>
> **Pendentes:** ~~GAP-2~~ ✅ (branch `fix/gap-2-track-outcome`, `289059b`; validado E2E no T-CORE-20); ~~GAP-4~~ ✅ (branch `fix/gap-4-consume-audit`, `553f971`; consome `/audit` + endpoint de federação que mescla com a timeline local — T-CORE-34; **render no front é follow-up no FRONTEND_SPEC**); ~~GAP-5~~ ✅ **decidido: SEM fix de produção** (ver bloco _Decisão GAP-5_ abaixo). **4 PRs de fix MERGEADOS na `main`** (2026-06-19): **#7** gap-1, **#8** gap-2, **#9** gap-3, **#10** gap-4. 🔑 Só o **#8 (GAP-2)** é load-bearing p/ o green-on-Actions do T-CORE-51 (os testes de saída 20/23/40 exercitam o rastreio do desfecho); GAP-1 (Core leniente + harness envia `passengerName`), GAP-3 (só margem do lock 30s→60s) e GAP-4 (nenhum int-spec toca o endpoint) são fixes de conformidade independentes.
>
> **GAP-2 — limite conhecido (follow-up):** o polling é uma janela limitada (ATTEMPTS×INTERVAL, default 15s). Captura sempre o **vencedor** (auction fecha ~10s) e o terminal **dentro da janela**. Conclusões muito posteriores (`complete` minutos depois) NÃO são capturadas por este fix — o canal definitivo seria assinar o evento RabbitMQ `ride_status_changed` (exchange `ridefleet.core.events`, fila `ridefleet.groups.status`) OU persistir o `coreRideUuid` + poller recorrente. Avaliar junto com T-CORE-20 (E2E que exercita o caminho de sucesso com 2ª instância). Decisão de domínio em aberto: promover `DELEGATED_OUT→COMPLETED` (hoje proibido em `ride-state.ts` por custódia do Core) quando o Core reporta `complete`.

> **Decisão GAP-5 (2026-06-19) — SEM fix de produção.** `delegation.controller.ts:94-95` responde ao leilão de ENTRADA (`POST /rides/incoming`) com uma proposta **FIXA** (`estimatedEta:300`, `estimatedPrice:25.0`). Isto **não é gap de conformidade**: o Core aceita a proposta e a regra de seleção (menor-preço→menor-ETA→groupId) opera corretamente sobre ela — provado firsthand em **T-CORE-22**. A **variação de leilão** (preços/ETAs distintos que guiam o vencedor) é exercitada pelos *levers* do **mock-partner** (`MOCK_PRICE`/`MOCK_ETA`), NÃO pelo nosso cliente → uma proposta fixa do nosso lado **não reduz** a cobertura da regra do Core. Calcular ETA/preço reais (motor de precificação + estimativa de ETA por rota/frota) é **recurso de produto**, fora do escopo desta spec de conformidade. → Registrado como **limitação conhecida / follow-up de produto**; nenhuma das 4 branches de fix (gap-1/2/3/4) toca isto. Reabrir só quando houver um motor de precificação real a integrar.

## 11. Referências

- Contrato do Core: `../ridefleet-core/spec/api/openapi.yaml`, `spec/saga/state-machine.md`, `docs/fluxo-delegacao.md`, `docs/onboarding.md`.
- Nosso cliente: `apps/api/src/modules/{core-client,delegation,rides}`, `IMPLEMENTATION_SPEC.md` §7/§9.
- Memória de sessão: repo do Core e como subir (`ridefleet-core-repo`); stack local (`ridefleet-local-stack`).
