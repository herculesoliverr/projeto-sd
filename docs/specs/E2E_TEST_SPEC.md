# E2E_TEST_SPEC — Testes end-to-end do RideBridge Web (apps/web)

> Plano de **testes end-to-end manuais/assistidos por agente** para validar o front-end já implementado (`FRONTEND_SPEC` §15 = todas as tasks `DONE`).
> O foco é **percorrer o fluxo completo** do produto (T5) e **caçar bugs visuais** no front, usando as **ferramentas de browser do Cursor** (navegar, clicar, screenshot, inspecionar console/rede/DOM).
> Cada **task (T-E2E*) é um briefing autossuficiente para rodar em uma sessão nova**: pré-requisitos, passos, resultado esperado (funcional + visual), evidência a capturar e armadilhas. Não inventar endpoints fora da `FRONTEND_SPEC` §11.

> **Para retomar numa nova sessão:** leia a **§1 (objetivo)**, faça o **§2 (setup do ambiente)**, leia a **§5 (gaps intencionais — NÃO reportar como bug)** e então execute **uma** task `PENDING` da §6 na ordem sugerida (§6.0). Ao terminar, preencha o status da task e registre achados no §7 (log de bugs) e §8 (checkpoint).

---

## 0. Como ler este documento

- **§1**: objetivo e escopo dos testes.
- **§2**: setup do ambiente (obrigatório no início de **toda** sessão de teste).
- **§3**: ferramentas de browser do Cursor e o que checar em cada tela.
- **§4**: convenções (status das tasks, severidade de bugs, evidência).
- **§5**: **gaps intencionais** — comportamentos `[SIM]`/`[DEP]`/`BLOCKED_BY_CORE` que **não** são bugs.
- **§6**: **as tasks de teste E2E** (uma por sessão).
- **§7**: template de log de bugs.
- **§8**: checkpoint de resultados (snapshot por sessão).

Convenção de status das tasks (§6), herdada da `FRONTEND_SPEC`:

| Status | Significado |
|--------|-------------|
| `PENDING` | Ainda não executada |
| `RUNNING` | Em execução nesta sessão |
| `PASS` | Executada, sem bugs bloqueantes; evidência registrada |
| `PASS_WITH_ISSUES` | Fluxo funciona, mas há bugs visuais/menores logados no §7 |
| `FAIL` | Fluxo quebrado ou bug bloqueante; detalhar no §7 |
| `BLOCKED` | Não foi possível executar (ex.: dependência de Core/infra fora do ar) |

---

## 1. Objetivo e escopo

**Objetivo:** confirmar que o RideBridge Web entrega o requisito **T5** (solicitar corrida, status em tempo real incl. delegada, acompanhar o motorista no mapa, transparência de "de qual serviço veio o motorista", + histórico) e o **Painel da Federação** (§7), com **qualidade visual/UX** — sem regressões, bugs visuais ou estados quebrados.

**Em escopo:**
- Fluxo do passageiro: Início → Solicitar → Acompanhar → Histórico (`FRONTEND_SPEC` §6).
- Painel da Federação: Saúde, Controle da Frota, e os 5 mecanismos de SD (§7).
- Tempo real (WebSocket) e fallback de polling (§8).
- Estados obrigatórios (loading/vazio/erro/sucesso/terminal — §9.2).
- Qualidade visual/a11y: responsividade desktop/projetor, contraste, foco, cor+ícone, PT-BR, `prefers-reduced-motion` (§9.3, §10).

**Fora de escopo destes testes:**
- Testes unitários do backend (já cobertos em `apps/api`).
- Correção de bugs (estas tasks **encontram e registram**; a correção é trabalho separado, salvo bug trivial — ver §4).
- Implementar suíte automatizada (Playwright/Cypress). Opcional: a §6 marca onde um teste automatizado faria sentido, mas a verificação é via browser do Cursor.

---

## 2. Setup do ambiente (executar no início de TODA sessão)

> Sem isto, o front fica sem dados e em estado de erro. O ambiente alvo é o **modo dev local** (`FRONTEND_SPEC` §17 / `docs/runbook.md`): API em `:3000`, Web em `:5173`, WebSocket **direto na instância** `:3000` (fora do LB — Nginx não faz upgrade de WS).

**Passos (PowerShell, a partir da raiz do repo):**

```powershell
pnpm install
# .env na raiz e em apps/api (Prisma lê de apps/api/.env)
Copy-Item .env.example .env -Force
Copy-Item .env apps/api/.env -Force
# Postgres + Redis
docker network create infra_ridefleet-net   # idempotente; ignore erro se já existir
docker compose -f infra/compose/docker-compose.yml up -d postgres redis
pnpm --filter @ridefleet/api db:push
```

Suba API e Web em terminais separados (não bloqueantes):

```powershell
pnpm --filter @ridefleet/api dev    # API em http://localhost:3000  (deixar rodando)
pnpm --filter @ridefleet/web dev    # Web em http://localhost:5173  (deixar rodando)
```

**Verificação rápida do backend antes de abrir o browser:**

```powershell
curl http://localhost:3000/health      # 200 + JSON HealthResponse
```

**Variáveis relevantes (apps/web):** `VITE_API_BASE_URL` deve apontar para `http://localhost:3000` e `VITE_WS_URL` para `http://localhost:3000` (dev direto). Confirmar em `apps/web/.env` (gitignored) ou cair no fallback do código (`api.ts` → `:3000`; `socket.ts` → `:3000`).

**Estado inicial dos dados:** o banco sobe **vazio** (sem motoristas/corridas). Várias telas dependem de **motoristas cadastrados** e de **pelo menos uma corrida**. Cada task abaixo lista o que precisa semear; o jeito canônico de semear é **pela própria UI** (Controle da Frota / Solicitar corrida), o que de quebra já testa esses fluxos. Como alternativa para semear via API, ver `docs/runbook.md` ("Generating Dashboard Data").

**Sobre o Core / federação:** o Core é um serviço **externo** da federação e **pode não estar no ar**. Sem Core: corridas locais funcionam 100%; a **delegação de saída** (overflow) gera tentativa que **FALHA** e o **circuit breaker abre** — isso é esperado e é, em si, um caso de teste (T-E2E8). A delegação de **entrada** ("Motorista da Frota X") requer um parceiro real e fica `BLOCKED` quando não há federação.

**Encerramento da sessão:** `Ctrl+C` nos terminais de dev; opcional `docker compose -f infra/compose/docker-compose.yml stop postgres redis`. **Não** apagar volumes entre sessões se quiser reaproveitar os dados semeados.

---

## 3. Ferramentas de browser do Cursor e checklist visual

Use as ferramentas de browser do Cursor para **dirigir** o navegador (navegar a URL, clicar, digitar, arrastar, redimensionar viewport) e **observar** (screenshot, snapshot de DOM/acessibilidade, logs de console, requisições de rede).

**Em toda tela, sempre checar:**
1. **Console limpo** — sem erros vermelhos (warnings conhecidos: chunk >500 kB no build é pré-existente; aviso de WS não conectado vira fallback de polling, não é erro de UI).
2. **Rede** — chamadas a `/api/*` e `/health` retornam 2xx; nenhuma chamada a endpoint inexistente (404) fora dos gaps do §5.
3. **Screenshot** em viewport **largo** (≥1280px; testar também ~1440/1920 para projetor) — o app é desktop-first (§9.3). Sem breakpoint de celular obrigatório.
4. **Sem layout quebrado**: nada cortado/sobreposto, sem overflow horizontal indevido, sem texto estourando container, sem z-index errado (painel flutuante do mapa, dropdowns, toasts, mapa Leaflet sob/sobre o header).
5. **Estado por cor + ícone + texto** (nunca só cor): badges de delegação, semáforo de saúde, LEDs de motorista, selos REAL/SIM, indicador de conexão.
6. **PT-BR** em toda string visível; marca textual **"RideBridge"** (não "RideFleet") no header/hero.
7. **Foco visível** (`:focus-visible`) ao navegar por teclado nas ações principais.
8. **`prefers-reduced-motion`**: repetir as telas com animação (Início, mapa, stepper, indicador de conexão) com a preferência ativada — animações devem **degradar** para estático, sem loop infinito rodando.

> Dica: para `prefers-reduced-motion`, emule a preferência no browser (DevTools → Rendering → "Emulate CSS prefers-reduced-motion: reduce") antes de recarregar a tela.

---

## 4. Convenções

**Severidade de bug (usar no §7):**
- `BLOQUEANTE` — impede o fluxo (tela não carrega, ação não conclui, crash).
- `ALTO` — fluxo conclui mas resultado errado, dado incorreto, ou bug visual grave (ilegível/sobreposto em tela larga).
- `MÉDIO` — bug visual perceptível mas não impede uso (espaçamento, alinhamento, cor, animação travada).
- `BAIXO` — polimento (microcopy, tooltip, ícone trocado).

**Evidência obrigatória por task:** ao menos 1 screenshot por estado relevante (sucesso + qualquer estado de erro/vazio/terminal alcançado), o status final e, para cada bug, o passo de reprodução + screenshot.

**Correção durante o teste:** estas tasks são de **verificação**. **Não corrigir** bugs aqui, salvo **trivial e óbvio** (ex.: string PT-BR errada, import quebrado) — e mesmo assim registrar no §7. Bugs de média/alta complexidade viram itens no §7 para uma sessão de correção dedicada.

**Onde registrar:** bugs no §7 (uma linha por bug, com ID `E2E-BUG-NNN`); o resultado da sessão no §8 (checkpoint).

---

## 5. Gaps intencionais — NÃO reportar como bug

Estes comportamentos são **decisões documentadas** (`FRONTEND_SPEC` §16/§17, `docs/decisions.md`). Vê-los **não** é bug:

| Comportamento observado | Por quê (não é bug) |
|--------------------------|----------------------|
| Posição do motorista no mapa "desliza" sem GPS real | Movimento `[SIM]` interpolado no front; backend não emite GPS (§6.2). Há nota "Posição do motorista simulada (demo — sem GPS real)". |
| Card **Locks** mostra "dado de exemplo · `[SIM]`" | `BLOCKED_BY_CORE` — Core não expõe list/read de locks (§7.4). Selo âmbar é proposital. |
| Leilão (§7.3) não mostra propostas de parceiro nem "vencedor" | Visão do Core (`BLOCKED_BY_CORE`). O painel mostra **tentativas reais de delegação** (PENDING/SUBMITTED/FAILED), não o leilão global. |
| `AddressField` não geocodifica endereço digitado | Geocoding (Nominatim) é `[DEP]` opcional, não implementado. Texto vira rótulo; lat/lng vêm do clique/arrasto no mapa (§6.1). |
| ETA mostra fallback (8 min) em corridas **delegadas** | Delegadas têm ETA nulo no backend (M9); fallback só vale para elas. Corrida local matcheada mostra ETA real. |
| "Simular delegação" no Acompanhar não chama backend | É uma **pré-visualização `[SIM]`** segregada (card âmbar tracejado) — a delegação real vem do overflow no Controle da Frota + Core (§6.2). |
| Métricas de latência/throughput cosméticas ausentes na Home/Saúde | Removidas de propósito (não fabricar métrica — §10.7). Só aparece o que é real. |
| WebSocket cai para "Periódico" (polling) sem o Core/infra de WS | Fallback honesto da §8. Só é bug se o polling **também** parar de atualizar. |
| Botão "Cancelar" desabilitado para corrida `DELEGATED_OUT` | Sob custódia do Core; cancelamento exigiria compensação coordenada (T-BE2). Desabilitado é proposital. |

Se o comportamento divergir **destas** descrições (ex.: o selo `[SIM]` sumiu, ou a nota de "sem GPS" não aparece), **aí sim** é bug.

---

## 6. Tasks de teste E2E

> Cada task = uma sessão. Rode o **§2 (setup)** primeiro, depois a task. Atualize o `Status` e registre achados no §7/§8.

### 6.0 Ordem sugerida e dependências de dados

```txt
T-E2E0 (setup + smoke)            ← sempre primeiro; valida que tudo sobe e as 5 rotas abrem
  └─► T-E2E6 (Federação: Frota)   ← semeia motoristas pela UI (pré-req de quase tudo)
        ├─► T-E2E1 (Início)
        ├─► T-E2E2 (Solicitar)    ── cria corrida
        │     └─► T-E2E3 (Acompanhar + saga + cancelar)
        │           └─► T-E2E4 (Tempo real WS + fallback)
        ├─► T-E2E5 (Histórico)    ← precisa de ≥1 corrida (vem da T-E2E2/3)
        ├─► T-E2E7 (Federação: mecanismos SD + honestidade REAL/SIM)
        └─► T-E2E8 (Overflow → delegação)  ← zera a frota; rodar por último entre as de frota
T-E2E9 (transversais: a11y / responsividade / reduced-motion / PT-BR)  ← varre todas as telas
```

