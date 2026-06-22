# FINAL_CORRECTIONS_SPEC — Correções e pendências finais do RideBridge

> Spec **executável e priorizada** — fruto de varredura completa de todas as specs do projeto
> (`IMPLEMENTATION_SPEC`, `FRONTEND_SPEC`, `CORE_INTEGRATION_TEST_SPEC`, `PROJECT_SPEC`).
> Reúne **tudo que ainda falta** antes da apresentação final (Semana 7 / deadline 02/07/2026).
> Branch de trabalho: `feat/correction-spec`.
>
> **🟢 Sprint de correções concluída em 2026-06-22 — todos os 22 itens implementados.** Ver §10 para evidências.
>
> Convenção de prioridade:
>
> - **P0** — Bloqueia entrega ou apresentação. Fazer antes de qualquer outra coisa.
> - **P1** — Alto impacto em nota ou qualidade demonstrável. Fazer antes da apresentação.
> - **P2** — Médio impacto; melhora observabilidade/arguição.
> - **P3** — Baixa prioridade; melhora qualidade sem afetar nota diretamente.
> - **BLOCKED** — Depende do Core ou de decisão externa; informativo, não implementar.

---

## 1. Mapa de dependências (ordem de implementação)

```
FASE 0 (Cleanup operacional)
  C-OPS-01  Commit feat/pente-fino-UI            ← desbloqueia tudo no frontend
  C-OPS-02  Remover core-infra/app/ do repo      ← limpeza antes da entrega

FASE 1 (Backend — cobertura de testes e qualidade)
  C-BE-01   Testes RidesService (H5)             ← maior gap de cobertura; risco de arguição
  C-BE-02   Status DOWN explícito no /health     ← correção simples de comportamento
  C-BE-03   Remover `as any` em rides.service    ← qualidade de código (L2)
  C-BE-04   prettier --check no CI               ← higiene de pipeline
  C-BE-07   Endpoint + UI motorista OFFLINE      ← turno completo para a demo (feature gap)
  C-BE-08   Motor de preço para leilão (GAP-5)   ← proposta fixa 25.0 → leilão por preço real

FASE 2 (Frontend — log causal no painel)
  C-FE-01   Renderizar /audit no painel Federação ← fecha GAP-4 na camada visual (follow-up apontado)

FASE 3 (Observabilidade)
  C-OBS-01  correlation_id global nos logs       ← L3; melhora rastreabilidade

FASE 4 (Dados — robustez do rastreio de saída)
  C-BE-05   GAP-2 canal definitivo               ← conclusões tardias não capturadas (follow-up)
  C-BE-06   ETA de corrida delegada via Core     ← L5; melhora experiência do passageiro

FASE 5 (Documentação técnica)
  C-DOC-01  Corrigir spec do breaker (2→3 falhas) ← CORE_INTEGRATION_TEST_SPEC §2
  C-DOC-02  Atualizar IMPLEMENTATION_SPEC (Mapbox GL) ← doc desatualizada após migração
  C-DOC-03  Documentar thresholds em decisions.md ← M10
  C-DOC-04  Padronizar architecture.md           ← L4; mistura de idiomas
  C-DOC-05  Migrar db:push → db:migrate          ← M3; boa prática, não bloqueia

FASE 6 (Apresentação e entrega)
  C-DEMO-01 CONTRIBUTIONS.md                    ← obrigatório pelo enunciado (I1)
  C-DEMO-02 Roteiro de demo + seed de dados     ← Semana 7; sem roteiro a demo falha
  C-DEMO-03 Script de injeção de falhas         ← demonstrar REQ 2/4 ao vivo
  C-DEMO-04 Deploy automatizado ou justificativa ← M11; T2 CI/CD
```

---

## 2. Fase 0 — Cleanup operacional

### C-OPS-01 — Commit e merge de `feat/pente-fino-UI` (P0)

- **Problema:** a branch `feat/pente-fino-UI` contém trabalho completo (Fases 4 e 5 do frontend — pente-fino visual + migração Mapbox GL) mas **ainda não foi commitado**. Arquivos novos (`markers.tsx`, `RideStatusHero.tsx`, `format.ts`, `geocode.ts`, `osrm.ts`, `useScrollFade.ts`, `Showcase.tsx`) e remoções (`EtaPill.tsx`, `SegTabs.tsx`, `markers.ts`) estão no estado de trabalho sem commit.
- **Risco:** perda de todo o trabalho visual se a branch for perdida ou o ambiente for limpo.
- **Passos:**
  1. Fazer checkout de `feat/pente-fino-UI`.
  2. `git add` seletivo dos arquivos novos e das remoções listadas acima.
  3. Commit com mensagem descritiva (sem trailer de IA).
  4. Abrir PR para `main` e mergear.
- **Critério de aceite:** `git log main` mostra os arquivos da Fase 4/5 do frontend; `feat/pente-fino-UI` mergeada.
- **Responsável:** Julio Cezar.
- **Dep.:** —

---

### C-OPS-02 — Remover `core-infra/app/` do repositório (P0)

- **Problema:** o diretório `core-infra/app/` contém o código-fonte do Core bundlado temporariamente para o CI de integração (T-CORE-51). Esse bundle é transitório e **não deve existir no repo de produção** — viola `[[core-is-immutable]]` e aumenta desnecessariamente o tamanho do repo.
- **Contexto:** O CI usa esse diretório para buildar a imagem do Core no job `integration.yml`. Ao removê-lo, o workflow precisa ser ajustado para clonar o repo do Core diretamente (`CORE_REPO_TOKEN` no secret) ou usar uma imagem pré-buildada.
- **Passos:**
  1. Verificar o conteúdo de `core-infra/app/` e confirmar que não há nenhum arquivo original do nosso cliente ali.
  2. Ajustar `.github/workflows/integration.yml` para clonar o repo do Core via `CORE_REPO_TOKEN` (secret já mencionado no Checkpoint 010) OU mudar para `image: <registry>/ridefleet-core:latest` se uma imagem publicada estiver disponível.
  3. Remover o diretório com `git rm -r core-infra/app/`.
  4. Verificar que `docker compose -f infra/compose/docker-compose.integration.yml config` ainda é válido após a mudança.
  5. Confirmar que o CI de integração ainda passa após o ajuste.
  6. Documentar em `docs/runbook.md` que o secret `CORE_REPO_TOKEN` precisa existir no repositório GitHub para o workflow funcionar (Settings → Secrets → Actions → New secret). Atualmente essa instrução não existe no runbook e o CI falharia silenciosamente em um fork ou novo ambiente.
  7. Adicionar ao `docs/runbook.md` a nota sobre `fed-auction-22` (excluído do CI por exigir 6 combinações de preço/ETA — roda **manualmente** com `pnpm --filter @ridefleet/api test:integration -- fed-auction-22`).
