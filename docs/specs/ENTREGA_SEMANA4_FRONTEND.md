# Entrega da Semana 4 — Front-end (RideBridge)

> **Disciplina:** SIN142 — Sistemas Distribuídos
> **Projeto:** RideFleet / **RideBridge** (serviço de transporte em federação distribuída)
> **Semana do cronograma:** Semana 4 — 29/05 a 04/06 — *Front-end*
> **Requisito oficial atendido:** T5 (4,0 pts) — ver `docs/specs/PROJECT_SPEC.md` §7
> **Branch:** `feat/front-end` · **Commits relevantes:** `ea24ad8` (Fase 1 T-FE0..T-FE7), `9c45182` (Fase 3 — WebSocket T-FE8 + fiação [SIM]→real)
> **Data deste documento:** 05/06/2026
> **App:** `apps/web` (React 19 + Vite 6 + TypeScript)

Este documento descreve o front-end entregue na Semana 4, detalha **cada tópico previsto** para a semana e
comprova o funcionamento com **prints reais** capturados na aplicação em execução (navegador automatizado via
**Playwright**, contra o back-end e o banco reais). Todas as imagens estão em
[`assets/semana4-frontend/`](assets/semana4-frontend/).

---

## 1. Resumo executivo

O front-end do RideBridge é uma **SPA** (Single Page Application) que cumpre integralmente os itens obrigatórios
do requisito **T5** da Semana 4:

| # | Tópico da Semana 4 | Status | Evidência |
|---|---------------------|--------|-----------|
| 1 | **Solicitar corrida** (origem e destino) | ✅ Implementado | §6.1 |
| 2 | **Status em tempo real** (inclusive quando delegada) | ✅ Implementado (WebSocket + *fallback* polling) | §6.2 |
| 3 | **Indicação de qual serviço veio o motorista** (transparência da delegação) | ✅ Implementado | §6.3 |
| 4 | **Acompanhar o motorista** (mapa **ou** progresso) | ✅ Implementado (mapa Leaflet **e** stepper de progresso + ETA) | §6.4 |
| 5 | **Histórico de corridas** (desejável) | ✅ Implementado | §6.5 |
| 6 | **Qualidade visual / responsividade** | ✅ Implementado | §6.6 |
| 7 | **Feedback visual de espera/erro** | ✅ Implementado | §6.7 |

Além do mínimo exigido, o app traz um **diferencial**: um **Painel da Federação** (§7) que torna *visíveis* os
mecanismos de Sistemas Distribuídos normalmente escondidos no back-end — **relógios de Lamport**, **delegação/leilão**,
**locks** e **circuit breaker** — reforçando T1 (Observabilidade) e a Apresentação final.

---

## 2. Visão geral do front-end

### 2.1 Conceito do produto

O **RideBridge** é um app de transporte (estilo Uber/99) que pertence a uma **federação** de serviços. Quando a
frota local fica sem motoristas ou congestiona, a corrida é **delegada** a um parceiro, por um leilão mediado pelo
**Core**. O front tem dois objetivos que coexistem:

1. **App de transporte crível** para o passageiro (pedir, acompanhar no mapa, ver ETA e a origem do motorista).
2. **"Sala de controle" da federação** para o avaliador (ver delegação, leilão, locks, circuit breaker e ordenação
   causal **ao vivo**).

> *"Um app de corrida bonito por fora, com uma sala de controle da federação distribuída por dentro."*

### 2.2 Stack e decisões técnicas