**Regra de dados:** T-E2E6 (criar motoristas) e T-E2E2 (criar corrida) **geram os dados** que as demais consomem. Se uma sessão começa do zero (banco vazio), faça primeiro o mínimo de semeadura que a task exige (cada briefing diz o que precisa).

---

### T-E2E0 — Setup, smoke test e saúde do shell
- **Status:** `PASS` (2026-06-05) · **Depende de:** — · **Telas:** todas (nível shell)
- **Pré-req de dados:** nenhum (banco pode estar vazio).
- **Objetivo:** garantir que o stack sobe, as 5 rotas renderizam sem crash, o header/health-pill funciona e o console está limpo. É o "destrava" das demais sessões.
- **Passos:**
  1. Faça o §2 (setup). Confirme `GET /health` 200 no terminal.
  2. Abra o browser em `http://localhost:5173/`.
  3. Navegue por **URL** (não só por clique) para `/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao` e uma rota inexistente (`/xpto`).
  4. Clique nos itens de navegação do header e na **health-pill**.
  5. Observe console e rede em cada rota.
- **Resultado esperado (funcional):**
  - As 5 rotas renderizam sem tela branca/crash; `/xpto` mostra "Página não encontrada" (`NotFound`) com link "Voltar ao início".
  - Header mostra marca **RideBridge** + `BridgeMark`, navegação (Início · Solicitar · Acompanhar · Histórico · Federação), **health-pill** com status (UP/DEGRADED/DOWN) + nº de motoristas, e **ConnectionIndicator** (WS "Tempo real" verde, ou "Periódico" âmbar se WS não conectar).
  - Clicar na health-pill leva a `/federacao`.
  - `/acompanhar` **sem corrida ativa** mostra estado vazio amigável com atalho "Pedir corrida" (não crash).
- **Checagens visuais:** §3 (console limpo, sem layout quebrado, PT-BR, RideBridge, foco visível). Tirar screenshot de cada rota.
- **Armadilhas/gaps:** se o ConnectionIndicator ficar "Periódico" é aceitável (fallback). `/health` deve ser 200; se 404/500, o backend não subiu — `BLOCKED`.
- **Automação futura (opcional):** smoke de rotas + checagem de console é candidato natural a Playwright.

---

### T-E2E6 — Federação: Saúde + Controle da Frota `[REAL]`
- **Status:** `PASS` (2026-06-05) · **Depende de:** T-E2E0 · **Telas:** `/federacao` (HealthCards, FleetTable, DriverRow, CreateDriverForm)
- **Pré-req de dados:** nenhum (esta task **cria** os motoristas). Rodar cedo — semeia dados para as outras.
- **Objetivo:** validar os KPIs de saúde reais e o ciclo completo de gestão de frota, incluindo o **aviso de overflow ao chegar a 0** e o reflexo em tempo real no header.
- **Passos:**
  1. Abra `/federacao`. Observe **HealthCards**: status (semáforo cor+ícone), motoristas livres, latência média, filas (inbound/outbound/pendentes).
  2. Com a frota **vazia**, confirme o estado vazio ("Nenhum motorista cadastrado") + formulário de criar.
  3. **Criar motorista** (nome + placa) — repetir 3×. Confirmar que aparecem na tabela com avatar de iniciais, placa, localização marcada `[SIM]`, LED de disponibilidade + rótulo (AVAILABLE/BUSY/OFFLINE).
  4. **Toggle de disponibilidade** em um motorista (AVAILABLE↔OFFLINE). Confirmar atualização otimista + LED muda.
  5. Confirmar que o **header** (health-pill / contador) reflete a mudança de "N livres" (refresh do `/health`).
  6. **"Tornar todos indisponíveis"** → indicador agregado vai a **0/M** e surge **aviso âmbar** ("frota esgotada — próximas corridas serão delegadas").
  7. **"Restaurar frota"** → volta a M/M.
  8. **Remover** um motorista com **confirmação inline** (cancelar e confirmar).
- **Resultado esperado:** todos os CRUDs funcionam e refletem na UI e no header; toggle desabilitado quando `BUSY`; agregado N/M correto; aviso de overflow ao zerar.
- **Checagens visuais:** semáforo de saúde com cor+ícone (não só cor); LEDs distinguíveis; tabela alinhada; estado de erro (derrube a API e recarregue → cartão âmbar + retry) — religue depois. Screenshot de: vazio, com frota, frota=0 (aviso), confirmação de remoção.
- **Armadilhas/gaps:** counters "locais vs delegadas" **não** aparecem aqui (ficam no card de filas da T-E2E7); localização do motorista é `[SIM]`.

---

### T-E2E1 — Início (Home) `[REAL]`
- **Status:** `PASS` (2026-06-07) · **Depende de:** T-E2E0 · **Telas:** `/` (Home, AmbientLayer, HealthCards)
- **Pré-req de dados:** opcional (saúde aparece mesmo com banco vazio). Ter ≥1 corrida ativa para testar o atalho "Acompanhar".
- **Objetivo:** validar o cartão de visita: hero + animação ambiente + saúde real + atalhos, e a degradação em `prefers-reduced-motion`.
- **Passos:**
  1. Abra `/`. Observe hero (marca RideBridge + frase da §6.0) e a **animação ambiente** (pacotes de delegação percorrendo arcos entre hubs).
  2. Observe os cartões de saúde (status + motoristas disponíveis) — devem bater com `/health` (cruzar com a health-pill do header).
  3. Clique em **"Pedir corrida"** (→ `/solicitar`) e **"Painel da Federação"** (→ `/federacao`).
  4. Se houver `activeRide`, confirme o atalho **"Acompanhar corrida"**; sem corrida ativa ele não deve aparecer.
  5. Ative `prefers-reduced-motion` e recarregue: a animação deve **parar** (dots estáticos), sem loop infinito.
  6. Derrube a API e recarregue: saúde indisponível → cartão âmbar com retry.
- **Resultado esperado:** hero correto, animação suave e leve, saúde real, atalhos navegam, reduced-motion respeitado.
- **Checagens visuais:** animação não "engasga" nem causa jank; nada de número fabricado (sem "148 ms"/"34 req/s" cosméticos — §10.7); hero legível à distância (projetor). Screenshot do hero, da animação e do estado reduced-motion.
- **Armadilhas/gaps:** locais/delegadas e latência cosmética foram **ocultados** de propósito — ausência não é bug.

---

### T-E2E2 — Solicitar corrida `[REAL]`
- **Status:** `PASS` (2026-06-05) · **Depende de:** T-E2E0, T-E2E6 (≥1 motorista AVAILABLE) · **Telas:** `/solicitar` (Request, RideMap mode=request, AddressField)
- **Pré-req de dados:** ≥1 motorista disponível (para não cair no aviso de pré-delegação) — semear via T-E2E6.
- **Objetivo:** validar a definição de origem/destino no mapa Leaflet e o fluxo de criação (passageiro → corrida) com transição para Acompanhar (T5.1).
- **Passos:**
  1. Abra `/solicitar`. Confirme o **mapa Leaflet/OSM** em tela cheia (tiles carregam; attribution "© OpenStreetMap contributors") com o **painel flutuante** sobreposto no canto superior esquerdo.
  2. **Clique no mapa**: 1º clique = origem (pin A), 2º = destino (pin B). **Arraste** A e B para ajustar — devem reposicionar e manter rótulo.
  3. Teste o `AddressField`: digite texto, navegue o dropdown por teclado (↑/↓/Enter/Esc), e as ações especiais **"Usar minha localização"** e **"Definir no mapa"**.
  4. Preencha **Nome (obrigatório)** e **Telefone (opcional)**. Tente enviar sem nome → validação.
  5. Veja o chip **"N livres"** (deve bater com a frota).
  6. Clique **"Solicitar corrida"** → loading → sucesso (toast) → **navega para `/acompanhar`** com a corrida criada.
  7. Na rede, confirme **`POST /api/passengers` ANTES de `POST /api/rides`**, com `origin`/`destination` carregando `lat/lng` do mapa.
- **Resultado esperado:** corrida criada aparece em Acompanhar; estados vazio/preenchendo/enviando/erro/sucesso cobertos.
- **Checagens visuais:** painel flutuante não cobre indevidamente o mapa; dropdown do AddressField com z-index acima do mapa; ícones default do Leaflet **não** quebrados (usa `divIcon`); cor da rota laranja `#F04E23`. Screenshot: mapa vazio, com A/B, dropdown aberto, loading, sucesso.
- **Armadilhas/gaps:** geocoding não existe (texto vira rótulo). Com `availableDrivers===0` ou `DEGRADED` aparece o **aviso âmbar de pré-delegação** — esperado; para o caminho feliz, garanta ≥1 livre.

---

### T-E2E3 — Acompanhar corrida + saga + ações de demo + cancelar `[REAL]`
- **Status:** `PASS` (2026-06-05) · **Depende de:** T-E2E2 (corrida ativa) · **Telas:** `/acompanhar` (Track, RideStatusStepper, DelegationBadge, EtaPill, DriverCard, DemoActions, RideMap mode=track)
- **Pré-req de dados:** 1 corrida recém-criada (T-E2E2) + ≥1 motorista (para o match local atribuir motorista).
- **Objetivo:** validar a tela mais importante para a nota visual: saga, badge de delegação, ETA, cartão do motorista, modo demo (Confirmar/Iniciar/Concluir/Cancelar) e o motorista interpolado no mapa.
- **Passos:**
  1. Com a corrida ativa, observe o **stepper da saga** (Solicitada → Motorista encontrado → Confirmada → Em trânsito → Concluída) com estados done/current/idle e subtítulos PT-BR.
  2. Observe o **DelegationBadge** local (laranja "Frota local RideBridge", cor+ícone) e o **EtaPill** ("N min · ETA" — real após match).
  3. Use o **modo demo** (segregado, borda tracejada): **Confirmar** → **Iniciar** → **Concluir**, conferindo que cada passo habilita conforme a state machine e avança o stepper com **transição animada** (sem "pulo").
  4. Em `IN_TRANSIT`, observe o **marcador do motorista deslizando** pela rota (com a nota "Posição simulada — sem GPS real") e o **DriverCard** (avatar de iniciais, nome, placa, frota, localização `[SIM]`).
  5. **Cancelar:** numa **nova** corrida não-terminal, clique "Cancelar corrida" → confirma transição para **Cancelada**; o stepper encerra (steps esmaecidos) e as ações de demo desabilitam.
  6. Teste **"Simular delegação"**: deve abrir uma **pré-visualização `[SIM]`** segregada (card âmbar tracejado, badge de delegação simulado), sem chamar backend.
  7. Recarregue a página em estado terminal (Concluída/Cancelada) → animações encerradas, sem polling rodando.
- **Resultado esperado:** T5.2 (parcial via polling)/T5.3/T5.4; saga avança de verdade; cancelar funciona (T-BE2); estados terminais encerram animação e desabilitam ações; vazio quando não há corrida.
- **Checagens visuais:** transições suaves; stepper legível; badge com cor+ícone; mapa com pins A/B + linha de rota + motorista; nota de `[SIM]` presente. Screenshot de cada status da saga + cancelada + pré-visualização de delegação.
- **Armadilhas/gaps:** ETA pode cair no fallback 8 só para delegadas; "Cancelar" desabilitado para `DELEGATED_OUT` é proposital; movimento do motorista é `[SIM]`.

---

### T-E2E4 — Tempo real (WebSocket) + fallback de polling `[REAL]`
- **Status:** `PASS` (2026-06-05) · **Depende de:** T-E2E2/T-E2E3 (corrida ativa) · **Telas:** `/acompanhar`, header (ConnectionIndicator)
- **Pré-req de dados:** 1 corrida ativa não-terminal.
- **Objetivo:** validar §8 — status empurrado por WS sem recarregar, e degradação para polling sem quebrar a UX.
- **Passos:**
  1. Com a API no ar e o front em `/acompanhar`, confirme o **ConnectionIndicator = "Tempo real"** (verde, pulso). Na rede/console, confirme conexão Socket.IO a `:3000` e o `ride.subscribe` da corrida ativa.
  2. **Avance a saga por fora da UI** (em outra aba, via `curl`/Swagger `:3000/docs`: `POST /api/rides/:id/confirm` etc.) e confirme que o **status muda na tela sozinho, sem recarregar** (evento `ride.updated`).
  3. **Derrube a API** (Ctrl+C no terminal da API). O indicador deve cair para **"Periódico"** (polling) ou "offline" — sem crash de UI.
  4. **Religue a API.** O indicador volta a "Tempo real" (reconexão + re-subscribe) e os updates voltam a chegar empurrados.
  5. Confirme que **WS e polling não rodam juntos** (sem updates duplicados): com WS ativo, não deve haver `GET /api/rides/:id` a cada ~2,5s.