- **Critério de aceite:** `core-infra/app/` não existe na `main`; job de integração ainda roda verde; `docs/runbook.md` documenta o secret e a execução manual do `fed-auction-22`.
- **Responsável:** Arthur Neto / Luiz Davi.
- **Dep.:** —

---

## 3. Fase 1 — Backend: cobertura de testes e qualidade

### C-BE-01 — Testes diretos para `RidesService` (H5) (P0)

- **Problema:** os caminhos críticos de `RidesService` — `requestRide`, `markForDelegation`, `compensateDelegationFailure` e `receiveDelegatedRide` — **não têm testes unitários diretos**. Isso representa o maior gap de cobertura e o maior risco de arguição individual (critério I2 do `PROJECT_SPEC`). O CI passa porque os testes existentes cobrem outros módulos, não esse.
- **O que existe hoje:** `ride-state.spec.ts` (state machine), `eta.spec.ts`, `ride-event-sort.spec.ts`, `circuit-breaker.spec.ts`, `rides.service.spec.ts` (criado no GAP-2, mas focado no `processOutboundRide` / polling de `/status`). **Sem cobertura** dos pontos de entrada do `RidesService`.
- **Passos:**
  1. Em `apps/api/src/modules/rides/rides.service.spec.ts`, adicionar suítes para:
     - **`requestRide`:** corrida solicitada sem motorista → `REQUESTED`; com motorista disponível → `MATCHED` + `etaMinutes` calculado; frota zerada → `DELEGATED_OUT` + job enfileirado em `ride-outbound`; frota degradada (fila cheia) → `DELEGATED_OUT`; latência acima do threshold → `DELEGATED_OUT`. Usar Prisma mock ou banco em container.
     - **`markForDelegation`:** corrida `REQUESTED` → `DELEGATED_OUT`; evento `ride_delegated_out` persistido; `DelegationAttempt(PENDING)` criado; job enfileirado.
     - **`compensateDelegationFailure`:** corrida `DELEGATED_OUT` → `FAILED`; evento `delegation_failed` persistido; motorista liberado se havia atribuição; não quebra se corrida já estava em estado terminal.
     - **`receiveDelegatedRide`:** upsert idempotente por `rideUuid`; counter `ridesDelegatedInTotal` incrementado só na 1ª vez; evento `ride_delegated_in` persistido (inclusive na 2ª entrega — artefato honesto); ride com `delegatedFromService` definido; passageiro delegado criado se necessário.
  2. Mocks necessários: `PrismaService`, `RideQueueService`, `MetricsService`, `LamportClockService`, `RideStatusGateway`.
  3. Rodar `pnpm --filter @ridefleet/api test` e garantir verde no CI.
- **Critério de aceite:** ≥ 15 novos testes, todos verdes; cobertura dos 4 métodos com caminhos feliz + falha; sem regressão nos 63+ testes existentes.
- **Responsável:** Hercules Oliveira.
- **Dep.:** —

---

### C-BE-02 — Status `DOWN` explícito no `/health` (P2)

- **Problema:** o `HealthService` classifica o serviço como `UP` ou `DEGRADED`, mas **nunca retorna `DOWN`** explicitamente. Se o banco ou o Redis estiverem fora, o endpoint pode falhar com 500 em vez de retornar `{ status: 'DOWN' }` de forma controlada. Isso prejudica o circuit breaker do Core (que espera um health check confiável) e a observabilidade.
- **Passos:**
  1. Em `apps/api/src/modules/health/health.service.ts`, envolver a lógica de cálculo de status em `try/catch`.
  2. Se o Prisma falhar (banco fora) ou o BullMQ falhar (Redis fora), retornar `{ status: 'DOWN', availableDrivers: 0, ... }` com HTTP 503.
  3. Atualizar o tipo `ServiceHealthStatus` em `@ridefleet/shared` se necessário (já tem `DOWN`).
  4. Adicionar teste: mock do `PrismaService` lançando erro → health retorna `DOWN` com 503.
- **Critério de aceite:** `GET /health` retorna 503 + `{ status: 'DOWN' }` quando o banco está inacessível; sem 500 não tratado.
- **Responsável:** Luiz Davi.
- **Dep.:** —

---

### C-BE-03 — Remover `as any` em `rides.service.ts` (L2) (P3)

- **Problema:** usos de `as any` no `data: { ... }` de chamadas Prisma em `rides.service.ts` ocultam incompatibilidades de tipo silenciosamente, podendo esconder bugs de runtime durante a arguição.
- **Passos:**
  1. Executar `grep -n "as any" apps/api/src/modules/rides/rides.service.ts` para mapear ocorrências.
  2. Substituir cada `as any` pelo tipo Prisma correto gerado por `prisma generate` (ex.: `Prisma.RideUpdateInput`, `Prisma.RideCreateInput`).
  3. Corrigir qualquer erro de tipo resultante sem usar novos `as any`.
  4. Rodar `pnpm --filter @ridefleet/api typecheck` — zero erros.
- **Critério de aceite:** zero `as any` em `rides.service.ts`; typecheck limpo.
- **Responsável:** Hercules Oliveira.
- **Dep.:** C-BE-01 (para não gerar conflito nos testes que cobrem os mesmos métodos)