| Item | Escolha | Observação |
|------|---------|------------|
| Framework | **React 19 + Vite 6 + TypeScript** | base do monorepo (`apps/web`) |
| Roteamento | **react-router-dom** | URLs reais: `/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao` |
| Mapa | **Leaflet + OpenStreetMap** | mapa **real**, sem token/billing |
| Tempo real | **Socket.IO** (`socket.io-client`) | evento `ride.updated`; *fallback* automático para polling |
| Tipos compartilhados | **`@ridefleet/shared`** | enums/DTOs reaproveitados entre API e Web |
| Ícones | **lucide-react** | — |
| Estado global | **`RideContext`** | mantém `activeRide`, `rides`, `drivers` e status de conexão ao trocar de rota |
| Idioma | **PT-BR** | toda a UI |
| Marca | **RideBridge** (logo "ponte") | nome técnico dos pacotes permanece `ridefleet` |

### 2.3 Arquitetura de informação (telas)

```txt
RideBridge Web
├── 🏁 Início                       rota /            (cartão de visita + estado da federação)
├── 🚗 App do passageiro
│   ├── Solicitar corrida           rota /solicitar   (mapa + origem/destino)
│   ├── Acompanhar corrida ativa    rota /acompanhar  (mapa + saga + ETA + delegação)
│   └── Histórico                   rota /historico   (lista + filtros + transparência)
└── 🛰️ Painel da Federação          rota /federacao   (mecanismos de SD ao vivo)
```

### 2.4 Tela inicial (Home)

