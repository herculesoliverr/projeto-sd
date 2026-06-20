# CORRECTION_SPEC — Pendências finais do RideBridge antes da entrega

> Spec **executável**. Consolida **todas** as pendências abertas encontradas em
> `IMPLEMENTATION_SPEC.md`, `FRONTEND_SPEC.md` e `CORE_INTEGRATION_TEST_SPEC.md`
> mais os itens levantados na revisão de fechamento (2026-06-20).
>
> Branch de trabalho: `feat/correction-spec`.
>
> Convenção de status: `DONE | PARTIAL | PENDING | BLOCKED_BY_CORE`.
>
> Critério de aceite de cada task: descrito na própria task, verificável no repo
> sem interpretação subjetiva.

---

## 0. Como ler este documento

As tasks estão ordenadas em **5 fases de implementação**, da mais bloqueante para
a mais opcional. Dentro de cada fase as tasks sem dependência entre si podem ser
feitas em paralelo. **Nunca avançar para a fase N+1 sem concluir as tasks P0
da fase N** — elas bloqueiam entrega ou causam regressão se deixadas para depois.

| Fase | Foco | Prioridade |
|------|------|------------|
| **0 — Limpeza pré-entrega** | Remover artefatos temporários, preencher docs de entrega, corrigir specs | P0 |
| **1 — Qualidade de código** | Testes faltantes, types errados, fila sem coverage | P1 |
| **2 — Infra e CI** | Migrations versionadas, prettier, correlation-id, health DOWN | P1/P2 |
| **3 — Front-end: GAP-4 causal** | Render do log de auditoria cross-service na tela de Federação | P1 |
| **4 — Demo e apresentação** | Roteiro, script de falha, seed, dashboards ao vivo | P2 |

Convenção de referência:
- `IMP §X.Y` → seção X.Y do `IMPLEMENTATION_SPEC.md`
- `FE §X.Y` → seção X.Y do `FRONTEND_SPEC.md`
- `CORE §X` → seção X do `CORE_INTEGRATION_TEST_SPEC.md`

---

## 10. Status (atualizar a cada task concluída)

| Task | Status | Evidência | Observações |
|------|--------|-----------|-------------|
| C-00 | `PENDING` | — | — |
| C-01 | `PENDING` | — | — |
| C-02 | `PENDING` | — | — |
| C-03 | `PENDING` | — | — |
| C-10 | `PENDING` | — | — |
| C-11 | `PENDING` | — | — |
| C-12 | `PENDING` | — | — |
| C-13 | `PENDING` | — | — |
| C-20 | `PENDING` | — | — |
| C-21 | `PENDING` | — | — |
| C-22 | `PENDING` | — | — |
| C-23 | `PENDING` | — | — |
| C-30 | `PENDING` | — | — |
| C-31 | `PENDING` | — | — |
| C-32 | `PENDING` | — | — |
| C-33 | `PENDING` | — | — |
| C-40 | `PENDING` | — | — |
| C-41 | `PENDING` | — | — |
| C-42 | `PENDING` | — | — |

---

## Fase 0 — Limpeza pré-entrega (P0 — fazer primeiro)

> Nenhuma dessas tasks exige mudança de lógica de produção. São remoções,
> preenchimento de documentos e correções de spec. Devem ser as primeiras a entrar
> no branch para liberar o caminho das demais fases.

---

### C-00 — Remover `core-infra/app/` do repositório

- **Origem:** CORE §10 (Checkpoint 011, pendência explícita) · `IMP §13` Checkpoint 011.
- **Problema:** o diretório `core-infra/app/` contém o código-fonte do Core bundlado
  temporariamente para viabilizar o CI de integração (T-CORE-51). Não é código nosso,
  não deve estar versionado no nosso repo e aumenta desnecessariamente o tamanho do
  repositório.
- **O que o CI usa hoje:** o `.github/workflows/integration.yml` faz `docker build`
  a partir de `core-infra/app/`. Após a remoção, o workflow precisa ser ajustado para
  buscar a imagem oficial do Core ou clonar o repo do Core no passo de CI.
- **Passos:**
  1. Verificar se algum outro arquivo fora do `integration.yml` referencia `core-infra/app/`.
  2. Remover o diretório `core-infra/app/` do repositório (`git rm -r core-infra/app/`).
  3. Atualizar `.github/workflows/integration.yml`: trocar o passo que faz `docker build
     core-infra/app/` por um passo que utiliza a **imagem publicada do Core** (se
     disponível) ou que clona o repositório do Core usando o secret `CORE_REPO_TOKEN`
     e sobe via `make up`.
  4. Garantir que o workflow continue verde com a nova estratégia de imagem.