---

### C-BE-04 — `prettier --check` no CI (P2)

- **Problema:** o script `format` existe em `package.json` mas **não é executado no pipeline de CI** (`.github/workflows/ci.yml`). Isso permite que código mal formatado entre na main sem aviso, dificultando revisões e arguições.
- **Passos:**
  1. Adicionar step em `.github/workflows/ci.yml`, antes do `lint`:
     ```yaml
     - name: Format check
       run: pnpm format:check
     ```
  2. Garantir que `package.json` raiz tem script `"format:check": "prettier --check \"**/*.{ts,tsx,json,md}\""` (ou verificar se o script existente já suporta `--check`).
  3. Rodar `pnpm format:check` localmente e corrigir todos os arquivos com `pnpm format` antes de abrir o PR.
- **Critério de aceite:** step verde no CI; zero arquivos mal formatados na main.
- **Responsável:** Luiz Davi.
- **Dep.:** —

---

### C-BE-07 — Endpoint e UI para motorista `OFFLINE` (saída de turno) (P1)

- **Origem:** `IMPLEMENTATION_SPEC §7.2` ("falta endpoint para colocar motorista OFFLINE por iniciativa do próprio (saída de turno). Testes.").
- **Problema:** o `DriversService` tem `markBusy` e `markAvailable`, mas o `PATCH /api/drivers/:id/availability` não aceita `OFFLINE` como valor. O `FleetTable` no front-end alterna apenas `AVAILABLE ↔ BUSY`, sem opção de encerrar turno. Para a demo (Cenário A e B), o avaliador pode perguntar como um motorista sai do sistema — sem esse endpoint, a resposta é "não tem". Também bloqueia o script de injeção de falha `--drain-fleet` (C-DEMO-03).
- **Passos:**
  1. Em `apps/api/src/modules/drivers/drivers.service.ts`, verificar se a transição `AVAILABLE → OFFLINE` e `BUSY → OFFLINE` está na state machine. Se não estiver, adicionar.
  2. Em `DriversController.updateAvailability`, garantir que o DTO aceita `availability: 'OFFLINE'` como valor válido (enum `DriverAvailability`).
  3. Adicionar lógica: motorista `OFFLINE` não pode ser atribuído por `findAvailableDriver` (verificar se o filtro já exclui; se não, adicionar `status != 'OFFLINE'`).
  4. No front-end (`FleetTable` / `DriverRow`), adicionar a opção **"Encerrar turno"** ao toggle de disponibilidade (dropdown ou botão separado). Motoristas `OFFLINE` devem aparecer com badge cinza `Offline` em vez de `Indisponível (Busy)`.
  5. Adicionar testes: controller aceita `OFFLINE`; `findAvailableDriver` exclui motoristas `OFFLINE`; transição de estado funciona.
- **Critério de aceite:** motorista pode ser colocado `OFFLINE` via `PATCH /api/drivers/:id/availability` e via UI; desaparece do pool de `findAvailableDriver`; testes verdes.
- **Responsável:** Hercules Oliveira (backend) + Julio Cezar (UI).
- **Dep.:** C-BE-01 (testes de RidesService como base de padrão de mocks).

---

### C-BE-08 — Motor de preço para proposta de leilão (GAP-5) (P2)

- **Origem:** `CORE_INTEGRATION_TEST_SPEC §3` GAP-5 · `delegation.controller.ts:94-95` (proposta fixa `estimatedEta:300, estimatedPrice:25.0`). Movido do Apêndice "fora de escopo" por decisão da equipe (2026-06-20).
- **Problema:** nosso serviço responde ao leilão do Core (`POST /rides/incoming`) com uma proposta completamente fixa — sempre `estimatedPrice: 25.0` e `estimatedEta: 300` — independente da distância ou rota. O resultado prático: em qualquer leilão entre duas instâncias nossas, o preço sempre empata e o vencedor é decidido por `groupId` lexicográfico. O leilão por preço nunca é exercitado com código real — apenas com o mock-partner. Isso é observável na demo e vulnerável à arguição ("como o Core escolhe o vencedor entre vocês?").
- **Implementação:**
  1. **Backend — `apps/api/src/modules/delegation/delegation.controller.ts`:**
     - No handler de `POST /rides/incoming`, extrair `origin` e `destination` do payload recebido (campos `origin.lat/lng` e `destination.lat/lng`).
     - Calcular a distância haversine entre os dois pontos — reutilizar ou mover a função já existente no módulo de corridas (usada pelo `tryMatchRide` para ETA). Em km.
     - Calcular `estimatedPrice`: usar uma tabela tarifária simples —
       ```
       baseRate   = 5.00   (bandeirada)
       perKmRate  = 2.50   (por km)
       estimatedPrice = baseRate + perKmRate × distKm
       ```
     - Calcular `estimatedEta`: reutilizar a mesma heurística do `tryMatchRide` (`distKm ÷ 30 × 60` minutos), converter para segundos para o Core.
     - Manter a checagem de `countAvailableDrivers() > 0` antes de propor; se zero, retornar 204 (comportamento atual correto).
  2. **Frontend — exibir o preço calculado ao passageiro:**
     - No componente de solicitação de corrida (tela inicial / `RideRequestForm`), exibir uma estimativa de preço calculada no front com a mesma fórmula acima a partir dos pontos de `origin` e `destination` selecionados no mapa. Exibir como `"~R$ XX,XX"` antes da confirmação.
     - No card de corrida em andamento (`RideStatusHero` ou equivalente), exibir o preço estimado persistido no `Ride.etaMinutes` equivalente ou em campo novo `priceEstimate`.
     - Se o campo `priceEstimate` não existir no schema Prisma, adicionar `priceEstimate Float?` ao model `Ride` e rodar migration.
  3. **Testes:**
     - Teste unitário: `calculateEstimatedPrice(origin, destination)` retorna valor correto para rotas conhecidas.
     - Teste de integração (opcional): `POST /rides/incoming` com coordenadas reais retorna `estimatedPrice` variável (não fixo 25).