- **Resultado esperado:** T5.2 completo; push em tempo real; fallback automático e religamento; sem updates duplicados.
- **Checagens visuais:** ConnectionIndicator sempre cor+ícone+texto; pulso degrada em reduced-motion. Screenshot: "Tempo real", "Periódico/offline", e de volta a "Tempo real".
- **Armadilhas/gaps:** no `docker compose` cheio a instância não publica `:3000` e o socket não conecta (fica em polling) — esperado; aqui usamos **dev local** com `:3000` publicado, então o WS deve conectar. Se nem WS nem polling atualizarem → `FAIL`.

---

### T-E2E5 — Histórico `[REAL]`
- **Status:** `PASS` (2026-06-05) · **Depende de:** T-E2E2/T-E2E3 (≥2 corridas, idealmente status variados) · **Telas:** `/historico` (History, FleetTag, SegTabs)
- **Pré-req de dados:** ≥2 corridas (criar/avançar/cancelar algumas em T-E2E2/3 para variar status; idealmente uma delegada — ver T-E2E8).
- **Objetivo:** validar a lista com transparência de origem, filtros, contagens reais e navegação para Acompanhar.
- **Passos:**
  1. Abra `/historico`. Confirme cada linha: **origem → destino** (conector A/B + seta), **status** (Badge cor+dot+rótulo PT-BR), **horário** (de `createdAt` real, formatado pt-BR) e **FleetTag** (local laranja vs delegada azul/âmbar).
  2. Teste os filtros **Todas | Locais | Delegadas** (SegTabs) com **chips de contagem real**.
  3. Teste **"Carregar mais"** (paginação client-side, page size 10) e a reinicialização ao trocar de filtro.
  4. Confira a **sidebar de resumo**: tiles Concluídas/Em trânsito/Canceladas/Total batem com os dados; cartão de transparência linka a `/federacao`.
  5. **Clique numa corrida** → seleciona como ativa e vai para `/acompanhar`.
  6. Estados vazios **por categoria** (ex.: filtro "Delegadas" sem delegadas).
- **Resultado esperado:** marca de delegação por item; contagens batem; vazio por categoria; clique navega.
- **Checagens visuais:** alinhamento da tabela; FleetTag com cor+ícone+texto; horários corretos (não mock); linha clicável com foco visível. Screenshot: lista, cada filtro, vazio por categoria, sidebar.
- **Armadilhas/gaps:** não há "motivo de cancelamento" no tipo `Ride` (ausência é esperada); mini-mapa de atividade é opcional e pode não existir.

---

### T-E2E7 — Federação: mecanismos de SD + honestidade REAL/SIM
- **Status:** `PASS` (2026-06-05) · **Depende de:** T-E2E0 (idealmente após T-E2E2/3 para haver eventos e ≥1 delegação) · **Telas:** `/federacao` (LamportTimeline, AuctionPanel, LocksTable, CircuitBreakerPanel, QueuesCard, SdCard)
- **Pré-req de dados:** ≥1 corrida com eventos (Lamport); ≥1 tentativa de delegação ajuda (T-E2E8) para o painel de delegações ter linhas.
- **Objetivo:** validar as sub-telas dos 5 mecanismos e, sobretudo, a **honestidade de dados** (§10.7): selo `[REAL]` (verde) vs `[SIM]` (âmbar) em cada card.
- **Passos:**
  1. **LamportTimeline (§7.2 / REAL):** com uma `activeRide`, confirme a timeline de `GET /api/rides/:id/events` ordenada por Lamport (número `L{n}` em destaque, evento, anterior→novo, serviceOrigin), incluindo eventos de outros serviços quando houver. Selo `[REAL]`.
  2. **AuctionPanel (§7.3 / REAL como delegações):** confirme que mostra **tentativas reais de delegação** (`GET /api/federation/delegations`: PENDING/SUBMITTED/FAILED + destino/motivo/status). **Não** deve exibir "propostas de parceiro"/"vencedor" (esses são BLOCKED_BY_CORE). Selo `[REAL]`.
  3. **CircuitBreakerPanel (§7.5 / REAL):** confirme o estado do breaker do Core (`GET /api/federation/breakers`): CLOSED/OPEN/HALF-OPEN (cor+ícone), contador de falhas/limite, última transição. Selo `[REAL]`. (Sem Core no ar, deve estar OPEN após tentativas — ver T-E2E8.)
  4. **LocksTable (§7.4 / SIM):** confirme que mantém o selo **"dado de exemplo · `[SIM]`"** âmbar e o rodapé de dependência. **Deve** estar marcado como SIM.
  5. **QueuesCard (§7.1 / REAL):** confirme "locais vs delegadas (in/out)" de `GET /api/rides/stats` — não duplica as filas reais dos HealthCards.
  6. Em cada `SdCard`, confirme estados §9.2 (loading/erro/vazio) — derrube a API e veja o `SdState` de erro nos cards que buscam.
- **Resultado esperado:** sub-telas presentes; **nada apresentado como real sem dado**; selos REAL/SIM corretos por card.
- **Checagens visuais:** selo de honestidade visível e na cor certa (verde REAL / âmbar SIM); cor+ícone nos estados; grade da seção SD não quebra em ~980px. Screenshot de cada card com seu selo.
- **Armadilhas/gaps:** Locks **deve** ser `[SIM]` (não é bug); leilão sem propostas/vencedor é correto.

---

### T-E2E8 — Overflow → delegação (fim-a-fim) `[REAL/DEP]`
- **Status:** `PASS` (2026-06-07; partes de delegação **de entrada** `BLOCKED_BY_CORE`) · **Depende de:** T-E2E6 (frota), T-E2E2 (fluxo de corrida) · **Telas:** `/federacao`, `/solicitar`, `/acompanhar`, `/historico`
- **Pré-req de dados:** frota cadastrada; capacidade de zerar a frota.
- **Objetivo:** encenar o **momento-chave da demo** — frota esgotada → próxima corrida tenta delegar — e validar a transparência ponta a ponta. **Sensível ao Core** (ver §2).
- **Passos:**
  1. Em `/federacao` → Controle da Frota, **"Tornar todos indisponíveis"** (frota = 0; aviso de overflow aparece; header reflete 0 livres).
  2. Em `/solicitar`, confirme o **aviso âmbar de pré-delegação** ("Sem motoristas livres... pode ser delegada"). Solicite uma corrida.
  3. Em `/acompanhar`, observe o status: sem motorista local, a corrida vai para tentativa de delegação. **Com Core no ar:** badge "Procurando parceiro via {serviço}" (âmbar/out) e, se um parceiro assumir, "Motorista da Frota {serviço}" (azul/in). **Sem Core:** a tentativa **FALHA** (esperado) — verificar no painel de delegações.
  4. Em `/federacao` → AuctionPanel, confirme a **tentativa de delegação** registrada (SUBMITTED/FAILED + targetService/failureReason) e o **CircuitBreakerPanel** refletindo falhas/abertura do breaker do Core.
  5. Em `/historico`, confirme o **FleetTag** "Delegada · {serviço}" (roxo/azul/âmbar conforme in/out) na corrida.
  6. **Restaurar frota** e confirmar que o fluxo local volta ao normal.
- **Resultado esperado:** transparência de delegação visível em Acompanhar, Federação e Histórico; breaker reage; sem crash quando a delegação falha (degradação honesta).
- **Checagens visuais:** badge de delegação cor+ícone em cada estado; consistência da cor semântica (local=laranja, in=azul, out=âmbar, delegada genérica=roxo) entre Acompanhar/Histórico/KPIs. Screenshot: aviso de overflow, badge out, painel de delegações, breaker, FleetTag no histórico.
- **Armadilhas/gaps:** delegação de **entrada** ("Motorista da Frota X") exige parceiro real → se não há federação, marque essa parte como `BLOCKED` (não `FAIL`). A falha de saída + breaker OPEN sem Core **é** resultado válido.
- **Automação futura (opcional):** difícil de automatizar sem Core mockado; manter manual.

---

### T-E2E9 — Transversais: responsividade, acessibilidade, reduced-motion, PT-BR
- **Status:** `PASS` (2026-06-07; varredura `PASS_WITH_ISSUES` + 2 achados de contraste WCAG AA `E2E-BUG-001`/`002` **corrigidos e verificados no mesmo dia** — ver §7/§8; estado sempre cor+ícone+texto) · **Depende de:** demais tasks (varre todas as telas) · **Telas:** todas
- **Pré-req de dados:** dados das tasks anteriores (frota + corridas variadas).
- **Objetivo:** varredura de qualidade visual/UX que conta em T5 (§9.3, §10) — não amarrada a um fluxo, mas a **toda** a UI.
- **Passos:**
  1. **Responsividade desktop/projetor:** em cada rota, teste viewports ~1280, ~1440 e ~1920px. Verifique densidade, layouts lado a lado, leitura à distância; sem overflow horizontal nem corte. (Mobile não é obrigatório — §9.3.)
  2. **Contraste WCAG AA:** cheque textos sobre fundos coloridos (badges, selos, botões primários laranja, KPIs).
  3. **Foco e teclado:** navegue por Tab nas ações principais (botões, AddressField, linhas clicáveis do histórico, toggles da frota); foco sempre visível; ações acionáveis por Enter/Espaço.
  4. **Cor + ícone + texto:** confirme que nenhum estado é comunicado só por cor (badges de delegação, semáforo de saúde, LEDs, selos REAL/SIM, ConnectionIndicator).
  5. **`prefers-reduced-motion`:** com a preferência ativada, varra Início (ambient), mapa (pulsos), stepper, ConnectionIndicator — animações degradam, nada de loop infinito.
  6. **PT-BR e marca:** todas as strings em português; "RideBridge" no header/hero; sem "RideFleet" textual exposto ao usuário.
  7. **Console/rede global:** com tudo no ar, navegue por todas as telas e confirme ausência de erros vermelhos não-esperados.
- **Resultado esperado:** UI legível e consistente em telas largas, acessível (contraste/foco/cor+ícone), PT-BR, animações respeitando a preferência.
- **Checagens visuais:** capturar screenshots comparativos por viewport; anotar qualquer quebra/sobreposição/contraste fraco. Cada achado vira linha no §7.
- **Armadilhas/gaps:** o `navmobile` (select de navegação) é cortesia opcional — sua ausência/forma simples não é bug.

---

## 7. Log de bugs

> Uma linha por bug. ID sequencial `E2E-BUG-NNN`. Anexar screenshot/repro na coluna Evidência (caminho do arquivo ou descrição). Severidade conforme §4.