- **Artefatos:** PR com diff da remoção + workflow atualizado.
- **Critério de aceite:** `core-infra/app/` não existe no repo; o job `integration.yml`
  ainda roda e fica verde numa execução manual (`workflow_dispatch`).
- **Dependências:** nenhuma.

---

### C-01 — Preencher `CONTRIBUTIONS.md`

- **Origem:** `IMP §14` (responsabilidades) · `docs/CONTRIBUTIONS.md` (arquivo vazio).
  · `IMP §4` Semana 7 ("CONTRIBUTIONS.md e peer review: PENDING").
- **Problema:** o arquivo `docs/CONTRIBUTIONS.md` está vazio desde a criação do
  repositório. É exigido na apresentação e pode ser cobrado na arguição individual.
- **O que deve conter:**
  - Nome completo de cada integrante.
  - Responsabilidades implementadas (listar módulos/features/PRs principais).
  - Commits ou Pull Requests de referência para cada contribuição.
  - Observações de peer review intra-grupo (revisões que cada um fez).
- **Passos:**
  1. Reunir o histórico de PRs (`git log --oneline`, lista de PRs no GitHub).
  2. Cruzar com a matriz de responsabilidades do `IMP §14` (Arthur/Hercules/Luiz/Julio).
  3. Preencher `docs/CONTRIBUTIONS.md` com formato markdown legível.
- **Critério de aceite:** arquivo com pelo menos 1 parágrafo por integrante, listando
  módulos reais e referências a commits/PRs. Sem texto genérico ou placeholder.
- **Dependências:** nenhuma (pode ser feito a qualquer momento).

---

### C-02 — Corrigir discrepância de spec: "2 falhas → OPEN" no CORE_INTEGRATION_TEST_SPEC

- **Origem:** CORE §10.1 (achado T-CORE-33) · CORE §2 (tabela do contrato).
- **Problema:** a seção §2 do `CORE_INTEGRATION_TEST_SPEC.md` descreve o circuit
  breaker do Core como *"3 falhas = OPEN"*, mas no texto da descrição do protocolo
  de leilão ainda consta a premissa desatualizada *"2 falhas"*. O comportamento real
  do Core v0.4.0 é `counter > 2`, ou seja, abre na **3ª falha** (não na 2ª). O achado
  firsthand está documentado em §10.1 (T-CORE-33), mas a tabela de referência não
  foi corrigida.
- **Passos:**
  1. No `CORE_INTEGRATION_TEST_SPEC.md`, localizar toda ocorrência de "2 falhas" ou
     "duas falhas" referente ao circuit breaker do Core.
  2. Corrigir para "3 falhas (`counter > 2`)" com uma nota explicativa do achado
     firsthand (referência ao §10.1).
  3. Verificar se o `IMPLEMENTATION_SPEC.md` ou `decisions.md` também menciona o
     threshold de forma incorreta e corrigir.
- **Critério de aceite:** a spec não contém mais a afirmação "2 falhas → OPEN" para o
  breaker do Core; o threshold real está documentado com a citação do achado firsthand.
- **Dependências:** nenhuma.

---

### C-03 — Padronizar idioma da documentação (`decisions.md`)

- **Origem:** `IMP §15.3` item L4 · `docs/decisions.md` (arquivo em inglês).
- **Problema:** toda a documentação do projeto está em PT-BR, exceto `docs/decisions.md`
  que está completamente em inglês. Isso cria inconsistência e dificulta a leitura
  rápida durante a apresentação/arguição.
- **Passos:**
  1. Traduzir `docs/decisions.md` para PT-BR, mantendo a estrutura de seções.
  2. Revisar `docs/architecture.md` — verificar se também está em inglês ou misto e
     padronizar.
  3. Não alterar comentários dentro do código (inglês é aceitável em código).
- **Critério de aceite:** `docs/decisions.md` e `docs/architecture.md` em PT-BR
  consistente; sem mistura de idiomas no mesmo documento.
- **Dependências:** nenhuma.

---

## Fase 1 — Qualidade de código (P1)

> Tasks de código que aumentam a confiabilidade do sistema antes das mudanças
> das fases seguintes. Devem ser feitas antes de `db:migrate` (C-20) para não
> ter de adaptar testes ao mesmo tempo que se migra o schema.

---

### C-10 — Testes diretos de `RidesService` (caminhos críticos)

