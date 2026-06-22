# Handoff — RideBridge / feat/correction-spec

> Data: 2026-06-20  
> Branch ativa: `feat/correction-spec`  
> Último commit: `3beb027` — "feat: implementa correções finais FINAL_CORRECTIONS_SPEC (C-BE-01..C-DEMO-03)"  
> Deadline: Semana 7 / **02/07/2026**

---

## Estado atual

A sessão anterior implementou **22 dos 24 itens** do `docs/specs/FINAL_CORRECTIONS_SPEC.md`.
Antes de continuar, leia os dois arquivos abaixo para ter o contexto completo:

1. `docs/specs/FINAL_CORRECTIONS_SPEC.md` — spec executável com todos os itens, critérios de aceite e dependências
2. `docs/specs/FINAL_CORRECTIONS_SPEC.md` §10 — checklist de aceite final (marque o que já está feito)

O que **já foi feito** (não reimplementar):

| Item       | Status                                                            |
| ---------- | ----------------------------------------------------------------- |
| C-BE-01    | ✅ 20 testes unitários RidesService (spec.ts expandido)           |
| C-BE-02    | ✅ /health retorna 503 + DOWN quando banco falha                  |
| C-BE-04    | ✅ prettier --check no CI                                         |
| C-BE-06    | ✅ ETA haversine para corridas delegadas de entrada               |
| C-BE-07    | ✅ Toggle Offline/Em corrida no DriverRow; label "Encerrar turno" |
| C-BE-08    | ✅ Motor de preço no leilão (R$5 + R$2,50/km)                     |
| C-FE-01    | ✅ CausalAuditPanel no painel da Federação                        |
| C-OBS-01   | ✅ correlation_id global via AsyncLocalStorage + middleware       |
| C-DOC-01   | ✅ CORE_INTEGRATION_TEST_SPEC — breaker corrigido para 3 falhas   |
| C-DOC-02   | ✅ IMPLEMENTATION_SPEC atualizada para Mapbox GL                  |
| C-DOC-03   | ✅ Thresholds documentados em decisions.md                        |
| C-DOC-04   | ✅ architecture.md traduzido para PT-BR                           |
| C-DOC-04-A | ✅ Grafana renomeado para "RideBridge — Observabilidade"          |
| C-DEMO-01  | ✅ CONTRIBUTIONS.md preenchido                                    |
| C-DEMO-02  | ✅ docs/demo-script.md + scripts/seed-demo.mjs                    |
| C-DEMO-03  | ✅ scripts/inject-fault.sh                                        |
| C-DEMO-04  | ✅ Justificativa formal de deploy em decisions.md                 |

---

## Próximas tasks — por prioridade

### P0 — Fazer PRIMEIRO (bloqueiam entrega)

#### C-OPS-01 — Commit e merge de `feat/pente-fino-UI` (**Responsável: Julio Cezar**)

A branch `feat/pente-fino-UI` contém o trabalho completo de pente-fino visual e migração Mapbox GL, mas **os arquivos nunca foram commitados**. Sem esse merge, o frontend na `main` está desatualizado.

```bash
git checkout feat/pente-fino-UI
git status   # verificar arquivos novos e modificados
# Arquivos esperados: markers.tsx, RideStatusHero.tsx, format.ts,
#   geocode.ts, osrm.ts, useScrollFade.ts, Showcase.tsx
# Remoções esperadas: EtaPill.tsx, SegTabs.tsx, markers.ts
git add <arquivos seletivamente>
git commit -m "feat(web): pente-fino UI — Mapbox GL, RideStatusHero, formato e geocoding"
# Abrir PR para main e mergear
```

**Critério de aceite:** `git log main` mostra os arquivos da Fase 4/5 do frontend; `feat/pente-fino-UI` mergeada.

---

#### C-OPS-02 — Remover `core-infra/app/` do repositório (**Responsável: Arthur Neto / Luiz Davi**)

O diretório `core-infra/app/` tem o código-fonte bundlado do Core — não deve existir no repo.

Passos:

1. Verificar `.github/workflows/integration.yml` — o job usa `core-infra/app/` para buildar a imagem do Core.
2. Substituir o build local por `image:` de registro pré-existente OU por `git clone` via `CORE_REPO_TOKEN` (secret no GitHub).
3. `git rm -r core-infra/app/`
4. Testar: `docker compose -f infra/compose/docker-compose.integration.yml config` continua válido.
5. Em `docs/runbook.md`, documentar:
   - que o secret `CORE_REPO_TOKEN` precisa existir em Settings → Secrets → Actions
   - que `fed-auction-22` roda manualmente: `pnpm --filter @ridefleet/api test:integration -- fed-auction-22`

**Critério de aceite:** `core-infra/app/` ausente na `main`; job de integração ainda verde.

---

### P2 — Alto valor antes da apresentação

#### C-BE-05 — Scheduler de desfechos tardios de corridas delegadas (**Responsável: Hercules / Arthur**)

O fix do GAP-2 já faz polling de ~15s. Para desfechos tardios (Core demora mais que a janela), o desfecho nunca é capturado.

Implementação (Opção A — sem RabbitMQ):

1. Adicionar campo `coreRideUuid String? @unique` ao model `Ride` em `apps/api/prisma/schema.prisma`.
2. Em `OutboundRideProcessor.processOutboundRide`, após `requestAuction` retornar, persistir `ride.coreRideUuid` via `prisma.ride.update`.
3. Criar `apps/api/src/modules/rides/outbound-outcome.scheduler.ts` com `@Cron('*/30 * * * * *')` que busca rides `DELEGATED_OUT` com `coreRideUuid != null` e chama `processOutboundOutcome`.
4. Rodar `prisma db push` (ou migration se C-DOC-05 já foi feito).
5. Adicionar testes: scheduler encontra ride pendente → chama `getRideStatus` → atualiza desfecho.

**Critério de aceite:** campo `coreRideUuid` visível no banco; desfecho atualizado mesmo além dos 15s do job.

---

### P3 — Qualidade (fazer se sobrar tempo)

#### C-BE-03 — Remover `as any` em `rides.service.ts` (**Responsável: Hercules**)

```bash
grep -n "as any" apps/api/src/modules/rides/rides.service.ts
```

Substituir cada `as any` pelo tipo Prisma correto (`Prisma.RideCreateInput`, `Prisma.RideUpdateInput`).
Validar: `pnpm --filter @ridefleet/api typecheck` → zero erros.

#### C-DOC-05 — Migrar `db:push` para `db:migrate` versionado (**Responsável: Hercules**)

```bash
# Com banco em estado limpo:
npx prisma migrate dev --name init
# Se C-BE-05 foi feito:
npx prisma migrate dev --name add-core-ride-uuid
# Atualizar CI e docker-compose para usar migrate deploy
```

---

## Verificação final antes da apresentação

Após completar as tasks acima, rodar localmente:

```bash
# 1. CI local
pnpm install && pnpm lint && pnpm test && pnpm typecheck

# 2. Subir ambiente
docker compose -f infra/compose/docker-compose.yml up -d
pnpm --filter @ridefleet/api db:push

# 3. Seed
node scripts/seed-demo.mjs

# 4. Testar os 3 cenários do demo-script
# docs/demo-script.md — Cenário A (local), B (delegação), C (falha+breaker)

# 5. Verificar health
curl http://localhost:3000/health | jq
```

Checklist §10 do `FINAL_CORRECTIONS_SPEC.md` deve estar **100% preenchido** antes da apresentação.

---

## Arquivos de referência

| Arquivo                                | Para que serve                                                |
| -------------------------------------- | ------------------------------------------------------------- |
| `docs/specs/FINAL_CORRECTIONS_SPEC.md` | Spec executável com todos os itens                            |
| `docs/demo-script.md`                  | Roteiro dos 3 cenários da apresentação                        |
| `docs/decisions.md`                    | Decisões arquiteturais (incluindo justificativas de arguição) |
| `docs/CONTRIBUTIONS.md`                | Peer review — preencher antes da entrega                      |
| `scripts/seed-demo.mjs`                | Seed de motoristas + passageiro                               |
| `scripts/inject-fault.sh`              | Injeção de falhas ao vivo                                     |