Ponto de entrada com a marca, frase-guia e o **estado da federação num relance** (status, motoristas livres) lido
de `GET /health` em tempo real. No canto superior direito há o **indicador de conexão** (*"Tempo real — Conectado por
WebSocket"*) e a **health-pill** (*"Operacional · 25 motoristas livres"*).

![Tela inicial do RideBridge](assets/semana4-frontend/s4-01-home.png)
*Figura 1 — Home: marca, atalhos (Pedir corrida / Painel da Federação) e estado real da federação (`/health`).*

---

## 3. Como reproduzir as evidências (ambiente)

Os prints deste documento foram capturados com a stack **real** no ar:

```bash
# camada de dados (Docker)
docker compose -f infra/compose/docker-compose.yml up -d postgres redis

# API NestJS local em :3000 (back-end real)
pnpm --filter @ridefleet/api db:push
pnpm --filter @ridefleet/api build && (cd apps/api && node dist/main.js)   # :3000

# Front-end (Vite) em :5173
pnpm --filter @ridefleet/web dev                                           # :5173
```

Estado no momento da captura: `GET /health` → `UP`, **25 motoristas livres** (73 no total), agregados de domínio
`GET /api/rides/stats` → `{ local: 74, delegatedOut: 19, delegatedIn: 0 }`. O **Core foi mantido ausente de
propósito** — é o cenário que exercita o *circuit breaker* e a compensação de delegação (ver §7).

> **Nota de honestidade:** o WebSocket conecta **direto à instância** (`:3000`), não pelo *load balancer* Nginx
> (host `:8081` / rede Docker `api-lb:8080`), porque o LB é round-robin sem *sticky session* / *upgrade* de WS. Os dados de domínio (corridas,
> motoristas, saúde) passam pela API normalmente.

---

## 4. Convenção de honestidade de dados

Seguindo a regra de ouro do projeto (*nada de "maquiar" a demo*), cada superfície marca claramente a procedência do
dado:

| Marca | Significado | Exemplos nesta entrega |
|-------|-------------|------------------------|
| `[REAL]` | Dado/ação vindo de endpoint real | saúde, corridas, motoristas, ETA, **linha de Lamport**, **tentativas de delegação**, **circuit breaker** |
| `[SIM]` | Simulado no front para fins de demonstração | posição do motorista no mapa (não há GPS), prévia da delegação de saída, tabela de **locks** |
| `[DEP]` | Depende de algo que o Core ainda não expõe | propostas/vencedor do leilão (visão do Core) |

---

## 5. Mapeamento com o `IMPLEMENTATION_SPEC.md`

A tabela da Semana 4 no `IMPLEMENTATION_SPEC.md` (§4) listava vários itens como `PARTIAL`/`NEEDS_VALIDATION` no
*snapshot* anterior. Esta entrega os **fecha**:

| Requisito (IMPLEMENTATION_SPEC §4 — Semana 4) | Antes | Agora | O que mudou |
|-----------------------------------------------|-------|-------|-------------|
| Solicitar corrida (origem, destino) | DONE (texto) | ✅ **DONE** | Mapa Leaflet real, pinos A/B arrastáveis, autocomplete |
| Status em tempo real | PARTIAL (polling) | ✅ **DONE** | **WebSocket** (`ride.updated`) com *fallback* polling (T-FE8/T-BE1) |
| Indicação de delegação | DONE (texto) | ✅ **DONE** | Badge visual (ícone + cor + texto) na Track e `FleetTag` no Histórico |
| Acompanhamento (mapa/progresso) | PARTIAL (barra; ETA fixo) | ✅ **DONE** | Mapa + stepper + **ETA real** (haversine, T-BE3) |
| Histórico de corridas | DONE | ✅ **DONE** | Filtros Todas/Locais/Delegadas + resumo |
| Qualidade visual / responsividade | NEEDS_VALIDATION | ✅ **Validado** | Design system fechado; layout adapta de ~820px a telas grandes |
| Feedback visual de espera/erro | PARTIAL | ✅ **DONE** | *Loading*, *empty states*, *toasts*, mensagens de erro |

---

## 6. Detalhamento dos tópicos da Semana 4

### 6.1 Solicitar corrida (origem e destino) — `[REAL]`

**Arquivo:** `apps/web/src/pages/Request.tsx` · **Componentes:** `RideMap`, `AddressField`.

A tela de solicitação tem o **mapa Leaflet/OpenStreetMap em tela cheia** e um **painel flutuante** com o formulário.
O usuário define **origem (A)** e **destino (B)**:

- por **clique no mapa** (1º clique = origem, 2º = destino), com pinos **A/B arrastáveis** para ajuste fino; ou
- pelos **campos com autocomplete** (`AddressField`), navegáveis por teclado (↑/↓/Enter/Esc), com as opções
  *"Usar minha localização"* e *"Definir no mapa"*.

O botão **Solicitar corrida** só habilita quando há **origem com coordenadas, destino com coordenadas e nome do
passageiro** — feedback claro do que falta. Ao enviar, o front cria o passageiro (`POST /api/passengers`) e a corrida
(`POST /api/rides`) e transita automaticamente para a tela de acompanhamento.

![Solicitar corrida — estado inicial](assets/semana4-frontend/s4-02-solicitar-vazio.png)
*Figura 2 — Tela "Solicitar corrida": mapa real + painel com Origem (A), Destino (B), Passageiro e Telefone. Chip "24 livres" (dado real).*

![Solicitar corrida — autocomplete do endereço](assets/semana4-frontend/s4-03-solicitar-autocomplete.png)
*Figura 3 — Campo de endereço com autocomplete e atalhos "Usar minha localização" / "Definir no mapa".*

![Solicitar corrida — formulário preenchido](assets/semana4-frontend/s4-04-solicitar-preenchido.png)
*Figura 4 — Origem e destino marcados no mapa (pinos A/B + rota), passageiro informado e botão "Solicitar corrida" habilitado.*

---

### 6.2 Status em tempo real (inclusive quando delegada) — `[REAL]`

**Arquivos:** `apps/web/src/lib/socket.ts`, `apps/web/src/context/RideContext.tsx`, `apps/web/src/components/ConnectionIndicator.tsx`.

O front assina o **gateway Socket.IO** do back-end e entra na sala `ride:{id}` da corrida ativa. A cada transição de
estado, o back-end empurra o evento **`ride.updated`** com o `Ride` completo, e a UI atualiza **status, ETA, badge de
delegação e posição** sem recarregar. Se o socket cair, o app **degrada silenciosamente para *polling*** de
`GET /api/rides/:id` (~2,5 s), sem quebrar a experiência. O **indicador de conexão** no header mostra qual modo está
ativo (*"Tempo real"* vs. *"Atualização periódica"*).

> **Evidência ao vivo:** durante a captura, ao avançar a saga pelo "Modo demo" (Confirmar → Iniciar), a tela
> refletiu cada transição **imediatamente via push** — o stepper saiu de "Solicitada" para "Em trânsito" sem reload
> (Figuras 5 e 6). O indicador *"Conectado por WebSocket"* aparece no canto superior direito de **todas** as telas.

![Indicador de conexão WebSocket no header](assets/semana4-frontend/s4-01-home.png)
*Figura 5 (refà Fig. 1) — Pílula "Tempo real — Conectado por WebSocket" presente em todas as telas (canto superior direito).*

Esse requisito vale **inclusive para corridas delegadas**: o mesmo canal `ride.updated` carrega os campos
`delegatedFromService`/`delegatedToService`, refletidos na badge de delegação (§6.3).

---

### 6.3 Indicação de qual serviço veio o motorista (transparência da delegação) — `[REAL]`

**Componentes:** `DelegationBadge` (Track), `FleetTag` (Histórico) · **Lógica:** `apps/web/src/lib/labels.ts` (`delegationInfo`).

A transparência da delegação é comunicada **sempre com ícone + cor + texto** (nunca só por cor), em três variações,
com prioridade **entrada → saída → local**:

- **Vinda de parceiro** → *"Motorista da Frota {X}"* (badge azul).
- **Indo para fora** → *"Procurando parceiro via {Y}"* (badge âmbar, com aviso "buscando parceiro através do Core").
- **Local** → *"Frota local RideBridge"* (badge laranja).

Na tela de acompanhamento, a badge fica no topo da barra lateral e o cartão do motorista repete a frota de origem
(Figura 7). O botão **"Simular delegação"** (Modo demo) pré-visualiza o cenário de saída de forma **honestamente
marcada como `[SIM]`** (Figura 8).

![Badge de delegação de saída (pré-visualização [SIM])](assets/semana4-frontend/s4-07b-delegacao-out-badge.png)
*Figura 6 — Transparência da delegação de saída: "Procurando parceiro via parceiro-demo — Buscando parceiro através do Core (leilão da federação)", com aviso de que é simulação visual.*

No **Histórico** (§6.5), cada corrida exibe um `FleetTag` indicando se o motorista veio da **frota local** ou foi
**delegada** (Figura 11).

---

### 6.4 Acompanhar o motorista (mapa **e** progresso) — `[REAL]` + `[SIM]`

**Arquivo:** `apps/web/src/pages/Track.tsx` · **Componentes:** `RideMap`, `RideStatusStepper`, `EtaPill`, `DriverCard`.

A tela de acompanhamento atende o requisito por **dois meios simultâneos** (a spec pedia mapa *ou* progresso):

- **Mapa** com pinos de origem/destino, **linha do trajeto** e **marcador do motorista** se movendo pela rota
  (interpolação no front — claramente rotulada *"posição simulada — sem GPS real"* `[SIM]`, pois o back não emite GPS
  contínuo).
- **Stepper da saga** (a máquina de estados): `Solicitada → Motorista encontrado → Confirmada → Em trânsito →
  Concluída`, com subtítulo em cada passo.
- **ETA real** (`[REAL]`, T-BE3): o back popula `etaMinutes` no match local por heurística *haversine ÷ 30 km/h*. Na
  Figura 7, o ETA exibido é **"3 min"** (não mais o valor fixo de 8 min do *snapshot* anterior).
- **Cartão do motorista** (nome, placa, veículo, frota de origem) e **resumo da rota**.
- **Modo demo** segregado: Confirmar / Iniciar / Concluir / Simular delegação / **Cancelar corrida** (cancelamento é
  real — `POST /api/rides/:id/cancel`, T-BE2).

![Acompanhar — corrida local com motorista, ETA e saga](assets/semana4-frontend/s4-05-acompanhar-local.png)
*Figura 7 — Acompanhamento: mapa com pinos A/B + motorista, ETA "3 min" (real), badge "Frota local RideBridge", stepper da saga, cartão do motorista (placa PL-17806) e resumo da rota.*

![Acompanhar — saga avançada (Em trânsito) via push WebSocket](assets/semana4-frontend/s4-06-acompanhar-em-transito.png)
*Figura 8 — Mesma corrida após avançar a saga: "Solicitada", "Motorista encontrado" e "Confirmada" concluídos, "Em trânsito" ativo — atualizado em tempo real via `ride.updated`.*

---

### 6.5 Histórico de corridas — `[REAL]`

**Arquivo:** `apps/web/src/pages/History.tsx` · **Componentes:** `RideHistoryTable`, `FleetTag`, `SegTabs`.

Lista de corridas com **origem → destino**, **status em PT-BR** (rótulo + cor), **horário** e o **`FleetTag`** de
transparência (local vs. delegada). Inclui **filtros segmentados** (Todas / Locais / Delegadas), **paginação**
("Carregar mais") e uma **barra lateral de resumo** (Concluídas / Em trânsito / Canceladas / Total) com contagens
reais de `GET /api/rides`. Clicar em uma corrida a seleciona como ativa e leva ao acompanhamento.

![Histórico — todas as corridas](assets/semana4-frontend/s4-08-historico-todas.png)
*Figura 9 — Histórico: filtros (Todas 94 / Locais 75 / Delegadas 19), lista com rota, status PT-BR e horário, e resumo lateral com contagens reais.*

![Histórico — filtro de corridas delegadas](assets/semana4-frontend/s4-09-historico-delegadas.png)
*Figura 10 — Filtro "Delegadas": `FleetTag` "Delegada · core-pending" e estados "Delegada"/"Falhou" (cenário de overflow com Core ausente).*

---

### 6.6 Qualidade visual e responsividade

**Arquivos:** design system em `apps/web/src/components/ui/*` e `*.css` por página.

O design system está **fechado** (tokens de cor, tipografia, raio, sombra; primitivos `Button`, `Card`, `Badge`,
`Toast`, `Skeleton`, `EmptyState`). A plataforma-alvo é **desktop/web** (otimizada para telas largas, inclusive
projetor), e o layout **adapta com elegância** para larguras menores: os blocos lado a lado passam a empilhar.

A acessibilidade é tratada: contraste, foco visível (`:focus-visible`), navegação por teclado nas ações e a regra de
**nunca comunicar estado só por cor** (sempre cor + ícone/rótulo).

![Responsividade — layout em largura reduzida (~820px)](assets/semana4-frontend/s4-16-responsividade-820.png)
*Figura 11 — A Home em ~820px de largura: o conteúdo reflui mantendo legibilidade e hierarquia.*

---

### 6.7 Feedback visual de espera e de erro

Toda superfície que busca dados cobre os **quatro estados obrigatórios**: **loading** (skeleton, nunca tela em
branco), **vazio** (mensagem orientadora), **erro** (mensagem clara) e **sucesso**. Botões mostram *spinner* enquanto
a ação está em andamento; *toasts* confirmam sucesso/erro de operações assíncronas. Estados **terminais**
(Concluída/Cancelada/Falhou) encerram animações e desabilitam ações.

![Estado vazio do acompanhamento](assets/semana4-frontend/s4-17-acompanhar-vazio.png)
*Figura 12 — Exemplo de *empty state*: "Nenhuma corrida ativa" com CTA "Pedir corrida" — orienta o usuário em vez de mostrar tela vazia.*

---

## 7. Diferencial — Painel da Federação (observabilidade de SD)

**Arquivo:** `apps/web/src/pages/Federation.tsx`.

Vai além do T5 e torna **verificáveis** os mecanismos de Sistemas Distribuídos. Cada cartão marca a procedência do
dado (`[REAL]`/`[SIM]`/`[DEP]`), com links para Grafana (`:3001`) e Prometheus (`:9091`).

### 7.1 Visão geral / Saúde e Controle da Frota — `[REAL]`

KPIs de `/health` (status, motoristas livres, latência média, filas, corridas pendentes) e o **Controle da Frota**:
tabela de motoristas com **toggle de disponibilidade**, "Tornar todos indisponíveis" / "Restaurar frota" e criação/
remoção. É a **alavanca da demo**: zerar a frota força o próximo pedido a **delegar** (overflow → delegação).

![Painel da Federação — KPIs de saúde + Controle da Frota](assets/semana4-frontend/s4-10-federacao-overview.png)
*Figura 13 — Saúde (dados reais de `/health`) e Controle da Frota (gestão real de motoristas que dispara o cenário de overflow).*

### 7.2 Linha causal — Relógios de Lamport (REQ 5) — `[REAL]`

Linha do tempo dos eventos da corrida ativa **ordenada pelo relógio lógico de Lamport**, reconstruindo a relação
*happened-before*. Cada evento mostra o número de Lamport (L8, L9, …), o tipo (`ride_requested`, `ride_matched`, …),
o serviço de origem (atualmente `group-17`), a transição de estado e o horário. Dado **real** vindo de
`GET /api/rides/:id/events`.

![Linha causal — relógios de Lamport](assets/semana4-frontend/s4-14-federacao-lamport.png)
*Figura 14 — Ordenação causal real por Lamport (L8→L11) para a corrida `4dce4055…`, com serviço de origem e transições de estado.*

### 7.3 Delegação ao Core — tentativas reais (REQ 3) — `[REAL]`

Histórico **real** das tentativas deste serviço de delegar corridas ao Core (`DelegationAttempt`): corrida, tentativa,
destino, motivo (overflow) e status. As **propostas dos parceiros e o vencedor do leilão** são visão do Core e, por
honestidade, **não** são fabricadas aqui (`BLOCKED_BY_CORE`).

![Delegação ao Core — tentativas reais](assets/semana4-frontend/s4-11-federacao-delegacao-core.png)
*Figura 15 — Tabela real de tentativas de delegação (overflow), com destino e status — alimentada por `GET /api/federation/delegations`.*

### 7.4 Circuit breaker (REQ 4) — `[REAL]`

Estado **real** do *circuit breaker* client-side sobre a dependência Core (CLOSED / OPEN / HALF-OPEN), com contador de
falhas. Sem o Core no ar, ele abre **de propósito** — é o comportamento defensivo esperado.

![Circuit breaker — estado real](assets/semana4-frontend/s4-13-federacao-circuit-breaker.png)
*Figura 16 — Circuit breaker sobre o Core: estado e contador de falhas reais (`GET /api/federation/breakers`).*

### 7.5 Locks distribuídos (REQ 1) — `[SIM]`

Lista de locks por corrida (em posse / aguardando / expirado, com *lease*/TTL). Marcado **honestamente como `[SIM]`**:
o back ainda não expõe leitura de locks (vira `[REAL]` quando o Core/back disponibilizar).

![Locks distribuídos — dados ilustrativos [SIM]](assets/semana4-frontend/s4-12-federacao-locks.png)
*Figura 17 — Locks distribuídos, claramente marcados como dado de exemplo `[SIM]`.*

---

## 8. Qualidade de código e testes

A entrega foi validada por uma suíte de testes em duas camadas (ver `docs/specs/FRONTEND_SPEC.md` §18):

- **Unidade (L1):** 44 testes — incluindo `labels`/`delegationInfo` e o **contrato do `api.ts`** do front
  (`apps/web/src/api.spec.ts`, `apps/web/src/lib/labels.spec.ts`), além de ETA (haversine), ordenação de Lamport,
  state machine e circuit breaker no back.
- **E2E / contrato HTTP (L2):** 20 testes contra a stack real — ciclo de vida da corrida, cancelamento,
  overflow→delegação, `:id/events` ordenado, **contrato de rotas que o front consome** e **push por WebSocket**.

Gates `typecheck` e `lint` (API + Web) verdes.

> **Correção aplicada durante a validação visual desta entrega:** ao capturar os prints, identificou-se que o painel
> flutuante da tela *Solicitar corrida* ficava **atrás** dos *tiles* do Leaflet (os z-index internos do Leaflet,
> 200–700, "vazavam" porque o contêiner do mapa não criava um *stacking context* próprio). Corrigido com uma mudança
> mínima de CSS em `apps/web/src/pages/Request.css` (`.request__map { z-index: 0; isolation: isolate; }`). As Figuras
> 2–4 já refletem o formulário corretamente visível.

---

## 9. Limitações conhecidas e próximos passos

| Item | Situação | Observação |
|------|----------|------------|
| Posição do motorista no mapa | `[SIM]` | Não há GPS contínuo do back; interpolação rotulada como demonstrativa |
| Propostas/vencedor do leilão | `[DEP]`/`BLOCKED_BY_CORE` | São visão do Core; não fabricadas no front |
| Leitura de locks | `[SIM]` | Aguarda o back/Core expor estado de locks |
| WebSocket via load balancer | Conexão direta à instância (`:3000`) | LB Nginx é round-robin sem *sticky*/upgrade de WS |
| ETA de corridas delegadas | nulo | ETA real só no match local; delegadas seguem sem ETA |
| Autenticação | fora de escopo | Conforme spec, sem telas de login |

---

## 10. Índice de evidências (prints reais)

Todas em [`assets/semana4-frontend/`](assets/semana4-frontend/), capturadas com Playwright contra a aplicação em
execução (back-end + banco reais):

| Arquivo | Conteúdo |
|---------|----------|
| `s4-01-home.png` | Home + indicador WebSocket + estado real da federação |
| `s4-02-solicitar-vazio.png` | Solicitar corrida — estado inicial (mapa + formulário) |
| `s4-03-solicitar-autocomplete.png` | Campo de endereço com autocomplete |
| `s4-04-solicitar-preenchido.png` | Origem/destino no mapa + botão habilitado |
| `s4-05-acompanhar-local.png` | Acompanhamento (mapa, ETA real, saga, motorista, badge local) |
| `s4-06-acompanhar-em-transito.png` | Saga avançada em tempo real (Em trânsito) |
| `s4-07-acompanhar-delegacao-sim.png` | Barra lateral da Track em modo demo |
| `s4-07b-delegacao-out-badge.png` | Badge de delegação de saída (`[SIM]`, honesto) |
| `s4-08-historico-todas.png` | Histórico — todas as corridas + resumo |
| `s4-09-historico-delegadas.png` | Histórico — filtro de delegadas (`FleetTag`) |
| `s4-10-federacao-overview.png` | Federação — saúde + Controle da Frota |
| `s4-11-federacao-delegacao-core.png` | Federação — tentativas reais de delegação |
| `s4-12-federacao-locks.png` | Federação — locks (`[SIM]`) |
| `s4-13-federacao-circuit-breaker.png` | Federação — circuit breaker (`[REAL]`) |
| `s4-14-federacao-lamport.png` | Federação — linha causal de Lamport (`[REAL]`) |
| `s4-15-federacao-controle-frota.png` | Federação — Controle da Frota (motoristas) |
| `s4-16-responsividade-820.png` | Responsividade em largura reduzida |
| `s4-17-acompanhar-vazio.png` | *Empty state* do acompanhamento |

---

*Documento gerado para a entrega da Semana 4. Front-end: `apps/web` (branch `feat/front-end`).*