- **Origem:** `IMP §4` Semana 1 pendência ("adicionar testes diretos para
  `RidesService.requestRide`, `markForDelegation`, `compensateDelegationFailure`
  e `receiveDelegatedRide`") · `IMP §15.1` item H5 (alta prioridade).
- **Problema:** os caminhos mais críticos do domínio não têm testes unitários diretos.
  `ride-state.spec.ts` testa a máquina de estados isolada, mas não o serviço que a
  orquestra. Isso significa que mudanças em `rides.service.ts` não têm rede de
  segurança. A arguição individual pode exigir explicar esses caminhos com evidência.
- **O que testar** (em `apps/api/test/unit/rides.service.spec.ts`):
  - `requestRide`: corrida com motorista disponível → `MATCHED` + ETA calculado;
    sem motorista → `REQUESTED` + `DELEGATED_OUT` + DelegationAttempt criado;
    política de overflow (fila ≥ 5) → delega mesmo com motorista disponível.
  - `markForDelegation`: corrida `REQUESTED` → `DELEGATED_OUT`; enfileira em
    `ride-outbound`; registra `DelegationAttempt(PENDING)`.
  - `compensateDelegationFailure`: corrida `DELEGATED_OUT` → `FAILED`; libera
    motorista se atribuído; não avança se já em estado terminal.
  - `receiveDelegatedRide`: cria passageiro se necessário; upsert por `rideUuid`
    não duplica; enfileira `ride-inbound`; idem para re-entrega do mesmo uuid.
- **Como testar:** Prisma mock (usar `jest.mock`/`vi.mock` no `PrismaService`) ou
  banco em container (aproach do integration test — mais robusto mas mais lento).
  O padrão existente em `core-client.contract.spec.ts` usa mocks; seguir o mesmo
  padrão.
- **Meta de cobertura:** pelo menos 3 casos por método acima (caminho feliz +
  1 alternativo + 1 erro/borda).
- **Critério de aceite:** `pnpm --filter @ridefleet/api test` verde com os novos
  casos; nenhum `it.todo` ou teste vazio; CI passa.
- **Dependências:** nenhuma (não altera código de produção).

---

### C-11 — Remover `as any` em `rides.service.ts` (tipagem Prisma)

- **Origem:** `IMP §15.3` item L2.
- **Problema:** `rides.service.ts` usa `data: { ... } as any` em chamadas Prisma
  para contornar erros de tipo. Isso esconde possíveis bugs em runtime e impede o
  compilador de detectar propriedades inválidas ou ausentes quando o schema evolui.
- **Passos:**
  1. Localizar todos os `as any` em `apps/api/src/modules/rides/rides.service.ts`.
  2. Para cada ocorrência, substituir pelo tipo correto gerado pelo Prisma
     (`Prisma.RideCreateInput`, `Prisma.RideUpdateInput`, etc.) ou construir
     o objeto com tipagem explícita.
  3. Rodar `pnpm typecheck` e corrigir erros que aparecerem — eles revelam
     incompatibilidades reais entre o schema e o uso.
- **Critério de aceite:** nenhum `as any` em `rides.service.ts`; `pnpm typecheck`
  verde; testes existentes passam sem alteração.
- **Dependências:** C-10 (fazê-la antes evita adaptar os mocks recém-criados).

---

### C-12 — Teste automatizado de retry e falha final da fila BullMQ

- **Origem:** `IMP §7.4` ("falta teste automatizado de retry/falha final") ·
  `IMP §6` decisão D11 ("ainda falta teste automatizado").
- **Problema:** a política de 3 tentativas com backoff exponencial existe no código
  (`ride-queue.service.ts`), mas nunca foi testada automaticamente. Não há garantia
  de que a compensação (`compensateDelegationFailure`) é chamada na falha final do
  worker sem depender de um teste manual com Redis vivo.
- **O que testar** (em `apps/api/test/unit/ride-queue.spec.ts` ou similar):
  - Worker de `ride-outbound` processa um job com sucesso (spy em `requestAuction`).
  - Worker de `ride-outbound` falha 3 vezes (mock de `requestAuction` rejeitando) →
    `compensateDelegationFailure` é chamado na falha final (`'failed'` event).
  - Worker de `ride-inbound` processa entrada delegada com sucesso.
  - Job descartado (beyond `removeOnFail`) não chama compensação dupla.
- **Como testar:** usar mocks de `CoreClientService` e `RidesService`; não exige
  Redis real (BullMQ permite testar workers com mocks via injeção de dependência
  do NestJS).
- **Critério de aceite:** novos testes verdes no CI; o caminho de compensação em
  falha final está coberto por asserção automatizada.
- **Dependências:** C-10 (patterns de mock já estabelecidos).

---

### C-13 — Endpoint de motorista `OFFLINE` por saída de turno

- **Origem:** `IMP §7.2` ("falta endpoint para colocar motorista OFFLINE por
  iniciativa do próprio (saída de turno). Testes.").
- **Problema:** o `DriversService` tem `markBusy` e `markAvailable`, mas não há
  endpoint dedicado para `OFFLINE`. O front-end (`FleetTable`) usa
  `PATCH /api/drivers/:id/availability` para alternar `AVAILABLE ↔ BUSY`, mas
  motoristas `OFFLINE` não podem ser gerenciados pela UI. Isso limita a demo
  (não dá para simular um turno completo de motorista).
- **Passos:**
  1. Verificar se `PATCH /api/drivers/:id/availability` já aceita `{ availability: 'OFFLINE' }`
     — se aceitar, o problema é só de UI/docs; se não aceitar, adicionar o suporte.
  2. No `DriversController`, garantir que `PATCH /api/drivers/:id/availability`
     aceite `OFFLINE` como valor válido e faça a transição no serviço.
  3. No front-end (`FleetTable` / `DriverRow`), expor a opção "Offline" no toggle
     de disponibilidade (atualmente só alterna AVAILABLE/BUSY).
  4. Adicionar testes para o novo caminho no controller/service.
- **Critério de aceite:** um motorista pode ser marcado `OFFLINE` via API e via UI;
  motoristas `OFFLINE` não aparecem no pool de `findAvailableDriver`; testes verdes.
- **Dependências:** nenhuma, mas fazer antes das fases de CI para que os testes
  entrem no pipeline cedo.

---

## Fase 2 — Infra e CI (P1/P2)

> Melhorias de infraestrutura que aumentam a robustez do projeto para a entrega
> final e para eventuais evoluções futuras.

---

### C-20 — Migrar `db:push` para `db:migrate` versionado

- **Origem:** `IMP §15.2` item M3 · `IMP §6` decisão D2 (nota "sem migrations
  versionadas dificulta evolução em equipe") · `IMP §2.6` ("schema aplicado via
  `prisma db push`; sem migrations versionadas").
- **Problema:** o schema atual é aplicado com `prisma db push` — eficiente durante
  o desenvolvimento rápido, mas sem histórico de mudanças. Se o schema evoluir entre
  a entrega parcial e a final (ex.: adicionar campo para `coreRideUuid` no Ride),
  não haverá como aplicar a mudança incremental em produção/demo sem recriar o banco.
  A ausência de migrations também é penalizável em arguição sobre boa prática de SD.
- **Passos:**
  1. Rodar `prisma migrate dev --name initial_schema` a partir do schema atual para
     gerar a primeira migration em `apps/api/prisma/migrations/`.
  2. Atualizar os scripts do `apps/api/package.json`:
     - `"db:push"` → `"db:migrate": "prisma migrate deploy"` (para CI/produção).
     - Manter `prisma db push` como script de dev rápido com nome diferente (ex.: `db:push-dev`).
  3. Atualizar o `Dockerfile` e o `docker-compose.yml` (serviços `api-1`/`api-2`)
     para rodar `prisma migrate deploy` ao invés de `prisma db push`.
  4. Atualizar o CI (`.github/workflows/ci.yml`) para usar `prisma migrate deploy`.
  5. Documentar em `docs/runbook.md` como criar novas migrations durante o desenvolvimento.
- **Critério de aceite:** pasta `apps/api/prisma/migrations/` com pelo menos 1
  migration; `docker compose up` aplica a migration sem `db:push`; CI verde.
- **Dependências:** C-10, C-11 (garantir que o schema atual está correto antes de
  congelá-lo na primeira migration).

---

### C-21 — Adicionar `prettier --check` ao CI

- **Origem:** `IMP §11` ("Verificação `prettier --check`: PENDING — `format` existe
  no `package.json:12`, não rodado em CI").
- **Problema:** o projeto tem o script `format` com prettier configurado, mas o CI
  não verifica a formatação. Isso permite que código mal-formatado entre na main sem
  aviso, o que pode ser apontado em arguição sobre qualidade de processo.
- **Passos:**
  1. Verificar se existe arquivo `.prettierrc` ou `.prettierrc.json` na raiz;
     se não existir, criar com configuração padrão (semi: true, singleQuote: true,
     printWidth: 100, trailingComma: 'all').
  2. Adicionar no `.github/workflows/ci.yml` um step `prettier --check` no job
     existente de lint (ou como job separado):
     ```yaml
     - name: Format check
       run: pnpm --filter @ridefleet/api --filter @ridefleet/web exec prettier --check "src/**/*.{ts,tsx}"
     ```
  3. Rodar `pnpm exec prettier --write .` localmente para garantir que o código
     atual passa no check antes de subir o CI.
- **Critério de aceite:** o CI tem um step de format check que falha se houver
  arquivo mal-formatado; na branch atual todos os arquivos passam.
- **Dependências:** nenhuma.

---

### C-22 — `correlation_id` global propagado nos logs

- **Origem:** `IMP §15.3` item L3 · `IMP §10` ("Adicionar `correlation_id`") ·
  `IMP §6` decisão D10 ("sem correlation id global ainda").
- **Problema:** os logs estruturados (Pino) registram `corrida_id`, `evento` e
  outros campos de domínio, mas não há um `correlation_id` que permita rastrear
  uma requisição HTTP de ponta a ponta através dos logs de múltiplas instâncias
  (`api-1`/`api-2`). Isso dificulta o troubleshooting durante a demo e é um item
  clássico de observabilidade distribuída.
- **Implementação sugerida:**
  1. Criar um middleware NestJS que gera um UUID por requisição (`crypto.randomUUID()`)
     e o armazena em `AsyncLocalStorage` (sem dependência de `cls-hooked`):
     ```ts
     // apps/api/src/common/logging/request-context.middleware.ts
     ```
  2. Expor `getCurrentCorrelationId()` como helper global.
  3. Atualizar `StructuredLogger.log()` para incluir o `correlation_id` no payload
     de log quando disponível.
  4. Retornar o `correlation_id` no header `X-Correlation-Id` das respostas HTTP
     (facilita rastreio no browser/curl).
- **Critério de aceite:** toda linha de log gerada durante o tratamento de uma
  requisição HTTP inclui o mesmo `correlation_id`; o header `X-Correlation-Id`
  está presente nas respostas.
- **Dependências:** C-10 (para não ter de adaptar mocks ao mesmo tempo).

---

### C-23 — Classificar `DOWN` explicitamente no `/health`

- **Origem:** `IMP §7.8` ("falta classificar `DOWN` explicitamente") · `IMP §10`
  ("Adicionar caminho DOWN real").
- **Problema:** o `HealthService` retorna `UP` ou `DEGRADED`, mas nunca `DOWN`.
  O tipo `ServiceHealthStatus` já inclui `DOWN`, mas a lógica não o atribui.
  Se o Postgres ou o Redis cair, o serviço responde `DEGRADED` em vez de `DOWN`,
  o que é uma informação imprecisa. O Core e o painel da Federação usam este
  endpoint para avaliar a saúde do nosso nó.
- **Implementação sugerida:**
  - `DOWN` quando: Prisma não consegue fazer ping (`$queryRaw\`SELECT 1\``) OU
    Redis não responde ao `ping` do BullMQ. Timeout de 500ms para não bloquear.
  - `DEGRADED` mantém os critérios atuais (drivers = 0, fila ≥ threshold,
    latência ≥ threshold) **sem** falha de infra.
  - `UP` = tudo OK.
- **Critério de aceite:** `GET /health` retorna `status: 'DOWN'` quando o banco
  está inacessível; teste unitário cobre os 3 caminhos (UP/DEGRADED/DOWN).
- **Dependências:** nenhuma.

---

## Fase 3 — Front-end: render do log causal cross-service (P1 — GAP-4 frontend)

> O backend do GAP-4 está completo desde o PR #10 (`fix/gap-4-consume-audit`,
> commit `553f971`): o endpoint `GET /api/federation/rides/:uuid/audit` existe e
> retorna o log causal do Core **mesclado** com a timeline local (`RideEvent[]`
> ordenados por `logicalTimestamp`). O front-end ainda não consome esse endpoint —
> a `LamportTimeline` usa apenas `GET /api/rides/:id/events` (eventos locais).
> Esta fase implementa o render no front, fechando o GAP-4 visualmente.

---

### C-30 — Adicionar `getRideCausalAudit` ao `api.ts`

- **Origem:** CORE §10.2 (GAP-4, nota "Render no front: follow-up FRONTEND_SPEC") ·
  `FE §11` (endpoint `GET /api/federation/rides/:uuid/audit` não listado).
- **Problema:** `apps/web/src/api.ts` não tem a função que chama
  `GET /api/federation/rides/:uuid/audit`. Sem isso, o front não pode consumir
  o log causal federado.
- **Passos:**
  1. Em `apps/web/src/api.ts`, adicionar:
     ```ts
     export async function getRideCausalAudit(rideId: string): Promise<RideEvent[]> {
       const res = await fetch(`${API_BASE}/api/federation/rides/${rideId}/audit`);
       if (!res.ok) return []; // degrada silenciosamente
       return res.json();
     }
     ```
  2. Adicionar a entrada correspondente na tabela de endpoints do `FE §11` neste
     documento para manter a spec sincronizada.
  3. Adicionar o tipo `RideCausalAuditView` ao `@ridefleet/shared` se necessário
     (verificar o que o backend retorna — pode já ser `RideEvent[]`).
- **Critério de aceite:** `getRideCausalAudit` existe e retorna array vazio (não
  lança) quando o endpoint não está disponível; `pnpm typecheck` verde.
- **Dependências:** nenhuma (backend já existe).

---

### C-31 — Atualizar `LamportTimeline` para usar o audit federado

- **Origem:** CORE §10.2 (GAP-4) · `FE §7.2` (linha causal) · `IMP §7.12`
  (gap-4 — "render no front: follow-up FRONTEND_SPEC").
- **Problema:** `LamportTimeline` busca `GET /api/rides/:id/events`, que retorna
  apenas eventos **locais** do nosso nó. Corridas delegadas têm eventos em outros
  serviços que só aparecem no log causal do Core — não na nossa timeline local.
  O resultado: a linha de Lamport do painel de Federação é incompleta para corridas
  delegadas e não demonstra o `happened-before` entre serviços.
- **Implementação:**
  1. No componente `LamportTimeline` (ou em um hook dedicado `useCausalTimeline`),
     tentar primeiro `getRideCausalAudit(rideId)` — se retornar itens, usar esses;
     caso contrário, fazer fallback para `getRideEvents(rideId)` (comportamento atual).
  2. O array de `RideEvent` retornado pelo audit federado já vem ordenado por
     `logicalTimestamp`; usar a mesma lógica de render existente.
  3. Quando o audit federado está ativo, exibir um chip informativo no card:
     *"Log causal federado — inclui eventos de outros serviços"* com marca `[REAL]`.
     Quando usa fallback local, exibir *"Log local (audit do Core indisponível)"*.
  4. Eventos de outros serviços (`serviceOrigin !== 'group-17'`) devem ter destaque
     visual distinto (ex.: cor diferente do `serviceOrigin` label, já existe no
     componente — usar `--delegated` ou `--info` para eventos externos).
- **Critério de aceite:**
  - Após uma delegação E2E, o painel de Federação mostra a linha causal com
    eventos de `group-17` **e** de `group-17b` (ou do parceiro real) em sequência;
  - A ordenação por `logicalTimestamp` está correta (crescente, sem salto abrupto);
  - O chip de procedência é exibido corretamente nos dois modos (federado / local);
  - `pnpm --filter @ridefleet/web typecheck` verde.
- **Dependências:** C-30.

---

### C-32 — Exibir `delegatedToService` resolvido no `DelegationBadge` e no `FleetTag`

- **Origem:** CORE §10.2 (GAP-2, note sobre o front) · `FE §6.2` (DelegationBadge) ·
  `FE §6.3` (FleetTag).
- **Problema:** quando uma corrida de saída é delegada, o campo `delegatedToService`
  fica como `'core-pending'` até o polling do GAP-2 (backend) atualizar para o nome
  real do parceiro (ex.: `'group-17b'`). O front-end pode receber um `Ride` com
  `delegatedToService: 'core-pending'` via WebSocket e exibi-lo ao usuário sem
  tratamento adequado.
- **O que verificar e implementar:**
  1. Em `lib/labels.ts`, garantir que `SERVICE_LABELS['core-pending']` mapeia para
     *"Delegação em andamento"* (já pode existir — verificar).
  2. Em `DelegationBadge`, quando `delegatedToService === 'core-pending'`, exibir
     badge âmbar com ícone de loading e texto *"Aguardando vencedor do leilão..."*
     em vez do nome bruto do slug.
  3. Em `FleetTag` (Histórico), mesma lógica: `core-pending` deve aparecer como
     *"Em leilão"* com ícone âmbar, não como o slug cru.
  4. Quando o WebSocket ou o polling atualizar `delegatedToService` para o nome
     real do parceiro, o badge/tag deve transicionar suavemente para o nome.
- **Critério de aceite:** nenhum slug `'core-pending'` aparece cru na UI; o badge
  exibe estado de loading; ao resolver, transiciona para o nome do parceiro.
- **Dependências:** C-30, C-31 (para ter o contexto do flow completo durante o teste).

---

### C-33 — Adicionar endpoint de audit ao `FE §11` (atualizar spec)

- **Origem:** `FE §11` (tabela de endpoints — não lista `GET /api/federation/rides/:uuid/audit`).
- **Problema:** o endpoint existe no backend desde o PR #10, mas não foi adicionado
  à tabela de endpoints da FRONTEND_SPEC. Isso deixa a spec desatualizada.
- **Passos:**
  1. Em `FRONTEND_SPEC.md §11`, adicionar:
     ```
     | GET | `/api/federation/rides/:uuid/audit` | Log causal federado (Core + local) para corridas delegadas (`getRideCausalAudit`) — GAP-4 |
     ```
  2. Atualizar o critério de aceite do `FE §14` para incluir:
     `[ ] Log causal federado exibe eventos de múltiplos serviços na LamportTimeline`.
- **Critério de aceite:** spec atualizada; nenhum endpoint documentado faltando.
- **Dependências:** C-30.

---

## Fase 4 — Documentação técnica (P2)

> Tasks que não bloqueiam código mas são exigidas para a entrega documental e
> para demonstrar maturidade do projeto na arguição.

---

### C-40 — Documentar thresholds de overflow em `decisions.md`

- **Origem:** `IMP §15.2` item M10.
- **Problema:** `maxPendingRides = 5` e `degradedAverageLatencyMs = 1000` estão em
  `packages/config/src/index.ts` como constantes, mas nunca foram justificados em
  ata ou documento de decisão. Em arguição, um avaliador pode perguntar "por que 5?"
  e a equipe não tem resposta registrada.
- **O que documentar em `docs/decisions.md`:**
  - Por que `maxPendingRides = 5`: threshold conservador que garante baixa latência
    percebida (fila rasa); em sistema real seria configurado por capacidade de frota,
    mas para a demo simula saturação rapidamente (facilitando a ativação do overflow).
  - Por que `degradedAverageLatencyMs = 1000`: 1s de latência média é o limite
    perceptível pelo usuário; acima disso o serviço não consegue atender corridas
    em tempo útil e deve delegar.
  - Referência à política de overflow (`overflow-policy.ts`) e aos três critérios
    (drivers=0, fila≥threshold, latência≥threshold).
- **Critério de aceite:** entrada nova em `docs/decisions.md` com os valores e
  racional dos thresholds.
- **Dependências:** nenhuma.

---

### C-41 — Definir estratégia de deploy (ou documentar justificativa de ausência)

- **Origem:** `IMP §15.2` item M11 · `IMP §11` ("Deploy automatizado: PENDING").
- **Problema:** o CI existe e é verde, mas o job de deploy automático nunca foi
  definido. O `IMPLEMENTATION_SPEC §4 Semana 5` lista "Deploy automático na branch
  principal" como `PENDING` há semanas. Para a entrega, é necessário ou implementar
  o deploy ou documentar formalmente a decisão de não implementá-lo com justificativa.
- **Duas opções (escolher uma):**
  - **Opção A — Implementar deploy básico:** adicionar job no CI que publica a
    imagem Docker no GitHub Container Registry (`ghcr.io`) a cada push na `main`.
    O Compose do Core pode então usar `image: ghcr.io/...` em vez de `build:`.
  - **Opção B — Documentar ausência formalmente:** adicionar decisão em
    `docs/decisions.md`: "Deploy automático está fora do escopo desta entrega
    acadêmica. O ambiente de avaliação é provisionado manualmente via
    `docker compose up` conforme o `docs/runbook.md`. A decisão foi tomada porque
    [razão]."
- **Critério de aceite:** uma das duas opções está implementada e documentada;
  o item `PENDING` em `IMP §11` é atualizado para `DONE` ou `OUT_OF_SCOPE`.
- **Dependências:** nenhuma.

---

### C-42 — Preparar roteiro e materiais para a apresentação (Semana 7)

- **Origem:** `IMP §4` Semana 7 (todos os itens `PENDING`): demo cenário feliz,
  demo delegação, demo de falha, dashboards ao vivo, CONTRIBUTIONS.md e peer review.
- **Problema:** a Semana 7 é a apresentação — sem roteiro escrito, dados seed e
  script de injeção de falha, a demo será improvisada e pode falhar ao vivo.
  O avaliador injeta falhas; se a equipe não tiver um script pronto, a recuperação
  ficará desorganizada.
- **Entregáveis desta task:**

  **a) Roteiro de demo escrito** (`docs/demo-script.md`):
  - Cenário 1 — Cenário feliz: criar motorista → solicitar corrida → confirmar/iniciar/concluir →
    mostrar timeline de Lamport e painel de observabilidade.
  - Cenário 2 — Delegação: zerar motoristas via FleetTable → solicitar corrida →
    observar `DELEGATED_OUT` → api-b vence → corrida concluída → mostrar audit cross-service.
  - Cenário 3 — Falha e recuperação: derrubar o Core (`docker stop ridefleet-core`) →
    observar breaker abrindo → corridas compensadas como `FAILED` → subir o Core →
    observar breaker fechando e retomada.
  - Para cada cenário: sequência de passos, comandos exatos, o que mostrar no
    Grafana/Prometheus, tempo estimado.

  **b) Script de seed** (`scripts/demo-seed.sh` ou endpoint de dev):
  - Criar 2-3 motoristas com nomes e placas predefinidos.
  - Criar 1 passageiro de teste.
  - Garantir que o estado inicial está limpo (sem corridas em andamento).

  **c) Script de injeção de falha** (`scripts/demo-chaos.sh`):
  - `docker stop ridefleet-core` / `docker start ridefleet-core` com mensagens claras.
  - Opcionalmente: zerar todos os motoristas de uma só vez via API.

  **d) Checklist de dashboards ao vivo** no roteiro:
  - Grafana em `:3001` com o dashboard de visão geral aberto.
  - Prometheus em `:9091` com a query `ridefleet_core_breaker_state`.
  - Painel de Federação do RideBridge aberto na tela `/federacao`.

