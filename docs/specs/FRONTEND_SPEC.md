# FRONTEND_SPEC — RideBridge Web (apps/web)

> Especificação **funcional, visual e de implementação** do front-end — **fonte única** do RideBridge Web.
> Esta versão **consolida** toda a história do front num só documento: a spec funcional original, a
> prototipação aprovada (Claude Design), a realidade do código (`apps/api`, `@ridefleet/shared`), o
> **pente-fino visual/UX** (crítica Fable 5 → execução) e a **migração de mapa Leaflet → Mapbox GL**.
> Os documentos satélite que existiram durante o caminho (`ENTREGA_SEMANA4_FRONTEND`, `UI_CRITIQUE_FABLE5`,
> `UI_PENTE_FINO`, `MIGRACAO_MAPA_MAPBOX`, `HANDOFF_PENTE_FINO_UI`) foram **absorvidos aqui** e removidos.
> Contrato oficial da disciplina: [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §7 (T5). Backend: [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md).

> **Para retomar numa nova sessão:** leia a **§17 (Checkpoint atual)** para o estado, depois a **§4 (decisões)**
> e a **§15 (tasks)**. Cada task é um briefing condensado (objetivo, entrega, decisões). Não invente endpoints
> fora da §11.

---

## 0. Como ler este documento

- **§1–4**: contexto (produto, personas, requisito T5, decisões de front F1–F11).
- **§5–9**: arquitetura de informação, telas, componentes, estados e tempo real — o coração funcional.
- **§10**: **design system concreto** (tokens, marca, tipografia, guardrails do pente-fino).
- **§11**: contrato de dados (endpoints e tipos reais) · **§12**: dependências de backend (todas resolvidas).
- **§13**: fora de escopo · **§14**: critérios de aceite verificáveis.
- **§15**: **tasks de implementação** em 5 fases (FE0–8, BE1–6, pente-fino T-PF*, migração T-MB*).
- **§16**: log de reconciliação (protótipo × spec × código × refino) · **§17**: **checkpoint atual** + histórico.

Convenção de marcação nas telas:

| Marca     | Significado                                                                               |
| --------- | ----------------------------------------------------------------------------------------- |
| `[REAL]`  | Dado/ação suportado por endpoint próprio (§11) **ou** serviço externo OSM sem token       |
| `[SIM]`   | Simulado no front para a demo (ex.: posição do motorista no mapa)                         |
| `[EXT]`   | Usa serviço público externo (OSRM/Nominatim — OSM, sem token); exige **fallback** offline |
| `[TOKEN]` | Depende do **access token do Mapbox** (`VITE_MAPBOX_TOKEN`)                               |
| `[DEP]`   | Dependia de algo que o backend precisava expor — **todos resolvidos** (ver §12)           |

Convenção de status das tasks (§15), herdada do `IMPLEMENTATION_SPEC`:

| Status            | Significado                                           |
| ----------------- | ----------------------------------------------------- |
| `DONE`            | Implementado, testado, evidência no repo              |
| `PARTIAL`         | Esqueleto/parte existe, falta complemento             |
| `PENDING`         | Ainda não começou                                     |
| `BLOCKED_BY_CORE` | Depende de entrega/decisão do Core (fora do nosso nó) |

---

## 1. Propósito e visão do produto

O **RideBridge** é um **serviço de transporte por aplicativo** (estilo Uber/99/Lyft) que faz parte de uma
**federação** de serviços de grupos diferentes. Quando o nosso serviço está congestionado ou sem motoristas,
ele **delega** a corrida para outro serviço da federação, através de um leilão mediado pelo **Core**.

> **Nota de marca:** o produto chama-se **RideBridge** na UI (marca aprovada, logo "ponte"/`BridgeMark`). O
> **nome técnico do projeto e dos pacotes permanece `ridefleet`** (`@ridefleet/shared`, repo `projeto-sd`); o
> **id anunciado ao Core** passou a ser `SERVICE_ID = 'group-17'`. Não renomear pacotes; trocar só a marca textual e o logo. Ver F7 (§4) e §16.

O front-end tem **dois objetivos que coexistem**:

1. **Ser um app de transporte crível** para o passageiro: pedir corrida, ver o motorista chegando no mapa,
   acompanhar status em tempo real e saber **de qual serviço** o motorista veio.
2. **Tornar visíveis os mecanismos de Sistemas Distribuídos** normalmente escondidos no backend:
   delegação/leilão, locks, saga (máquina de estados), circuit breaker e relógios lógicos de Lamport. É o
   diferencial na **apresentação** e na **arguição individual**.

> Frase-guia: _"Um app de corrida bonito por fora, com uma 'sala de controle' da federação distribuída por dentro."_

---

## 2. Personas e contexto de uso

| Persona                   | Quem é                                          | O que precisa                                                                | Onde aparece                               |
| ------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------ |
| **Passageiro**            | Usuário final pedindo corrida                   | Pedir corrida, acompanhar no mapa, saber ETA e origem do motorista, cancelar | App do passageiro (§6)                     |
| **Avaliador / Professor** | Arquiteto sênior que injeta falhas e faz stress | Ver delegação, leilão, locks, circuit breaker e ordenação causal **ao vivo** | Painel da Federação (§7)                   |
| **Equipe na demo**        | Nós, apresentando                               | Disparar cenários (corrida feliz, delegação, falha) de forma controlada      | Modo demo / Controle da Frota (§6.4, §7.6) |

> **Contexto de exibição:** apresentação em projetor/tela grande, possivelmente ao lado de dashboards do
> Grafana. Legível à distância, conta uma história clara em poucos segundos.

> **Não há autenticação** neste escopo. Não projetar telas de login/cadastro.

---

## 3. Requisito oficial que o front precisa cumprir (T5 — 4,0 pts)

De [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §7, item T5 — avaliado por **funcionalidade E qualidade visual/UX**:

1. **Solicitar corrida** informando **origem e destino**.
2. **Status em tempo real**, inclusive quando a corrida foi **delegada** a outro serviço.
3. **Acompanhar o motorista** — mapa **ou** progresso. → _Decisão: **mapa** (Mapbox GL, ver F1) **e** stepper de progresso._
4. **Indicar de qual serviço veio o motorista** (transparência da delegação).

Desejável (Semana 4): **histórico de corridas**.

Tudo acima é **obrigatório** e coberto pelas telas da §6. O painel de SD (§7) é o diferencial e reforça
T1 (Observabilidade) e a Apresentação.

---

## 4. Decisões de front (F1–F11)

| #       | Decisão                                                     | Implicação                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **F1**  | **Mapa: Mapbox GL** (`react-map-gl` v8)                     | Engine vetorial WebGL, estilo **Navigation day/night**, autenticado por **token** (`VITE_MAPBOX_TOKEN`, público `pk.*`, restrito por URL). Marcadores/rota/overlays e **todo o comportamento** preservados. _Histórico: a F1 original fixava **Leaflet + OSM sem token**; revertida em 2026-06-16 (a `MIGRACAO_MAPA_MAPBOX` a chamou de "F8", renumerada aqui — F8 já é roteamento). Migração T-MB0–7, §15.5._ |
| **F2**  | **Tempo real: WebSocket** (Socket.IO)                       | App reage a eventos empurrados (`ride.updated`), não a polling. Polling é **fallback** silencioso. Ver §8.                                                                                                                                                                                                                                                                                                     |
| **F3**  | **Escopo: App do passageiro + Painel da Federação**         | Duas áreas no mesmo app. Sem visão de motorista nem dashboard de operador.                                                                                                                                                                                                                                                                                                                                     |
| **F4**  | **Direção visual: FECHADA**                                 | A prototipação aprovada define a identidade; o pente-fino (§15.4) elevou a execução **dentro** dela. §10 é concreta.                                                                                                                                                                                                                                                                                           |
| **F5**  | **Sem autenticação**                                        | Nenhuma tela de login.                                                                                                                                                                                                                                                                                                                                                                                         |
| **F6**  | **i18n: PT-BR**                                             | Toda a UI em português do Brasil.                                                                                                                                                                                                                                                                                                                                                                              |
| **F7**  | **Marca de exibição: RideBridge; nome técnico: ridefleet**  | UI usa "RideBridge" + `BridgeMark`. Pacotes/serviço/repo permanecem `ridefleet`.                                                                                                                                                                                                                                                                                                                               |
| **F8**  | **Roteamento: react-router**                                | URLs reais (`/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao`), com **estado da corrida ativa em contexto global** ao trocar de rota (§5).                                                                                                                                                                                                                                                          |
| **F9**  | **Roteamento viário + geocoding: OSRM + Nominatim** `[EXT]` | Serviços OSM **públicos sem token**, com **fallback** offline (linha reta + haversine). Rota sobre as ruas, autocomplete/reverse geocode, localização inicial. Entregues no pente-fino (S6/S7).                                                                                                                                                                                                                |
| **F10** | **Tema dual day/night**                                     | Mapbox Navigation alterna day/night pelo tema do app; tokens de cor têm variante clara/escura.                                                                                                                                                                                                                                                                                                                 |
| **F11** | **Identidade "Calor honesto" (anti-rebrand)**               | Laranja de marca `#f04e23` + off-white quente + Inter + showcase ilustrado são **keeper**. Uma tentativa de rebrand "SaaS premium / Linear-Stripe" foi testada ao vivo e **rejeitada como slop** — nunca reintroduzir. O pente-fino refina dentro dessa identidade (§15.4).                                                                                                                                    |

**Stack técnica:** React 19 + Vite 6 + TypeScript. Ícones `lucide-react`. Tipos `@ridefleet/shared`.
**Dependências de front:** `react-router-dom`, **`mapbox-gl` + `react-map-gl`** (`@types/mapbox-gl` em dev),
`socket.io-client`. Variáveis: `VITE_API_BASE_URL`, `VITE_WS_URL`, **`VITE_MAPBOX_TOKEN`** (build-time; ver §11/§15.5).

---

## 5. Arquitetura de informação

App abre numa **tela de início**, com **duas áreas de trabalho** alternáveis por navegação persistente no header:

```txt
RideBridge Web
├── 🏁 Início                        ← abre primeiro (§6.0)            rota /
├── 🚗 Corrida (App do passageiro)
│   ├── Solicitar corrida            (§6.1)                           rota /solicitar
│   ├── Acompanhar corrida ativa     (§6.2)                           rota /acompanhar
│   └── Histórico                    (§6.3)                           rota /historico
└── 🛰️ Federação (Painel SD + operação)  (§7)                         rota /federacao
    ├── Visão geral / saúde          (§7.1)
    ├── Linha causal (Lamport)       (§7.2)
    ├── Leilão & delegação           (§7.3)
    ├── Locks                        (§7.4)
    ├── Circuit breaker              (§7.5)
    └── Controle da Frota            (§7.6)
```

- Navegação do header: **Início · Solicitar · Acompanhar · Histórico · Federação** + **health-pill** clicável
  (status + nº livres) + **`ConnectionIndicator`** (WS/polling/offline).
- Trocar de área **não pode perder** o estado da corrida ativa → **contexto global** (`RideContext`)
  guardando `activeRide`, `rides`, `drivers`, `health`, status de conexão.
- Uso em **notebook/desktop**; aproveitar largura para layouts lado a lado.

---

## 6. App do passageiro

### 6.0 Início `[REAL]` — `Home.tsx`

**Objetivo:** cartão de visita; impressionar nos primeiros segundos da demo.

- **Hero** com a marca RideBridge e frase-guia. H1 generoso (`clamp(34px, 3.6vw, 50px)`).
- **`Showcase`** ilustrado: diagrama Local → Core → Parceira com **pacote luminoso viajando** (~5,6s loop)
  - glow no nó Core; chips de procedência **`[SIM] · Exemplo do fluxo`** e **`[REAL] · Sua corrida · ao vivo`**;
    timeline cortada aos últimos passos.
- **`AmbientLayer`**: camada de fundo decorativa (`aria-hidden`) com hubs de frota e pacotes de delegação em
  `--urban-teal` via `offset-path` + `@keyframes`.
- **Estado da federação `[REAL]`** de `GET /health`: status (UP/DEGRADED/DOWN) + motoristas livres. **Sem
  métricas fabricadas** (latência/throughput/offsets cosméticos do protótipo foram ocultados — §10.7).
- **Faixa de reafirmação** em estado degradado/0-livres (ícone âmbar): _"Frota local sem carros livres agora —
  sua corrida é delegada a um parceiro automaticamente."_
- **Fallback de saúde indisponível:** ícone `AlertTriangle` âmbar + botão **"Tentar novamente"** (`.hero-ind__retry`).
- **Atalhos:** "Pedir corrida" (→ §6.1), "Painel da Federação" (→ §7), "Acompanhar" (só com `activeRide`).
- `prefers-reduced-motion` zera animações (diagrama no estado final).

### 6.1 Solicitar corrida `[REAL] + [EXT]` — `Request.tsx`, `AddressField.tsx`

**Objetivo:** definir origem e destino e pedir a corrida.

**Layout:** mapa Mapbox GL em tela cheia com **painel flutuante** sobreposto (canto superior esquerdo),
stepper visual _Rota → Passageiro → Confirmar_ (indicador, não wizard) e headline _"Para onde vamos?"_.

- **Origem (A) e destino (B):** por **clique no mapa** (1º = origem, 2º = destino) com pinos **A/B
  arrastáveis**, e por **`AddressField`** com **autocomplete Nominatim `[EXT]`** (debounce ~350ms, ≥3 chars),
  navegação por teclado (↑/↓/Enter/Esc). **Reverse geocode** no clique/arrasto (nome da rua). **Localização
  inicial** via `navigator.geolocation` (fallback `DEMO_CENTER`). Ações "Usar minha localização"/"Definir no mapa"
  no dropdown. Botão **inverter A↔B** (`.request__swap`, `ArrowUpDown`) ancorado entre os campos.
- **Rota real sobre as ruas `[EXT]`** via **OSRM** (`fetchRoute`): polyline seguindo o traçado viário +
  **distância/duração** (_"X,X km · ~N min"_, formatação progressiva min→h→dias). Fallback offline →
  linha reta tracejada + haversine, marcada _"~ rota estimada"_.
- **Card de disponibilidade** (dot verde "Operacional" / âmbar "Degradado") + **"N livres" `[REAL]`** +
  **pipeline de federação** (Local → Core → Parceira, segmento previsto destacado; `aria-label` descritivo).
- **Campos do passageiro:** **Nome (obrigatório)** + **Telefone (opcional, máscara BR automática)** — alimentam
  `POST /api/passengers`. Telefone só bloqueia submit se preenchido e < 10 dígitos.
- **Controles do mapa:** zoom (topo-direito no request, p/ liberar o card de frota), escala métrica, **toggle
  de tela cheia** (header do app permanece; mapa vai edge-to-edge), colapsar painel.
- Botão **Solicitar corrida** (loading). Fluxo: `createPassenger` → `requestRide` (com `lat/lng`) →
  `setActiveRide` → navega `/acompanhar`.
- **Estados §9.2:** vazio (hint de clique) · preenchendo · enviando · erro (`role=alert` + toast) · sucesso.

### 6.2 Acompanhar corrida ativa `[REAL] + [SIM]` — `Track.tsx`

**Objetivo:** ver a corrida em tempo real no mapa. Tela mais importante para a nota visual **e** para a
transparência da delegação. Atende o requisito por **dois meios** (mapa **e** progresso).

**Painel (topo → base):**

- **`RideStatusHero`** — ícone do status + headline + **"Chega em ~N min"** (ETA grande) + chips _"Frota local
  RideBridge"_ e conexão (_"WebSocket ativo"_). `aria-live="polite"`. COMPLETED mostra `CheckCircle2` verde
  e encerra a contagem.
- **`DelegationBadge` `[REAL]`** (cor + ícone, nunca cor sozinha): `in` azul _"Motorista da Frota {X}"_ (+ linha
  de calor _"A frota local lotou — a {parceira} assumiu. Você nem percebeu."_), `out` âmbar _"Procurando parceiro
  via {Y}"_, `local` laranja _"Frota local RideBridge"_. Prioridade in → out → local.
- **`DriverCard`** — avatar de iniciais (grafite), nome, placa (`tnum`), chip de frota (cor da delegação),
  _"◉ Localização aproximada · demo"_ `[SIM]`. Só com motorista atribuído e não delegando p/ fora.
- **`RideStatusStepper` horizontal** — 5 passos (`Solicitada → Motorista encontrado → Confirmada → Em trânsito →
Concluída`) com **horários reais `[REAL]`** de `GET /api/rides/:id/events` (HH:MM; passo sem evento → sem
  horário). Banners de `DELEGATED_OUT` (âmbar) e `CANCELLED/FAILED` (encerramento, passos esmaecidos).
- **Resumo de rota A→B** em duas linhas (título + endereço, `splitLabel`) + distância da rota.
- **"Cancelar corrida"** — **ação primária do passageiro** (botão laranja full-width, confirmação inline de 2
  toques), `POST /api/rides/:id/cancel` `[REAL]`; desabilitado em `DELEGATED_OUT` (custódia do Core) e terminal.
- **"Controle (demo)" ⓘ** — bloco secundário segregado: Confirmar / Iniciar / Concluir (saga real) + **Simular
  delegação** (`[SIM]`, pré-visualização honesta, sem chamada ao backend).
- **Beco sem saída resolvido (P0):** em estado terminal aparece **"Solicitar nova corrida"** (limpa `activeRide`
  → `/solicitar`).

**Mapa Mapbox GL:**

- Pins A/B `[REAL]` + **rota viária OSRM `[EXT]`** (mesma de §6.1) com pulso, `fitBounds` enquadrando a rota.
- **Marcador do motorista `[SIM]`** andando **sobre a geometria da rota** (`pointAlongRoute`, não em linha
  reta); só em `IN_TRANSIT`; estático sob `prefers-reduced-motion`; para em terminal.
- **Fase de aproximação `[SIM]`** (estilo Uber): spawn semeado **deterministicamente por `rideId`** 400m–2,5km
  de A; ~40% das corridas começam _"Finalizando outra corrida"_ com **ponto F** (drop-off) → trajeto
  **spawn → F → A → B** (pernas teal/cinza tracejadas). ETA da aproximação é `[SIM]` no balão e **não**
  sobrescreve o `etaMinutes` `[REAL]` do hero.
- **Overlays on-map:** card inferior esquerdo _"Corrida local · RideBridge / Acompanhamento em tempo real / ●
  WebSocket ativo"_ + **balão (Popup) permanente** seguindo o carro (_"Motorista a caminho · chega em N min"_);
  anel verde de confirmação em COMPLETED.

**Tempo real:** assina `ride.updated` (§8); atualiza status/ETA/badge/posição sem reload, transições animadas.
**Momento-chave da demo:** corrida vai de "Solicitada" → "Delegada" → **"Motorista da Frota X"**.

### 6.3 Histórico `[REAL]` — `History.tsx`

**Objetivo:** lista das corridas, com transparência de origem.

- **Timeline agrupada por dia** (cabeçalho sticky "Hoje"/"Ontem"/data; dot laranja no "Hoje"; itens de hoje
  levemente tintados); linhas densas dentro de um card por grupo (hover sem sombra elevada).
- Por corrida: **origem → destino** (pino A herda `--fleet-color`), **status** (Badge cor + dot + rótulo PT-BR),
  **horário** real (`createdAt`, `Intl.DateTimeFormat`), **`FleetTag`** por `delegationInfo` (local/in/out) com
  `SERVICE_LABELS` (nunca slug cru; `core-pending` → "Delegação em andamento").
- **Filtros `PillSelect`** (Todas/Locais/Delegadas) com **chip de contagem**; "Carregar mais" (paginação
  client-side); "Mostrando X de Y".
- **Resumo como barra de composição** (Total dominante + segmentos proporcionais Concluídas/Em trânsito/
  Canceladas + legenda) + cartão de transparência → `/federacao`.
- Clicar seleciona `activeRide` → `/acompanhar`. **Estados §9.2** por categoria; faixa offline-stale
  não-bloqueante quando há lista carregada.

**Dados:** `GET /api/rides`. (`SegTabs` foi **deletado** e migrado para `PillSelect` — §9.1.)

### 6.4 Ações de demonstração (transversal)

Disparar e observar cenários sem Postman: avançar a saga (Confirmar/Iniciar/Concluir, §6.2), **Simular
delegação** (`[SIM]`, §6.2), e o **Controle da Frota** (§7.6) como alavanca principal — zerar motoristas força a
próxima corrida a delegar (overflow → delegação). Ações de demo ficam **visualmente segregadas** da UX do
passageiro. O `tweaks-panel.jsx` do protótipo **não** foi portado (§16.6).

---

## 7. Painel da Federação (observabilidade dos mecanismos de SD) — `Federation.tsx`

Torna **verificáveis** os mecanismos de SD. Cada card declara procedência (`[REAL]`/`[SIM]`) via **`SdCard`**
(selo + rodapé). Links para Grafana (`:3001`) e Prometheus (`:9091`). Reestruturado no pente-fino (§15.4 F1–F4)
para conter o sprawl vertical (página caiu ~34%): **banner de overflow no topo**, **faixa causal de 1 linha**
(_"Frota esgota → Delega ao Core → Circuit breaker protege → Lamport ordena os eventos"_, termos clicáveis),
dois grupos **Operação × Mecanismos**, grade masonry equilibrada e 5 KPIs.

### 7.1 Visão geral / Saúde `[REAL]`

- KPIs de `/health`: **status** (semáforo cor + ícone), **motoristas livres**, **latência média (ms)**, **Filas**
  (entrada/saída/pendentes em mini-stats) e **Delegadas (saída)** (de `GET /api/rides/stats`).
- **Locais vs delegadas (in/out) `[REAL]`** (`RideFlowStats` de `GET /api/rides/stats`, T-BE5) — barra
  Local×Delegadas; **não** duplica as filas reais dos KPIs.

### 7.2 Linha causal — Relógios de Lamport (REQ 5) `[REAL]`

- Timeline de `GET /api/rides/:id/events` ordenada por `logicalTimestamp` (fallback `createdAt`), com `L{n}` em
  destaque, evento, transição de estado, `serviceOrigin` (inclui outros serviços) — reconstrói `happened-before`.
- Em repouso usa a corrida mais recente do histórico (chip "Última corrida (encerrada)"); batida no dot mais
  recente quando ativa (degrada sob reduced-motion).

### 7.3 Leilão & delegação (REQ 3) `[REAL]` + `BLOCKED_BY_CORE`

- **Tentativas reais de delegação** de `GET /api/federation/delegations` (`DelegationAttemptView[]`:
  PENDING/SUBMITTED/FAILED + destino/motivo/status), mais recente primeiro; **linha de resumo agregada** ("N
  tentativas · X falharam · Y enviadas"), tabela capada (preview 3, "Ver todas" rola dentro do card), `rideTag()`.
- **Motor de preço `[REAL]` (C-BE-08) + scatter-gather `[SIM]`** (T-FE9): o `AuctionPanel` exibe em dois blocos:
  1. **Breakdown da proposta** — distância haversine da corrida ativa → `R$ 5,00 (base) + R$ 2,50 × {X} km = R$ {Y}` + ETA
     em minutos; fórmula idêntica ao backend; badge `[REAL]`. Sem corrida ativa: placeholder instrucional.
  2. **Diagrama scatter-gather animado** — Core dispara → colunas de resposta (a nossa destacada com preço/ETA
     reais; os outros grupos com `?` marcados `[SIM]`) → seleção do vencedor. Status final via `DelegationAttemptView`
     (SUBMITTED → destaca nossa coluna em verde; FAILED → âmbar). `prefers-reduced-motion` colapsa para estado final.
- **Propostas dos parceiros e o vencedor do leilão** são visão do Core — **não fabricados** (slot "Grupo ?"
  honestamente `[SIM]` + texto _"visão do Core — não exposta"_). `BLOCKED_BY_CORE`.

### 7.4 Locks (REQ 1) `[SIM]`

- Locks por corrida (em posse / aguardando / expirado, lease/TTL), **honestamente marcados `[SIM]`** —
  `BLOCKED_BY_CORE`: o Core não expõe list/read e não persistimos os locks que adquirimos.

### 7.5 Circuit breaker (REQ 4) `[REAL]`

- Estado **real** do breaker client-side sobre a dependência **Core** (CLOSED/OPEN/HALF-OPEN, contador de
  falhas) de `GET /api/federation/breakers`. **1 breaker** (o Core), não por parceiro. Sem o Core no ar, abre
  de propósito (comportamento defensivo esperado).

### 7.6 Controle da Frota `[REAL]` — `FleetTable`

**Objetivo:** gerenciar motoristas e **controlar o cenário da demo pela UI** — o gatilho overflow → delegação
depende de `availableDrivers === 0`.

- Tabela de motoristas (avatar, placa, **localização `[SIM]`**, LED de disponibilidade), **toggle** (desabilitado
  em `BUSY`), **criar/remover** (confirmação inline), atalhos **"Tornar todos indisponíveis"** (confirmação
  inline) / **"Restaurar frota"**, indicador agregado **N/M** + aviso de overflow.
- Cada mutação faz `setDrivers` otimista + `refresh()` → o header e o pré-aviso de Solicitar refletem em
  tempo real.
- **Dados — TUDO `[REAL]`:** `GET/POST /api/drivers`, `PATCH /api/drivers/:id`, `PATCH /api/drivers/:id/availability`,
  `DELETE /api/drivers/:id`.

---

## 8. Tempo real (WebSocket)

**Decisão F2.** Front conecta ao gateway Socket.IO do backend (`RideStatusGateway`, conectado em T-BE1).

- Cliente **entra na sala** `ride:{id}` (`ride.subscribe {rideId}`); evento principal **`ride.updated`** carrega
  o `Ride` completo (mesma forma do `GET /api/rides/:id`) → atualiza corrida ativa + histórico.
- **Fallback:** se o socket não conectar, **polling** de `GET /api/rides/:id` (~2,5s) sem quebrar a UX. Polling e
  WS **nunca rodam juntos** (`connection` é derivado: `socketConnected ? 'websocket' : apiReachable ? 'polling' : 'offline'`).
- **`ConnectionIndicator`** no header mostra o modo ativo (cor + ícone + texto).

> **Nota de infra (resolvida):** o LB Nginx é round-robin **sem sticky session e sem upgrade de WS**. Por isso o
> socket conecta **direto à instância** (`VITE_WS_URL`, default `:3000`), fora do LB (host `:8081` / Docker `api-lb:8080`). No `docker compose` cheio
> (instância sem `:3000` publicado) o socket não conecta e o front cai para polling — fallback honesto, não bug.

---

## 9. Componentes, estados e responsividade

### 9.1 Inventário de componentes (estado atual)

| Componente (`apps/web/src`)                                                                                     | Papel                                                                                   | Procedência                        |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------- |
| `components/AppShell`, `AppHeader`, `BridgeMark`                                                                | Shell roteado + nav + health-pill + logo                                                | —                                  |
| `context/RideContext`                                                                                           | Estado global (`activeRide`/`rides`/`drivers`/`health`/`connection`)                    | —                                  |
| `pages/Home` + `components/home/{AmbientLayer, Showcase}`                                                       | Início (§6.0)                                                                           | `[REAL]`/`[SIM]`                   |
| `components/map/RideMap` + `markers.tsx` + `RideMap.css`                                                        | **Mapa Mapbox GL** (pins, rota, motorista, overlays, popup), `mode: 'request'\|'track'` | `[REAL]`/`[SIM]`/`[EXT]`/`[TOKEN]` |
| `components/request/AddressField`                                                                               | Campo origem/destino + autocomplete Nominatim                                           | `[EXT]`                            |
| `lib/osrm.ts`                                                                                                   | Client OSRM (rota viária, `fetchRoute`, haversine)                                      | `[EXT]`                            |
| `lib/geocode.ts`                                                                                                | Client Nominatim (autocomplete + reverse)                                               | `[EXT]`                            |
| `lib/format.ts`                                                                                                 | `formatDistance`/`formatDuration` progressivos + `rideTag(id)`                          | —                                  |
| `components/track/RideStatusHero`                                                                               | Hero de status/ETA (**substitui o antigo `EtaPill`, removido**)                         | `[REAL]`                           |
| `components/track/{RideStatusStepper, DelegationBadge, DriverCard, DemoActions}`                                | Stepper horizontal c/ horários, badge, card do motorista, "Controle (demo)"             | `[REAL]`/`[SIM]`                   |
| `components/history/FleetTag`                                                                                   | Marca de frota (local/in/out)                                                           | `[REAL]`                           |
| `components/federation/{HealthCards, FleetTable, DriverRow, CreateDriverForm}`                                  | Saúde + Controle da Frota                                                               | `[REAL]`                           |
| `components/federation/{SdCard, LamportTimeline, AuctionPanel, LocksTable, CircuitBreakerPanel, QueuesCard}`    | Mecanismos de SD                                                                        | `[REAL]` (Locks `[SIM]`)           |
| `components/ConnectionIndicator`                                                                                | WS / polling / offline                                                                  | `[REAL]`                           |
| `components/ui/*` — `Button`, `Card`, `Badge`, `Toast`, `Skeleton`, `EmptyState`, **`PillSelect`** (c/ `count`) | Primitivos (§10)                                                                        | —                                  |
| `lib/labels.ts`                                                                                                 | Rótulos PT-BR + `delegationInfo` + `SERVICE_LABELS`/`serviceLabel` + `connectionChip`   | —                                  |
| `lib/sim-data.ts`                                                                                               | **Só `simLocks`** (Locks `[SIM]`, BLOCKED_BY_CORE); o resto virou `[REAL]`              | `[SIM]`                            |
| `lib/useScrollFade.ts` + `.scroll-fade` (base.css)                                                              | Esconde barra de rolagem + máscara (painéis roláveis)                                   | —                                  |
| `lib/useApiResource.ts`                                                                                         | loading/erro/dado + reload + intervalo (cards de SD)                                    | —                                  |

> **Removidos/renomeados no caminho:** `EtaPill.tsx` (→ `RideStatusHero`), `SegTabs.tsx` (→ `PillSelect`),
> `markers.ts` (→ `markers.tsx`, componentes React para os `<Marker>` do Mapbox). **Não portados** do protótipo:
> `tweaks-panel.jsx` e o runtime Babel/CDN.

### 9.2 Estados obrigatórios em cada superfície

Todo componente que busca dados cobre: **loading** (skeleton, não tela em branco), **vazio** (mensagem
orientadora), **erro** (mensagem clara + retry quando fizer sentido), **sucesso**. Estados **terminais**
(Concluída/Cancelada/Falhou) encerram animações e desabilitam ações. Cards de SD usam `SdState` + `useApiResource`.

### 9.3 Plataforma alvo e acessibilidade (obrigatório — conta em T5)

- **Desktop/web primeiro.** Otimizar para **telas largas** (incl. projetor); adaptar com elegância para larguras
  menores (blocos lado a lado empilham).
- **Contraste WCAG AA** (corpo ≥4,5:1; texto grande ≥3:1). Pontos calibrados: segmento ativo do pipeline
  (`#9a2e12` sobre `--tint`), banner de delegação âmbar.
- **Foco visível** (`:focus-visible`, anel da marca no `AddressField`), navegação por teclado nas ações.
- **Nunca comunicar estado só por cor** — sempre cor + ícone/rótulo (badge, saúde, LEDs, selos REAL/SIM, conexão).
- **`aria-live="polite"`** em status empurrado por WebSocket (hero do Track).
- **`prefers-reduced-motion`** zera/segura **toda** animação (mapa, pacotes, pulsos, anel de chegada, rota).
- Textos PT-BR, claros e curtos.

---

## 10. Design system (FECHADO)

Tokens em `apps/web/src/styles/{tokens,base}.css`. Referências de design vivas: **`DESIGN.md`** (tokens
machine-readable + tipografia), **`PRODUCT.md`** (propósito/usuários) e **`.impeccable/`** (auditoria `/impeccable`).

### 10.1 Marca

- Nome de exibição **RideBridge**; logo `BridgeMark` (SVG "ponte") + wordmark Inter 700 (`letter-spacing:-.01em`).

### 10.2 Paleta (CSS custom properties)

```
--bridge-orange  #f04e23   (hover #d9431e · press #c03a1a)     primária / acento / rota / ícone
--btn-primary-bg #c03a1a   (hover #a93316 · press #92290f)     botão primário (contraste AA)
--graphite/--ink #1f2328   --body2 #434952   --muted #5e656d   --muted2 #7a828b
--urban-teal #17afa5   --delegated #7c3aed   --amber #d1972e   --info #2563eb
--success #15803d   --danger #b42318
--canvas #faf8f5  --surface #ffffff  --input #fcfbf9  --tint #fdede9  --track #e8e5e0
--border #dde1e6  --border-input #cdd2d8  --border-strong #bcc2c9
--progress  linear-gradient(90deg,#17afa5,#f04e23)
```

Mapeamento semântico: **local = laranja**, **delegada (genérica) = roxo**, **entrada = azul**, **saída/overflow
= âmbar**. Consistente entre badge (§6.2), `FleetTag` (§6.3) e KPIs (§7.1).

### 10.3 Tipografia

- **Inter** (400/500/600/700), fallback system-ui. Números tabulares `.tnum` (contadores/ETA/Lamport).

### 10.4 Forma, sombra, movimento

- Raios `--r-ctrl 6px`, `--r-card 8px`, `--r-panel 14px`, `--r-pill 999px`. Sombras `--sh-1`/`--sh-2`/`--sh-pop`.
- Easing `--ease cubic-bezier(.22,.61,.36,1)`. `@media (prefers-reduced-motion: reduce)` zera animações/transições.

### 10.5 Princípios visuais

1. Clareza acima de decoração (estado/origem em <3s). 2. Demonstrável à distância (projetor). 3. Duas linguagens
   coerentes (passageiro acolhedor; Federação "painel de controle"). 4. Transparência da delegação é protagonista.
2. Movimento com propósito. 6. Acessível por padrão (§9.3). 7. Honestidade de dados (§10.7).

### 10.6 Guardrails do pente-fino ("Calor honesto") — F11

- **Identidade keeper:** laranja `#f04e23`, off-white quente `#faf8f5`, Inter, showcase ilustrado. Refino eleva a
  **execução dentro** dessa identidade — **não** rebrand. O visual "SaaS premium / Linear-Stripe" (cyan + console
  escuro + glassmorphism + gradient text + eyebrows minúsculas em maiúsculas + 01/02/03) foi **rejeitado como slop**.
- **Anti-padrões banidos (transversais):** (A) **side-stripe** (`border-left/right` colorido > 1px) → borda
  hairline completa tintada (`color-mix(... 35–55%, var(--border))`) + ícone na cor; (B) **eyebrow CAIXA ALTA
  tracked** (`text-transform:uppercase` + `letter-spacing`) → sentence case, hierarquia por peso/tamanho; (C)
  **grade de cartões idênticos / hero-metric template** → ritmo, agrupamento, barras de composição.
- **Tema dual** day/night (F10) sem hack de filtro sobre tiles.

### 10.7 Honestidade de dados

Distinguir visualmente dado **real** de `[SIM]` em todo o app. Nunca apresentar como real algo sem dado; nunca
fabricar a visão do Core. Movimento do motorista, locks e propostas/vencedor do leilão são marcados.

---

## 11. Contrato de dados (endpoints e tipos reais)

Base da API: `VITE_API_BASE_URL` (dev direto em `:3000`; stack Compose expõe o LB no host em `:8081`, e dentro
da rede Docker ele é `api-lb:8080`; `api.ts` faz fallback p/ `:3000`). Tipos em `@ridefleet/shared`. Cliente HTTP: `apps/web/src/api.ts`.
Mapa: **`VITE_MAPBOX_TOKEN`** (público `pk.*`, restrito por URL; sem ele o `RideMap` degrada com mensagem
`ridemap--notoken`, sem tela branca). Serviços OSM `[EXT]` sem token: OSRM (`router.project-osrm.org`),
Nominatim (`nominatim.openstreetmap.org`), ambos com fallback.

### Endpoints `[REAL]` (confirmados no código e em `api.ts`)

| Método | Rota                                      | Uso no front                                                                                 |
| ------ | ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| POST   | `/api/passengers`                         | Cria passageiro antes da corrida (`createPassenger`)                                         |
| GET    | `/api/drivers`                            | Contador + Controle da Frota (`listDrivers`)                                                 |
| POST   | `/api/drivers`                            | Criar motorista (`createDriver`)                                                             |
| PATCH  | `/api/drivers/:id`                        | Editar motorista (`updateDriver`)                                                            |
| PATCH  | `/api/drivers/:id/availability`           | **Toggle de disponibilidade** (`updateDriverAvailability`)                                   |
| DELETE | `/api/drivers/:id`                        | Remover motorista (`deleteDriver`)                                                           |
| POST   | `/api/rides`                              | Solicitar corrida (`requestRide`, `CreateRideDto`)                                           |
| GET    | `/api/rides`                              | Histórico (`listRides`)                                                                      |
| GET    | `/api/rides/:id`                          | Detalhe / polling de fallback (`getRide`)                                                    |
| POST   | `/api/rides/:id/{confirm,start,complete}` | Avançar saga (demo)                                                                          |
| POST   | `/api/rides/:id/cancel`                   | Cancelar corrida (`cancelRide`; body opcional `{ reason? }`) — T-BE2                         |
| GET    | `/api/rides/:id/events`                   | Timeline de Lamport (`getRideEvents`, `RideEvent[]` ordenado) — T-BE4                        |
| GET    | `/api/rides/stats`                        | KPIs locais vs delegadas (`getRideFlowStats`, `RideFlowStats`) — T-BE5                       |
| GET    | `/api/federation/delegations`             | Tentativas reais de delegação (`getDelegations`, `DelegationAttemptView[]`) — T-BE6          |
| GET    | `/api/federation/breakers`                | Circuit breaker client-side sobre o Core (`getBreakers`, `CircuitBreakerSnapshot[]`) — T-BE6 |
| GET    | `/health`                                 | Saúde (Início §6.0 / Painel §7.1) (`getHealth`)                                              |

> **Locks (§7.4) seguem `BLOCKED_BY_CORE`:** sem endpoint (o Core não expõe list/read e não persistimos os locks
> que adquirimos). `LocksTable` permanece `[SIM]`.

### Tipos principais (`@ridefleet/shared`)

- `RideStatus`: `REQUESTED | MATCHED | CONFIRMED | IN_TRANSIT | COMPLETED | CANCELLED | DELEGATED_OUT | FAILED`.
- `DriverAvailability`: `AVAILABLE | BUSY | OFFLINE`. `ServiceHealthStatus`: `UP | DEGRADED | DOWN`.
- `GeoPoint`: `{ label: string; lat?: number; lng?: number }`.
- `Ride`: `id, passengerId, origin, destination, status, assignedDriverId?, delegatedToService?, delegatedFromService?, etaMinutes?, priceCents?, createdAt, updatedAt`.
- `Driver`: `{ id, name, vehiclePlate, availability, createdAt, updatedAt }`.
- `RideEvent`: `{ id, rideId, event, previousStatus?, nextStatus?, serviceOrigin, logicalTimestamp?, createdAt }`.
- `HealthResponse`: `{ status, availableDrivers, inboundQueueSize, outboundQueueSize, pendingRideQueueSize, recentAverageLatencyMs }`.
- `RideFlowStats`: `{ local, delegatedOut, delegatedIn }`.
- `CircuitBreakerSnapshot`: `{ serviceId, serviceName, state: 'closed'|'open'|'half-open', failureCount, failureThreshold, cooldownSeconds?, history: CircuitBreakerTransition[] }`; `CircuitBreakerTransition`: `{ at, from, to }`.
- `DelegationAttemptView`: `{ id, rideId, status, targetService?, failureReason?, rideStatus?, createdAt, updatedAt }`.
- DTOs: `CreatePassengerDto {name, phone?}`, `CreateDriverDto {name, vehiclePlate}`, `UpdateDriverDto (Partial<CreateDriverDto> & {availability?})`, `CreateRideDto {passengerId, origin, destination}`.

### Mapeamento `RideStatus` → rótulo PT-BR

`REQUESTED`→Solicitada · `MATCHED`→Motorista encontrado · `CONFIRMED`→Confirmada · `IN_TRANSIT`→Em trânsito ·
`COMPLETED`→Concluída · `CANCELLED`→Cancelada · `DELEGATED_OUT`→Delegada · `FAILED`→Falhou.

---

## 12. Dependências de backend — **todas resolvidas**

| ID  | Necessidade                                                                    | Status                                                                                                                   | Task  |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----- |
| M1  | Conectar `RideStatusGateway` (subscribe + emitir `ride.updated` por transição) | ✅ DONE                                                                                                                  | T-BE1 |
| M8  | Endpoint de cancelamento + transição `*→CANCELLED`                             | ✅ DONE                                                                                                                  | T-BE2 |
| M9  | Popular `etaMinutes` (haversine ÷ 30 km/h, default 8 min)                      | ✅ DONE                                                                                                                  | T-BE3 |
| —   | `GET /api/rides/:id/events` (log causal Lamport)                               | ✅ DONE                                                                                                                  | T-BE4 |
| M4  | Counters de domínio (local vs delegada in/out)                                 | ✅ DONE                                                                                                                  | T-BE5 |
| —   | Leilão/breaker legíveis                                                        | ✅ DONE (parcial): leilão→`/api/federation/delegations`, breaker→`/api/federation/breakers`; **locks `BLOCKED_BY_CORE`** | T-BE6 |
| —   | Geocoding/roteamento                                                           | ✅ DONE: Nominatim + OSRM `[EXT]` (F9, S6/S7)                                                                            | —     |

---

## 13. Fora de escopo (neste ciclo)

- Autenticação / cadastro · Visão do motorista e dashboard de operador · Pagamento real.
- **GPS contínuo real** — movimento do motorista é `[SIM]` (decisão §6.2).
- **Propostas/vencedor do leilão** — visão do Core (`BLOCKED_BY_CORE`).
- **Leitura de locks** — `BLOCKED_BY_CORE` (`LocksTable` segue `[SIM]`).
- `tweaks-panel.jsx` e o runtime Babel/CDN do protótipo.

---

## 14. Critérios de aceite do front (resumo verificável)

- [x] **Início** com showcase animado + reafirmação em degradado; atalhos para Corrida e Federação (§6.0).
- [x] Passageiro **solicita corrida** definindo origem/destino no **mapa Mapbox GL** + autocomplete/rota OSRM (T5.1).
- [x] Status atualiza **em tempo real** via WebSocket, com fallback de polling (T5.2 / F2).
- [x] Motorista **acompanhado no mapa** (T5.3) — rota viária + posição `[SIM]` sobre o traçado + fase de aproximação.
- [x] **De qual serviço veio o motorista** com destaque visual (T5.4) — `DelegationBadge` (cor+ícone).
- [x] **Histórico** lista corridas com marca de delegação, timeline por dia e resumo em barra.
- [x] **Painel da Federação** com saúde, frota e os 5 mecanismos; Lamport/filas/delegação/breaker `[REAL]`, **Locks `[SIM]`**.
- [x] **Controle da Frota** alterna disponibilidade para encenar overflow ao vivo (§7.6).
- [x] Todos os fluxos cobrem **loading/vazio/erro/sucesso** e estados **terminais** (sem beco sem saída).
- [x] **Desktop/web** e **acessível**: contraste WCAG AA, foco, cor+ícone+texto, `aria-live`, `prefers-reduced-motion`.
- [x] UI em **PT-BR** e marca **RideBridge**; identidade "calor honesto" preservada (F11).

---

## 15. Tasks de implementação do front-end (backlog — histórico condensado)

> Todas `DONE`. As Fases 1–3 entregaram o produto; a Fase 4 (pente-fino) elevou a qualidade visual/UX; a Fase 5
> migrou o engine de mapa. Decisões detalhadas vivem em `docs/decisions.md` (backend) e no §17 (checkpoints).

### 15.0 Ordem das fases

```
FASE 1 — Front contra a API atual (polling + [SIM])    T-FE0 → T-FE1 → T-FE2 → T-FE3 → T-FE4 → T-FE5 → T-FE6 → T-FE7
FASE 2 — Backend habilitadoras (paralelas)             T-BE1 (WS) · T-BE2 (cancelar) · T-BE3 (ETA) · T-BE4 (eventos) · T-BE5 (counters) · T-BE6 (leilão/breaker)
FASE 3 — Integração / troca [SIM]→[REAL]               T-FE8 (WebSocket no front) + passes de fiação
FASE 4 — Pente-fino visual/UX (crítica Fable 5)        Transversais → /historico → /acompanhar → /federacao → / + /solicitar
FASE 5 — Migração de mapa Leaflet → Mapbox GL          T-MB0 → T-MB1 → {T-MB2..T-MB5} → T-MB6 → T-MB7
```

### 15.1 FASE 1 — Telas (contra a API atual) — todas `DONE`

| Task                       | Entrega                                                                                                                                                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T-FE0** Fundação         | Shell roteado (react-router) + `RideContext` (estado global, carga no mount) + design system (`tokens`/`base.css`) + primitivos `ui/*` + `BridgeMark` + `lib/labels.ts`. Marca textual RideBridge; pacote `@ridefleet/web`; ícones `lucide-react`.                          |
| **T-FE1** RideMap          | Componente de mapa reutilizável (`mode: 'request'\|'track'`), pins A/B arrastáveis, clique-para-marcar, rota, marcador de motorista, `AutoFit`. Centro = Patos de Minas/MG. _Originalmente Leaflet+OSM; migrado p/ Mapbox GL na Fase 5 (§15.5) — comportamento preservado._ |
| **T-FE2** Início           | Hero + `AmbientLayer` + saúde `[REAL]`; métricas cosméticas do protótipo **ocultadas** (§10.7).                                                                                                                                                                             |
| **T-FE3** Solicitar        | Mapa + `AddressField` + campos reais de passageiro; `createPassenger`→`requestRide` com `lat/lng`; pré-aviso de delegação.                                                                                                                                                  |
| **T-FE4** Acompanhar       | Mapa + stepper da saga + `DelegationBadge` + `DriverCard` + ETA (`?? 8`) + modo demo; polling ~2,5s; motorista `[SIM]`.                                                                                                                                                     |
| **T-FE5** Histórico        | Lista + `FleetTag` + filtros + resumo, contagens reais de `createdAt`; clicar → `/acompanhar`.                                                                                                                                                                              |
| **T-FE6** Federação (REAL) | `HealthCards` (saúde) + Controle da Frota (`FleetTable`/`DriverRow`/`CreateDriverForm`); +4 métodos de driver no `api.ts`. **Demo-ready.**                                                                                                                                  |
| **T-FE7** Federação (SD)   | `LamportTimeline`/`AuctionPanel`/`LocksTable`/`CircuitBreakerPanel`/`QueuesCard` + `SdCard`; dados isolados em `sim-data.ts`, selo `[SIM]` até as BE.                                                                                                                       |

### 15.2 FASE 2 — Backend habilitadoras (`apps/api`) — todas `DONE`

| Task                           | Entrega                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T-BE1** WebSocket            | `@SubscribeMessage('ride.subscribe'/'unsubscribe')` (sala `ride:{id}`) + `RealtimeModule` em `RidesModule` + broadcast `ride.updated` (Ride completo) por transição (chokepoint `transitionRide` + delegação/compensação/recebida). Broadcast defensivo (try/catch).                                                                            |
| **T-BE2** Cancelar             | `IN_TRANSIT→CANCELLED` na state machine (`DELEGATED_OUT` fica de fora — custódia do Core); `cancelRide(id, reason?)` via `transitionRide` (herda `RideEvent` + broadcast); libera motorista + notifica Core se delegada-in; `POST /api/rides/:id/cancel`. `reason` só logado. Testes 8/8.                                                       |
| **T-BE3** ETA                  | `estimateRideEta` em `tryMatchRide`: haversine ÷ `AVERAGE_URBAN_SPEED_KMH` (30) × 60; default 8 min sem coords; persistido no `Ride`. Delegadas seguem com ETA nulo. Sem migration/endpoint novo.                                                                                                                                               |
| **T-BE4** Eventos/Lamport      | `getRideEvents(id)`: `findMany` dedicado ordenado por `Number(logicalTimestamp)` (com relógio antes dos sem, fallback `createdAt`) — mesmo critério do antigo `sortByLamport`; `GET /api/rides/:id/events`. Read-only.                                                                                                                          |
| **T-BE5** Counters (M4)        | 3 Counters Prometheus (`ridefleet_rides_total{type=local\|delegated_out}` + `..._delegated_in_total`) + `GET /api/rides/stats` (`RideFlowStats` derivado do banco — robusto a restart, deduplicado). Buckets in→out→local; instrumentação isolada (`safeMetric`).                                                                               |
| **T-BE6** Leilão/locks/breaker | `FederationController`: `GET /api/federation/delegations` (`DelegationAttemptView[]` real) + `GET /api/federation/breakers` (breaker **client-side** hand-rolled em volta dos `fetch` ao Core, 1 breaker, fast-fail + re-lança erro). **Locks `BLOCKED_BY_CORE`** (sem list/read, sem migration). Métricas Prometheus do breaker. Testes 16/16. |

### 15.3 FASE 3 — Integração e troca `[SIM]→[REAL]` — `DONE`

- **T-FE8 (WebSocket no front):** `socket.io-client`; `lib/socket.ts` (singleton **direto à instância** `:3000`,
  fora do LB) + subscribe/unsubscribe; `RideContext` trata `connect`/`disconnect`/`ride.updated` (→ `upsertRide`),
  assina a sala da `activeRide`; `connection` **derivado**; `Track` desliga polling sob WS; `ConnectionIndicator`.
- **Passes de fiação:** +5 métodos no `api.ts` (`cancelRide`, `getRideEvents`, `getRideFlowStats`,
  `getDelegations`, `getBreakers`); `SdCard` ganhou selo `[REAL]`/`[SIM]`; `useApiResource` + `SdState`. Cancelar
  (T-BE2), ETA (T-BE3, fallback só p/ delegadas), Lamport (T-BE4), KPIs (T-BE5), leilão→tentativas reais +
  breaker (T-BE6) viraram `[REAL]`. **`sim-data.ts` podado para só Locks** (`BLOCKED_BY_CORE`).

### 15.4 FASE 4 — Pente-fino visual/UX (crítica Fable 5) — `DONE`

> **Origem:** auditoria `/impeccable` das 5 telas (Nielsen, scores 27–34/40) catalogou problemas P0–P3. O
> pente-fino executou as correções **dentro da identidade "calor honesto"** (F11) — **sem rebrand**. Validação
> Playwright por tela (0 erro de console, contrastes AA, fallbacks de reduced-motion). Origem dos scores:
> `/historico` 27 · `/acompanhar` 30 · `/federacao` 30 · `/` 31 · `/solicitar` 34.

**Transversais (§10.6):** baniu **side-stripes** (Toast/Track/Federação/Histórico → borda hairline + ícone) e
**eyebrows CAIXA ALTA**; unificou `SegTabs`→**`PillSelect`** (com `count`, `SegTabs` deletado); `SERVICE_LABELS`
(slug nunca vaza); `rideTag()` curto estável; `aria-live` no status ao vivo; infra reutilizável `useScrollFade`

- `.scroll-fade`. `EtaPill` (órfão) deletado.

| Tela                       | Principais correções (T-PF)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`/historico`**           | Timeline agrupada por dia (header sticky, "Hoje" tintado, dot laranja); linhas densas em card por grupo; Resumo virou **barra de composição**; pin A herda `--fleet-color`; `PillSelect` com contagem; faixa offline-stale; "Mostrando X de Y".                                                                                                                                                                                                                                                                       |
| **`/acompanhar`** (T1–T11) | **Funcional:** rota viária OSRM no track + motorista andando **sobre o traçado** + distância/ETA progressivos. **Mockup:** `RideStatusHero` (ETA/status), stepper **horizontal com horários**, routebox A→B 2 linhas, overlays on-map (card + balão), hierarquia das ações ("Cancelar" primário + "Controle (demo)"), polimento do `DriverCard`. **P0 resolvido:** "Solicitar nova corrida" em terminal. **Realismo `[SIM]`:** fase de aproximação spawn→F→A→B. Anel verde em COMPLETED; linha de calor na delegação. |
| **`/federacao`** (F1–F4)   | Tabela de delegação capada (preview 3 + "Ver todas" rolando no card) + resumo agregado; grade masonry equilibrada; **5 KPIs** (Filas única + Delegadas); dois grupos Operação×Mecanismos; **banner de overflow no topo**; **faixa causal de 1 linha** clicável; slot fantasma do vencedor; Lamport usa última corrida em repouso (batida no dot). Página −34%.                                                                                                                                                        |
| **`/`**                    | Faixa de reafirmação em degradado; fallback de saúde com retry; H1 maior; `Showcase` com chips `[SIM]`/`[REAL]` + pacote viajante animado; `.sc-tag` sem uppercase.                                                                                                                                                                                                                                                                                                                                                   |
| **`/solicitar`** (S1–S9)   | Stepper visual + card de disponibilidade + pipeline; **geocoding Nominatim** (S6) e **rota OSRM** (S7) `[EXT]`; máscara de telefone BR; botão inverter A↔B; contraste AA do segmento ativo; eyebrows em sentence case; animação de entrada da rota; tela cheia; barra de rolagem oculta.                                                                                                                                                                                                                              |

**Rodada de bugs (2026-06-16) — 6 corrigidos e validados:** `/historico` faixa branca quebrada
(`padding-inline` do `<ul>` não zerado); `/solicitar` botão swap solto + card de frota colidindo com o zoom;
`/acompanhar` barra de rolagem crua (→ `useScrollFade`); `/federacao` KPI "Filas" quebrando + grade com lacunas
(→ masonry).

### 15.5 FASE 5 — Migração de mapa: Leaflet → Mapbox GL — `DONE`

> **Decisão F1 (revisão, 2026-06-16):** trocar o engine de mapa de **Leaflet + react-leaflet + tiles OSM** para
> **Mapbox GL JS** via **`react-map-gl` v8**, estilo **Navigation day/night**, autenticado por token. OSRM e
> Nominatim **continuam** `[EXT]` sem token. Motivo: renderização vetorial WebGL, tema dual nativo, estilo de
> mobilidade e API React de 1ª classe. Comportamento de todas as telas **preservado**.

**Tasks (T-MB0–7, `DONE`):** setup/token/CSS/smoke (T-MB0) → `<Map>` base + `NavigationControl`/`ScaleControl`/
atribuição + estilo dual (T-MB1) → marcadores como `<Marker>` React, `markers.ts`→**`markers.tsx`** (T-MB2) →
rotas como `<Source>`/`<Layer>` GeoJSON (principal/aproximação/finalização, animações via `line-trim-offset`/
`line-dasharray` atrás de reduced-motion) (T-MB3) → câmera `fitBounds`/`easeTo`/`resize` via `MapRef` (T-MB4) →
clique + `<Popup>` permanente do motorista (T-MB5) → CSS `.leaflet-*`→`.mapboxgl-*` (T-MB6) → remoção do Leaflet +
reconciliação de specs (T-MB7). T-MB8 (satélite) opcional, não feito.

**Regra de ouro de coordenadas (a armadilha nº 1):** Leaflet usa `[lat, lng]`; Mapbox/GeoJSON/OSRM usam
**`[lng, lat]`** (longitude primeiro). A API de props do `RideMap` **permanece em `[lat,lng]`/`GeoPoint`** (D2) —
`Request.tsx`/`Track.tsx`, `osrm.ts`, `geocode.ts` e a interpolação `[SIM]` do motorista **não mudaram**. A
conversão `[lat,lng]→[lng,lat]` vive **só dentro do `RideMap.tsx`** (helpers `toLngLat`/`pathToGeoJSON`). Inverter
manda pino/rota pro oceano (0,0).

**Token & deploy:** `VITE_MAPBOX_TOKEN` (público `pk.*`) declarado em `vite-env.d.ts`, nos `.env*`, no
`Dockerfile` (build-arg) e no CI (secret `MAPBOX_TOKEN`). **Restringir por URL** (`localhost:*` + prod) e scopes
de leitura (`styles/tiles/fonts:read`). Sem token → `RideMap` mostra mensagem de degradação (sem tela branca).
Atribuição/logo Mapbox visível (free tier). **Contingência:** `react-map-gl/maplibre` (troca de ~1 import) se o
token/billing virar bloqueio — toda a estrutura `Source/Layer/Marker/Popup/fitBounds` permanece.

**Testes:** unitários (vitest, lógica pura) **não** tocam o mapa — sem quebra. Validação visual via Playwright MCP
(seletores `.mapboxgl-*`, inspeção de `getSource`/`querySourceFeatures`).

### 15.6 FASE 6 — Visualização do motor de preço no leilão — `PENDING`

#### T-FE9 — `AuctionPanel`: breakdown de preço + diagrama scatter-gather `PENDING`

**Objetivo:** tornar visível, dentro do `AuctionPanel` existente (§7.3), como o nosso motor de preço (C-BE-08)
calcula a proposta e como o leilão scatter-gather opera — sem tocar no Core nem inventar dados.

**Dois blocos a adicionar no `AuctionPanel`** (acima da tabela de tentativas já existente):

**Bloco 1 — Breakdown da proposta `[REAL]`**

- Usa `activeRide?.origin` + `activeRide?.destination` (de `RideContext`) e a função `haversineKm` já presente
  em `lib/osrm.ts` para reproduzir a mesma fórmula do backend:
  ```
  estimatedPrice = 5,00 + 2,50 × distKm   (arredondado 2 casas)
  estimatedEta   = Math.round((distKm / 30) × 60) min
  ```
- Exibe como cálculo progressivo: **`{dist} km`** → `R$ 5,00 + R$ 2,50 × {dist} = **R$ {price}**` · `ETA {eta} min`.
- Sem corrida ativa (sem coords): placeholder _"Solicite uma corrida para ver a proposta calculada"_.
- Badge `[REAL]` (`SdCard` padrão); caption _"Fórmula idêntica ao backend — C-BE-08"_.

**Bloco 2 — Diagrama scatter-gather `[SIM]` + `[REAL]`**

- Três colunas fixas: **Core** (centro) · **RideBridge/nós** (à direita, destaque laranja) · **Grupo ? × N**
  (à esquerda, `[SIM]`, ícone `?`, texto _"visão do Core"_).
- Animação em 3 fases (`@keyframes` ou CSS transition, protegida por `prefers-reduced-motion`):
  1. **Scatter** — seta do Core para cada coluna de grupo (simultâneas).
  2. **Proposta** — nossa coluna exibe o preço/ETA calculado; outros grupos exibem `—` ou `?`.
  3. **Seleção** — baseada em `DelegationAttemptView.status` mais recente:
     - `SUBMITTED` → anel/highlight verde na nossa coluna + `✓ Vencemos`.
     - `FAILED` + `failureReason` → nossa coluna âmbar + motivo curto.
     - `PENDING` → seta pulsando (aguardando resultado).
     - Sem delegação ativa → estado neutro estático.
- Grupos desconhecidos: 2–3 slots fantasmas `[SIM]` com badge e texto _"Grupo ? — visão do Core (não exposta)"_.
- `prefers-reduced-motion`: remove animação, exibe estado final diretamente.

**Dados necessários (já disponíveis):**

| Dado                               | Fonte                                                      | Status        |
| ---------------------------------- | ---------------------------------------------------------- | ------------- |
| Coords da corrida ativa            | `RideContext.activeRide.origin/destination`                | ✅ disponível |
| `haversineKm`                      | `lib/osrm.ts`                                              | ✅ disponível |
| Status das tentativas de delegação | `GET /api/federation/delegations` (já em `useApiResource`) | ✅ disponível |
| `SdCard`, tokens de cor, badges    | design system (§10)                                        | ✅ disponível |

**Guardrails de honestidade (§10.7):**

- Bloco 1 → badge `[REAL]`: dado calculado localmente com fórmula pública do backend.
- Bloco 2 → badge `[SIM]` nos grupos desconhecidos; badge `[REAL]` no nosso resultado; nunca inventar vencedor.
- Nunca mostrar propostas de outros grupos como reais.

**Fora de escopo desta task:** criar endpoint novo, alterar o Core, alterar `delegation.controller.ts`.

---

## 16. Reconciliação (protótipo × spec × código × refino)

1. **Marca RideFleet → RideBridge** (F7). UI usa RideBridge + logo ponte; pacotes/serviço/repo permanecem `ridefleet`.
2. **Mapa: Leaflet → Mapbox GL** (F1, revisada na Fase 5). O protótipo desenhou um mapa vetorial estilizado; a
   produção portou o estilo para Leaflet real (T-FE1) e depois migrou o engine para Mapbox GL (§15.5),
   preservando o comportamento. OSRM/Nominatim seguem `[EXT]`.
3. **Controle da Frota é `[REAL]`** — todos os endpoints de driver existem (incl. `PATCH /:id/availability`).
4. **WebSocket** — gateway era órfão **e** sem subscribe; T-BE1 cobriu os dois pontos; o front conecta direto à
   instância (LB sem sticky/upgrade).
5. **Roteamento** (F8). `react-router` + `RideContext` no lugar de `useState('screen')`.
6. **`tweaks-panel.jsx`** — ferramenta do Claude Design, **não** portada.
7. **Números cosméticos** (offsets `60+`/`10+`, latência/throughput fixos) — ocultados; nunca apresentados como
   real sem dado (§10.7). Counters reais chegaram em T-BE5.
8. **Localidades**: demo em **Patos de Minas/MG** (centro/sugestões configuráveis).
9. **Campos do passageiro**: nome (obrigatório) + telefone (opcional) reais (alimentam `POST /api/passengers`).
10. **Geocoding/ETA/rota** (antes `[DEP]`) → **resolvidos**: Nominatim (S6) + OSRM (S7) `[EXT]` no front; ETA real
    no backend (T-BE3). O `?? 8` do front virou rede de segurança só para delegadas.
11. **Crítica Fable 5 → pente-fino** (Fase 4): rebrand "Linear/Stripe" **rejeitado**; identidade "calor honesto"
    mantida (F11). `EtaPill` e `SegTabs` removidos (→ `RideStatusHero` e `PillSelect`).
12. **Specs satélite absorvidas** aqui (2026-06-16): `ENTREGA_SEMANA4_FRONTEND`, `UI_CRITIQUE_FABLE5`,
    `UI_PENTE_FINO`, `MIGRACAO_MAPA_MAPBOX`, `HANDOFF_PENTE_FINO_UI` e a pasta `ui-critique-evidence/` — removidas
    do repo. `DESIGN.md`/`PRODUCT.md`/`.impeccable/` permanecem como referências de design vivas.

---

## 17. Checkpoint atual

> Estado para retomada. Atualizar a cada entrega.

### Estado atual — **Fases 1–5 fechadas · T-FE9 PENDING**

- **Data:** 2026-06-22 · **Branch:** `feat/correction-spec` · **Responsável:** Julio Cezar
- **O que está pronto:** T5 inteiro (solicitar, acompanhar no mapa em tempo real, transparência de delegação,
  histórico) + Painel da Federação (saúde, frota e 5 mecanismos) + tempo real (WebSocket + fallback) + **pente-fino
  visual/UX** das 5 telas (WCAG AA, reduced-motion, identidade "calor honesto") + **mapa Mapbox GL** (token
  funcionando, tema day/night). Geocoding/rota OSRM+Nominatim `[EXT]` reais.
- **Próxima task:** **T-FE9** — Expandir `AuctionPanel` com breakdown do motor de preço (C-BE-08) +
  diagrama scatter-gather animado (§15.6). Sem endpoints novos; sem alteração no Core.
- **Gaps conhecidos (intencionais, não esquecimento):**
  - 🧪 **Locks `[SIM]`** — `BLOCKED_BY_CORE` (sem list/read no Core nem persistência local).
  - 🧪 **Movimento do motorista `[SIM]`** — backend não emite GPS (§6.2).
  - 🧪 **Propostas/vencedor do leilão** — visão do Core (`BLOCKED_BY_CORE`); slot fantasma `[SIM]` honesto (T-FE9).
- **Validação:** `pnpm --filter @ridefleet/web typecheck`/`lint`/`build` verdes; Playwright MCP por tela (0 erro de
  console); contrastes AA conferidos; fallbacks de reduced-motion confirmados.

### Histórico de checkpoints (resumo)

| Checkpoint          | Data               | Entrega                                                                                                            |
| ------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Pente-fino + Mapbox | 2026-06-12 → 06-16 | Fases 4 e 5: 5 telas refinadas (crítica Fable 5) + engine Mapbox GL; rodada de 6 bugs corrigida.                   |
| FE-009              | 2026-06-05         | T-FE8 (WebSocket no front) + passes de fiação `[SIM]→[REAL]`. **Fase 3 fechada** (só Locks `[SIM]`).               |
| BE-006              | 2026-06-04         | T-BE6 — `/api/federation/delegations` + `/api/federation/breakers` (breaker client-side); locks `BLOCKED_BY_CORE`. |
| BE-005              | 2026-06-04         | T-BE5 — counters de domínio (3 Counters + `GET /api/rides/stats`).                                                 |
| BE-004              | 2026-06-04         | T-BE3 — `etaMinutes` estimado no match (haversine ÷ 30 km/h).                                                      |
| BE-003              | 2026-06-04         | T-BE4 — `GET /api/rides/:id/events` (log causal Lamport).                                                          |
| BE-002              | 2026-06-04         | T-BE2 — `POST /api/rides/:id/cancel` (`*→CANCELLED`).                                                              |
| BE-001              | 2026-06-04         | T-BE1 — gateway WebSocket conectado (subscribe + broadcast por transição).                                         |
| FE-008              | 2026-06-04         | T-FE7 — mecanismos de SD `[DEP/SIM]`. **Fase 1 fechada.**                                                          |
| FE-007              | 2026-06-04         | T-FE6 — Federação: Saúde + Controle da Frota `[REAL]`. **Demo-ready.**                                             |
| FE-006              | 2026-06-04         | T-FE5 — Histórico.                                                                                                 |
| FE-005              | 2026-06-04         | T-FE4 — Acompanhar corrida ativa.                                                                                  |
| FE-004              | 2026-06-04         | T-FE3 — Solicitar corrida.                                                                                         |
| FE-003              | 2026-06-04         | T-FE2 — Início / Home.                                                                                             |
| FE-002              | 2026-06-04         | T-FE1 — RideMap (Leaflet+OSM; depois migrado p/ Mapbox na Fase 5).                                                 |
| FE-001              | 2026-06-04         | T-FE0 — fundação (shell + design system + estado global).                                                          |
| FE-000              | 2026-06-04         | Spec de front unificada (protótipo + spec + código).                                                               |