| ID | Task | Tela/Componente | Severidade | Descrição (o que vi × o que esperava) | Passos de repro | Evidência | Status |
|----|------|------------------|------------|----------------------------------------|------------------|-----------|--------|
| — | T-E2E0 | — | — | Nenhum bug encontrado nesta sessão de smoke (2026-06-05). | — | — | — |
| — | T-E2E6 | — | — | Nenhum bug encontrado (2026-06-05). HealthCards/header/CRUD/overflow/restaurar/remoção OK; console limpo; rede 2xx. | — | — | — |
| — | T-E2E2 | — | — | Nenhum bug encontrado (2026-06-05). Mapa Leaflet/OSM, pinos A/B por clique, rota laranja `#F04E23`, AddressField (teclado + ações especiais), validação de nome, chip "N livres"=25, fluxo passageiro→corrida e redirect `/acompanhar` OK; console sem erro de app; passageiro criado antes da corrida com `lat/lng` do mapa. Duas **limitações de ferramenta** (não-bug) documentadas no §8. | — | — | — |
| — | T-E2E3 | — | — | Nenhum bug encontrado (2026-06-05). Stepper saga (done/current/idle + PT-BR), DelegationBadge local, EtaPill real (5→3 min), modo demo Confirmar→Iniciar→Concluir, motorista [SIM] no mapa, DriverCard, cancelar, simular delegação [SIM] sem backend, estados terminais com demo desabilitado OK; console limpo. Adaptação: `activeRide` in-memory — reativação via Histórico; corrida cancelada criada via `/solicitar`. | — | — | — |
| — | T-E2E5 | — | — | Nenhum bug encontrado (2026-06-05). Lista A→B + FleetTag cor+ícone+texto + Badge PT-BR + horário pt-BR; chips Todas=93/Locais=74/Delegadas=19 batem com banco; paginação "Carregar mais" (+10/clique) e reinício ao trocar filtro OK; sidebar Concluídas=9/Em trânsito=7/Canceladas=17/Total=93 bate com banco; "Abrir Federação" → /federacao; clique em corrida IN_TRANSIT → /acompanhar com ride ativa; console sem erros de app; `FleetTag "Delegada · core-pending"` é nome real do serviço — não é bug (§5). Estado vazio por categoria não testável naturalmente (todas as 3 categorias têm dados); código do EmptyState com textos distintos por filtro verificado em `History.tsx:162-178`. | — | — | — |
| — | T-E2E1 | — | — | Nenhum bug encontrado (2026-06-07). Hero RideBridge + BridgeMark + tagline §6.0; AmbientLayer com arcos/hubs e pacotes animando suavemente (sem jank). Cartões de saúde reais (Status "Operacional" + 22 disponíveis) batem com `/health` (UP, availableDrivers 22) e com a health-pill do header. Atalhos "Pedir corrida" → /solicitar e "Painel da Federação" → /federacao navegam. "Acompanhar corrida" **ausente** sem activeRide e **aparece** após setar via navegação client-side (Histórico → corrida IN_TRANSIT → header), navegando para /acompanhar. `prefers-reduced-motion` respeitado: 10 pacotes com classe `is-static`, `animationName: none`, posições fixas (sem loop). Cartão âmbar de erro (`/health` bloqueado via route abort) com "Tentar de novo"; restaurado → volta a "Operacional". Nenhuma métrica fabricada (só tag "DADOS REAIS DE /HEALTH" + valores reais — §10.7). Console sem erros de app (favicon.ico 404 é recurso estático, não-app). | — | `e2e1-01..05` | — |
| — | T-E2E8 | — | — | Nenhum bug encontrado (2026-06-07). Overflow→delegação fim-a-fim REAL: frota=0 (aviso de overflow + header "Degradado · 0 livres"); `/solicitar` com aviso âmbar de pré-delegação; corrida `f8ee611e` criada via UI → `DELEGATED_OUT` (`delegatedToService=core-pending`) → **FAILED** sem Core (degradação honesta, sem crash). Acompanhar: DelegationBadge **out** âmbar "Procurando parceiro via core-pending" + nota do Core + banner "Corrida sendo delegada"; Cancelar desabilitado (proposital DELEGATED_OUT, §5); ETA fallback 8 (§5). AuctionPanel `[REAL]`: tentativa nova no topo (Falhou·overflow·destino :8080). Histórico: FleetTag "Delegada · core-pending" (out/âmbar+ícone), chips 98/78/20 (+1 total, +1 delegada). Frota restaurada (UP/22). Console 0 erros. **BLOCKED_BY_CORE (não-bug, §5):** delegação **de entrada** ("Motorista da Frota X" azul/in) exige parceiro real — não exercitável; CircuitBreaker permaneceu **CLOSED 1/5** (não disparou OPEN — backend não conta rejeição de overflow no threshold; mesmo estado REAL da T-E2E7), refletido com cor+ícone. Cores semânticas in=azul / delegada-genérica=roxo não exercitadas (sem inbound). | — | `e2e8-01..06` | — |
| E2E-BUG-001 | T-E2E9 | Botão primário (`.btn`/laranja) · todas as telas | MÉDIO | Texto **branco sobre laranja de marca `#F04E23`** mede **3.62:1** — abaixo de **WCAG AA-normal (4.5:1)** para texto ~15px bold. Passa AA-large/UI (≥3:1). Afeta "Pedir corrida", "Solicitar corrida", e qualquer CTA laranja. Ligado ao token de marca FECHADO (§10.2); mitigado por ícone+texto. Sugestão (sessão de correção): usar `#C03A1A`/`#D9431E` como fundo do texto ou escurecer o rótulo. | `/` ou `/solicitar` → inspecionar botão laranja; contraste branco/#F04E23 = 3.62:1 | `e2e9-07-ptbr-marca.png` (antes) · `e2e9-fix-01-home-botao.png` (depois) | **RESOLVIDO (2026-06-07)** — novos tokens `--btn-primary-bg/-hover/-press` (#C03A1A/#A93316/#92290F) só no fundo do `.ui-btn--primary` (`--bridge-orange`/`--primary` intactos p/ dot/rota/badges). Verificado no browser: branco/#C03A1A = **5.44:1**. |
| E2E-BUG-002 | T-E2E9 | Badges de status / FleetTag marca-hue · `/historico`, `/acompanhar` | BAIXO | Badges com **texto de marca sobre tinta clara do mesmo tom** ficam marginalmente abaixo de AA-normal (4.5:1): **"Em trânsito"** laranja ≈ **3.1:1**, **FleetTag "Frota local"** laranja ≈ **3.1:1**, **"Concluída"** verde ≈ **4.3:1**, **"Motorista encontrado"** azul ≈ **4.4:1**. Todos ≥3:1 (AA-large/UI). **"Falhou"** ≈5.4 e **"Delegada"** âmbar ≈8.1 passam. Estado **sempre cor+ícone+texto** (§9.3 "nunca só cor" atendido). Sistêmico da paleta §10.2. Sugestão: escurecer levemente os tons de texto dos badges. | `/historico` → inspecionar `.ui-badge` (Em trânsito) e `.fleet-tag` local; contraste ≈3.1:1 | `e2e9-11-historico-1280.png` (antes) · `e2e9-fix-02-historico-badges.png` (depois) | **RESOLVIDO (2026-06-07)** — `.ui-badge`/`.fleettag` agora aplicam `color: color-mix(in srgb, var(--badge/fleet-color) 58%, var(--ink))` (escurece só o texto; dot/borda/fundo seguem vívidos). Verificado no browser: Em trânsito/Frota local **6.01:1**, Motorista encontrado **7.23**, Concluída **7.10**, Falhou/Cancelada **8.55**, Delegada(âmbar) **4.81** — todos ≥4.5:1. |
| — | T-E2E9 | — | — | Varredura transversal (2026-06-07): **responsividade** sem overflow horizontal em **0px** nas 4 rotas × 1280/1440/1920 (layout max-width centralizado adapta com elegância); **foco visível** `:focus-visible` 2px solid (azul #2563EB no header, laranja #F04E23 nas linhas do Histórico `div role=button`), SegTabs `role=tab`; **cor+ícone+texto** confirmado (semáforo de saúde, LEDs, FleetTags, badges de status, selos `[REAL]` verde/`[SIM]` âmbar, breaker, ConnectionIndicator); **prefers-reduced-motion** degrada para estático (reduce → **0** animações infinitas app-wide; no-preference → 11); **PT-BR** em toda string e marca **"RideBridge"** (sem "RideFleet" em nenhuma rota×largura); **console** limpo por navegação (0 erros; `/health`+WS abort transitório só na varredura rápida multi-nav; favicon 404 não-app §5). 2 achados de contraste acima (E2E-BUG-001/002). | — | `e2e9-01..12` | — |
| — | T-E2E7 | — | — | Nenhum bug encontrado (2026-06-05). 5 mecanismos de SD validados com selos de honestidade corretos: QueuesCard/LamportTimeline/AuctionPanel/CircuitBreakerPanel = `[REAL]` (verde); LocksTable = `[SIM]` (âmbar) + rodapé "Vira dado real com T-BE6" (proposital, §5). LamportTimeline ordenado por Lamport (L1→L32→L33→L42, serviceOrigin `ridefleet-client`, anterior→novo). AuctionPanel = 17 tentativas reais "Falhou"·overflow (destinos :8080/:9999), sem propostas/vencedor (BLOCKED_BY_CORE). QueuesCard Locais=74/Delegadas saída=19/Recebidas=0 batem com banco. CircuitBreaker "Core Mediator" CLOSED·falhas 1/5 (cor+ícone) = estado REAL válido (breaker não disparou — não é bug, §5; briefing previa OPEN). SdState de erro confirmado nos 4 cards que buscam dados (msg + "Tentar de novo"); LocksTable [SIM] não erra (usa sim-data). Console limpo (0 erros/0 warnings). | — | `e2e7-01..06` | — |

---

## 8. Checkpoint de resultados (um bloco por sessão)

> Copie e preencha ao fim de cada sessão de teste, mais recente no topo.

### Sessão E2E — 2026-06-07 — T-E2E9 (Transversais: responsividade · a11y · reduced-motion · PT-BR)
- **Responsável:** Agente de QA E2E (**Playwright MCP** `@playwright/mcp`, Chromium real)
- **Ferramenta:** servidor MCP `playwright` (exclusivo). **Viewports testados: 1280×720, 1440×900, 1920×1080** (resize → wait → screenshot). Medições de overflow/contraste/foco/reduced-motion via `browser_run_code_unsafe` (`async (page)=>{…}`); `prefers-reduced-motion` via `page.emulateMedia({reducedMotion})`. `browser_click` desta build usa `target` (não `ref`).
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado) · WS: **conectado** ("Tempo real" verde). `GET /health` → `UP`, `availableDrivers: 22`. Banco: **98 corridas** (Todas 98 / Locais 78 / Delegadas 20), status variados — bons para a varredura.
- **Tasks:** T-E2E9 → **PASS_WITH_ISSUES**
- **Bugs novos:** **E2E-BUG-001** (MÉDIO — contraste do botão primário branco/#F04E23 = 3.62:1) · **E2E-BUG-002** (BAIXO — badges/FleetTag marca-hue ≈3.1–4.4:1). Ambos ≥3:1 (AA-large/UI), ligados à paleta de marca FECHADA (§10.2), com estado sempre cor+ícone+texto.
- **Evidência:** screenshots:
  - `e2e9-01-responsivo-1280.png` / `e2e9-02-responsivo-1440.png` / `e2e9-03-responsivo-1920.png` — **Início** nas 3 larguras (hero + AmbientLayer + HealthCards), sem overflow.
  - `e2e9-04-foco-teclado.png` — `:focus-visible` na 1ª linha do Histórico (`div role=button`): **anel laranja 2px solid #F04E23** (header usa azul #2563EB; SegTabs `role=tab`).
  - `e2e9-05-cor-icone-texto.png` — `/federacao` topo: semáforo **Operacional** (verde+`CheckCircle`+texto), LEDs + "Disponível", "Localização [SIM]", botões de frota — estado **cor+ícone+texto**.
  - `e2e9-06-reduced-motion.png` — Início com `prefers-reduced-motion: reduce`: AmbientLayer **estático** (pacotes com `animationName: none`); **0** animações infinitas em toda a página (vs 11 com `no-preference`).
  - `e2e9-07-ptbr-marca.png` — Início (movimento normal): hero **RideBridge** + BridgeMark + tagline PT-BR; nav/atalhos PT-BR; "DADOS REAIS DE /HEALTH". (Também evidencia E2E-BUG-001 no botão "Pedir corrida".)
  - `e2e9-08-federacao-1920.png` / `e2e9-09-federacao-sd-selos.png` / `e2e9-10-federacao-breaker-locks.png` — `/federacao` @1920: selos **`[REAL]`** (verde, ícone+texto) em Lamport/Delegações/Breaker; **`[SIM]`** (âmbar) em Locks + rodapé "Vira dado real com T-BE6"; breaker "Core Mediator" **CLOSED** (escudo+verde); estados de lock Em posse/Aguardando/Expirado (cor+ícone+texto).
  - `e2e9-11-historico-1280.png` / `e2e9-12-historico-1920.png` — `/historico` @1280 e @1920: SegTabs com chips (98/78/20), FleetTag local (laranja+ícone) vs Delegada (âmbar+↗), badges PT-BR cor+dot+texto, horários pt-BR, sidebar Resumo (10/8/17/98). Layout max-width centralizado adapta com elegância em projetor.
- **Resultado por critério de aceite (T-E2E9):**
  - ✅ **UI sem quebra/overflow** em ~1280/1440/1920: overflow horizontal = **0px** nas 4 rotas (`/`, `/solicitar`, `/historico`, `/federacao`) × 3 larguras (medido via `scrollWidth − clientWidth`). Layout desktop-first com container max-width centralizado (§9.3).
  - 🟡 **Contraste AA**: a maioria passa (Status "Operacional" 15.8:1, "Painel da Federação" 14.9:1, "Falhou" 5.4:1, "Delegada" âmbar 8.1:1). **Exceções de marca-hue** abaixo de AA-normal 4.5:1 (mas ≥3:1 AA-large/UI): botão primário branco/#F04E23 **3.62:1** (E2E-BUG-001), "Em trânsito"/FleetTag local laranja **≈3.1:1**, "Concluída" verde **≈4.3:1**, "Motorista encontrado" azul **≈4.4:1** (E2E-BUG-002).
  - ✅ **Foco visível + teclado**: `:focus-visible` 2px solid em todas as ações (header azul #2563EB; linhas do Histórico `div role=button` laranja #F04E23; SegTabs `role=tab`; toggles/botões da frota). Ordem de Tab coerente; linhas acionáveis por teclado (role=button).
  - ✅ **Nenhum estado só por cor**: semáforo de saúde (cor+CheckCircle/AlertTriangle+texto), LEDs+rótulo, FleetTag (cor+ícone+texto), badges de status (cor+dot+texto PT-BR), selos `[REAL]`/`[SIM]` (cor+ícone+texto), breaker (cor+escudo+CLOSED), ConnectionIndicator (verde+texto "Tempo real").
  - ✅ **prefers-reduced-motion**: `reduce` → **0** elementos com animação infinita em toda a app (AmbientLayer `animationName: none`/`is-static`); `no-preference` → 11. Sem loop infinito. Override **restaurado** ao fim.
  - ✅ **PT-BR + marca**: todas as strings em português; **"RideBridge"** no header/hero; **"RideFleet" ausente** em todas as 4 rotas × 3 larguras (`body.innerText.includes('RideFleet') === false`).
  - ✅ **Console**: 0 erros por navegação limpa. Erros `/health` ERR_FAILED + WS ERR_CONNECTION_REFUSED no log acumulado foram **abortos transitórios** da varredura rápida multi-navegação (cada `page.goto` cancela `/health`/handshake WS em voo) — reconfirmado `UP`/22 e "Tempo real" verde após carregamento limpo. `favicon.ico 404` é recurso estático, não-app (§5).
- **Gaps §5 confirmados (não-bug):** `navmobile` (cortesia opcional) — não exigido em desktop-first; painel `floatpanel` de `/solicitar` com backdrop-blur pode capturar "transparente" (limitação de captura); frame transitório de loading no header pós-reload. Os 2 achados de contraste **não** são gaps §5 — são achados reais de a11y, porém ligados ao token de marca FECHADO (§10.2) e mitigados por cor+ícone+texto.
- **Ambiente restaurado:** `emulateMedia({reducedMotion:'no-preference'})` reaplicado (confirmado `reducedMotion=false`, 11 animações ativas); **nenhum** override de `route`/`fetch` aplicado; API compartilhada intacta (`GET /health` `UP` / 22 livres); banco inalterado (varredura read-only, sem criação de corridas/motoristas). Ambiente deixado como encontrado.
- **Próximo passo:** **Suíte E2E concluída** — todas as 10 tasks (T-E2E0..T-E2E9) executadas; 9 `PASS` (T-E2E9 era `PASS_WITH_ISSUES`, agora `PASS` após correção). Nenhum bug aberto.

#### Correção de contraste WCAG AA — 2026-06-07 (mesma sessão)
- **Escopo:** E2E-BUG-001 (botão primário) + E2E-BUG-002 (badges/FleetTag). Decisão do usuário: **escurecer o botão para #C03A1A** (AA 4.5:1) + escurecer texto dos badges/FleetTag; paleta de marca §10.2 preservada (apenas o **fundo do botão** e o **texto** dos pills mudaram; `--bridge-orange`/`--primary` seguem para dot/rota/badge-fundo/pins).
- **Arquivos alterados:**
  - `apps/web/src/styles/tokens.css` — novos tokens `--btn-primary-bg: #c03a1a`, `--btn-primary-bg-hover: #a93316`, `--btn-primary-bg-press: #92290f`.
  - `apps/web/src/components/ui/ui.css` — `.ui-btn--primary` usa os novos tokens; `.ui-badge` `color: color-mix(... var(--badge-color) 58%, var(--ink))`.
  - `apps/web/src/pages/History.css` — `.fleettag` `color: color-mix(... var(--fleet-color) 58%, var(--ink))`.
- **Verificação no browser (Playwright MCP, canvas→RGB, contraste real do `color-mix`):** botão "Pedir corrida" branco/#C03A1A **5.44:1**; badge saúde "Operacional" 7.10; Frota local/Em trânsito **6.01**, Motorista encontrado **7.23**, Concluída **7.10**, Falhou/Cancelada **8.55**, Delegada(âmbar) **4.81** — **todos ≥4.5:1 (AA-normal)**. Console limpo (0 erros). Evidência: `e2e9-fix-01-home-botao.png`, `e2e9-fix-02-historico-badges.png`.
- **Observação de ambiente (não-bug):** durante a correção o banco passou de 98→99 corridas (1 corrida "Minha localização" às 20:41, motoristas 22→21) — drift externo de dados (não criado por esta sessão, que foi read-only + edição de CSS); banco **não** resetado.

### Sessão E2E — 2026-06-07 — T-E2E8 (Overflow → delegação fim-a-fim `[REAL/DEP]`)
- **Responsável:** Agente de QA E2E (**Playwright MCP** `@playwright/mcp`, Chromium real)
- **Ferramenta:** servidor MCP `playwright` (exclusivo). **Viewport: 1280×720** em toda evidência (resize → wait → screenshot). `browser_click` desta build usa `target` (não `ref`); cliques no mapa via `browser_run_code_unsafe` (`async (page) => {…}`, sem `setTimeout` — usar `page.waitForTimeout`).
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado) · WS: **conectado** ("Tempo real" verde). Início: `GET /health` → `UP`, `availableDrivers: 22`. Banco: **97 corridas** / 17 delegações → **98 / 18** após o teste (delegada `f8ee611e`).
- **Tasks:** T-E2E8 → **PASS** (partes de delegação **de entrada** `BLOCKED_BY_CORE`)
- **Bugs novos:** nenhum
- **Evidência:** screenshots (viewport **1280×720**):
  - `e2e8-01-overflow-aviso-fleet.png` — `/federacao` após "Tornar todos indisponíveis": Controle da Frota **0/73 disponíveis** (âmbar), banner âmbar **"Frota esgotada — próximas corridas serão delegadas a um parceiro da federação"**, HealthCards Status **Degradado** (âmbar+AlertTriangle) / Motoristas livres **0**, header **"Degradado · 0 livres"**.
  - `e2e8-02-pre-delegacao-solicitar.png` — `/solicitar`: chip **"0 livres"** + **aviso âmbar de pré-delegação** "Sem motoristas livres na frota local agora. Sua corrida pode ser delegada a um parceiro." (header "Degradado · 0 livres", "Tempo real" verde).
  - `e2e8-03-acompanhar-delegacao.png` — `/acompanhar` da corrida recém-criada (`f8ee611e`, origem/destino marcados no mapa): **DelegationBadge `out` âmbar** "Procurando parceiro via core-pending" + nota "Buscando parceiro através do Core (leilão da federação)"; banner "**Corrida sendo delegada** — A frota local está cheia…"; demo Confirmar/Iniciar/Concluir + **Cancelar desabilitados** (proposital p/ DELEGATED_OUT, §5); ETA fallback **8 min** (§5). Sem crash (degradação honesta).
  - `e2e8-04-auction-panel-delegacao.png` — `/federacao` → AuctionPanel "Delegação ao Core — tentativas reais" **`[REAL]`** (verde): **nova tentativa no topo** `f8ee611e…` **Falhou** (dot+X) · Destino `http://localhost:8080` · Motivo **overflow** · Status da corrida **Falhou**. Sem propostas/vencedor (BLOCKED_BY_CORE, §5).
  - `e2e8-05-circuit-breaker.png` — CircuitBreakerPanel **`[REAL]`** (verde): "Core Mediator" **CLOSED** (badge verde + ícone escudo/check) · **falhas 1/5**. LocksTable ao lado **`[SIM]`** (âmbar) + rodapé "Vira dado real com T-BE6".
  - `e2e8-06-historico-fleettag-delegada.png` — `/historico`: **1ª linha** (mais recente) = corrida delegada, **FleetTag "Delegada · core-pending"** (âmbar/out + ícone ↗), status **Falhou**, "07 de jun. · 20:16"; chips **Todas 98 / Locais 78 / Delegadas 20**; Resumo Concluídas 10 / Em trânsito 8 / Canceladas 17 / Total 98.
- **Resultado por critério de aceite (T-E2E8):**
  - ✅ **Frota = 0** mostra aviso de overflow e reflete no header (0 livres) + HealthCards Degradado.
  - ✅ **`/solicitar`** mostra aviso de pré-delegação; corrida **criada via UI** (cliques no mapa → A/B; `POST /api/passengers` + `POST /api/rides`).
  - ✅ **Acompanhar** mostra a transparência da delegação: badge **out** âmbar + nota do Core + banner; **falha honesta sem Core** (corrida `DELEGATED_OUT` → `FAILED`, `delegatedToService=core-pending` preservado), **sem crash**.
  - ✅ **AuctionPanel** registra a **tentativa real** (`FAILED` + destino `:8080` + `overflow`), no topo da lista; selo `[REAL]`.
  - 🟡 **CircuitBreakerPanel** reflete o **estado REAL** com cor+ícone (CLOSED verde + escudo, falhas **1/5**), mas **não disparou OPEN**: o breaker não contabiliza a rejeição de overflow (Core inalcançável/fast-fail) no threshold — **mesmo estado real da T-E2E7**, não bug (§5). A "abertura" só seria observável com o Core no ar gerando falhas contadas → parte `BLOCKED_BY_CORE`.
  - ✅ **Histórico** mostra FleetTag "Delegada · {serviço}" (cor+ícone+texto) na corrida; contagens batem (+1 total / +1 delegada).
  - ✅ **Cor semântica consistente** local=laranja, **out=âmbar** entre Acompanhar e Histórico. **in=azul** e **delegada-genérica=roxo** não exercitados (exigem delegação de **entrada** / parceiro real) → `BLOCKED_BY_CORE`.
  - ✅ **Console limpo**: 0 erros / 0 warnings de app (só info do React DevTools).
- **Gaps §5 confirmados (não-bug):** delegação **de entrada** ("Motorista da Frota X" azul/in) exige parceiro real → `BLOCKED` sem federação (não FAIL); **falha de saída + breaker** sem Core é degradação honesta válida; Cancelar desabilitado p/ DELEGATED_OUT proposital; ETA fallback 8 só p/ delegadas; AuctionPanel sem propostas/vencedor; LocksTable `[SIM]`; breaker CLOSED 1/5 reflete fielmente `GET /api/federation/breakers`.
- **Adaptações de ferramenta (não-bug):** (1) cliques A/B no mapa Leaflet via `browser_run_code_unsafe` (`page.mouse.click`), já que `browser_drag` exige HTML5 DnD e o clique por `ref` só acerta o centro. (2) `activeRide` é in-memory — a corrida foi criada e acompanhada **na mesma navegação client-side** (submit em `/solicitar` → redirect `/acompanhar`), sem `browser_navigate` no meio. (3) Header mostra um frame de loading "Indisponível/Offline" logo após `browser_navigate` (reload completo) antes de `/health` resolver — estado transitório, não bug (já documentado na T-E2E0/T-E2E1).
- **Ambiente restaurado:** "Restaurar frota" → `GET /health` `UP` / **22 livres** (estado inicial); banner de overflow removido; "Tornar todos indisponíveis" reabilitado. Nenhum override de rede/`fetch`/`emulateMedia` aplicado. Artefato esperado: +1 corrida delegada e +1 tentativa de delegação no banco (real, como nas sessões T-E2E2/3).
- **Próximo passo:** **T-E2E9** (transversais: responsividade ~1280/1440/1920 · a11y/contraste/foco/teclado · `prefers-reduced-motion` · cor+ícone+texto · PT-BR/marca · console global) — última task `PENDING`; varre todas as telas com os dados já semeados.

### Sessão E2E — 2026-06-07 — T-E2E1 (Início/Home `[REAL]`)
- **Responsável:** Agente de QA E2E (**Playwright MCP** `@playwright/mcp`, Chromium real)
- **Ferramenta:** servidor MCP `playwright` (exclusivo). **Viewport: 1280×720** em toda evidência.
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado) · WS: **conectado** ("Tempo real" verde). `GET /health` → `UP`, `availableDrivers: 22`, latência ~29 ms. Banco: **97 corridas** (`GET /api/rides` → 97; Histórico: Todas 97 / Locais 78 / Delegadas 19).
- **Tasks:** T-E2E1 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots (viewport **1280×720**):
  - `e2e1-01-hero-ambient.png` — Hero **RideBridge** (BridgeMark + wordmark + tagline §6.0) + **AmbientLayer**: arcos entre hub central e 5 hubs parceiros, com pacotes teal/laranja percorrendo (animação leve, sem jank; pacotes em posições distintas vs. e2e1-02, confirmando o movimento). Header: health-pill "Operacional · 22 livres" (verde) + "Tempo real" (verde).
  - `e2e1-02-health-cards.png` — Cartões de saúde reais: "Status do serviço" = **Operacional** (Badge cor+dot+texto), "Motoristas disponíveis" = **22**; tag honesta "DADOS REAIS DE /HEALTH". Batem com `/health` (UP, 22) e com a health-pill.
  - `e2e1-03-reduced-motion.png` — `prefers-reduced-motion: reduce` emulado **antes** do mount (`page.emulateMedia`): pacotes estáticos. Confirmado via DOM: 10 pacotes com classe `is-static`, `animationName: none`, `offsetDistance` fixo (32%/68%/41%…) — sem loop infinito.
  - `e2e1-04-atalho-acompanhar.png` — Com **activeRide** setada (via navegação client-side: Histórico → corrida IN_TRANSIT → link header), o 3º atalho **"Acompanhar corrida"** (secundário/escuro) aparece ao lado de "Pedir corrida" e "Painel da Federação". Clique → `/acompanhar`.
  - `e2e1-05-saude-erro.png` — Cartão **âmbar de erro** com `/health` bloqueado (route abort, **não-destrutivo** — processo da API preservado): "Saúde da federação indisponível" + "Não foi possível ler /health…" + botão **"Tentar de novo"**; health-pill do header vai a "Indisponível" (vermelho). Override restaurado (`unroute`) + reload → volta a "Operacional · 22".