- **Critério de aceite:** `docs/demo-script.md` existe com os 3 cenários e os
  comandos exatos; `scripts/demo-seed.sh` executa sem erro e popula o banco;
  `scripts/demo-chaos.sh` executa sem erro.
- **Dependências:** C-00 (Core sem bundle), C-31 (audit cross-service visível na demo),
  C-42 é a última task.

---

## Apêndice A — Itens fora de escopo desta spec (decisão mantida)

Os seguintes itens foram analisados e **decididos como fora de escopo** desta
fase de correção. Estão documentados aqui para que não sejam reabertos sem
decisão explícita da equipe.

| Item | Decisão | Justificativa |
|------|---------|---------------|
| **GAP-5** — Proposta de leilão calculada (ETA/preço reais) | Fora de escopo | Calcular ETA/preço real é funcionalidade de produto (motor de precificação). A proposta fixa `eta=300/price=25` não viola conformidade com o Core v0.4.0 e o mock-partner já cobre os cenários de variação de leilão. Reabrir quando houver motor de precificação. |
| **GAP-2** — Polling ilimitado para corridas com conclusão tardia | Fora de escopo | Corridas concluídas muito depois da janela de polling (10 tentativas × 1,5s = 15s) não são capturadas. A solução completa (assinar `ride_status_changed` no RabbitMQ do Core ou persistir `coreRideUuid` + poller recorrente) é decisão de arquitetura que excede o escopo desta entrega. Documentado como limitação conhecida. |
| **WS via LB** — Sticky session no Nginx | Fora de escopo | O WebSocket conecta direto à instância `:3000`. Configurar `ip_hash` no Nginx para suportar WS pelo LB é melhoria de infra sem impacto na nota. |
| **GPS real do motorista** | Fora de escopo | Movimento `[SIM]` é decisão intencional (§6.2 / F3). Backend não emite posição GPS real. |
| **Propostas/vencedor do leilão** | `BLOCKED_BY_CORE` | Visão global do Core não está disponível para o nosso nó. Slot fantasma na UI é a representação honesta. |
| **LocksTable real** | `BLOCKED_BY_CORE` | Core não expõe list/read de locks. Permanece `[SIM]`. |
| **Deploy automático** | Depende de C-41 | Ver C-41 — deve ser decidido (implementar ou documentar ausência). |

