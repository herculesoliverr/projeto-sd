# CHECKPOINT_TEMPLATE — Modelo de checkpoint RideFleet

> Copie o bloco abaixo para a Seção 13 de [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md) sempre que terminar uma feature, integração, decisão arquitetural relevante ou ao fim de cada semana do cronograma do cliente.
>
> Mantenha checkpoints em ordem **cronológica decrescente** (mais recente no topo).
>
> Regras:
>
> - Não invente status. Se algo não foi testado, escreva `NOT_TESTED`; se está parcial, `PARTIAL`; se não se aplica, `N/A`.
> - Sempre citar caminhos de arquivo no formato `apps/api/src/.../arquivo.ts:linha` quando possível.
> - Toda decisão nova deve **também** entrar na Seção 6 de `IMPLEMENTATION_SPEC.md` (não apenas aqui).
> - Toda pendência nova deve **também** entrar na Seção 15 de `IMPLEMENTATION_SPEC.md` com critério de aceite.
> - Se este checkpoint fecha pendências, listá-las explicitamente em `Pendências fechadas`.

---

## Checkpoint NNN — <Título curto e descritivo>

- **Número do checkpoint:** NNN (sequencial, manter 3 dígitos: 001, 002, …)
- **Data:** AAAA-MM-DD
- **Semana do cronograma:** Semana N (DD/MM – DD/MM) — referência ao `docs/client.md`
- **Responsável principal:** <Nome do membro> (`role`)
- **Co-responsáveis:** <opcional>
- **Feature ou ajuste:** <frase de 1 linha — o que foi feito>

### Contexto

<Por que esse trabalho existe agora; o que motivou; qual problema/oportunidade resolve.>

### Requisitos relacionados

- Mecanismo de SD: <REQ 1 / REQ 2 / REQ 3 / REQ 4 / REQ 5 / N/A>
- Requisitos transversais: <T1 Observabilidade / T2 CI-CD / T3 Interop / T4 Resiliência / T5 Front / T6 Doc / T7 Container / N/A>
- Semana do cronograma do cliente: <referência cruzada com Seção 4 de `IMPLEMENTATION_SPEC.md`>

### Arquivos alterados

| Arquivo                 | Tipo                   | Resumo        |
| ----------------------- | ---------------------- | ------------- |
| `caminho/do/arquivo.ts` | added/modified/deleted | <o que mudou> |
| …                       | …                      | …             |

### Decisões tomadas

> Replicar cada decisão também na Seção 6 do `IMPLEMENTATION_SPEC.md` (mesma redação).

| Decisão | Justificativa | Impacto                | Risco                   | Status                            |
| ------- | ------------- | ---------------------- | ----------------------- | --------------------------------- |
| <texto> | <por quê>     | <consequência prática> | <o que pode dar errado> | DONE / PARTIAL / NEEDS_VALIDATION |

### Como testar

> Passos exatos, reproduzíveis em ambiente local, para um humano (ou IA) validar o que foi feito.

```bash
# Exemplo:
pnpm install
docker compose -f infra/compose/docker-compose.yml up -d postgres redis
pnpm --filter @ridefleet/api db:push
pnpm dev
# Em outra aba:
curl -X POST http://localhost:3000/api/passengers -H 'Content-Type: application/json' -d '{"name":"X"}'
# ... etc.
```

### Resultado dos testes

- **Testes unitários (`pnpm test`):** PASS / FAIL — <link/log se relevante>
- **Typecheck (`pnpm typecheck`):** PASS / FAIL
- **Lint (`pnpm lint`):** PASS / FAIL / NOT_RUN
- **Verificação manual:** PASS / FAIL / N/A — <descrever>
- **Testes de contrato Core:** PASS / FAIL / BLOCKED_BY_CORE / N/A

### Impacto

#### No Core

<Algo precisa que o Core saiba/aprove/integre? Marcar `BLOCKED_BY_CORE` quando aplicável. Se nada muda do lado do Core, escrever `Nenhum`.>

#### No front-end

<Quebra contrato com o web? Exige mudança na UI? Se sim, qual e quem faz. Se nada muda, escrever `Nenhum`.>

#### No back-end

<Quebra contrato HTTP/WS público? Exige migration Prisma? Muda env vars? Lista exata.>

#### Na observabilidade

<Novas métricas? Novos logs? Novos endpoints `/health|/metrics`? Quais nomes? Quais dashboards Grafana ficam afetados (se houver)?>

### Pendências fechadas

> Quais itens da Seção 15 do `IMPLEMENTATION_SPEC.md` foram resolvidos por este checkpoint?

- [x] H<N> — <descrição curta>
- [ ] (nenhuma)

### Pendências novas

> Lista que **também** será inserida na Seção 15 do `IMPLEMENTATION_SPEC.md` na prioridade correta.

| ID     | Descrição | Prioridade                           | Responsável sugerido | Critério de aceite    |
| ------ | --------- | ------------------------------------ | -------------------- | --------------------- |
| novo-N | <texto>   | Alta/Média/Baixa/Bloqueado_pelo_Core | <Nome>               | <condição mensurável> |

### Riscos abertos / atenção

<Riscos que este checkpoint introduziu, expôs ou não fechou. Inclui débitos técnicos conscientes (ex.: "feito sem teste por urgência"). Se vazio, escrever `Nenhum`.>

### Próximo passo

<Frase de 1–2 linhas dizendo o que deveria vir a seguir. Idealmente liga ao próximo checkpoint planejado.>

### Notas para sessões futuras (IA/colaboradores)

<Qualquer dica de "se você for retomar daqui, leia X antes" ou "atenção: Y parece bug mas é por motivo Z". Útil para Claude/Copilot em sessões futuras.>

---

<!--
INSTRUÇÕES PARA CLAUDE/IA:
Ao criar um novo checkpoint:
1. Substitua NNN pelo próximo número sequencial (consulte o último em IMPLEMENTATION_SPEC.md §13).
2. Confirme branch atual e último commit via `git log -1` e referencie aqui.
3. Cite arquivos com caminhos relativos a partir da raiz do repositório (não a partir de docs/).
4. NÃO marque algo como DONE sem evidência (teste passando, output verificado, ou commit/arquivo apontável).
5. Ao terminar, REPLICAR as decisões e pendências também nas Seções 6 e 15 do IMPLEMENTATION_SPEC.md.
-->