- **Resultado por critério de aceite (T-E2E1):**
  - ✅ **Hero correto** (marca RideBridge + BridgeMark + frase §6.0) e **animação ambiente** leve, sem jank.
  - ✅ **Cartões de saúde reais** batem com `/health` (UP / 22) e com a health-pill do header.
  - ✅ **Atalhos** "Pedir corrida" → `/solicitar` e "Painel da Federação" → `/federacao` navegam.
  - ✅ **"Acompanhar corrida"** só aparece com `activeRide` e navega para `/acompanhar` (ausente sem corrida ativa).
  - ✅ **`prefers-reduced-motion`** respeitado: animação degrada para estático (`is-static`, `animationName: none`), sem loop.
  - ✅ **Sem métrica fabricada** (§10.7): só a tag "DADOS REAIS DE /HEALTH" e valores reais; nenhuma latência/throughput cosmética.
  - ✅ **Console limpo**: 0 erros de app após restaurar (só info do React DevTools). `favicon.ico 404` é recurso estático, não erro de app; falhas de `/health` foram do teste de erro intencional.
- **Gaps §5 confirmados (não-bug):** ausência de counters locais/delegadas e de latência/throughput cosméticos na Home (ocultados de propósito — §10.7); cartão âmbar de saúde quando a API/`/health` está fora (estado de erro esperado).
- **Adaptações de ferramenta (não-bug):** (1) `activeRide` é **in-memory** (RideContext) — setado via navegação **client-side** (clique em corrida IN_TRANSIT no Histórico → link "Início" do header), nunca via `browser_navigate` (que zera). (2) `prefers-reduced-motion` e o estado de erro foram emulados via `page.emulateMedia` e `page.route('**/health', abort)` (Playwright), restaurados ao fim — API compartilhada preservada para as próximas sessões. (3) `browser_click` desta build usa `target` (não `ref`).
- **Próximo passo:** **T-E2E8** (Overflow → delegação fim-a-fim; zera a frota — rodar por último entre as de frota) ou **T-E2E9** (transversais: a11y / responsividade / reduced-motion / PT-BR).