---

## Apêndice B — Mapa de dependências

```
C-00 (remover bundle)
C-01 (CONTRIBUTIONS)                ← independente
C-02 (corrigir spec)                ← independente
C-03 (padronizar idioma)            ← independente
      │
      └─► C-10 (testes RidesService)
              │
              ├─► C-11 (remover as any)
              ├─► C-12 (testes BullMQ)
              └─► C-13 (driver OFFLINE)
                      │
                      └─► C-20 (db:migrate)
                              │
                              ├─► C-21 (prettier CI)
                              ├─► C-22 (correlation_id)
                              └─► C-23 (health DOWN)
                                      │
                                      └─► C-30 (api.ts audit)
                                              │
                                              ├─► C-31 (LamportTimeline)
                                              ├─► C-32 (DelegationBadge core-pending)
                                              └─► C-33 (spec update)
                                                      │
                                                      └─► C-40 (decisions thresholds)
                                                          C-41 (deploy decision)
                                                          C-42 (roteiro demo)
```

> Tasks da mesma linha são **paralelizáveis** (sem dependência entre si).
> Tasks abaixo de outra dependem do resultado da de cima.

---

## Referências

- `docs/specs/IMPLEMENTATION_SPEC.md` — fonte de estado do back-end e infra.
- `docs/specs/FRONTEND_SPEC.md` — fonte de estado do front-end.
- `docs/specs/CORE_INTEGRATION_TEST_SPEC.md` — testes de integração e achados firsthand.
- `docs/specs/PROJECT_SPEC.md` — requisitos oficiais da disciplina.
- `docs/decisions.md` — decisões arquiteturais.
- `docs/runbook.md` — como subir o ambiente localmente.