- **Critério de aceite:**
  - Duas instâncias nossas (`group-17` e `group-17b`) competindo num leilão com rotas de distâncias diferentes propõem preços diferentes → o Core seleciona pelo menor preço real, não pelo `groupId`.
  - O front-end exibe `"~R$ XX,XX"` no fluxo de solicitação antes da confirmação.
  - `pnpm typecheck` e `pnpm test` verdes.
- **Responsável:** Hercules Oliveira (backend) + Julio Cezar (UI).
- **Dep.:** C-BE-07 (para ter o padrão de testes da Fase 1 estabelecido).

---

## 4. Fase 2 — Frontend: log causal no painel da Federação

### C-FE-01 — Renderizar log causal (`/audit`) no painel Federação (P1)

- **Problema:** o GAP-4 foi **fechado no backend** — o endpoint `GET /api/federation/rides/:uuid/audit` foi criado (branch `fix/gap-4-consume-audit`, commit `553f971`, mergeado em PR #10). Ele retorna o log causal completo de uma corrida mesclando os eventos do Core (`/rides/{uuid}/audit`) com a timeline local. Porém, o **frontend ainda não consome esse endpoint** — o painel de Federação mostra apenas a `LamportTimeline` local (via `GET /api/rides/:id/events`). O GAP-4 foi explicitamente marcado como "render no front é follow-up no FRONTEND_SPEC".
- **O que o endpoint retorna:** `RideCausalAuditView` — lista de `CoreAuditEvent` do Core (com `serviceId`, `logicalTimestamp`, `eventType`, `payload`) mesclada com os `RideEvent` locais, ordenada por `logicalTimestamp` crescente. O endpoint aceita `GET /api/federation/rides/:uuid/audit` onde `:uuid` é o `rideUuid` do Core (não o id local).
- **Onde implementar:** `apps/web/src/components/federation/LamportTimeline.tsx` (ou um novo componente `CausalAuditPanel.tsx` dentro de `SdCard`).
- **Passos:**
  1. Adicionar `getRideCausalAudit(coreRideUuid: string)` em `apps/web/src/api.ts` — `GET /api/federation/rides/${uuid}/audit`.
  2. No painel de Federação (`/federacao`), na seção **Linha causal (§7.2)**, acrescentar ao `LamportTimeline`:
     - Um seletor de corrida: dropdown ou campo de busca pelo `rideUuid` do Core (pode ser pré-populado com o `rideUuid` da `activeRide` se disponível, ou com a última corrida delegada de `GET /api/federation/delegations`).
     - Ao selecionar, chamar `getRideCausalAudit(uuid)` e renderizar a linha do tempo **cross-service**: cada evento mostra `serviceId` (origem), `logicalTimestamp` (com `L{n}`), `eventType` e `payload` resumido.
     - Eventos de serviços diferentes recebem cores distintas (usar `--urban-teal` para o Core, `--bridge-orange` para o grupo local, `--delegated` para parceiros externos).
     - Estado `[REAL]` com selo `SdCard`; degradação honesta quando `coreAvailable=false` (mostrar apenas timeline local com aviso).
  3. Cobrir os estados `loading` (skeleton), `vazio` ("Selecione uma corrida para ver o log causal"), `erro` (retry), `sucesso`.
  4. Validar com Playwright: `/federacao` carrega, seletor de corrida aparece, ao selecionar um UUID válido os eventos cruzam pelo menos 2 `serviceId`.
- **Critério de aceite:** painel mostra log causal multi-serviço via endpoint real; `[REAL]` no selo; degrada graciosamente sem o Core.
- **Responsável:** Julio Cezar.
- **Dep.:** C-OPS-01 (branch pente-fino mergeada, base do frontend estável)

---

## 5. Fase 3 — Observabilidade

### C-OBS-01 — `correlation_id` global propagado nos logs (L3) (P2)

- **Problema:** os logs estruturados (Pino) capturam `corrida_id`, `servico_origem` etc., mas **não há um `correlation_id` de requisição** que permita rastrear todos os logs de uma mesma chamada HTTP ponta a ponta entre as duas instâncias (`api-1`, `api-2`). Isso dificulta a depuração e a arguição de observabilidade (REQ T1).
- **Passos:**
  1. Criar `apps/api/src/common/logging/correlation-id.middleware.ts`:
     - Lê o header `X-Correlation-Id` se presente; caso contrário, gera um UUID v4.
     - Guarda o valor em `AsyncLocalStorage` (disponível no Node 12+).
  2. Registrar o middleware global em `AppModule`.
  3. Em `StructuredLogger`, incluir o campo `correlation_id` lido do `AsyncLocalStorage` em todos os logs.
  4. Propagar o header `X-Correlation-Id` nas chamadas ao Core via `CoreClientService.headers`.
  5. Adicionar teste: requisição com header → mesmo id aparece no log; sem header → id gerado automaticamente.
- **Critério de aceite:** todo log de uma requisição HTTP carrega o mesmo `correlation_id`; o Core recebe o header propagado.
- **Responsável:** Luiz Davi.
- **Dep.:** —

---

## 6. Fase 4 — Dados: robustez e completude

### C-BE-05 — GAP-2: canal definitivo para desfecho de corridas delegadas (P2)

- **Problema:** o fix do GAP-2 (`fix/gap-2-track-outcome`) implementa um polling leve de `GET /rides/{uuid}/status` após o dispatch. Esse polling tem **janela limitada** (default `CORE_STATUS_POLL_ATTEMPTS=10` × `CORE_STATUS_POLL_INTERVAL_MS=1500ms` = ~15s). O vencedor do leilão é sempre capturado (leilão fecha em ~10s), mas **desfechos tardios** — como um `complete` que ocorre minutos após o leilão — **não são capturados** pela janela atual do job.
- **Decisão de domínio em aberto (documentada no Checkpoint 007):** ao detectar `state=complete` do Core, promover `DELEGATED_OUT→COMPLETED` (hoje proibido em `ride-state.ts`) ou manter `DELEGATED_OUT` com evento de conclusão. A segunda opção (MVP) já está implementada.
- **Abordagens (escolher uma):**
  - **Opção A (recomendada para o prazo):** Persistir o `coreRideUuid` em um campo novo na tabela `Ride` (`coreRideUuid String? @unique`). Criar um `SchedulerService` (NestJS `@Cron`) que, a cada 30s, busca todas as corridas com `status=DELEGATED_OUT` e `coreRideUuid` definido e chama `getRideStatus(coreRideUuid)` para atualizar o desfecho. Sem nova fila, sem dependência de RabbitMQ.
  - **Opção B (mais robusta, fora do prazo):** Assinar o evento RabbitMQ `ride_status_changed` (exchange `ridefleet.core.events`, fila `ridefleet.groups.status`) que o Core emite. Requer configuração de RabbitMQ no lado do cliente e está fora do prazo de entrega.
- **Passos (Opção A):**
  1. Adicionar campo `coreRideUuid String? @unique` ao model `Ride` em `schema.prisma`. Rodar `prisma db push` (ou migration se C-DOC-05 já foi feito).
  2. Em `OutboundRideProcessor.processOutboundRide`, após `requestAuction` retornar o `rideUuid` do Core, persistir em `ride.coreRideUuid` via `prisma.ride.update`.
  3. Criar `apps/api/src/modules/rides/outbound-outcome.scheduler.ts` com `@Cron('*/30 * * * * *')` que busca rides `DELEGATED_OUT` com `coreRideUuid != null` e chama `processOutboundOutcome(ride.coreRideUuid)` (extraindo a lógica de atualização do `processOutboundRide` atual).
  4. Adicionar testes: scheduler encontra ride pendente → chama `getRideStatus` → atualiza desfecho.
  5. Documentar o limite remanescente: corridas delegadas há mais de X horas são consideradas timeout e marcadas `FAILED` se o Core não responder.
- **Critério de aceite:** corrida `DELEGATED_OUT` tem seu desfecho (`vencedor`, `complete` ou `cancelled`) atualizado mesmo quando ocorre após o job inicial. Campo `coreRideUuid` persistido e visível no banco.
- **Responsável:** Arthur Neto / Hercules Oliveira.
- **Dep.:** C-BE-01 (testes do RidesService como base)

---

### C-BE-06 — ETA de corrida delegada vinda do Core (L5) (P3)

- **Problema:** corridas delegadas de entrada (`delegated_in`) não passam por `tryMatchRide`, portanto `etaMinutes` fica `null`. O frontend usa o fallback visual `etaMinutes ?? 8` (8 minutos fixos), o que é impreciso e pode confundir o passageiro. O Core, ao responder ao `/rides/incoming`, sabe que nossa proposta incluiu `estimatedEta=300` (fixo, GAP-5). Mas o payload do `/rides/{uuid}/assigned` não inclui ETA.
- **Solução:** calcular o ETA no momento do `receiveDelegatedRide`, usando a mesma heurística haversine ÷ 30km/h usada no `tryMatchRide`, a partir das coordenadas de `origin` e `destination` do payload recebido.
- **Passos:**
  1. Em `RidesService.receiveDelegatedRide`, após a normalização dos `GeoPoint` de origem e destino, chamar `estimateRideEta(origin, destination)` (método já existente, extraído de `tryMatchRide`) e persistir o resultado em `ride.etaMinutes`.
  2. Se as coordenadas não estiverem disponíveis no payload, manter `null` (o frontend já tem o fallback).
  3. Adicionar teste: `receiveDelegatedRide` com coordenadas válidas → `etaMinutes` calculado e persistido.
- **Critério de aceite:** corridas delegadas de entrada exibem ETA calculado (não 8 min fixos) quando coordenadas estão presentes; sem regressão no `tryMatchRide` local.
- **Responsável:** Hercules Oliveira.
- **Dep.:** C-BE-01

---

## 7. Fase 5 — Documentação técnica

### C-DOC-01 — Corrigir `CORE_INTEGRATION_TEST_SPEC.md` §2 (breaker 2→3 falhas) (P1)

- **Problema:** a seção §2 da spec de integração diz "3 falhas = `counter>2`, não 2" mas o texto introdutório ainda diz "⚠️ runtime v0.4.0: **3 falhas** = `counter>2`, não 2". O texto da tabela de rotas no §2 diz `lock_monitor` roda a cada 5s; **circuit breaker** do grupo OPEN por 20s — e menciona "2 falhas" em outras partes. Consolidar a spec para refletir **o comportamento real firsthand**: trip real = `counter > 2` = **3 falhas mínimas** (não 2).
- **Passos:**
  1. Buscar todas as ocorrências de "2 falhas" em `CORE_INTEGRATION_TEST_SPEC.md`.
  2. Atualizar para "3 falhas (`counter > FAILURE_THRESHOLD=2`)" com nota explicativa: `FAILURE_THRESHOLD=2` mas a condição é `>` (não `>=`), por isso trip na 3ª falha.
  3. Atualizar `IMPLEMENTATION_SPEC.md` §4 (Semana 5, linha do circuit breaker) e `PROJECT_SPEC.md` §6 REQ 4 se mencionar o threshold concreto.
- **Critério de aceite:** spec e docs consistentes com o comportamento real (3 falhas para OPEN).
- **Responsável:** Arthur Neto.
- **Dep.:** —

---

### C-DOC-02 — Atualizar `IMPLEMENTATION_SPEC.md` para refletir Mapbox GL (P2)

- **Problema:** `IMPLEMENTATION_SPEC.md` ainda contém referências ao estado anterior do frontend (Leaflet/OSM). As seções desatualizadas são:
  - §2.3 (`apps/web`): diz "mapa Leaflet/OpenStreetMap" e "SegTabs" (removido).
  - §2.10 (Frontend): lista componentes antigos (`EtaPill`, `SegTabs`); não menciona `RideStatusHero`, `markers.tsx`, `RideStatusStepper` horizontal, `AddressField` com Nominatim, `osrm.ts`, `geocode.ts`.
  - §6 D6: decisão diz "Mapbox/Google" não decididos; hoje Mapbox GL está em produção (F1 revisada).
  - §8 (Status do front-end): linha "Solicitar corrida" menciona "Leaflet/OSM".
- **Passos:**
  1. Em §2.3, atualizar a descrição de `apps/web` para Mapbox GL + `react-map-gl`.
  2. Em §2.10, atualizar inventário de componentes (adicionar: `RideStatusHero`, `RideStatusStepper`, `DelegationBadge`, `DemoActions`, `PillSelect`, `AddressField`; remover: `EtaPill`, `SegTabs`; atualizar `RideMap` para Mapbox GL).
  3. Em §6, marcar D6 como `DONE` com "Mapbox GL via `react-map-gl` v8 (F1 revisada 2026-06-16)" e adicionar D14 para Nominatim/OSRM.
  4. Em §8, atualizar linha de "Solicitar corrida" para refletir Mapbox GL + Nominatim + OSRM.
- **Critério de aceite:** nenhuma menção a Leaflet/OSM como tecnologia atual em `IMPLEMENTATION_SPEC.md`; spec consistente com o código.
- **Responsável:** Julio Cezar.
- **Dep.:** C-OPS-01 (branch pente-fino mergeada)

---

### C-DOC-03 — Documentar thresholds de overflow em `decisions.md` (M10) (P2)

- **Problema:** `maxPendingRides=5` e `degradedAverageLatencyMs=1000` (em `@ridefleet/config`) são usados pela política de overflow há meses, mas **nunca foram justificados em ata**. Em arguição individual, perguntas sobre "por que 5 corridas?" ou "por que 1 segundo?" ficam sem embasamento.
- **Passos:**
  1. Adicionar entrada em `docs/decisions.md`:
     - **`maxPendingRides=5`:** baseado na capacidade média de uma frota pequena (demo com ~3–5 motoristas); se a fila superar a capacidade da frota, continuar aceitando localmente piora a latência de todos. Valor configurável para stress tests.
     - **`degradedAverageLatencyMs=1000`:** SLA informal de 1s para corrida local; acima disso o serviço está sob pressão e deve delegar para manter experiência do passageiro.
  2. Linkar a decisão a partir de `IMPLEMENTATION_SPEC.md` §6 D8.
- **Critério de aceite:** `docs/decisions.md` com entrada nova antes da apresentação; responsável consegue explicar os valores em arguição.
- **Responsável:** Luiz Davi.
- **Dep.:** —

---

### C-DOC-04-A — Renomear dashboard Grafana "Semana 5" (P2)

- **Problema:** o dashboard principal do Grafana está nomeado `"RideFleet Semana 5 - Observability"`. Esse nome é temporário de desenvolvimento e não faz sentido na apresentação final para o avaliador. Expor um painel com "Semana 5" no título cria uma percepção de trabalho inacabado.
- **Passos:**
  1. Localizar o arquivo JSON de definição do dashboard em `infra/grafana/dashboards/` (ou equivalente).
  2. Alterar o campo `"title"` para `"RideBridge — Observabilidade"` (ou nome equivalente, em PT-BR, sem referência à semana).
  3. Se o dashboard é provisionado via `grafana.ini`/`provisioning`, ajustar lá também.
  4. Verificar que após `docker compose up` o dashboard aparece com o novo nome.
- **Critério de aceite:** Grafana em `:3001` mostra o dashboard com nome atualizado; sem "Semana 5" visível.
- **Responsável:** Luiz Davi.
- **Dep.:** —

---

### C-DOC-04 — Padronizar `docs/architecture.md` para PT-BR (L4) (P3)

- **Problema:** `docs/architecture.md` está em inglês enquanto o restante da documentação de negócio/decisão está em português. Causa estranheza na apresentação e no repo.
- **Passos:**
  1. Traduzir `docs/architecture.md` para PT-BR, mantendo termos técnicos (nomes de módulos, tecnologias) em inglês.
  2. Atualizar a descrição de `apps/web` para refletir o estado atual (Mapbox GL, rotas reais, WebSocket, pente-fino).
  3. Atualizar a seção de mecanismos distribuídos para refletir que são **consumidos do Core + implementados explicitamente no cliente** (circuit breaker client-side, Lamport, state machine/saga).
- **Critério de aceite:** `docs/architecture.md` em PT-BR; sem menções a tecnologias obsoletas (Leaflet, polling como principal, etc.).
- **Responsável:** Julio Cezar.
- **Dep.:** C-DOC-02

---

### C-DOC-05 — Migrar `db:push` para `db:migrate` versionado (M3) (P3)

- **Problema:** o schema é aplicado via `prisma db push` (que **não gera arquivos de migration**). Isso significa que a evolução do schema não é rastreável, e em novos ambientes a aplicação de schema depende do `schema.prisma` atual inteiro — não de incrementos versionados. Para a entrega final, ao menos as migrations existentes devem estar registradas.
- **Passos:**
  1. Com o banco em estado limpo (ou snapshot), rodar `npx prisma migrate dev --name init` para gerar a migration inicial a partir do schema atual.
  2. Se C-BE-05 foi feito (campo `coreRideUuid`), incluir essa migration também: `npx prisma migrate dev --name add-core-ride-uuid`.
  3. Atualizar o `docker-compose.yml` e o CI para usar `prisma migrate deploy` em vez de `db:push`.
  4. Testar em ambiente limpo: `docker compose up` → `prisma migrate deploy` → `pnpm start` funciona.
- **Critério de aceite:** diretório `apps/api/prisma/migrations/` existe com pelo menos 1 migration; CI usa `migrate deploy`.
- **Responsável:** Hercules Oliveira.
- **Dep.:** C-BE-05 (se o campo `coreRideUuid` for adicionado)

---

## 8. Fase 6 — Apresentação e entrega

### C-DEMO-01 — Preencher `CONTRIBUTIONS.md` (P0)

- **Problema:** `docs/CONTRIBUTIONS.md` está em branco (apenas um template). O **enunciado oficial exige** (critério I1, peer review intra-grupo) que seja preenchido antes da entrega final. A ausência pode prejudicar a nota individual de todos.
- **Conteúdo por integrante:**
  - Nome completo.
  - Responsabilidades implementadas (com evidências: arquivos, commits, PRs).
  - Pull requests ou commits principais (linkar no GitHub).
  - Observações de peer review (avaliação entre 0–100 dos outros 3 membros, sem autoavaliação).
- **Critério de aceite:** arquivo preenchido, commitado e mergeado antes da apresentação; peer review de cada membro documentado.
- **Responsável:** Todos (coordenado por Julio Cezar).
- **Dep.:** —

---

### C-DEMO-02 — Roteiro de demo + seed de dados (P0)

- **Problema:** a Semana 7 é a apresentação final. Sem um roteiro escrito e dados pré-semeados, a demo pode falhar ao vivo por falta de motoristas, corridas ou configuração de ambiente.
- **Passos:**
  1. Criar `docs/demo-script.md` com 3 cenários:
     - **Cenário A — Corrida local feliz:** 1 motorista disponível → passageiro solicita → corrida confirmada → concluída. Mostrar mapa, ETA, stepper.
     - **Cenário B — Delegação feliz:** zerar frota (Controle da Frota → "Tornar todos indisponíveis") → solicitar corrida → `DELEGATED_OUT` → Core leiloa → parceiro (api-b ou mock) vence → badge "Motorista da Frota X" aparece.
     - **Cenário C — Falha + compensação:** zerar frota + desligar Core (ou usar mock `MODE=pass`) → delegação falha → `FAILED` → compensação visível no painel. Mostrar circuit breaker abrindo no painel da Federação.
  2. Criar `scripts/seed-demo.sh` (ou `seed-demo.mjs`) que:
     - Cria 3 motoristas com nomes e placas realistas.
     - Cria 1 passageiro de demonstração.
     - Semeia api-b com 1 motorista (para o Cenário B).
  3. Documentar o passo-a-passo de subida do ambiente no início do `demo-script.md` (ports, Core, overlay, etc.).
- **Critério de aceite:** roteiro testado de ponta a ponta ≥ 1 vez antes da apresentação; script de seed executa sem erro.
- **Responsável:** Julio Cezar (demo) + Arthur Neto (ambiente).
- **Dep.:** C-OPS-01, C-OPS-02

---

### C-DEMO-03 — Script de injeção de falhas para demo (P1)

- **Problema:** o professor irá injetar falhas durante a apresentação (critério T4, REQ 2, REQ 4). Ter um script de injeção controlado pelo grupo evita improvisar na hora e permite demonstrar os mecanismos de forma segura.
- **Passos:**
  1. Criar `scripts/inject-fault.sh` com opções:
     - `--core-down` / `--core-up`: `docker stop/start ridefleet-core`.
     - `--partner-down` / `--partner-up`: `docker stop/start ridefleet-api-b`.
     - `--mock-mode <accept|pass|slow|crash-after-win>`: atualiza a env do mock-partner via `docker exec` + `docker restart`.
     - `--drain-fleet`: chama `PATCH /api/drivers/:id/availability` para todos os motoristas → OFFLINE.
     - `--restore-fleet`: restaura motoristas para AVAILABLE.
  2. Testar cada opção em ambiente local.
  3. Documentar no `demo-script.md` qual injeção usar em cada ponto da apresentação.
- **Critério de aceite:** script testado em ambiente local; demonstra ≥ 2 mecanismos de falha e recuperação.
- **Responsável:** Arthur Neto / Luiz Davi.
- **Dep.:** C-DEMO-02

---

### C-DEMO-04 — Deploy automatizado ou justificativa formal (M11) (P3)

- **Problema:** T2 (CI/CD, 2,0 pts) exige "pipeline com build, testes unitários, testes de integração, **deploy automatizado**". O deploy está marcado como `PENDING` desde a Semana 5. Sem deploy, a nota de T2 pode ser parcial.
- **Opções (escolher uma antes da apresentação):**
  - **Opção A (recomendada):** Deploy da imagem Docker para GitHub Container Registry (`ghcr.io`) como job condicional na `main`. Adicionar step em `ci.yml`: `docker build && docker push ghcr.io/...`. Não requer servidor — o registry é suficiente como evidência de "deploy automatizado".
  - **Opção B:** Deploy em VM/VPS via SSH com `docker compose pull && up -d`. Requer um servidor disponível.
  - **Opção C (mínima):** Justificar formalmente em `decisions.md` e `IMPLEMENTATION_SPEC.md` que o deploy está fora do escopo desta edição acadêmica (Core não define ambiente alvo). Documentar que o CI faz build e push de imagem como substituto.
- **Critério de aceite:** job de deploy presente e verde no CI (Options A/B) OR justificativa formal registrada (Option C).
- **Responsável:** Luiz Davi.
- **Dep.:** C-OPS-02

---

## 9. Itens BLOCKED (informativo — não implementar neste ciclo)

| #     | Item                                         | Bloqueio                             | O que fazer                                                                                |
| ----- | -------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------ |
| BC-01 | Bundle oficial de testes de contrato do Core | Core não publicou                    | A suíte consumer/provider local (`test:contract`) já roda no CI como substituto            |
| BC-02 | Dashboards Grafana oficiais do Core          | Stack Core não disponível            | Dashboard local (Grafana `:3001`) é a evidência para T1                                    |
| BC-03 | Sessão de integração com grupo parceiro real | Depende da coordenação da Semana 6/7 | Usar api-b (`group-17b`) + mock-partner como substituto demonstrável                       |
| BC-04 | Propostas/vencedor do leilão na UI           | Core não expõe endpoint de parceiros | Slot fantasma "Visão do Core — não exposta" já está no painel (honesto)                    |
| BC-05 | Locks em lista/leitura na UI                 | Core não expõe list/read de locks    | `LocksTable [SIM]` permanece; enfatizar na apresentação que o lock é **real na aquisição** |
| BC-06 | ETA real do Core no payload de `assigned`    | Core não inclui ETA no callback      | C-BE-06 usa heurística local como substituto                                               |

---

## 10. Status / checklist de aceite final

> Última atualização: 2026-06-22 — varredura completa da branch `feat/correction-spec`.

| #          | Item                                              | Status | Evidência                                                                                                          |
| ---------- | ------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------ |
| C-OPS-01   | `feat/pente-fino-UI` commitada e mergeada         | ☑      | mergeada em `main`; arquivos `RideStatusHero.tsx`, `markers.tsx`, `osrm.ts`, etc. presentes                        |
| C-OPS-02   | `core-infra/app/` removida do repo                | ☑      | commit `8dc7d3f`; `runbook.md` documenta `CORE_REPO_TOKEN` e `fed-auction-22`                                      |
| C-BE-01    | Testes `RidesService` ≥ 15 novos verdes           | ☑      | 26 `it()` em `rides.service.spec.ts` cobrindo `requestRide`, `compensateDelegationFailure`, `receiveDelegatedRide` |
| C-BE-02    | `/health` retorna 503 + `DOWN` quando banco fora  | ☑      | `health.service.ts` com `try/catch` → `ServiceHealthStatus.DOWN` + 503                                             |
| C-BE-03    | Zero `as any` em `rides.service.ts`               | ☑      | grep vazio; typecheck limpo                                                                                        |
| C-BE-04    | `prettier --check` no CI verde                    | ☑      | `pnpm format` (prettier --check) já presente no `ci.yml` antes desta sprint                                        |
| C-BE-07    | Motorista OFFLINE via endpoint + UI               | ☑      | `DriverAvailability.OFFLINE` no enum; "Encerrar turno" em `DriverRow.tsx`; filtrado em `findAvailableDriver`       |
| C-BE-08    | Preço calculado na proposta de leilão + UI        | ☑      | backend calcula haversine; `Request.tsx` exibe `~R$ XX,XX`; `RideStatusHero` exibe `priceCents`                    |
| C-FE-01    | Log causal `/audit` renderizado no painel         | ☑      | `CausalAuditPanel.tsx` consome `/api/federation/rides/${uuid}/audit`; cores por `serviceId`; degrada sem Core      |
| C-OBS-01   | `correlation_id` em todos os logs                 | ☑      | `correlation-id.middleware.ts` global; `StructuredLogger` propaga; header repassado ao Core                        |
| C-BE-05    | `coreRideUuid` persistido + scheduler de desfecho | ☑      | commit `0d8594b`; campo `coreRideUuid @unique` no schema; `outbound-outcome.scheduler.ts` com `@Cron`              |
| C-BE-06    | ETA de corridas delegadas calculado               | ☑      | `receiveDelegatedRide` chama `estimateEtaMinutes(origin, destination)` e persiste `etaMinutes`                     |
| C-DOC-01   | Spec do breaker corrigida (2→3 falhas)            | ☑      | `CORE_INTEGRATION_TEST_SPEC.md` §2 consolidado: "3 falhas = `counter>2`"                                           |
| C-DOC-02   | `IMPLEMENTATION_SPEC` atualizado (Mapbox GL)      | ☑      | sem referências a Leaflet como tecnologia ativa; componentes novos listados em §8                                  |
| C-DOC-03   | Thresholds documentados em `decisions.md`         | ☑      | commit `c7d22e9`; entrada em PT-BR; D8 em `IMPLEMENTATION_SPEC` linka para `decisions.md`                          |
| C-DOC-04-A | Dashboard Grafana renomeado (sem "Semana 5")      | ☑      | título `"RideBridge — Observabilidade"` no JSON de provisioning                                                    |
| C-DOC-04   | `architecture.md` em PT-BR                        | ☑      | arquivo traduzido; mecanismos distribuídos descritos como client-side; sem Leaflet                                 |
| C-DOC-05   | `db:migrate` versionado                           | ☑      | commit `0c714a8`; migrations `init` e `add-core-ride-uuid` em `apps/api/prisma/migrations/`; CI usa `db:deploy`    |
| C-DEMO-01  | `CONTRIBUTIONS.md` preenchido                     | ☑      | 66 linhas; todos os integrantes com responsabilidades, PRs e peer review 0–100                                     |
| C-DEMO-02  | Roteiro + seed testados                           | ☑      | `docs/demo-script.md` (3 cenários); `scripts/seed-demo.mjs` com motoristas e passageiro demo                       |
| C-DEMO-03  | Script de injeção de falhas testado               | ☑      | commit `f5bc8d0`; `inject-fault.sh` com `--mock-mode <accept\|pass\|slow\|crash-after-win>` e demais opções        |
| C-DEMO-04  | Deploy no CI ou justificativa formal              | ☑      | Opção C: justificativa formal em `decisions.md` (D15) e `IMPLEMENTATION_SPEC`                                      |

---

## 11. Referências

- `docs/specs/CORE_INTEGRATION_TEST_SPEC.md` — §10 (tasks), §10.1 (achados), §10.2 (fixes de GAP)
- `docs/specs/FRONTEND_SPEC.md` — §17 (checkpoint atual), §15.4 (pente-fino), §15.5 (Mapbox GL)
- `docs/specs/IMPLEMENTATION_SPEC.md` — §4 (semanas), §6 (decisões), §15 (pendências)
- `docs/specs/PROJECT_SPEC.md` — §6 (REQs), §7 (T1–T7), §8 (avaliação), §10 (individual), §12 (riscos)
- `docs/decisions.md` — decisões arquiteturais atuais
- `docs/CONTRIBUTIONS.md` — a preencher (C-DEMO-01)