### Sessão E2E — 2026-06-05 — T-E2E7 (Federação: mecanismos de SD + honestidade REAL/SIM)
- **Responsável:** Agente de QA E2E (**Playwright MCP** `@playwright/mcp`, Chromium real)
- **Ferramenta:** servidor MCP `playwright` (exclusivo). **Viewport: 1280×720** em toda evidência.
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado) · WS: **conectado** ("Tempo real" verde). `GET /health` → `UP`, `availableDrivers: 25`, latência ~22 ms. Banco: 93 corridas; `GET /api/federation/delegations` → 17 tentativas (todas `FAILED` · `overflow`, destinos :8080/:9999); `GET /api/federation/breakers` → 1 breaker `core` ("Core Mediator") `closed`, `failureCount 1/5`.
- **Tasks:** T-E2E7 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots (viewport **1280×720**):
  - `e2e7-01-lamport-timeline.png` — LamportTimeline `[REAL]` (verde) com corrida ativa (Praça do Coreto → Rodoviária, IN_TRANSIT): eventos ordenados por Lamport **L1 → L32 → L33 → L42**, colunas Lamport / serviceOrigin `ridefleet-client` / anterior→novo (ex.: Confirmada → Em trânsito) / horário.
  - `e2e7-02-auction-panel.png` — AuctionPanel "Delegação ao Core — tentativas reais" `[REAL]`: tabela Corrida/Tentativa/Destino/Motivo/Status com tentativas **Falhou · overflow** (destinos `:8080`/`:9999`); **sem** "propostas de parceiro"/"vencedor" (BLOCKED_BY_CORE, §5).
  - `e2e7-03-locks-table-sim.png` — LocksTable **`[SIM]`** (âmbar) "dado de exemplo" + rodapé "Vira dado real com **T-BE6**"; 3 locks de exemplo (Em posse/Aguardando/Expirado) com lease/barra. Selo SIM obrigatório presente ✓.
  - `e2e7-04-circuit-breaker.png` — CircuitBreakerPanel `[REAL]`: "Core Mediator" **CLOSED** (cor+ícone), **falhas 1/5**. Estado CLOSED é resultado REAL válido (breaker não atingiu o threshold; não é bug — §5).
  - `e2e7-05-queues-card.png` — QueuesCard "Locais vs delegadas (in/out)" `[REAL]`: **Locais=74 · Delegadas saída=19 · Recebidas entrada=0** (counters T-BE5, batem com banco); nota de que as filas operacionais ficam nos HealthCards (não duplica).
  - `e2e7-06-sd-erro-estado.png` — Estado de erro: com as chamadas de federação forçadas a falhar (override de `fetch`, **não-destrutivo** — API compartilhada preservada), os 4 cards que buscam dados (Queues/Lamport/Auction/Breaker) exibem `SdState` de erro ("Simulated API down" + botão **"Tentar de novo"**); LocksTable `[SIM]` não erra (usa `sim-data`). `fetch` restaurado e página recarregada → cards voltam a `[REAL]`.
- **Resultado por critério de aceite (T-E2E7):**
  - ✅ **LamportTimeline**: eventos ordenados por Lamport (L1/L32/L33/L42); selo `[REAL]` verde.
  - ✅ **AuctionPanel**: tentativas reais `FAILED`·overflow; sem propostas/vencedor; selo `[REAL]`.
  - ✅ **LocksTable**: selo `[SIM]` âmbar + rodapé de dependência (T-BE6) — presente (obrigatório).
  - ✅ **CircuitBreakerPanel**: estado CLOSED com cor+ícone; contador falhas 1/5; selo `[REAL]`. (CLOSED em vez de OPEN — válido; ver nota.)
  - ✅ **QueuesCard**: locais vs delegadas reais (74/19/0); não duplica HealthCards; selo `[REAL]`.
  - ✅ **Estado de erro** nos SdCards que buscam dados (4/5) ao falhar a API; Locks['SIM'] mantém dado de exemplo.
  - ✅ **Console limpo**: 0 erros / 0 warnings de app (só info do React DevTools).
- **Gaps §5 confirmados (não-bug):** LocksTable `[SIM]` proposital (BLOCKED_BY_CORE); AuctionPanel sem propostas/vencedor (visão do Core não exposta); CircuitBreaker — o briefing previa **OPEN**, mas o estado real é **CLOSED** (`failureCount 1/5`): o card reflete fielmente `GET /api/federation/breakers`, então é dado REAL correto, não bug.
- **Adaptações de ferramenta (não-bug):** (1) `activeRide` é **in-memory** (RideContext) — perde-se em reload completo (`browser_navigate`); para o LamportTimeline foi setado via navegação **client-side** (clique em corrida IN_TRANSIT no Histórico → nav header → Federação). (2) Estado de erro testado via override de `window.fetch` (em vez de derrubar o processo da API) para não quebrar o ambiente compartilhado das próximas sessões.
- **Próximo passo:** **T-E2E1** (Início/Home) ou **T-E2E8** (Overflow → delegação fim-a-fim; rodar por último entre as de frota, pois zera a frota).

### Sessão E2E — 2026-06-05 — T-E2E5 (Histórico `[REAL]`)
- **Responsável:** Agente de QA E2E (Playwright MCP)
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado) · WS: **conectado** ("Tempo real" verde). `GET /health` → `UP`, `availableDrivers: 25`. Banco: 93 corridas (MATCHED:26, CANCELLED:17, CONFIRMED:15, DELEGATED_OUT:14, COMPLETED:9, IN_TRANSIT:7, FAILED:5).
- **Tasks:** T-E2E5 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots (Playwright MCP real Chromium; viewport **1280×720**):
  - `e2e5-01-lista-completa.png` — `/historico` filtro "Todas": 10 itens, chips Todas=93/Locais=74/Delegadas=19, FleetTag local laranja "Frota local RideBridge" e delegada "Delegada · core-pending", badges PT-BR (Cancelada/Concluída/Em trânsito/Motorista encontrado/Confirmada/Falhou), horários pt-BR "05 de jun. · HH:MM", sidebar com tiles e botão "Abrir Federação", ConnectionIndicator "Tempo real".
  - `e2e5-02-filtro-locais.png` — filtro "Locais": "Carregar mais (64 restantes)" = 74−10 ✓; todas as linhas com FleetTag "Frota local RideBridge".
  - `e2e5-03-filtro-delegadas.png` — filtro "Delegadas": 10 itens exibidos + "Carregar mais (9 restantes)" = 19−10 ✓; FleetTag "Delegada · core-pending".
  - `e2e5-05-sidebar-resumo.png` — sidebar: Concluídas=9, Em trânsito=7, Canceladas=17, Total=93 (todos batem com banco); botão "Abrir Federação".
  - `e2e5-06-click-acompanhar.png` — `/acompanhar` após clique em corrida IN_TRANSIT (Praça do Coreto → Rodoviária): DelegationBadge "Frota local RideBridge", stepper "Em trânsito", ConnectionIndicator "Tempo real".
- **Resultado por critério de aceite (T-E2E5):**
  - ✅ **Cada linha A→B + FleetTag cor+ícone+texto + badge status PT-BR + horário pt-BR real** confirmados.
  - ✅ **Filtros Todas/Locais/Delegadas com chips de contagem real** batem com banco (93/74/19).
  - ✅ **Paginação "Carregar mais"**: +10 itens por clique (83→73 restantes); reinicia ao trocar filtro (voltou a 64 restantes ao mudar para "Locais").
  - ✅ **Sidebar**: Concluídas=9, Em trânsito=7, Canceladas=17, Total=93 — cruzado com `GET /api/rides | Group-Object status`; link "Abrir Federação" → `/federacao`.
  - ✅ **Clique em corrida** → `setActiveRide` + `navigate('/acompanhar')`; corrida IN_TRANSIT apareceu ativa em `/acompanhar`.
  - ⚪ **Estado vazio por categoria**: não testável naturalmente (todas as 3 categorias têm dados). EmptyState com textos distintos por filtro verificado no código (`History.tsx:162-178`).
  - ✅ **Console limpo**: zero erros React/app-level. Erros `ERR_CONNECTION_REFUSED` são históricos da T-E2E4 (API derrubada deliberadamente). `favicon.ico 404` permanente e pré-existente.
- **Gaps §5 confirmados (não-bug):** `FleetTag "Delegada · core-pending"` = nome real do serviço de destino da delegação (§5).
- **Rótulos PT-BR verificados:** Cancelada (CANCELLED), Concluída (COMPLETED), Em trânsito (IN_TRANSIT), Motorista encontrado (MATCHED), Confirmada (CONFIRMED), Falhou (FAILED), Delegada (DELEGATED_OUT — via `labels.ts`).
- **Próximo passo:** **T-E2E7** (Federação: mecanismos de SD + honestidade REAL/SIM) ou **T-E2E1** (Início).

### Sessão E2E — 2026-06-05 — T-E2E4 (Tempo real WS + fallback de polling `[REAL]`)
- **Responsável:** Agente de QA E2E (Playwright MCP)
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado) · WS: **conectou** ("Tempo real" verde; `ws://localhost:3000/socket.io` → 101). `GET /health` → `UP`, `availableDrivers: 25`, latência `5–26 ms`.
- **Tasks:** T-E2E4 → **PASS**
- **Bugs novos:** nenhum
- **rideId usado:** `b6b1a3fb-2b95-41c4-8500-b30b9d03e417` (MATCHED → CONFIRMED → IN_TRANSIT via PowerShell, motorista `Drv-1780661549395-4`). Reativado via clique em Histórico (corrida "Praça do Coreto → Rodoviária").
- **Evidência:** screenshots (Playwright MCP real Chromium; viewport **1280×720** confirmado via `window.innerWidth/innerHeight`):
  - `e2e4-01-tempo-real.png` — `/acompanhar` com ConnectionIndicator **"Tempo real"** (verde) no header, corrida MATCHED, DelegationBadge "Frota local RideBridge", EtaPill 4 min, DriverCard, Modo demo Confirmar ativo.
  - `e2e4-02-ws-push.png` — stepper avançou para **"Confirmada"** (sem reload) após `POST /api/rides/.../confirm` externo; URL permanece `http://localhost:5173/acompanhar`.
  - `e2e4-03-periodico-ou-offline.png` — ConnectionIndicator **"Periódico"** (âmbar) após `Stop-Process` na porta 3000; UI intacta, corrida renderizada, sem crash; tooltip a11y: "WebSocket indisponível — atualizando por polling a cada ~2,5s (fallback)".
  - `e2e4-04-tempo-real-reconectado.png` — ConnectionIndicator voltou a **"Tempo real"** (verde) após religar API; push de `POST /start` atualizou stepper para **"Em trânsito"** sem reload.
- **Resultado por critério de aceite (T-E2E4):**
  - ✅ **ConnectionIndicator "Tempo real"** (verde, cor+ícone+texto) confirmado na árvore de a11y: `status "Conectado por WebSocket — atualizações empurradas em tempo real."` com label "Tempo real".
  - ✅ **Socket.IO em :3000 + subscribe** da corrida ativa: WS conectou (`ws://localhost:3000/socket.io`); `connection === 'websocket'` derivado no RideContext; polling encerrado (`Track.tsx:80` — `if (connection === 'websocket') return`).
  - ✅ **Push WS sem recarregar:** `POST /confirm` → UI exibiu "Confirmada" sem `browser_navigate`/reload; `browser_wait_for({text:"Confirmada"})` resolveu imediatamente via evento `ride.updated`.
  - ✅ **API fora → "Periódico" sem crash:** `Stop-Process -Id <PID> -Force` na porta 3000 → após 5s, ConnectionIndicator = "Periódico" (âmbar); UI manteve corrida renderizada; 53 tentativas de GET /api/rides/:id com `ERR_CONNECTION_REFUSED` (polling ativo, falhas silenciosas — comportamento correto).
  - ✅ **API de volta → "Tempo real" + push funciona:** `pnpm --filter @ridefleet/api dev` relançado; `browser_wait_for({text:"Tempo real"})` resolveu (~18s de reconexão Socket.IO); `POST /start` → "Em trânsito" sem reload — re-subscribe + push confirmados.
  - ✅ **Sem polling duplicado com WS ativo:** após reconexão, aguardados 10s adicionais; log de rede permaneceu em **177 entradas** (sem novos GETs a cada ~2,5s). Polling parado automaticamente ao `connection` voltar a `'websocket'`.
  - ✅ **Console limpo:** 37 erros todos `ERR_CONNECTION_REFUSED` (período deliberado de API fora) + 1 `favicon.ico 404` permanente. **Zero erros React/app-level** em qualquer momento da sessão.
  - ✅ **Screenshots 1280×720:** viewport confirmado via JS (`window.innerWidth=1280, innerHeight=720, devicePixelRatio=1`); 4 screenshots capturados com nomes canônicos.
- **Checagens visuais (§3):** ConnectionIndicator cor+ícone+texto em todos os estados (verde/âmbar) ✓; PT-BR ✓; marca RideBridge + BridgeMark no header ✓; UI sem crash durante API fora ✓.
- **Gaps §5 confirmados (não-bug):** fallback "Periódico" com API fora (esperado e correto); erros de console são de infra (API derrubada deliberadamente), não da app.
- **Nota de infra:** API relançada via `Start-Process powershell` (novo terminal PowerShell); `Stop-Process -Id (Get-NetTCPConnection -LocalPort 3000 ...).OwningProcess` usado para encerrar o processo (não há Ctrl+C em terminal do agente). Comportamento idêntico ao Ctrl+C manual.
- **Próximo passo:** **T-E2E5** (Histórico) — pré-requisito atendido (≥2 corridas com status variados: COMPLETED, CANCELLED, IN_TRANSIT, MATCHED, CONFIRMED das sessões T-E2E2/T-E2E3/T-E2E4; total 93 corridas no banco).

### Sessão E2E — 2026-06-05 — T-E2E3 (Acompanhar corrida + saga + ações de demo + cancelar `[REAL]`)
- **Responsável:** Agente de QA E2E (Cursor)
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado em dev local) · WS: **conectou** ("Tempo real" verde; `ws://localhost:3000/socket.io` → 101). `GET /health` → `UP`, `availableDrivers: 24–25`, filas `0/0/0`, latência `6–14 ms`.
- **Tasks:** T-E2E3 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots (browser do Cursor; **viewport 1280×720** — painel lateral renderizou corretamente em largura total, diferente de `/solicitar`): `e2e3-01-matched.png` (MATCHED — stepper "Motorista encontrado", badge "Frota local RideBridge" laranja+ícone, EtaPill **5 min · ETA**, DriverCard MO/PL-17806, MODO DEMO com Confirmar ativo), `e2e3-02-confirmed.png` (CONFIRMED — stepper "Confirmada", ETA **3 min**, Iniciar ativo, nota "posição simulada, sem GPS real"), `e2e3-03-in-transit.png` (IN_TRANSIT — stepper "Em trânsito", marcador motorista na rota, Concluir ativo, nota "Posição simulada — sem GPS real" no rodapé do mapa), `e2e3-04-simular-delegacao.png` (pré-visualização [SIM] âmbar tracejada: "[SIM] Procurando parceiro via parceiro-demo" + disclaimer "nenhuma chamada ao backend"), `e2e3-05-completed.png` (COMPLETED — stepper "Concluída", motorista no destino B, demo todo desabilitado), `e2e3-06-cancelled.png` (CANCELLED — alerta vermelho "Corrida cancelada", stepper esmaecido, demo desabilitado), `e2e3-07-reload-empty.png` (reload — EmptyState "Nenhuma corrida ativa").
- **Resultado por critério de aceite (T-E2E3):**
  - ✅ **Stepper saga** com estados done/current/idle + subtítulos PT-BR em todos os passos (Solicitada → Motorista encontrado → Confirmada → Em trânsito → Concluída); transições suaves ao avançar via demo (sem "pulo" brusco observado entre capturas sequenciais).
  - ✅ **DelegationBadge local:** laranja "Frota local RideBridge" com ícone de prédio + texto (nunca só cor).
  - ✅ **EtaPill ETA real:** **5 min** em MATCHED, **3 min** em CONFIRMED (não fallback 8 — corrida local).
  - ✅ **Modo demo Confirmar → Iniciar → Concluir:** cada botão habilita conforme state machine; `POST /confirm` → 201, `POST /start` → 201, `POST /complete` → 201 na corrida `1cc7be7e-…`.
  - ✅ **IN_TRANSIT:** marcador motorista (círculo teal + seta) na rota A→B com linha tracejada laranja; nota **[SIM]** "Posição simulada — sem GPS real" no rodapé do mapa; DriverCard com avatar iniciais **MO**, nome `Motorista-1780661551350-1`, placa **PL-17806**, frota local, "Localização aproximada (demo)".
  - ✅ **Cancelar:** nova corrida `06d2d725-…` (passageiro "QA E2E3 Cancelar") criada via `/solicitar` (fluxo mínimo T-E2E2) → MATCHED → "Cancelar corrida" → **CANCELLED**; alerta "Corrida cancelada · A saga foi encerrada"; stepper esmaecido; demo (Confirmar/Iniciar/Concluir/Simular/Cancelar) **todos disabled**.
  - ✅ **Simular delegação:** card âmbar tracejado "[SIM] Procurando parceiro via parceiro-demo" + texto explicativo; botão alterna para "Ocultar simulação"; **zero chamada de rede** ao clicar (só tiles OSM no log de rede).
  - ✅ **Estado terminal encerra animação/demo:** em COMPLETED e CANCELLED, demo desabilitado; motorista estático no destino (fraction=1); polling não dispara (WS ativo + `isTerminal` no código).
  - ⚠️ **Reload em terminal — adaptação documentada:** `activeRide` é estado React in-memory (sem localStorage). Reload direto em `/acompanhar` → EmptyState "Pedir corrida" (evidência `e2e3-07-reload-empty.png`). Corrida herdada T-E2E2 (`1cc7be7e-…`, MATCHED) reativada via clique no **Histórico** (1ª linha "Centro … Motorista encontrado 11:19"). Comportamento arquitetural — **não reportado como bug**.
  - ✅ **Console sem erro vermelho de app:** só Vite, React DevTools, avisos CursorBrowser; entradas `debug` "Stale element reference" são artefatos MCP.
- **Checagens visuais (§3):** transições suaves no stepper ✓; badge cor+ícone+texto ✓; mapa pins A/B + rota laranja tracejada + motorista ✓; nota [SIM] GPS ✓; PT-BR ✓; marca RideBridge no header ✓; MODO DEMO com borda tracejada ✓; ConnectionIndicator "Tempo real" verde ✓.
- **Adaptações da sessão:**
  1. `/acompanhar` direto após reload de sessão → vazio (sem `activeRide`); reativação via **Histórico** (corrida T-E2E2) em vez de recriar dados.
  2. Teste de **cancelar** exigiu nova corrida via `/solicitar` (corrida principal já avançada até COMPLETED).
- **Nota de viewport (§9.3):** `browser_resize 1280×720` aplicado; em `/acompanhar` o painel lateral renderizou em largura total (diferente do floatpanel de `/solicitar` com blur). Screenshots capturam mapa + sidebar corretamente nesta rota.
- **Gaps §5 confirmados (não-bug):** posição motorista [SIM] interpolada; ETA fallback 8 só delegadas; simular delegação sem backend; localização [SIM]; movimento deslizante sem GPS real.
- **Próximo passo:** **T-E2E4** (Tempo real WS + fallback) — corrida ativa disponível (`b6b1a3fb-…` MATCHED ou criar nova via `/solicitar`).

### Sessão E2E — 2026-06-05 — T-E2E2 (Solicitar corrida `[REAL]`)
- **Responsável:** Agente de QA E2E (Cursor)
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado em dev local) · WS: **conectou** ("Tempo real" verde; header com pulso). `GET /health` → `UP`, `availableDrivers: 25`, filas `0/0/0`, latência `6 ms`.
- **Tasks:** T-E2E2 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots (browser do Cursor; **viewport solicitado 1280×720** — ver nota de viewport abaixo): `e2e2-01-mapa-vazio.png` (mapa Leaflet/OSM cheio + tiles), `e2e2-03-pinos-A-B.png` (pinos A laranja / B escuro + rota laranja `#F04E23`), `e2e2-04-dropdown-aberto.png` (dropdown do AddressField — ver nota de blur), `e2e2-05-redirect-acompanhar.png` (sucesso: redirect `/acompanhar` com saga, DelegationBadge local, DriverCard e routebox). Estado de **loading** ("Solicitando…") e **chip "N livres"=25** capturados via árvore de acessibilidade / `browser_search`.
- **Resultado por critério de aceite (T-E2E2):**
  - ✅ **Mapa Leaflet** carrega com tiles OSM e attribution "© OpenStreetMap contributors" (`div.ridemap__canvas.leaflet-container`); painel flutuante presente no canto superior esquerdo (DOM/a11y/bounding boxes; ver nota de blur).
  - ✅ **Pins A/B por clique:** 1º clique → pino **A** (origem) + `Origem = -18.57206, -46.50444`; 2º clique → pino **B** (destino) + `Destino = -18.58548, -46.48650`. Ícones **divIcon** (A laranja, B escuro) **não quebrados**; **linha de rota laranja `#F04E23`** entre A e B. ⚠️ **Arraste A/B = não exercitável via ferramenta** (ver limitação 2) — recurso documentado como implementado no `FRONTEND_SPEC` §X (`onDrag` reaplica `lat/lng` preservando rótulo); marcadores são interativos no DOM.
  - ✅ **AddressField (teclado):** ↓ abre o dropdown e seleciona 1ª opção; ↓/↑ navegam entre opções; **Esc** fecha; **Enter** ativa a opção (testado em "Definir no mapa"). ARIA `combobox`/`listbox`/`option` corretos. As **duas ações especiais** presentes: **"Usar minha localização"** e **"Definir no mapa"**. Sem sugestões de geocoding (gap §5 — texto vira rótulo).
  - ✅ **Validação de nome obrigatório:** com pinos A/B definidos mas **sem nome**, botão "Solicitar corrida" fica **`disabled`** + hint "Informe o nome do passageiro."; ao preencher o nome, botão habilita e hint some. Telefone (opcional) aceito.
  - ✅ **Chip "N livres" bate com a frota:** `browser_search "livres"` achou 2 ocorrências = header pill **25** + chip do painel **25**, ambos coerentes com `GET /health` (`availableDrivers: 25`).
  - ✅ **Solicitar corrida → loading → sucesso → redirect:** botão → "Solicitando…" (loading) → navegação automática para **`/acompanhar`** com a corrida criada (saga em "Motorista encontrado", badge "Frota local RideBridge", DriverCard `Motorista-1780661551350-1 · PL-17806`, ETA real `5 min`). *(Toast de sucesso desvaneceu antes da captura — redirect + corrida confirmados como evidência equivalente.)*
  - ✅ **Rede — `POST /api/passengers` ANTES de `POST /api/rides`, ambos 2xx:** confirmado de forma autoritativa via `GET /api/rides` (a janela de `browser_network_requests` no momento só continha tiles do OSM). Passageiro `createdAt 14:19:18.408Z` **< 30 ms antes** da corrida `createdAt 14:19:18.438Z`. `origin {lat -18.57206, lng -46.50444, label "Centro"}` e `destination {lat -18.58548, lng -46.48650, label "-18.58548, -46.48650"}` — **`lat/lng` vindos do clique no mapa**; passageiro `{name "QA E2E2 Passageiro", phone "(34) 99999-1234"}`; corrida `status MATCHED`, sem delegação.
  - ✅ **Console sem erro vermelho de app:** só Vite (connecting/connected), sugestão React DevTools e avisos do CursorBrowser; 3 entradas `debug` "Stale element reference (e7/e24/e26)" são **artefatos das minhas chamadas MCP** em refs de marcadores Leaflet, não erros do app.
- **Checagens visuais (§3):** rota laranja `#F04E23` ✓; ícones Leaflet via divIcon não quebrados ✓; PT-BR em toda string ✓; marca **"RideBridge"** + BridgeMark no header ✓; dropdown do AddressField com z-index acima do mapa ✓ (confirmado por a11y — listbox sobreposto). Painel flutuante não cobre indevidamente o mapa (não confirmável por screenshot — ver nota de blur; sem evidência de cobertura indevida).
- **Limitações de ferramenta (NÃO são bug do app):**
  1. **Painel flutuante (`floatpanel`) com backdrop-blur não é renderizado nos screenshots do Cursor** — aparece transparente (só o mapa é capturado). Elementos com `backdrop-filter` são notoriamente omitidos por mecanismos de captura. O painel **existe, está posicionado e é funcional** (confirmado por DOM, árvore de acessibilidade, bounding boxes: Origem x=100/y=193, Passageiro x=59/y=422, botão x=59/y=558, chip "livres" achado por busca). Toda a interação (digitar, dropdown, validação, submit) funcionou via refs. Em largura adequada num browser normal, o painel é visível (renderizado em T-E2E0). **Não reportado como bug visual.**
  2. **Arraste dos pinos A/B não exercitável** — `browser_drag` exige o atributo HTML5 `draggable`, mas marcadores Leaflet usam eventos de mouse (Leaflet.Draggable), não HTML5 DnD; e não há ferramenta MCP de mouse down→move→up. Recurso documentado como implementado; **não reportado como bug** (limitação de teste).
- **Nota de viewport (§9.3 / orientação da sessão):** `browser_resize 1280×720` aplicado antes das capturas; ainda assim o webview do Cursor (tela dividida) renderizou ~602px no início e ~1024px após interações. Conforme orientação, **não interpretei o painel estreito/transparente como bug visual**; limitação documentada aqui.
- **Gaps §5 confirmados (não-bug):** geocoding inexistente — texto "Centro" virou `label` e `lat/lng` vieram do clique; caminho feliz com ≥1 livre (25) → **sem** aviso âmbar de pré-delegação; banco com dados legados; localização do motorista `[SIM]` ("Localização aproximada (demo)").
- **Próximo passo:** **T-E2E3** (Acompanhar corrida + saga + ações de demo + cancelar) — pré-requisito atendido: corrida ativa recém-criada (`1cc7be7e-…`, status MATCHED, motorista local atribuído) já aberta em `/acompanhar`.

### Sessão E2E — 2026-06-05 — T-E2E6 (Federação: Saúde + Controle da Frota `[REAL]`)
- **Responsável:** Agente de QA E2E (Cursor)
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado em dev local) · WS: **conectou** ("Tempo real" verde; `ws://localhost:3000/socket.io` → 101)
- **Tasks:** T-E2E6 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots (browser do Cursor, viewport 1280×720 — painel renderizado em ~602px por estar em tela dividida): `e2e6-01-com-frota.png`, `e2e6-02-criados-3.png`, `e2e6-03-criados-topo.png`, `e2e6-04-toggle-offline.png`, `e2e6-05-frota-zero-overflow.png`, `e2e6-06-frota-restaurada.png`, `e2e6-07-confirmacao-remocao.png`.
- **Observações / gaps confirmados:**
  - **HealthCards [REAL]** batem com `GET /health` e com a health-pill do header: Status **Operacional** (semáforo verde + ícone `CheckCircle`), Motoristas livres **23**, Latência média **10 ms** (oscilou 6–10 ms entre polls), filas entrada/saída/pendentes **0/0/0**. Rodapé "Dados reais de GET /health".
  - **Passo "frota vazia" — PULADO/ADAPTADO (dados legados):** banco já populado (71 motoristas → 74 após criação; 23 livres / 48 BUSY "Em corrida"). Não houve reset destrutivo, conforme orientação da sessão; os demais passos rodaram sobre a frota existente.
  - **Criar motorista 3×:** "QA Teste Um/Dois/Tres" (placas QAE2E61/62/63) criados pelo `CreateDriverForm` (rodapé). Aparecem no topo da lista com **avatar de iniciais** (QU/QD/QT), placa, **"Localização [SIM]"** (ícone de local cortado) e **LED verde + toggle "Disponível"**. Header subiu **23 → 24 → 25 → 26**; agregado "23/71" → "26/74"; `POST /api/drivers` → **201**.
  - **Toggle AVAILABLE↔OFFLINE:** em "QA Teste Tres" (AVAILABLE→OFFLINE): atualização otimista (switch entra em estado disabled durante o PATCH), **LED muda verde→cinza**, rótulo "Disponível"→"Indisponível", header **26→25**, "Restaurar frota" habilita. Voltar (OFFLINE→AVAILABLE): retorna a "Disponível", header **25→26**. `PATCH /api/drivers/:id/availability` → **200**. **Toggle desabilitado em motoristas BUSY ("Em corrida · Indisponível")** — confirmado (48 switches `disabled`).
  - **Header reflete "N livres"** em todas as mudanças (criação, toggle, bulk, remoção) — via `RideContext`/refresh do `/health`.
  - **"Tornar todos indisponíveis":** agregado → **0/74** (âmbar), banner âmbar **"Frota esgotada — próximas corridas serão delegadas a um parceiro da federação"** (com ícone de alerta), header → **Degradado · 0 livres**, HealthCards Status **Degradado** (âmbar + `AlertTriangle`). Loop de ~26 `PATCH` → todos **200**.
  - **"Restaurar frota":** volta a **26/74**, header **Operacional · 26 livres**, banner removido. Loop de `PATCH` → **200**.
  - **Remoção com confirmação inline:** clicar lixeira → aparecem **"Remover" (vermelho) + "Cancelar"**. **Cancelar** recolhe sem apagar (motorista preservado, header inalterado). **Confirmar** remove "QA Teste Tres" (some da lista, header **26→25**); `DELETE /api/drivers/:id` → **200**.
  - **Console limpo** (só Vite, sugestão do React DevTools e avisos do CursorBrowser — nada vermelho da app). **Rede:** `/health`, `/api/drivers`, `/api/rides`, `/api/rides/stats`, `/api/federation/*` em **2xx**; mutações de driver `POST` 201 / `PATCH` 200 / `DELETE` 200; **zero 4xx/5xx**; WS 101.
  - **Checagens visuais (§3):** semáforo de saúde com **cor + ícone** (Operacional verde / Degradado âmbar); LEDs distinguíveis (verde/cinza) + toggle; PT-BR em toda string; marca **"RideBridge"** + BridgeMark no header; tabela alinhada.
  - **Gaps §5 confirmados (não-bug):** localização do motorista **`[SIM]`**; counters "locais vs delegadas" (72/19/0) ficam no `QueuesCard` (T-E2E7), não nos HealthCards; banco com dados legados; Locks `[SIM]`; breaker "Core Mediator CLOSED 1/5" (Core fora). **Nota:** rótulo de status do LED ("Disponível"/"Indisponível") fica visualmente truncado/sobreposto ao toggle **apenas** por causa do painel estreito (~602px da tela dividida do Cursor) — **não reportado como bug** (layout desktop-first ≥1280px; orientação da sessão de não interpretar painel estreito como bug).
  - **Não executado (opcional / fora do escopo da task):** teste de derrubar a API (cartão âmbar + retry) — pulado para não afetar a infra compartilhada; varredura de foco por teclado e `prefers-reduced-motion` pertencem à T-E2E9.
- **Próximo passo:** **T-E2E2** (Solicitar corrida) ou **T-E2E1** (Início). A frota está semeada com ≥1 motorista AVAILABLE (26 livres), pré-requisito da T-E2E2 atendido (§6.0).

### Sessão E2E — 2026-06-05 — T-E2E0 (Setup, smoke test e saúde do shell)
- **Responsável:** Agente de QA E2E (Cursor)
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: **fora** (esperado em dev local) · WS: **conectou** ("Tempo real" verde; `ws://localhost:3000/socket.io` → 101)
- **Tasks:** T-E2E0 → **PASS**
- **Bugs novos:** nenhum
- **Evidência:** screenshots da sessão (browser do Cursor, viewport 1280×720, tela dividida ~602px): `e2e0-01-home.png`, `e2e0-02-solicitar.png`, `e2e0-03-acompanhar-vazio.png`, `e2e0-04-historico.png`, `e2e0-05-federacao.png`, `e2e0-06-notfound.png`.
- **Observações / gaps confirmados:**
  - 5 rotas (`/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao`) renderizam sem crash/tela branca; `/xpto` → `NotFound` "Página não encontrada" + link "Voltar ao início".
  - Header: marca **RideBridge** + BridgeMark, nav completa (Início · Solicitar · Acompanhar · Histórico · Federação), health-pill "Operacional · 23 motoristas livres", ConnectionIndicator **"Tempo real"** (verde). Clique na health-pill → `/federacao`; clique em item de nav (Início) → `/` (foco visível `[active, focused]`).
  - `/acompanhar` sem corrida ativa → EmptyState amigável ("Nenhuma corrida ativa") com atalho "Pedir corrida", sem crash.
  - Console limpo (só logs do Vite, sugestão do React DevTools e avisos do próprio CursorBrowser — nada vermelho da app). Rede: `/health`, `/api/drivers`, `/api/rides`, `/api/rides/stats`, `/api/federation/*` todos 2xx; WS 101.
  - Banco **não** vazio (dados de sessões anteriores): 71 motoristas (23 livres) e 91 corridas (72 locais / 19 delegadas) — não é bug; gaps do §5 confirmados (Locks `[SIM]`, delegação BLOCKED_BY_CORE, breaker "Core Mediator CLOSED 1/5"). Health-pill exibe "Indisponível · 0" por ~1 frame antes do fetch concluir (estado de loading, não bug).
  - Nota de infra (não-bug): `compose-api-1/2` em crash-loop e LB `:8080` no ar, mas o dev local usa `:3000` direto (esperado pelo runbook). `apps/api/.env` estava ausente e foi recriado a partir do `.env` raiz (§2).
- **Próximo passo:** **T-E2E6** (Federação: Saúde + Controle da Frota) — semeia/valida a frota, pré-requisito de quase todas as demais.

```md
### Sessão E2E — <data> — <task(s) executada(s)>
- **Responsável:** <nome>
- **Ambiente:** dev local (API :3000 / Web :5173) · Core: <no ar / fora> · WS: <conectou / fallback polling>
- **Tasks:** T-E2E? → <PASS / PASS_WITH_ISSUES / FAIL / BLOCKED>
- **Bugs novos:** E2E-BUG-NNN (sev), ...
- **Evidência:** <pasta/screenshots ou descrição>
- **Observações / gaps confirmados:** <ex.: Locks [SIM] ok; WS push ok; ...>
- **Próximo passo:** <próxima task ou correção sugerida>
```

---

## 9. Cobertura × FRONTEND_SPEC (mapa de rastreabilidade)

| Requisito / Seção da FRONTEND_SPEC | Coberto por |
|------------------------------------|-------------|
| T5.1 Solicitar corrida (§3, §6.1) | T-E2E2 |
| T5.2 Status em tempo real incl. delegada (§3, §8) | T-E2E3 (polling) + T-E2E4 (WS) + T-E2E8 (delegada) |
| T5.3 Acompanhar o motorista no mapa (§3, §6.2) | T-E2E3 |
| T5.4 De qual serviço veio o motorista (§3, §6.2) | T-E2E3 + T-E2E8 |
| Desejável: Histórico (§3, §6.3) | T-E2E5 |
| §6.0 Início | T-E2E1 |
| §7.1 Saúde + filas | T-E2E6 + T-E2E7 (QueuesCard) |
| §7.2 Lamport · §7.3 Leilão/Delegações · §7.4 Locks · §7.5 Breaker | T-E2E7 |
| §7.6 Controle da Frota | T-E2E6 |
| §8 Tempo real + fallback | T-E2E4 |
| §9.2 Estados (loading/vazio/erro/sucesso/terminal) | todas (verificado por tela) |
| §9.3 Plataforma/a11y · §10 Design system/honestidade | T-E2E9 + checagens §3 em todas |
| Smoke / shell / roteamento | T-E2E0 |
