# FRONTEND_SPEC — RideBridge Web (apps/web)

> Especificação **funcional, visual e de implementação** do front-end.
> Esta versão **unifica** a spec funcional original com a **prototipação aprovada** (Claude Design, bundle `RideFleet-handoff`) e com a **realidade do código** (`apps/api`, `@ridefleet/shared`).
> É a **fonte única** para a integração do front em `apps/web`. As tasks da §15 são o backlog vivo do front — atualizar status conforme entregamos, no mesmo espírito do [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md).
> Contrato oficial da disciplina: [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §7 (T5).

> **Para retomar numa nova sessão:** leia a **§17 (Checkpoint atual)** para o estado, depois vá direto à **§15 (Tasks)** e implemente a próxima task `PENDING` na ordem da §15.0. Cada task é um briefing autossuficiente (arquivos, contratos, aceite, armadilhas). Não invente endpoints fora da §11.

---

## 0. Como ler este documento

- **§1–4**: contexto (produto, personas, requisito T5, decisões de front).
- **§5–9**: arquitetura de informação, telas, componentes, estados e tempo real — o coração funcional.
- **§10**: **design system concreto** (tokens, marca, tipografia) — agora **fechado** a partir do protótipo aprovado.
- **§11**: contrato de dados (endpoints e tipos reais).
- **§12**: dependências de backend para sair do mock.
- **§13**: fora de escopo.
- **§14**: critérios de aceite verificáveis.
- **§15**: **tasks de implementação** em 3 fases (backlog do front, cada uma um briefing para sessão).
- **§16**: log de reconciliação protótipo × spec × código.
- **§17**: **checkpoint atual** (snapshot de estado para retomada).

Convenção de marcação nas telas:

| Marca | Significado |
|-------|-------------|
| `[REAL]` | Dado/ação já suportado por endpoint existente (ver §11) |
| `[DEP]` | Depende de algo que o backend ainda precisa expor (ver §12) |
| `[SIM]` | Simulado no front para fins de demo (ex.: movimento do motorista no mapa) |

Convenção de status das tasks (§15), herdada do `IMPLEMENTATION_SPEC`:

| Status | Significado |
|--------|-------------|
| `DONE` | Implementado, testado, evidência no repo |
| `PARTIAL` | Esqueleto/parte existe, falta complemento |
| `PENDING` | Ainda não começou |
| `BLOCKED_BY_BE` | Depende de uma task de backend desta mesma spec |
| `BLOCKED_BY_CORE` | Depende de entrega/decisão do Core |

---

## 1. Propósito e visão do produto

O **RideBridge** é um **serviço de transporte por aplicativo** (estilo Uber/99/Lyft) que faz parte de uma **federação** de serviços de grupos diferentes. Quando o nosso serviço está congestionado ou sem motoristas, ele **delega** a corrida para outro serviço da federação, através de um leilão mediado pelo **Core**.

> **Nota de marca:** o produto chama-se **RideBridge** na UI (marca aprovada na prototipação, com a logo "ponte"/`BridgeMark`). O **nome técnico do projeto e dos pacotes permanece `ridefleet`** (`@ridefleet/shared`, repositório `projeto-sd`), mas o serviço anunciado ao Core agora usa `SERVICE_ID = 'group-17'`. Não renomear pacotes/serviços; trocar apenas a marca textual e o logo exibidos. Ver decisão F7 (§4) e §16.

O front-end tem **dois objetivos que coexistem**:

1. **Ser um app de transporte crível** para o passageiro: pedir corrida, ver o motorista chegando no mapa, acompanhar status em tempo real e saber **de qual serviço** o motorista veio.
2. **Tornar visíveis os mecanismos de Sistemas Distribuídos** normalmente escondidos no backend: delegação/leilão, locks, saga (máquina de estados), circuit breaker e relógios lógicos de Lamport. É o diferencial na **apresentação** e na **arguição individual**.

> Frase-guia: *"Um app de corrida bonito por fora, com uma 'sala de controle' da federação distribuída por dentro."*

---

## 2. Personas e contexto de uso

| Persona | Quem é | O que precisa | Onde aparece |
|---------|--------|---------------|--------------|
| **Passageiro** | Usuário final pedindo corrida | Pedir corrida, acompanhar no mapa, saber ETA e origem do motorista, cancelar | App do passageiro (§6) |
| **Avaliador / Professor** | Arquiteto sênior que injeta falhas e faz stress | Ver delegação, leilão, locks, circuit breaker e ordenação causal **ao vivo** | Painel da Federação (§7) |
| **Equipe na demo** | Nós, apresentando | Disparar cenários (corrida feliz, delegação, falha) de forma controlada | Modo demo / Controle da Frota (§6.4, §7.6) |

> **Contexto de exibição:** apresentação em projetor/tela grande, possivelmente ao lado de dashboards do Grafana. Legível à distância, conta uma história clara em poucos segundos.

> **Não há autenticação** neste escopo. Não projetar telas de login/cadastro.

---

## 3. Requisito oficial que o front precisa cumprir (T5 — 4,0 pts)

De [`PROJECT_SPEC.md`](PROJECT_SPEC.md) §7, item T5 — avaliado por **funcionalidade E qualidade visual/UX**:

1. **Solicitar corrida** informando **origem e destino**.
2. **Status em tempo real**, inclusive quando a corrida foi **delegada** a outro serviço.
3. **Acompanhar o motorista** — mapa **ou** progresso. → *Decisão: **mapa** (Leaflet + OpenStreetMap).*
4. **Indicar de qual serviço veio o motorista** (transparência da delegação).

Desejável (Semana 4): **histórico de corridas**.

Tudo acima é **obrigatório** e coberto pelas telas da §6. O painel de SD (§7) é o diferencial e reforça T1 (Observabilidade) e a Apresentação.

---

## 4. Decisões de front (entrada para a implementação)

| # | Decisão | Implicação |
|---|---------|------------|
| F1 | **Mapa: Leaflet + OpenStreetMap** | Mapa **real**, sem token/billing. Tiles do OSM. Marcadores customizados para origem/destino/motorista. A prototipação desenhou um mapa **vetorial estilizado** (SVG, sem tiles); a versão de produção porta **o estilo dos marcadores e da rota** para cima do Leaflet. Ver T-FE1 (§15) e §16. |
| F2 | **Tempo real: WebSocket** (Socket.IO) | App reage a eventos empurrados (`ride.updated`), não a polling. Polling é **fallback** silencioso. Ver §8. |
| F3 | **Escopo: App do passageiro + Painel da Federação** | Duas áreas no mesmo app. Sem visão de motorista nem dashboard de operador. |
| F4 | **Direção visual: FECHADA** | A prototipação aprovada define a identidade. §10 agora é concreta (tokens, marca, componentes). |
| F5 | **Sem autenticação** | Nenhuma tela de login. |
| F6 | **i18n: PT-BR** | Toda a UI em português do Brasil. |
| F7 | **Marca de exibição: RideBridge; nome técnico: ridefleet** | UI usa "RideBridge" + `BridgeMark`. Pacotes/serviço/repo permanecem `ridefleet`. |
| F8 | **Roteamento: react-router** | A prototipação alterna telas por `useState('screen')`. Em produção usar `react-router-dom` para URLs reais (`/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao`), mantendo **estado da corrida ativa em contexto global** ao trocar de rota (§5). |

**Stack técnica** (base do repo): React 19 + Vite 6 + TypeScript. Ícones via `lucide-react`. Tipos via `@ridefleet/shared`.
**Dependências a adicionar:** `react-router-dom`, `leaflet` + `react-leaflet`, `socket.io-client` (e `@types/leaflet` em dev).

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
    ├── Leilão & propostas           (§7.3)
    ├── Locks                        (§7.4)
    ├── Circuit breaker              (§7.5)
    └── Controle da Frota            (§7.6)
```

- Navegação do header (protótipo `Shell.jsx`): **Início · Solicitar · Acompanhar · Histórico · Federação** + **health-pill** clicável (status + nº livres) que leva à Federação.
- Trocar de área **não pode perder** o estado da corrida ativa → **contexto global** (`RideContext`) guardando `activeRide`, `rides`, `drivers`, status de conexão.
- Uso em **notebook/desktop**; aproveitar largura para layouts lado a lado.

---

## 6. App do passageiro

### 6.0 Início `[REAL]` — protótipo: `Home.jsx`

**Objetivo:** cartão de visita e ponto de entrada. Pensada para **impressionar nos primeiros segundos** da demo.

**Conteúdo e comportamento:**
- **Hero** com a marca RideBridge e frase curta: *transporte por aplicativo em federação distribuída — quando a frota local lota, a corrida é delegada a um parceiro.*
- **Animação ambiente** (`MapCanvas ambient` no protótipo): mapa de fundo com **pacotes de delegação** percorrendo arcos entre hubs de frota (CSS `offset-path` + `@keyframes flow`). Em produção, recriar como camada animada (sobre o Leaflet ou como SVG decorativo). Loop suave, leve.
- **Estado da federação num relance** `[REAL]`: status (UP/DEGRADED/DOWN de `/health`) + motoristas disponíveis + corridas locais/delegadas. (No protótipo, locais/delegadas usam um *offset* cosmético `60 +`/`10 +` — em produção usar números reais ou ocultar enquanto não houver counters; ver M4/§12.)
- **Dois atalhos**: **"Pedir corrida"** (→ §6.1) e **"Painel da Federação"** (→ §7).
- Se houver **corrida ativa**, oferecer atalho para "Acompanhar" (§6.2).

**Restrições:** animação respeita `prefers-reduced-motion` (degrada para estático — a prototipação já zera animações via media query). Sem marketing falso. Carregamento leve.

### 6.1 Solicitar corrida `[REAL]` — protótipo: `Request.jsx`

**Objetivo:** definir origem e destino e pedir a corrida.

**Layout (protótipo):** mapa em tela cheia (`mapstage`) com um **painel flutuante** (`floatpanel`) sobreposto no canto superior esquerdo.

**Conteúdo e comportamento:**
- **Mapa Leaflet/OSM** como protagonista (F1).
- **Origem** e **destino**:
  - Por **clique no mapa** (1º = origem, 2º = destino), marcadores **A/B arrastáveis** para ajuste.
  - E/ou por **campo de texto com autocomplete** (`AddressField` no protótipo: dropdown com sugestões, navegação por teclado ↑/↓/Enter/Esc, opções especiais "Usar minha localização" e "Definir no mapa"). Geocoding real é **opcional** `[DEP]` (Nominatim/OSM client-side); sem ele, o texto vira rótulo e o pin vem do clique.
- Campo **Passageiro** (nome, obrigatório) e **Telefone** (opcional). *(No protótipo isso aparece simplificado como pills "Para mim/Para outra pessoa" + "Embarcar agora/Agendar"; em produção manter os campos reais que alimentam `POST /api/passengers`.)*
- **Contador de motoristas disponíveis** `[REAL]` (chip "N livres").
- Botão primário **Solicitar corrida** (com estado de loading).
- **Pré-aviso de delegação** `[DEP/SIM]`: se `availableDrivers === 0` ou serviço `DEGRADED`, exibir aviso âmbar (`warn`): *"Sem motoristas livres na frota local agora. Sua corrida pode ser delegada a um parceiro."*

**Estados:** vazio (sem pins) · preenchendo · enviando (loading) · erro (mensagem clara) · sucesso (transição automática para "Acompanhar").

**Dados/contrato:** cria passageiro (`POST /api/passengers`) e depois a corrida (`POST /api/rides` com `origin`/`destination` como `GeoPoint { label, lat?, lng? }`). Enviar `lat`/`lng` vindos do mapa.

### 6.2 Acompanhar corrida ativa `[REAL + DEP]` — protótipo: `Track.jsx`

**Objetivo:** ver o que acontece com a corrida, em tempo real, no mapa. Tela mais importante para a nota visual **e** para a transparência da delegação.

**Conteúdo:**
- **Mapa** com:
  - Pins de origem e destino. `[REAL]`
  - **Marcador do motorista** se movendo pela rota. `[SIM]` — interpolação no front (o protótipo usa `getPointAtLength` ao longo do path; em Leaflet, interpolar entre coordenadas). Backend não emite GPS contínuo; deixar claro no código que é demonstrativo.
  - **Linha do trajeto** origem → destino, com pulso animado. `[SIM]`
- **Stepper de status — a saga** (`Saga` no protótipo): `Solicitada → Motorista encontrado → Confirmada → Em trânsito → Concluída`, cada passo com subtítulo. Estados terminais `Cancelada`/`Falhou` encerram a saga; `Delegada` tem tratamento próprio (ver badge). `[REAL]`
- **ETA** (pill "N min · ETA"): `[DEP]` — backend não popula `etaMinutes` hoje (fallback 8 min). Assume-se M9 (§12). Enquanto não vier, mostrar fallback claramente ou ocultar.
- **Badge de delegação (transparência)** `[REAL]` — destaque visual (`DelegationBadge`), nunca cor sozinha (ícone + texto):
  - Vinda de parceiro → **"Motorista da Frota {delegatedFromService}"** (badge azul/`in`).
  - Indo para fora → **"Procurando parceiro via {delegatedToService}"** (badge âmbar/`out`, com aviso "buscando parceiro através do Core").
  - Local → **"Frota local RideBridge"** (badge laranja/`local`).
- **Cartão do motorista**: iniciais (avatar), nome, placa, veículo e frota de origem (só quando há motorista atribuído / não está delegando para fora).
- **Resumo da rota**: origem e destino legíveis (`routebox`).
- **Ações:**
  - **Cancelar corrida** em estados não-terminais. `[DEP]` (M8/§12).
  - **Modo demo** (seção visualmente segregada `demobox`): Confirmar / Iniciar / Concluir avançam a state machine; **Simular delegação** força o cenário de overflow. `[REAL]`

**Tempo real:** assinante dos eventos WebSocket (§8). Ao receber `ride.updated`, atualiza status, ETA, badge e posição sem recarregar. Transições **animadas**, nunca "pulo" brusco.

**Momento-chave da demo:** corrida vai de "Solicitada" → "Delegada" → aparece **"Motorista da Frota X"** — a tela comunica que **outro serviço da federação assumiu**.

### 6.3 Histórico `[REAL]` — protótipo: `History.jsx`

**Objetivo:** lista das corridas, com transparência de origem.

**Conteúdo:**
- **Tabela/lista** com: origem → destino (conector visual), status (rótulo PT-BR + cor + dot), horário (dia + hora), e **Serviço/Frota** (`FleetTag`: "Frota local RideBridge" vs "Delegada · {serviço}").
- **Filtros (segmented tabs)**: Todas | Locais | Delegadas. + "Carregar mais" (paginação client-side).
- **Sidebar de resumo**: tiles de Concluídas / Em trânsito / Canceladas / Total; mini-mapa de atividade; cartão de "transparência" linkando à Federação.
- Linha de corrida cancelada mostra **motivo** quando houver.
- Clicar em um item seleciona como corrida ativa e leva a §6.2.
- Estado vazio amigável por categoria.

**Dados/contrato:** `GET /api/rides`. Campos `delegatedFromService`/`delegatedToService` determinam o `FleetTag`. (Resolve a pendência de marca de delegação no histórico.)

### 6.4 Ações de demonstração (transversal)

Disparar e observar cenários sem Postman:
- Avançar a saga manualmente (Confirmar/Iniciar/Concluir) — §6.2.
- **Simular delegação** — §6.2 (`onSimulate`).
- **Controle da Frota** (§7.6) é a alavanca principal: zerar motoristas → próxima corrida delega.
- *(Protótipo extra, não-produção)* o `tweaks-panel.jsx` é um painel do **Claude Design** ("Frota completa/sobrecarregada", "Auto-avançar", "Animação"). **Não portar** — é ferramenta de prototipação. As capacidades úteis (forçar overflow, auto-avançar para demo hands-free) podem virar, se desejado, atalhos discretos no Controle da Frota. Ver §16.

Manter ações de demo visualmente segregadas da UX do passageiro.

---

## 7. Painel da Federação (observabilidade dos mecanismos de SD) — protótipo: `Federation.jsx`

Torna **verificáveis** os mecanismos de SD. **Boa parte depende de endpoints que o backend ainda precisa expor (§12)** — onde não houver dado real, usar dados de exemplo **claramente marcados** como `[SIM]`. Honestidade de dados é critério avaliado (§10.5/7).

Layout: grade de cards (`fed-grid`, spans tipo bootstrap) com KPIs no topo.

### 7.1 Visão geral / Saúde `[REAL]`
- KPIs de `/health`: **status** (UP/DEGRADED/DOWN), **motoristas livres**, **latência média (ms)** e filas. Semáforo por status.
- Cards de **filas** (inbound/outbound/pendentes) e **locais vs delegadas (in/out)**. `[REAL]` via `GET /api/rides/stats` e counters Prometheus T-BE5.
- Link para Grafana (`:3001`) e Prometheus (`:9091`) para a banca.

### 7.2 Linha causal — Relógios de Lamport (REQ 5) `[REAL local / BLOCKED_BY_CORE global]`
- Para uma corrida, **timeline de eventos** ordenada pelo `logicalTimestamp` (relógio lógico), mostrando evento, estado anterior → novo, serviço de origem e o número de Lamport em destaque.
- `GET /api/rides/:id/events` já existe e ordena Lamport numericamente com fallback para `createdAt`.
- A reconstrução causal multi-serviço completa depende do log/auditoria do Core.

### 7.3 Leilão & propostas (REQ 3) `[REAL parcial / BLOCKED_BY_CORE]`
- O painel mostra **tentativas reais de delegação** (`GET /api/federation/delegations`) com status, destino, motivo e status da corrida.
- Propostas por parceiro, critério global e vencedor pertencem à visão do Core; não são fabricados no front.

### 7.4 Locks (REQ 1) `[SIM / BLOCKED_BY_CORE]`
- Lista de **locks por corrida**: em posse / aguardando / expirado (lease/TTL) (protótipo: `locklist`/`LOCKS`).
- `CoreClientService.acquireLock`/`releaseLock` existem, mas não há endpoint de listagem/leitura de locks do Core; por isso a tabela segue marcada como dado de exemplo.

### 7.5 Circuit breaker (REQ 4) `[REAL local]`
- Estado do breaker client-side sobre a dependência Core: **CLOSED / OPEN / HALF-OPEN**, contador de falhas, limite e última transição.
- Fonte real: `GET /api/federation/breakers` + métricas Prometheus `ridefleet_core_breaker_state` e `ridefleet_core_breaker_transitions_total{to}`.

### 7.6 Controle da Frota `[REAL]` — protótipo: `FleetControl`

**Objetivo:** gerenciar motoristas e **controlar o cenário da demo pela própria UI** — sem Postman/`psql`. O gatilho overflow → delegação depende de `availableDrivers === 0`; alternar disponibilidade aqui **encena a história central ao vivo**.

**Conteúdo e comportamento `[REAL]`:**
- **Tabela de motoristas**: nome (avatar de iniciais), veículo (placa · modelo), localização, disponibilidade (`AVAILABLE`/`BUSY`/`OFFLINE` com LED de status).
- **Toggle de disponibilidade** por motorista (a ação mais usada na demo). Desabilitar toggle quando `BUSY`.
- Atalhos de demo: **Tornar todos indisponíveis** e **Restaurar frota**.
- **Criar motorista** (nome + placa) e **remover** (com confirmação).
- Indicador agregado "N/M disponíveis" + aviso visual ao chegar a **0** ("frota esgotada — próximas corridas serão delegadas").
- Refletir mudanças em tempo real nos contadores das outras telas (header, §6.1, §7.1) — via `RideContext`.

**Estados:** loading/vazio/erro/sucesso (§9.2). Confirmar antes de remover.

**Dados/contrato — TUDO `[REAL]`, sem backend novo:** `GET /api/drivers`, `POST /api/drivers`, `PATCH /api/drivers/:id`, `PATCH /api/drivers/:id/availability`, `DELETE /api/drivers/:id`. **Confirmado no código** (`drivers.controller.ts`).

> **Honestidade do protótipo:** marcar no design o que é dado real vs. exemplo. Na arguição, dado real vale pontos; "maquiar" é risco. Localização do motorista é `[SIM]` (não há GPS).

---

## 8. Tempo real (WebSocket)

**Decisão F2.** Front conecta ao gateway Socket.IO do backend (`RideStatusGateway`).

**Estado real do gateway (confirmado em `ride-status.gateway.ts` e T-BE1/T-FE8):**
- `emitRideUpdated(rideId, payload)` emite `ride.updated` **para a sala `ride:${rideId}`**.
- Handlers `ride.subscribe`/`ride.unsubscribe` existem e devolvem ACK sem a chave `event` (correção QA-004).
- `RideStatusGateway` é injetado em `RidesService`, que faz broadcast do `Ride` completo após transições.
- O front assina a sala da corrida ativa em `RideContext`; se o socket cair, volta para polling.

**Contrato esperado:**
- Conexão Socket.IO ao mesmo host da API.
- Cliente **entra na sala** da corrida ativa (ex.: emite `ride.subscribe` com `rideId`).
- Evento principal **`ride.updated`** com payload de `Ride` (ou `{ rideId, status, ... }`). Front atualiza corrida ativa + item no histórico.
- (Desejável) eventos de domínio para o painel SD: `ride.delegated`, `auction.proposal`, `lock.acquired`, `breaker.changed` (§12).
- **Fallback:** se o socket não conectar, cair para **polling** de `GET /api/rides/:id` (~2,5s) sem quebrar a UX. Hoje isso é coordenado por `RideContext` + `Track`.

**Princípios de UX:** transições **animadas**; indicar discretamente conexão ativa vs. fallback (`ConnectionIndicator`).

> **Nota de infra:** o LB Nginx é round-robin **sem sticky sessions** (host `:8081`, rede Docker `api-lb:8080`). WebSocket através do LB exigirá sticky/`ip_hash` ou conexão direta à instância (`:3000`). Registrado como risco em D5 do `IMPLEMENTATION_SPEC` e tratado em T-FE8/T-BE1.

---

## 9. Componentes, estados e responsividade

### 9.1 Inventário de componentes (protótipo → produção)

| Produção (`apps/web`) | Origem no protótipo | Observações |
|-----------------------|---------------------|-------------|
| `AppShell` / `AppHeader` (nav + health-pill) | `Shell.jsx` | Trocar `useState('screen')` por react-router (F8) |
| `RideContext` (estado global) | estado em `App` do `Shell.jsx` | `activeRide`, `rides`, `drivers`, conexão |
| `HomeHero` + `AmbientLayer` | `Home.jsx`, `Map.jsx` (`AmbientLayer`) | Respeita `prefers-reduced-motion` |
| `RideMap` (Leaflet) | `Map.jsx` (`MapCanvas`) | **Port para Leaflet** (F1): pins origem/destino/motorista, rota, clique/drag |
| `AddressField` (autocomplete) | `Request.jsx` (`AddressField`) | Teclado ↑/↓/Enter/Esc; geocoding `[DEP]` opcional |
| `RideRequestForm` | `Request.jsx` (`Request`) | Campos reais passageiro/telefone alimentam `POST /api/passengers` |
| `RideStatusStepper` (saga) | `Track.jsx` (`Saga`) | Mapeia `RideStatus` → rótulos/subtítulos PT-BR |
| `DelegationBadge` | `Track.jsx` (`DelegationBadge`) + `lib.jsx` (`delegationInfo`) | local / vinda de X / indo para Y |
| `EtaPill` | `Track.jsx` (`statline`) | `[DEP]` M9 |
| `DriverCard` | `Track.jsx` (`driver-card`) | avatar de iniciais |
| `DemoActions` | `Track.jsx` (`demobox`) | Confirmar/Iniciar/Concluir/Simular; + Cancelar `[DEP]` |
| `RideHistoryTable` + `FleetTag` + `SegTabs` | `History.jsx` | filtros Todas/Locais/Delegadas |
| `HealthCards` / KPIs / `Queue` | `Federation.jsx` (`KPI`, `Queue`) | `[REAL]` saúde + `[DEP]` counters |
| `LamportTimeline` | `Federation.jsx` (`lamport`) | `[DEP]` |
| `AuctionPanel` | `Federation.jsx` (`proptable`) | `[DEP]` |
| `LocksTable` | `Federation.jsx` (`locklist`) | `[DEP]` |
| `CircuitBreakerPanel` | `Federation.jsx` (`cblist`) | `[DEP]` |
| `FleetTable` + `DriverRow` (toggle) + `CreateDriverForm` | `Federation.jsx` (`FleetControl`) | **`[REAL]`** |
| `ConnectionIndicator` | — (novo) | WS vs polling |
| Primitivos: `Button`, `Card`, `Badge`, `Toast`, `Skeleton`, `EmptyState`, `PillSelect` | `app.css` + `lib.jsx` | ver §10 |
| `BridgeMark` (logo SVG) | `lib.jsx` (`BridgeMark`) | marca RideBridge |
| `Icon` wrapper | `lib.jsx` (`Icon`, via lucide CDN) | **substituir** por `lucide-react` (já é dep) |

> **Não portar:** `tweaks-panel.jsx` (ferramenta do Claude Design) e o carregamento via Babel/CDN do `RideFleet Web.html` (artefato de prototipação).

### 9.2 Estados obrigatórios em cada superfície
Todo componente que busca dados cobre: **loading** (skeleton, não tela em branco), **vazio** (mensagem orientadora), **erro** (mensagem clara + retry quando fizer sentido), **sucesso**. Estados **terminais** (Concluída/Cancelada/Falhou) encerram animações e desabilitam ações.

### 9.3 Plataforma alvo e acessibilidade (obrigatório — conta em T5)
- **Desktop/web primeiro.** Otimizar para **telas largas** (incl. projetor): densidade, layouts lado a lado, leitura à distância. Adaptar com elegância de ~1280px a telas grandes; sem breakpoints de celular obrigatórios. *(O protótipo tem um `navmobile` select como cortesia; manter é opcional.)*
- Mapa usável com mouse/trackpad (pins arrastáveis, zoom scroll/botões).
- Contraste WCAG AA, foco visível (`:focus-visible` já no protótipo), navegação por teclado nas ações.
- **Nunca comunicar estado só por cor** — sempre cor + ícone/rótulo (badge de delegação, saúde, LEDs de motorista).
- Textos PT-BR, claros e curtos.

---

## 10. Design system (FECHADO — extraído da prototipação)

Tokens reais em `app.css`/`screens.css` do protótipo. Portar para `apps/web` (CSS vars globais + folha base; opcionalmente Tailwind mapeando estes tokens — não obrigatório).

### 10.1 Marca
- Nome de exibição: **RideBridge**. Logo: `BridgeMark` (SVG "ponte suspensa", `lib.jsx`) + wordmark "RideBridge" (Inter 700, `letter-spacing:-.01em`).
- Há PNGs de logo no bundle (`uploads/RideBridge - Logo *.png`) — usar como referência; o `BridgeMark` SVG é a fonte de verdade no app.

### 10.2 Paleta (CSS custom properties)
```
--bridge-orange / --primary  #F04E23   (primária; hover #D9431E; press #C03A1A)
--graphite / --secondary     #1F2328   (tinta/ink, botão secundário)
--urban-teal                 #17AFA5   (sotaque; pacotes de delegação na animação)
--delegated                  #7C3AED   (roxo — corridas delegadas no histórico)
--amber / --warning          #D1972E   (aviso/overflow/outbound)
--info                       #2563EB   (azul — delegação de entrada)
--success                    #15803D
--danger                     #B42318
--canvas #FAF8F5  --surface #ffffff  --tint #fdede9  --track #e8e5e0
--border #DDE1E6  --ink #1F2328  --muted #5e656d
--progress  linear-gradient(90deg,#17AFA5,#F04E23)   (barra de progresso)
```
Mapeamento semântico-chave: **local = laranja**, **delegada (genérica) = roxo**, **entrada = azul**, **saída/overflow = âmbar**. Consistente entre badge (§6.2), `FleetTag` (§6.3) e KPIs (§7.1).

### 10.3 Tipografia
- Família: **Inter** (400/500/600/700), fallback system-ui. `--font` em `app.css`.
- Números tabulares: classe `.tnum` (`font-variant-numeric: tabular-nums`) para contadores/ETA/Lamport.

### 10.4 Forma, sombra, movimento
- Raios: `--r-ctrl 6px`, `--r-card 8px`, painéis flutuantes 14–16px, `--r-pill 999px`.
- Sombras: `--sh-1` (sutil), `--sh-2` (card elevado), `--sh-pop` (dropdown/painel flutuante).
- Easing padrão: `--ease cubic-bezier(.22,.61,.36,1)`. Transições de status/progresso animadas; `spin`/`flow` keyframes.
- **`@media (prefers-reduced-motion: reduce)` zera animações/transições** — manter na produção.

### 10.5 Princípios visuais
1. **Clareza acima de decoração** — estado e origem do motorista entendidos em < 3s.
2. **Demonstrável à distância** — legível em projetor; hierarquia forte; números grandes.
3. **Duas linguagens coerentes** — passageiro acolhedor; Federação "painel de controle". Mesmo produto.
4. **Transparência da delegação é protagonista** — destaque, não detalhe.
5. **Movimento com propósito** — animar transições e motorista; nada gratuito.
6. **Acessível por padrão** — contraste, foco, estado por cor+ícone (§9.3).
7. **Honestidade de dados** — distinguir visualmente dado real de `[SIM]` no painel SD.

---

## 11. Contrato de dados (endpoints e tipos reais)

Base da API: `VITE_API_BASE_URL` (dev direto normalmente em `http://localhost:3000`; stack Compose expõe o LB no host em `http://localhost:8081`, enquanto dentro da rede Docker ele é `api-lb:8080`). `api.ts` tem fallback `http://localhost:3000`. Tipos em `@ridefleet/shared`. Cliente HTTP atual: `apps/web/src/api.ts`.

### Endpoints existentes `[REAL]` (confirmados no código)
| Método | Rota | Uso no front | Já em `api.ts`? | Evidência |
|--------|------|--------------|------------------|-----------|
| POST | `/api/passengers` | Cria passageiro antes da corrida | ✅ `createPassenger` | `passengers.controller.ts` |
| GET | `/api/drivers` | Contador + Controle da Frota | ✅ `listDrivers` | `drivers.controller.ts` |
| POST | `/api/drivers` | Criar motorista (§7.6) | ❌ adicionar | idem |
| PATCH | `/api/drivers/:id` | Editar motorista (§7.6) | ❌ adicionar | idem |
| PATCH | `/api/drivers/:id/availability` | **Toggle de disponibilidade (§7.6)** | ❌ adicionar | `drivers.controller.ts:81` |
| DELETE | `/api/drivers/:id` | Remover motorista (§7.6) | ❌ adicionar | idem |
| POST | `/api/rides` | Solicitar corrida (`CreateRideDto`) | ✅ `requestRide` | `rides.controller.ts` |
| GET | `/api/rides` | Histórico | ✅ `listRides` | idem |
| GET | `/api/rides/:id` | Detalhe / polling de fallback | ✅ `getRide` | idem |
| POST | `/api/rides/:id/confirm` | Avançar saga (demo) | ✅ `confirmRide` | idem |
| POST | `/api/rides/:id/start` | Avançar saga (demo) | ✅ `startRide` | idem |
| POST | `/api/rides/:id/complete` | Avançar saga (demo) | ✅ `completeRide` | idem |
| POST | `/api/rides/:id/cancel` | Cancelar corrida (§6.2) — body opcional `{ reason? }` | ❌ adicionar (T-FE4) | `rides.controller.ts` (T-BE2) |
| GET | `/api/rides/:id/events` | Timeline de Lamport (§7.2) — `RideEvent[]` ordenado por `logicalTimestamp` (fallback `createdAt`) | ❌ adicionar (T-FE7) | `rides.controller.ts` (T-BE4) |
| GET | `/api/rides/stats` | KPIs locais vs delegadas in/out (§7.1) — `RideFlowStats { local, delegatedOut, delegatedIn }`, agregado do banco | ❌ adicionar (passe de fiação §15.3) | `rides.controller.ts` (T-BE5) |
| GET | `/api/federation/delegations` | Histórico **real** de tentativas de delegação (§7.3) — `DelegationAttemptView[]` (PENDING/SUBMITTED/FAILED + `targetService`/`failureReason`/`rideStatus`), mais recente primeiro | ❌ adicionar (passe de fiação §15.3) | `federation.controller.ts` (T-BE6) |
| GET | `/api/federation/breakers` | Estado **real** do circuit breaker client-side sobre o Core (§7.5/REQ 4) — `CircuitBreakerSnapshot[]` (1 entrada: a dependência Core) | ❌ adicionar (passe de fiação §15.3) | `federation.controller.ts` (T-BE6) |
| GET | `/health` | Painel SD §7.1 / Início §6.0 | ❌ adicionar | `health.controller.ts` |

> **Locks (§7.4) seguem `BLOCKED_BY_CORE`:** não há endpoint de federação para locks — o Core não expõe list/read e não persistimos os locks que adquirimos. `LocksTable` permanece `[SIM]` (ver §12 / T-BE6).

### Tipos principais (`@ridefleet/shared`)
- `RideStatus`: `REQUESTED | MATCHED | CONFIRMED | IN_TRANSIT | COMPLETED | CANCELLED | DELEGATED_OUT | FAILED`.
- `DriverAvailability`: `AVAILABLE | BUSY | OFFLINE`. `ServiceHealthStatus`: `UP | DEGRADED | DOWN`.
- `GeoPoint`: `{ label: string; lat?: number; lng?: number }`.
- `Ride`: `id, passengerId, origin, destination, status, assignedDriverId?, `**`delegatedToService?`**`, `**`delegatedFromService?`**`, `**`etaMinutes?`**`, priceCents?, createdAt, updatedAt`.
- `Driver`: `{ id, name, vehiclePlate, availability, createdAt, updatedAt }`.
- `RideEvent`: `{ id, rideId, event, previousStatus?, nextStatus?, serviceOrigin, logicalTimestamp?, createdAt }` — base da timeline de Lamport (§7.2).
- `HealthResponse`: `{ status, availableDrivers, inboundQueueSize, outboundQueueSize, pendingRideQueueSize, recentAverageLatencyMs }`.
- `RideFlowStats`: `{ local, delegatedOut, delegatedIn }` — repartição de domínio (locais vs delegadas in/out) de `GET /api/rides/stats` (§7.1, M4/T-BE5). Mesma forma do `SimFlowCounts` do front.
- `CircuitBreakerSnapshot`: `{ serviceId, serviceName, state: 'closed'|'open'|'half-open', failureCount, failureThreshold, cooldownSeconds?, history: CircuitBreakerTransition[] }` — estado do breaker client-side sobre o Core (§7.5/REQ 4, T-BE6). **Mesma forma do `SimBreaker`** do front (passe de fiação troca a fonte). `CircuitBreakerTransition`: `{ at, from, to }`.
- `DelegationAttemptView`: `{ id, rideId, status, targetService?, failureReason?, rideStatus?, createdAt, updatedAt }` — histórico real de tentativas de delegação de `GET /api/federation/delegations` (§7.3, T-BE6).
- DTOs: `CreatePassengerDto {name, phone?}`, `CreateDriverDto {name, vehiclePlate}`, `UpdateDriverDto (Partial<CreateDriverDto> & {availability?})`, `CreateRideDto {passengerId, origin, destination}`.

### Mapeamento `RideStatus` → rótulo PT-BR
`REQUESTED`→Solicitada · `MATCHED`→Motorista encontrado · `CONFIRMED`→Confirmada · `IN_TRANSIT`→Em trânsito · `COMPLETED`→Concluída · `CANCELLED`→Cancelada · `DELEGATED_OUT`→Delegada · `FAILED`→Falhou.

---

## 12. Dependências de backend (para sair do mock)

O front pode ser construído com o que existe hoje, usando `[SIM]` onde necessário. Para chegar ao alvo:

| ID | Necessidade | Por que o front precisa | Status backend | Task |
|----|-------------|--------------------------|----------------|------|
| M1 | **Conectar `RideStatusGateway`**: injetar em `RidesService`, emitir `ride.updated` a cada transição **e adicionar handler de subscribe** (entrar na sala `ride:{id}`) | Tempo real (§8) | ✅ **DONE (T-BE1):** gateway injetado, `ride.subscribe`/`ride.unsubscribe` + broadcast por transição | T-BE1 |
| M8 | **Endpoint de cancelamento** + transição `*→CANCELLED` no controller | Botão "Cancelar" (§6.2) | ✅ **DONE (T-BE2):** `POST /api/rides/:id/cancel` + `IN_TRANSIT→CANCELLED` (não-terminais locais); falta só o passe de fiação no front (T-FE4) | T-BE2 |
| M9 | **Popular `etaMinutes`** na corrida | ETA real (§6.2) | ✅ **DONE (T-BE3):** estimado no match local via haversine ÷ velocidade média urbana (30 km/h), default 8 min sem coords; persistido no `Ride` e exposto em `GET /api/rides/:id`. Falta só remover o fallback fixo do front (passe de fiação T-FE4) | T-BE3 |
| — | **`GET /api/rides/:id/events`** (log causal) | Timeline de Lamport (§7.2) | ✅ **DONE (T-BE4):** `GET /api/rides/:id/events` retorna `RideEvent[]` ordenado por `logicalTimestamp` (fallback `createdAt`); falta só o passe de fiação no front (T-FE7) | T-BE4 |
| M4 | **Counters de domínio** (local vs delegada in/out) | KPIs §7.1, números reais na §6.0 | ✅ **DONE (T-BE5):** 3 Counters Prometheus (`ridefleet_rides_total{type=local\|delegated_out}` + `ridefleet_rides_delegated_in_total`) no `/metrics` + agregado JSON `RideFlowStats` derivado do banco em `GET /api/rides/stats`; falta só o passe de fiação no front (§15.3, troca `simFlowCounts` por fetch) | T-BE5 |
| — | **Estado de leilão/locks/circuit breaker** legível | Sub-telas §7.3–7.5 | 🟡 **PARCIAL (T-BE6):** **leilão (§7.3)** → `GET /api/federation/delegations` expõe o histórico **real** de `DelegationAttempt` (propostas de parceiro/vencedor seguem `BLOCKED_BY_CORE`); **breaker (§7.5/REQ 4)** → breaker client-side **real** sobre o Core em `GET /api/federation/breakers` (+ métricas Prometheus); **locks (§7.4)** → `BLOCKED_BY_CORE` (sem list/read no Core nem persistência local — `LocksTable` segue `[SIM]`). Falta o passe de fiação no front (§15.3) | T-BE6 |
| — | **Geocoding/autocomplete** (opcional) | Busca textual §6.1 | Não existe; pode ser client-side via Nominatim | (opcional, no T-FE3) |

> Prioridade: **T-BE1 (WebSocket)**, **T-BE2 (cancelar)** e **T-BE4 (eventos/Lamport)** — destravam tempo real, uma ação avaliada do passageiro e o mecanismo de SD mais "fotogênico".

---

## 13. Fora de escopo (neste ciclo)

- Autenticação / cadastro.
- Visão do motorista (app do motorista) e dashboard de operador.
- Pagamento real.
- Mapas com roteamento real/tráfego (Mapbox/Google) — descartado por F1.
- GPS contínuo real (movimento é `[SIM]`).
- `tweaks-panel.jsx` e o runtime Babel/CDN do protótipo.

---

## 14. Critérios de aceite do front (resumo verificável)

- [x] **Início** com animação de abertura (degrada em `prefers-reduced-motion`) e atalhos para Corrida e Federação (§6.0). — T-FE2.
- [x] Passageiro **solicita corrida** definindo origem/destino no **mapa Leaflet** (T5.1). — T-FE3.
- [x] Status atualiza **em tempo real** via WebSocket, com fallback de polling (T5.2 / F2). — **T-FE8** (socket direto à instância; `connection` derivado; polling desliga quando WS ativo e religa se o socket cai).
- [x] Motorista **acompanhado no mapa** (T5.3 / F1). — T-FE4 (posição interpolada `[SIM]`, sem GPS real — gap intencional §6.2).
- [x] **De qual serviço veio o motorista** com destaque visual (T5.4). — `DelegationBadge` (cor+ícone), T-FE4.
- [x] **Histórico** lista corridas com marca de delegação. — T-FE5.
- [x] **Painel da Federação** com saúde real e as sub-telas dos 5 mecanismos. — T-FE6/T-FE7 + fiação §15.3: Lamport/filas/delegação/breaker são `[REAL]`; **Locks** segue `[SIM]` (BLOCKED_BY_CORE).
- [x] **Controle da Frota** alterna disponibilidade para encenar overflow ao vivo (§7.6). — T-FE6.
- [x] Todos os fluxos cobrem **loading/vazio/erro/sucesso** e estados **terminais**. — inclui `SdState` (§9.2) nos cards de SD que passaram a buscar.
- [x] **Desktop/web** (notebook + projetor) e **acessível** (contraste, foco, cor+ícone). — selos REAL/SIM e `ConnectionIndicator` usam cor+ícone+texto.
- [x] UI em **PT-BR** e marca **RideBridge**.

---

## 15. Tasks de implementação do front-end (backlog vivo)

> Cada task = uma unidade entregável (idealmente um PR revisável) e um **briefing autossuficiente para uma sessão de Claude**: arquivos, contratos, aceite e armadilhas. Front em `apps/web`; backend em `apps/api`. Atualizar `Status` ao concluir.

### 15.0 Ordem de execução e dependências (responde "front antes do back?")

**Sim — pode fazer quase todo o front primeiro.** Todo o front roda contra a API de hoje (polling + dados `[SIM]`), **exceto T-FE8 (WebSocket), que é a única com dependência rígida de backend (T-BE1)**. As demais dependências front→back são *soft*: o front funciona com fallback e o backend só **melhora** o resultado.

```txt
FASE 1 — Front contra a API atual (polling + [SIM])      ← faça primeiro, 1 task/sessão
  T-FE0 (fundação) ──► T-FE1 (mapa) ──► T-FE3 (solicitar) ─► T-FE4 (acompanhar)
        │                  └─────────────────────────────────┘
        ├──► T-FE2 (início)
        ├──► T-FE5 (histórico)
        ├──► T-FE6 (federação REAL: saúde + frota)
        └──► T-FE7 (federação [SIM]: lamport/leilão/locks/breaker)

FASE 2 — Backend habilitadoras (independentes entre si, podem ser em paralelo)
  T-BE1 (WebSocket)   T-BE2 (cancelar)   T-BE3 (ETA)
  T-BE4 (eventos)     T-BE5 (counters)   T-BE6 (leilão/locks/breaker)

FASE 3 — Integração e troca de [SIM] por real
  T-FE8 (WebSocket no front)            ⟵ requer T-BE1
  + "fiação": Cancelar(T-FE4⟵T-BE2) · ETA(T-FE4⟵T-BE3) · Federação(T-FE7⟵T-BE4/5/6)
```

**Dependências rígidas (bloqueiam):**
- `T-FE0` antes de tudo (é a fundação).
- `T-FE1` antes de `T-FE3` e `T-FE4` (ambas usam o mapa).
- `T-FE8` **só depois de T-BE1**.

**Dependências soft (não bloqueiam — front entrega com fallback):**
- Botão Cancelar (T-FE4) fica **desabilitado** até T-BE2.
- ETA (T-FE4) usa **fallback 8 min** até T-BE3.
- Federação SD (T-FE7) usa **dados `[SIM]` marcados** até T-BE4/5/6.

**Ordem recomendada, uma task por sessão:**
`T-FE0 → T-FE1 → T-FE2 → T-FE3 → T-FE4 → T-FE5 → T-FE6 → T-FE7` → (backend) `T-BE1 → T-BE2 → T-BE3 → T-BE4 → T-BE5 → T-BE6` → `T-FE8` → passes de fiação.

> Após **T-FE6** o app já cobre **T5 inteiro com polling** (solicitar, acompanhar no mapa, transparência de delegação, histórico) + Controle da Frota para a demo. Bom ponto de "demo-ready".

---

### 15.1 FASE 1 — Tasks de front-end (contra a API atual)

#### T-FE0 — Fundação: design system + shell + roteamento + estado global
- **Status:** `DONE` · **Tamanho:** Alto · **Depende de:** — · **Roda hoje?** Sim
- **Evidência:** `apps/web/src/styles/{tokens,base}.css`, `components/{AppShell,AppHeader,BridgeMark}.tsx` + `AppShell.css`, `components/ui/*` (Button/Card/Badge/Toast/Skeleton/EmptyState/PillSelect), `context/RideContext.tsx`, `lib/labels.ts`, `routes.tsx` (placeholders), `main.tsx`/`App.tsx`/`styles.css` reescritos, `api.ts` (+`getHealth`), Inter via Google Fonts no `index.html`. `typecheck`, `lint` e `build` passam.
- **Objetivo:** trocar o `App.tsx` de tela única por um shell roteado com o design system RideBridge e estado global, base de todas as telas.
- **Instalar:** `pnpm --filter @ridefleet/web add react-router-dom`
- **Arquivos a criar:**
  - `src/styles/tokens.css` (paleta/raios/sombras/easing da §10.2–10.4) e `src/styles/base.css` (reset + tipografia Inter + `prefers-reduced-motion`). Importar Inter (link Google Fonts no `index.html` **ou** `@fontsource/inter`).
  - `src/components/AppShell.tsx`, `src/components/AppHeader.tsx` (nav §5 + health-pill).
  - `src/components/BridgeMark.tsx` (port do SVG de `lib.jsx`).
  - `src/context/RideContext.tsx` (provider com `activeRide`, `rides`, `drivers`, `connection`, e setters; carrega `rides`/`drivers` no mount).
  - `src/lib/labels.ts` (mapa `RideStatus`→PT-BR da §11; `delegationInfo` de `lib.jsx`).
  - `src/components/ui/` — primitivos `Button`, `Card`, `Badge`, `Toast`, `Skeleton`, `EmptyState`, `PillSelect` (port das classes de `app.css`).
  - `src/routes.tsx` (rotas da §5) com páginas placeholder.
- **Arquivos a editar:** `src/main.tsx` (envolver com `<BrowserRouter>` + `<RideProvider>`), `src/App.tsx` (vira o `AppShell` com `<Outlet/>`), `src/styles.css` (substituir pelo novo design system).
- **Contrato:** nenhum novo (telas reais vêm depois). `RideContext` pode já chamar `api.listRides()` / `api.listDrivers()`.
- **Aceite:** navega entre `/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao` por URL; `activeRide` sobrevive à troca de rota; header mostra status de saúde e nº de motoristas; `prefers-reduced-motion` respeitado; PT-BR; `pnpm --filter @ridefleet/web typecheck` e `lint` passam.
- **NÃO fazer / armadilhas:** não renomear pacotes `@ridefleet/*`; marca textual = "RideBridge" mas package fica `@ridefleet/web`; não criar endpoints novos; não trazer `tweaks-panel.jsx` nem o runtime Babel/CDN; ícones via `lucide-react` (já instalado), **não** via CDN como no protótipo.

#### T-FE1 — `RideMap` (Leaflet + OpenStreetMap)
- **Status:** `DONE` · **Tamanho:** Médio-Alto · **Depende de:** T-FE0 · **Roda hoje?** Sim
- **Evidência:** `apps/web/src/components/map/{RideMap.tsx, markers.ts, RideMap.css}`; deps `leaflet@^1.9.4` + `react-leaflet@^5` (compat. React 19) e `@types/leaflet` (dev) em `apps/web/package.json`. Tiles OSM + attribution "© OpenStreetMap contributors"; props `origin/destination/driver` (GeoPoint), `mode: 'request'|'track'`, callbacks `onPick(point)`/`onDrag(role, point)`; pinos A/B arrastáveis devolvendo `{lat,lng}`; clique no mapa reporta a coordenada (a página chamadora decide origem/destino); `Polyline` origem→destino (pulso no `track`) e marcador de motorista com pulso; `scrollWheelZoom` + controles de zoom; `AutoFit` reenquadra (1 ponto → recentra; 2+ → `fitBounds`). Centro/zoom default = **Patos de Minas/MG** (`DEMO_CENTER`/`DEMO_ZOOM`, §16.8). Armadilhas resolvidas: `import 'leaflet/dist/leaflet.css'` presente; ícones via `L.divIcon` HTML/CSS (sem assets — evita o bug do Vite); cor da rota como hex (`#f04e23`, pois `stroke` SVG não resolve CSS var); `prefers-reduced-motion` zera os pulsos. `[SIM]` do movimento do motorista documentado em `markers.ts`/`RideMap.tsx`. `typecheck`, `lint` e `build` passam (bundle 1658 módulos, Leaflet incluído).
- **Objetivo:** componente de mapa real reutilizável por Solicitar (§6.1) e Acompanhar (§6.2).
- **Instalar:** `pnpm --filter @ridefleet/web add leaflet react-leaflet` e `pnpm --filter @ridefleet/web add -D @types/leaflet`
- **Arquivos a criar:** `src/components/map/RideMap.tsx`, `src/components/map/markers.ts` (ícones), `src/components/map/RideMap.css`.
- **Comportamento:** tiles OSM (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`, com `attribution` "© OpenStreetMap contributors"); props `origin?/destination?/driver?` (GeoPoint), `mode: 'request'|'track'`, callbacks `onPick(point)` e `onDrag(role, point)`; marcadores **A/B arrastáveis**; **clique** define 1º origem, 2º destino (modo request); **linha de rota** (Polyline) e marcador de motorista com pulso (modo track); zoom por scroll/botões. Centro inicial e zoom configuráveis (alinhar cidade da demo — ver §16.8).
- **Aceite:** mapa interativo, pins arrastáveis devolvem `lat/lng`, sem token/billing, estilo coerente com §10 (laranja `#F04E23`).
- **NÃO fazer / armadilhas:** **importar `import 'leaflet/dist/leaflet.css'`** ou o mapa quebra; os ícones default do Leaflet **quebram sob Vite** — usar `L.divIcon`/ícone custom ou corrigir `L.Icon.Default` (`iconRetinaUrl/iconUrl/shadowUrl`); não usar Mapbox/Google (F1); movimento do motorista é `[SIM]`, deixar claro no código.

#### T-FE2 — Início (Home)
- **Status:** `DONE` · **Tamanho:** Médio · **Depende de:** T-FE0 · **Roda hoje?** Sim
- **Evidência:** `apps/web/src/pages/{Home.tsx,Home.css}` e `apps/web/src/components/home/{AmbientLayer.tsx,AmbientLayer.css}`; `routes.tsx` monta `<Home/>` na rota index (placeholder removido). Hero com `BridgeMark` + wordmark "RideBridge" + frase da §6.0. `AmbientLayer`: SVG decorativo (`aria-hidden`) com hubs de frota (central grafite + 5 parceiros laranja) e pacotes de delegação em `--urban-teal` percorrendo arcos quadráticos via CSS `offset-path` + `@keyframes ambient-flow` (sentidos saída/volta, durações/atrasos desencontrados). Saúde `[REAL]` lida de `useRide().health` (já carregado no mount): cards de **Status do serviço** (`Badge` com `healthStatusColor`/`healthStatusLabels`) e **Motoristas disponíveis** (`availableDrivers`, `.tnum`). Atalhos "Pedir corrida" (→ `/solicitar`) e "Painel da Federação" (→ `/federacao`); "Acompanhar corrida" aparece só com `activeRide`. Estados §9.2 cobertos: loading → `Skeleton`; saúde indisponível (`!health` ou `connection==='offline'`) → cartão âmbar com retry (`refresh`). `getHealth()` já existia em `api.ts` (T-FE0) — **não** foi necessário editar `api.ts`. `typecheck`, `lint` e `build` passam (1662 módulos).
- **Armadilhas tratadas:** `prefers-reduced-motion` zera a animação — hook `usePrefersReducedMotion` não renderiza os pacotes animados (degradam para dots estáticos no arco), com media query em `AmbientLayer.css` como backstop (sem animação infinita rodando). **Nenhuma métrica fabricada**: locais/delegadas, latência cosmética e throughput foram **ocultados** (sem os offsets `60+`/`10+` nem "148 ms"/"34 req/s" do protótipo — §10.7/§16.7). Marca textual = "RideBridge"; pacote permanece `@ridefleet/web`. Ícones via `lucide-react`. `tweaks-panel.jsx` não portado; nenhum endpoint novo.
- **Objetivo:** §6.0 — hero + animação ambiente + saúde `[REAL]` + atalhos.
- **Arquivos a criar:** `src/pages/Home.tsx`, `src/components/home/AmbientLayer.tsx` (port de `Map.jsx`).
- **Arquivos a editar:** `src/api.ts` (adicionar `getHealth(): Promise<HealthResponse>` → `GET /health`).
- **Contrato:** `GET /health` → `HealthResponse`.
- **Comportamento:** hero RideBridge + frase (§6.0); animação de pacotes de delegação (degradável); cartões de status (UP/DEGRADED/DOWN), motoristas livres, locais/delegadas (usar reais quando houver — senão ocultar; **não** usar os offsets cosméticos `60+`/`10+` do protótipo); atalhos "Pedir corrida" e "Painel da Federação"; atalho "Acompanhar" se `activeRide` existir.
- **Aceite:** §6.0; animação para em `prefers-reduced-motion`; saúde reflete `/health` real.
- **NÃO fazer / armadilhas:** não inventar métricas; números sem dado real → ocultar, não fabricar (§10.7).

#### T-FE3 — Solicitar corrida
- **Status:** `DONE` · **Tamanho:** Médio · **Depende de:** T-FE0, T-FE1 · **Roda hoje?** Sim
- **Evidência:** `apps/web/src/pages/{Request.tsx,Request.css}` e `apps/web/src/components/request/{AddressField.tsx,AddressField.css}`; `routes.tsx` monta `<Request/>` na rota `/solicitar` (placeholder removido). Layout do protótipo: `RideMap` (`mode='request'`) em tela cheia (`.request__map`, altura `calc(100vh - 136px)`) com **painel flutuante** (`.request__panel`) sobreposto no canto superior esquerdo (blur + `--sh-pop`). Origem/destino por **clique no mapa** (1º=origem, 2º=destino via `pickRole`) e marcadores A/B **arrastáveis** (`onDrag` preserva o rótulo); `AddressField` com dropdown de ações especiais **"Usar minha localização"** (`navigator.geolocation`) e **"Definir no mapa"**, navegação por teclado ↑/↓/Enter/Esc (Esc fecha; `role=combobox`/`listbox`, `aria-activedescendant`). **Sem geocoding** (Nominatim opcional, [DEP]): o texto digitado vira `GeoPoint.label` e o `lat/lng` vêm do clique/arrasto (fallback de rótulo = coordenada). Campos **reais** de passageiro: **Nome (obrigatório)** + **Telefone (opcional)** — alimentam `POST /api/passengers` (pills cosméticas do protótipo **não** portadas). Contador **[REAL]** "N livres" de `health.availableDrivers` (fallback: `drivers` `AVAILABLE`). **Pré-aviso de delegação** âmbar quando `availableDrivers===0` ou `DEGRADED`. Botão "Solicitar corrida" com loading (`Loader2`/`request-spin`). Fluxo crítico respeitado: **createPassenger → requestRide** (`lat/lng` do mapa nos GeoPoints) → `setActiveRide` + `upsertRide` → `navigate('/acompanhar')`. Estados §9.2 cobertos: vazio (hint de clique) · preenchendo · enviando (loading) · erro (`role=alert` + toast) · sucesso (toast + transição). `api.ts` **não** editado (`createPassenger`/`requestRide` já existiam). `typecheck`, `lint` e `build` passam (1713 módulos).
- **Objetivo:** §6.1 — form + mapa + criar passageiro e corrida.
- **Arquivos a criar:** `src/pages/Request.tsx`, `src/components/request/AddressField.tsx` (port com teclado ↑/↓/Enter/Esc).
- **Contrato:** `POST /api/passengers` (`CreatePassengerDto {name, phone?}`) → depois `POST /api/rides` (`CreateRideDto {passengerId, origin, destination}`), enviando `lat/lng` do mapa. Contador de motoristas do `RideContext`/`GET /api/drivers`.
- **Comportamento:** `RideMap` em `mode='request'`; `AddressField` para origem/destino (geocoding Nominatim **opcional** — sem ele, texto = rótulo e pin vem do clique); campos passageiro (obrigatório)/telefone (opcional); aviso de pré-delegação quando `availableDrivers===0` ou `DEGRADED`; ao sucesso, setar `activeRide` e navegar para `/acompanhar`.
- **Aceite:** T5.1; estados vazio/preenchendo/enviando/erro/sucesso; corrida criada aparece em Acompanhar.
- **NÃO fazer / armadilhas:** sempre criar passageiro **antes** da corrida; não assumir que geocoding existe; manter campos reais de passageiro (não só as pills cosméticas do protótipo).

#### T-FE4 — Acompanhar corrida ativa
- **Status:** `DONE` · **Tamanho:** Alto · **Depende de:** T-FE0, T-FE1 · **Roda hoje?** Sim (polling)
- **Evidência:** `apps/web/src/pages/{Track.tsx,Track.css}` e `apps/web/src/components/track/{RideStatusStepper,DelegationBadge,EtaPill,DriverCard,DemoActions}.tsx`; `routes.tsx` monta `<Track/>` na rota `/acompanhar` (o `TrackPlaceholder` foi removido; a função `Placeholder` segue servindo `/historico` e `/federacao`). Layout em grade (mapa protagonista `minmax(0,1fr)` + painel `400px`, `height: calc(100vh - 136px)`). **Mapa** `RideMap` (`mode='track'`) com pins origem/destino [REAL] + linha de rota com pulso [SIM] + **marcador do motorista interpolado [SIM]**: a página calcula a posição por `lerp(origin, destination, fraction)` num timer (`setInterval` 140ms, ramp até 0.92 em `IN_TRANSIT`), degradando para fração **estática** sob `prefers-reduced-motion` (hook `usePrefersReducedMotion` local); o timer **só corre em `IN_TRANSIT`** e nunca em estado terminal. Marcado claramente como demonstrativo no código + nota flutuante "Posição do motorista simulada (demo — sem GPS real)". **Stepper da saga** (`RideStatusStepper`): 5 passos lineares (Solicitada→Motorista encontrado→Confirmada→Em trânsito→Concluída) com subtítulos PT-BR e estados done/current/idle (conector vertical, pulso no atual); `CANCELLED`/`FAILED` mostram banner de encerramento (steps esmaecidos); `DELEGATED_OUT` tem banner próprio remetendo ao badge. **ETA** via `EtaPill` "N min · ETA" usando `ride.etaMinutes ?? 8` ([DEP] T-BE3), oculto em estado terminal. **DelegationBadge** [REAL] (cor+ÍCONE, nunca cor sozinha) de `delegationInfo(ride)`: `in`→azul "Motorista da Frota {delegatedFromService}", `out`→âmbar "Procurando parceiro via {delegatedToService}" + aviso "Buscando parceiro através do Core", `local`→laranja "Frota local RideBridge". **DriverCard** (avatar de iniciais, nome, placa, frota por `delegationInfo`, localização [SIM]) só quando há `assignedDriverId` resolvido em `drivers` e a corrida não está delegando para fora. **routebox** com origem→destino legíveis (pinos A/B). **Modo demo** (`DemoActions`, `demobox` segregado, borda tracejada): Confirmar/Iniciar/Concluir habilitados conforme a state machine real (`MATCHED`/`CONFIRMED`/`IN_TRANSIT` → endpoints `confirm`/`start`/`complete`), spinner por ação; **Cancelar desabilitado** com tooltip "em breve (T-BE2)"; **Simular delegação** como toggle [SIM] que renderiza uma **pré-visualização segregada** (card âmbar tracejado, `DelegationBadge sim`) explicando que não há chamada ao backend e que a delegação real vem do overflow no Controle da Frota — **sem fabricar dado real** na transparência do passageiro (§10.7). **Polling** `getRide(id)` a ~2,5s enquanto não-terminal via `upsertRide` (mesma lógica do `App.tsx` antigo), parando em terminal; transições de status/stepper/motorista animadas (sem "pulo"). **Estados §9.2:** vazio (sem `activeRide` → `EmptyState` com atalho "Pedir corrida" → `/solicitar`) · carregando (`Skeleton`) · sucesso (acompanhando) · terminal (encerra animações + desabilita demo). `api.ts` **não** editado (endpoints já existiam). `typecheck`, `lint` e `build` passam (1720 módulos).
- **Objetivo:** §6.2 — mapa + saga + delegação + modo demo + ETA.
- **Arquivos a criar:** `src/pages/Track.tsx`, `src/components/track/{RideStatusStepper,DelegationBadge,EtaPill,DriverCard,DemoActions}.tsx`.
- **Contrato:** `GET /api/rides/:id` (polling ~2,5s enquanto não-terminal — mesma lógica do `App.tsx:74-93`); `POST /api/rides/:id/{confirm,start,complete}`. Cancelar → `[DEP]` T-BE2 (botão **desabilitado** com tooltip "em breve" até lá). ETA usa `ride.etaMinutes ?? 8` até T-BE3.
- **Comportamento:** stepper da saga (rótulos §11) com estados done/current/idle e terminais; `DelegationBadge` (local/in/out, cor+ícone); marcador de motorista interpolando `[SIM]`; cartão do motorista; `demobox` segregada com Confirmar/Iniciar/Concluir (habilitar conforme status) + Simular delegação.
- **Aceite:** T5.2 (parcial, polling)/T5.3/T5.4; transições animadas; estado terminal encerra animação e desabilita ações; vazio quando não há corrida.
- **NÃO fazer / armadilhas:** `etaMinutes` pode ser `null` — sempre usar fallback; não apresentar o movimento do motorista como GPS real; Cancelar não chama endpoint inexistente.

#### T-FE5 — Histórico
- **Status:** `DONE` · **Tamanho:** Médio · **Depende de:** T-FE0 · **Roda hoje?** Sim
- **Evidência:** `apps/web/src/pages/{History.tsx,History.css}` e `apps/web/src/components/history/{FleetTag,SegTabs}.tsx`; `routes.tsx` monta `<History/>` em `/historico` (placeholder removido; `Placeholder` mantida para `/federacao`). Layout em grade (lista `minmax(0,1fr)` + sidebar `320px`, empilha sob 980px). **Lista** lendo `useRide().rides` (carregado no mount): por corrida, **origem → destino** com conector visual (pinos A/B + seta), **status** via `Badge color={rideStatusColor} dot` + `rideStatusLabels` (PT-BR), **horário** a partir do `createdAt` **REAL** (`Intl.DateTimeFormat('pt-BR')` — dia `2-digit`/mês curto + hora `2-digit:2-digit`; **não** usa os `day/at` mock do protótipo), e **`FleetTag`** decidido por `delegationInfo(ride)` (cor + ícone + texto): `local` laranja "Frota local RideBridge", `in` azul/`out` âmbar "Delegada · {serviço}". **Filtros (`SegTabs` próprio)** Todas/Locais/Delegadas (delegada = `delegatedFromService` OU `delegatedToService`) com **chips de contagem real**; **"Carregar mais"** com paginação client-side (page size 10, reinicia ao trocar de filtro). **Sidebar de resumo**: tiles Concluídas/Em trânsito/Canceladas/Total com **contagens REAIS** derivadas de `rides` (batem com os dados, §10.7) + cartão de **transparência** linkando a `/federacao`. **Clicar** num item → `setActiveRide(ride)` + `navigate('/acompanhar')` (linha como `role=button`, foco visível, Enter/Espaço). **Estados §9.2:** loading (`Skeleton` enquanto `loading` e sem `rides`) · erro (`connection==='offline'` e lista vazia → cartão âmbar + retry `refresh`) · vazio **por categoria** (EmptyState: "Nenhuma corrida ainda" / "Nenhuma corrida local ainda" / "Nenhuma corrida delegada ainda") · sucesso. **Sem "motivo de cancelamento"** (não existe no tipo `Ride` — não fabricado; [DEP]). Mini-mapa de atividade decorativo **não** incluído (opcional [SIM]). Marca "RideBridge"; pacote `@ridefleet/web`; ícones `lucide-react`; **`api.ts` intacto** (`listRides` já existia). `typecheck`, `lint` e `build` passam (1724 módulos).
- **Objetivo:** §6.3 — lista + filtros + marca de delegação + resumo.
- **Arquivos a criar:** `src/pages/History.tsx`, `src/components/history/{FleetTag,SegTabs}.tsx`.
- **Contrato:** `GET /api/rides`.
- **Comportamento:** tabela origem→destino, status (cor+dot+rótulo PT-BR), horário, `FleetTag` (local vs delegada por `delegatedFromService`/`delegatedToService`); filtros Todas/Locais/Delegadas; "carregar mais"; sidebar de resumo (contagens reais); clicar seleciona `activeRide` → `/acompanhar`.
- **Aceite:** marca de delegação por item; estado vazio por categoria; contagens batem com os dados.
- **NÃO fazer / armadilhas:** datas/horários a partir de `createdAt` real (não os `day/at` mock do protótipo).

#### T-FE6 — Federação: Saúde + Controle da Frota `[REAL]`
- **Status:** `DONE` · **Tamanho:** Médio · **Depende de:** T-FE0 · **Roda hoje?** Sim
- **Evidência:** `apps/web/src/pages/{Federation.tsx,Federation.css}` (placeholder de `/federacao` removido em `routes.tsx`; função `Placeholder` apagada — nenhuma outra rota a usava; `NotFound` mantida) + `apps/web/src/components/federation/{HealthCards,FleetTable,DriverRow,CreateDriverForm}.tsx`. `api.ts` ganhou **`createDriver`/`updateDriver`/`updateDriverAvailability`/`deleteDriver`** (seguindo o helper `request<T>`; `deleteDriver` trata 204/corpo vazio sem `response.json()`; `getHealth` já existia, não duplicado). **HealthCards [REAL]** lê `/health` via `useRide().health`: status com **semáforo (cor + ÍCONE**, §9.3, `healthStatusColor`/`healthStatusLabels`), motoristas livres, latência média (`recentAverageLatencyMs`) e filas (inbound/outbound/pendentes). Counters "locais vs delegadas" (M4/T-BE5) **omitidos** — não fabricados (§10.7). **FleetTable (§7.6)**: avatar de iniciais, placa, **localização marcada `[SIM]`** (sem GPS), LED de status por disponibilidade + rótulo (`driverAvailabilityLabels`); **toggle** de disponibilidade alternando AVAILABLE↔OFFLINE (`updateDriverAvailability`), **desabilitado quando `BUSY`** (3 estados, não booleano); **criar** (nome + placa → `createDriver`) e **remover** com **confirmação inline**; atalhos **"Tornar todos indisponíveis"/"Restaurar frota"** (loop só nos não-BUSY); **indicador agregado N/M** com **aviso de overflow ao chegar a 0** ("frota esgotada — próximas corridas serão delegadas"). Cada mutação faz `setDrivers(...)` otimista + `refresh()` para o header (`/health`) refletir em tempo real → zerar a frota muda o contador no header e dispara o pré-aviso de delegação em Solicitar. Estrutura de grade pronta com **slots dos mecanismos de SD (§7.2–7.5)** marcados "em breve · T-FE7" (não implementados — `[DEP/SIM]`). Estados §9.2: loading (`Skeleton`) · vazio (`EmptyState` "Nenhum motorista cadastrado" + form de criar) · erro (`connection==='offline'` → cartão âmbar + retry `refresh`) · sucesso. Marca "RideBridge"; pacote `@ridefleet/web`; ícones `lucide-react`; nenhum endpoint novo no backend. `typecheck`, `lint` e `build` passam (1730 módulos).
- **Objetivo:** §7.1 (parte real) + §7.6 inteiro — a parte 100% real da Federação. **Marca o "demo-ready".**
- **Arquivos a criar:** `src/pages/Federation.tsx` (estrutura de grade), `src/components/federation/{HealthCards,FleetTable,DriverRow,CreateDriverForm}.tsx`.
- **Arquivos a editar:** `src/api.ts` — adicionar `createDriver`, `updateDriver`, `updateDriverAvailability`, `deleteDriver`, e (se ainda não) `getHealth`.
- **Contrato:** `GET /api/drivers`, `POST /api/drivers` (`CreateDriverDto`), `PATCH /api/drivers/:id` (`UpdateDriverDto`), `PATCH /api/drivers/:id/availability` (`{availability}`), `DELETE /api/drivers/:id`, `GET /health`.
- **Comportamento:** KPIs de `/health`; tabela de motoristas com toggle de disponibilidade (desabilitado se `BUSY`), criar/remover (confirmar antes), "tornar todos indisponíveis"/"restaurar"; agregado N/M + aviso ao chegar a 0; mudanças refletem no `RideContext` (header/§6.1).
- **Aceite:** §7.6 com dados reais; zerar frota muda o contador no header e dispara o aviso de overflow no Solicitar.
- **NÃO fazer / armadilhas:** localização do motorista é `[SIM]` (não há GPS) — marcar; não confundir `availability` (`AVAILABLE/BUSY/OFFLINE`) com booleano.

#### T-FE7 — Federação: mecanismos de SD `[DEP/SIM]`
- **Status:** `DONE` · **Tamanho:** Médio · **Depende de:** T-FE0 (dados reais ⟵ T-BE4/5/6) · **Roda hoje?** Sim (com `[SIM]`)
- **Evidência:** `apps/web/src/lib/sim-data.ts` (dados de exemplo ISOLADOS e tipados: `simLamportEvents` + `sortByLamport`, `simAuction`, `simLocks`, `simBreakers`, `simFlowCounts` — cada bloco com comentário do endpoint que o substitui em T-BE4/5/6) + `apps/web/src/components/federation/{SdCard,LamportTimeline,AuctionPanel,LocksTable,CircuitBreakerPanel,QueuesCard}.tsx`; `pages/{Federation.tsx,Federation.css}` editados. **`SdCard`** é a moldura comum: header (ícone + título + REQ) e **selo de honestidade "dado de exemplo · `[SIM]`"** (âmbar tracejado, `FlaskConical`, sempre visível) + rodapé "Vira dado real com **T-BEx**" — o critério central da task (§10.7) é resolvido num único ponto reutilizado por todos os 5 cards. **`LamportTimeline`** (§7.2/REQ 5) ordena `RideEvent` por `logicalTimestamp` via `sortByLamport` (fallback `createdAt`; um evento de exemplo tem `logicalTimestamp: null` para exercitar o fallback), com número de Lamport em destaque (`L{n}`, `.tnum`), `evento`, `anterior → novo` (rótulos PT-BR) e `serviceOrigin` (inclui eventos de **outros serviços**: `core-mediator`/`partner-comfortcar`/`partner-citygo`); usa `activeRide?.id` como corrida de referência e marca o **ponto de troca** para `GET /api/rides/:id/events` em comentário. **`AuctionPanel`** (§7.3/REQ 3): tabela serviço/ETA/preço (BRL via `Intl.NumberFormat`), critério e **vencedor** com troféu + realce de linha; `partial`/`timeout` sinalizados (cor + ícone). **`LocksTable`** (§7.4/REQ 1): locks por corrida `em posse`/`aguardando`/`expirado` (cor + ícone, §9.3), lease/TTL + barra de tempo restante (`role=progressbar`). **`CircuitBreakerPanel`** (§7.5/REQ 4): `CLOSED`/`OPEN`/`HALF-OPEN` (cor + ícone `ShieldCheck`/`ShieldAlert`/`ShieldQuestion`), contador `falhas n/limite`, timer de cooldown quando OPEN e última transição do histórico. **`QueuesCard`** (§7.1 [DEP]): visão "locais vs delegadas (in/out)" com barra empilhada + lista — **não duplica** as filas REAIS (entrada/saída/pendentes já estão nos KPIs de `HealthCards`, T-FE6) e deixa explícito que os counters de domínio chegam na **T-BE5**. **Layout:** os 4 slots "em breve · T-FE7" da sidebar `320px` foram **removidos**; a grade virou `FleetTable` full-width + **seção full-width** `.federation__sd` com `.fed-grid` (2 colunas; Queues/Lamport/Auction `wide`, Locks + CircuitBreaker lado a lado; coluna única < 980px). **Armadilhas tratadas:** honestidade visual em todo bloco (selo `[SIM]` + rodapé de dependência); **nada apresentado como real** (§10.7); dados 100% em `sim-data.ts` (nenhum mock inline); HealthCards/Controle da Frota (T-FE6 `[REAL]`) **intactos** e filas reais **não** rebaixadas; cor + ícone sempre (§9.3); PT-BR; marca "RideBridge", pacote `@ridefleet/web`, ícones `lucide-react`; **`api.ts` não editado** (tudo `[SIM]`); nenhum endpoint novo no backend. `typecheck`, `lint` e `build` passam (1737 módulos).
- **Objetivo:** §7.2–7.5 — Lamport, Leilão, Locks, Circuit breaker + cards de filas/locais-vs-delegadas.
- **Arquivos a criar:** `src/components/federation/{LamportTimeline,AuctionPanel,LocksTable,CircuitBreakerPanel,QueuesCard}.tsx`, `src/lib/sim-data.ts` (dados de exemplo isolados e marcados).
- **Contrato:** nenhum hoje (tudo `[SIM]`). Quando T-BE4 entregar: `GET /api/rides/:id/events` para a timeline.
- **Comportamento:** portar `lamport`/`proptable`/`locklist`/`cblist` do protótipo; cada bloco com **selo visual "dado de exemplo"** enquanto `[SIM]`.
- **Aceite:** sub-telas presentes; honestidade visual (§10.7) — nada apresentado como real sem dado.
- **NÃO fazer / armadilhas:** não esconder que é `[SIM]`; manter os dados de exemplo em `sim-data.ts` (fácil de trocar por fetch real depois).

---

### 15.2 FASE 2 — Tasks de backend habilitadoras (independentes)

> Fora de `apps/web`, em `apps/api`. Coordenar com responsáveis de backend (`IMPLEMENTATION_SPEC §14`). Podem rodar em paralelo entre si e em paralelo à Fase 1.

#### T-BE1 — (M1) Conectar o WebSocket gateway
- **Status:** `DONE` (Checkpoint BE-001) · **Tamanho:** Médio · **Depende de:** — · **Prioridade:** Alta
- **Arquivos:** `src/modules/realtime/ride-status.gateway.ts`, `src/modules/realtime/realtime.module.ts`, `src/modules/rides/rides.service.ts`, `src/modules/rides/rides.module.ts`.
- **Entrega:** (1) adicionar `@SubscribeMessage('ride.subscribe')` no gateway para o cliente entrar na sala `ride:${rideId}` (e opcional `ride.unsubscribe`); (2) importar `RealtimeModule` em `RidesModule` e injetar `RideStatusGateway` em `RidesService`; (3) chamar `emitRideUpdated(rideId, ride)` **após cada transição** (request/match/confirm/start/complete/delegate/compensate/cancel).
- **Aceite:** cliente que entra na sala recebe `ride.updated` a cada transição; instalar `socket.io` no servidor se necessário (`@nestjs/platform-socket.io` já é a base — confirmar no `app.module`).
- **Armadilhas:** LB Nginx sem sticky session (ver §8) — para a demo, conectar direto à instância (`:3000`) ou configurar `ip_hash`; emitir o objeto `Ride` completo (mesma forma do `GET /api/rides/:id`).
- **Evidência:**
  - **Gateway** (`ride-status.gateway.ts`): handlers `@SubscribeMessage('ride.subscribe')` e `('ride.unsubscribe')` fazem `client.join/leave('ride:${rideId}')` (aceitam `{ rideId }` ou string nua) e retornam ACK; `emitRideUpdated` inalterado. **Sem import de `'socket.io'`** — tipos estruturais para `server`/cliente (socket.io é só dep transitiva via `@nestjs/platform-socket.io`; importar quebraria sob pnpm estrito).
  - **Fiação** (`rides.module.ts`): `RealtimeModule` adicionado a `imports`. (`rides.service.ts`): `RideStatusGateway` injetado no construtor.
  - **Broadcast por transição:** helper privado `broadcastRideUpdate(id)` busca o `Ride` completo via `findById` (mesma forma do `GET /api/rides/:id`, com relações + eventos) e chama `gateway.emitRideUpdated`. Invocado no chokepoint `transitionRide` (cobre `match/confirm/start/complete`) e em `markForDelegation` (delegated_out), `compensateDelegationFailure` (compensate) e `receiveDelegatedRide` (delegated_in). `request` é coberto transitivamente (sempre flui para match ou delegate). Broadcast é defensivo (try/catch + `logger.warn`): falha de emit nunca quebra a transição HTTP. `cancel` chegará via `transitionRide` quando T-BE2 entrar.
  - **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (5/5, `ride-state.spec.ts`).

#### T-BE2 — (M8) Endpoint de cancelamento
- **Status:** `DONE` (Checkpoint BE-002) · **Tamanho:** Baixo · **Depende de:** — · **Prioridade:** Alta
- **Arquivos:** `src/modules/rides/ride-state.ts` (+ `.spec.ts`), `src/modules/rides/rides.service.ts`, `src/modules/rides/rides.controller.ts`, `src/common/swagger/api-models.ts`.
- **Entrega:** transição `*→CANCELLED` (de estados não-terminais) na state machine; `RidesService.cancelRide(id, reason?)` registrando `RideEvent`; `POST /api/rides/:id/cancel`. Liberar motorista atribuído (voltar `AVAILABLE`) se houver.
- **Aceite:** cancelar corrida não-terminal retorna `Ride` em `CANCELLED`; teste na `ride-state.spec.ts`; (depois) habilita o botão em T-FE4.
- **Decisões tomadas (registradas):**
  - **State machine — quais não-terminais cancelar:** adicionado `IN_TRANSIT → CANCELLED`; com isso `CANCELLED` passa a ser alcançável de **todos os estados não-terminais de posse local** (`REQUESTED/MATCHED/CONFIRMED/IN_TRANSIT`). `DELEGATED_OUT → CANCELLED` foi **deixado de fora de propósito**: a corrida está sob custódia do Core e cancelá-la exigiria compensação/notificação coordenada (território de T-BE6 / contrato do Core). Estados terminais (`COMPLETED/CANCELLED/FAILED`) seguem não-canceláveis. Racional registrado em comentário no próprio `ride-state.ts` (fonte da verdade).
  - **`reason`:** apenas **logado** (campo `motivo`, que já existia em `RideLogFields`), **sem migration** e **sem estender** `RideEvent`. Threaded por `transitionRide`→`recordRideEvent`, aparecendo na mesma linha de log do evento `ride_cancelled`.
  - **Sem broadcast WS separado:** `cancelRide` roteia por `transitionRide`, herdando o `RideEvent` persistido **e** o broadcast `ride.updated` instalado em T-BE1.
  - **Notificação ao Core:** corrida **delegada-in** (`delegatedFromService`) notifica o Core com `'cancel'`, espelhando `completeRide` (boundary `CoreClientService`, defensivo: no-op se não registrado).
- **Evidência:**
  - **State machine** (`ride-state.ts`): `IN_TRANSIT` agora lista `CANCELLED` (além de `COMPLETED/FAILED`); comentário documenta por que `DELEGATED_OUT` **não** inclui `CANCELLED`.
  - **Service** (`rides.service.ts`): `cancelRide(id, reason?)` → `transitionRide(id, CANCELLED, 'ride_cancelled', {}, reason)`; libera `assignedDriverId` via `drivers.markAvailable` e notifica Core (`'cancel'`) se delegada-in — mesma forma do `completeRide`. `transitionRide`/`recordRideEvent` ganharam param opcional `reason` (log-only).
  - **Controller** (`rides.controller.ts`): `POST :id/cancel` com `@ApiOperation/@ApiParam/@ApiBody(required:false)/@ApiCreatedResponse/@ApiBadRequestResponse/@ApiNotFoundResponse` no padrão das outras rotas; body opcional `CancelRideRequest { reason? }` novo em `api-models.ts`.
  - **Testes** (`ride-state.spec.ts`): +3 casos — cancela de todo não-terminal local; **rejeita** `DELEGATED_OUT→CANCELLED`; rejeita de terminais.
  - **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8**, `ride-state.spec.ts`).
- **Pendente (front, §15.3):** habilitar o botão "Cancelar" em **T-FE4** e ligar a `POST /api/rides/:id/cancel` (remover o tooltip "em breve (T-BE2)").

#### T-BE3 — (M9) Popular `etaMinutes`
- **Status:** `DONE` (Checkpoint BE-004) · **Tamanho:** Baixo · **Depende de:** —
- **Arquivos:** `src/modules/rides/rides.service.ts`.
- **Entrega:** estimar `etaMinutes` ao matchear (heurística simples server-side; se houver `lat/lng`, distância haversine ÷ velocidade média; senão valor default). Persistir no `Ride`.
- **Aceite:** `GET /api/rides/:id` retorna `etaMinutes` não-nulo; T-FE4 passa a exibir ETA real.
- **Decisões tomadas (registradas):**
  - **Ponto de injeção = `tryMatchRide`:** o ETA é populado **só no match local** passando `{ assignedDriverId, etaMinutes }` no `transitionRide` já existente (espalha `extraData` no `ride.update`). **Sem migration, sem endpoint novo, sem broadcast novo, sem mexer na state machine nem em `recordRideEvent`.** `etaMinutes Int?` já existia no model `Ride` e em `RideResponse`.
  - **Heurística haversine ÷ velocidade média:** distância em linha reta entre `origin`/`destination` (`GeoPoint`) ÷ **30 km/h** (urbana, constante nomeada `AVERAGE_URBAN_SPEED_KMH`) × 60 → minutos inteiros. Registrada em `docs/decisions.md` (seção *ETA Estimation (M9)*).
  - **Default = 8 min sem coords:** `lat/lng` são opcionais e as colunas Json são tipadas frouxamente (`as any`); endereços da demo podem vir só com `label`. `haversineKm` valida contra `undefined`/`NaN` e retorna `null`; distância degenerada (`0`/`NaN`) também cai no default. O `8` **espelha o fallback do front** (`Track.tsx`), que permanece como rede de segurança.
  - **Corridas delegadas continuam com ETA nulo:** `delegated_in`/`delegated_out` não passam por `tryMatchRide` (aceitável — o aceite só exige corrida local matcheada não-nula); fluxos de delegação intactos. *(Obs.: uma corrida delegada de entrada que é **matcheada localmente** via `processInboundRide` → `tryMatchRide` também ganha ETA.)*
  - **Consulta enxuta e tolerante:** `estimateRideEta(id)` faz `findUnique({ select: { origin, destination } })` e nunca lança — ride ausente cai no default, para não atrapalhar o match.
- **Evidência:**
  - **Service** (`rides.service.ts`): constantes `AVERAGE_URBAN_SPEED_KMH=30`/`DEFAULT_ETA_MINUTES=8`/`EARTH_RADIUS_KM=6371`; helpers puros `haversineKm`/`estimateEtaMinutes`; `tryMatchRide` calcula `etaMinutes` via `estimateRideEta(id)` e o passa no `transitionRide(... { assignedDriverId, etaMinutes })`.
  - **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts` — state machine intacta, sem testes novos).
- **Pendente (front, §15.3):** remover o `?? 8` de `Track.tsx:193` onde o valor real já vier do back (passe de fiação do ETA, junto de T-FE4).

#### T-BE4 — `GET /api/rides/:id/events` (auditoria Lamport)
- **Status:** `DONE` (Checkpoint BE-003) · **Tamanho:** Baixo-Médio · **Depende de:** — · **Prioridade:** Alta
- **Arquivos:** `src/modules/rides/rides.controller.ts`, `rides.service.ts` (Swagger em `common/swagger/api-models.ts`).
- **Entrega:** endpoint retornando `RideEvent[]` da corrida, ordenado por `logicalTimestamp` (fallback `createdAt`).
- **Aceite:** retorna eventos com `serviceOrigin`/`logicalTimestamp`; alimenta `LamportTimeline` (T-FE7).
- **Armadilhas:** `logicalTimestamp` é string e pode estar `null` em eventos antigos — ordenar com cuidado.
- **Decisões tomadas (registradas):**
  - **Ordenação numérica, não lexicográfica:** `logicalTimestamp` é coluna `String` mas numérica por dentro → ordenar por string quebraria (`"10" < "2"`). `getRideEvents` faz `findMany` dedicado e ordena em JS por `Number(logicalTimestamp)`; eventos **com** relógio vêm antes dos **sem** relógio (`null`), que caem para `createdAt`. Critério **idêntico** ao `sortByLamport` de `apps/web/src/lib/sim-data.ts` — o passe de fiação (§15.3) troca a fonte sem surpresa.
  - **Consulta dedicada (não o include de `findById`):** `findById` só ordena `events` por `createdAt`; a task pede Lamport, então `getRideEvents` consulta `rideEvent.findMany({ where: { rideId } })` e ordena por conta própria.
  - **Read-only:** nenhum broadcast WS novo e nenhuma mudança na state machine — é endpoint de **leitura**. 404 (`NotFoundException`) quando a corrida não existe, espelhando `findById`.
  - **Model Swagger reaproveitado:** `RideEventResponse` (já existia em `api-models.ts`) via `@ApiOkResponse({ type: [RideEventResponse] })` — nada recriado.
- **Evidência:**
  - **Service** (`rides.service.ts`): `getRideEvents(id)` — valida existência da corrida (404 se ausente), consulta `rideEvent.findMany({ where: { rideId } })` e ordena numericamente por `logicalTimestamp` com fallback `createdAt` (mesmo critério de `sortByLamport`). Comentário documenta o porquê da ordenação dedicada.
  - **Controller** (`rides.controller.ts`): `@Get(':id/events')` logo após `@Get(':id')` (segmentos distintos → sem conflito de rota), com `@ApiOperation/@ApiParam/@ApiOkResponse({ type: [RideEventResponse] })/@ApiNotFoundResponse` no padrão dos irmãos.
  - **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts`).
- **Pendente (front, §15.3):** ligar `LamportTimeline` (T-FE7) a `GET /api/rides/:id/events`, trocando `simLamportEvents`/`sortByLamport` (`[SIM]`) pela fonte real.

#### T-BE5 — (M4) Counters de domínio
- **Status:** `DONE` (Checkpoint BE-005) · **Tamanho:** Médio · **Depende de:** —
- **Arquivos:** `src/modules/observability/metrics.service.ts` (counters), `src/modules/rides/rides.service.ts` (instrumentação + agregado), `src/modules/rides/rides.controller.ts` (`GET /api/rides/stats`), `src/common/swagger/api-models.ts` (`RideFlowStatsResponse`), `packages/shared/src/index.ts` (`RideFlowStats`).
- **Entrega:** counters `ridefleet_rides_total{type=local|delegated_out}`, `ridefleet_rides_delegated_in_total`; expor números ao front (Início §6.0 / KPIs §7.1).
- **Aceite:** KPIs de locais/delegadas mostram dados reais; remove o `[SIM]` correspondente.
- **Decisões tomadas (registradas em `docs/decisions.md` → *Domain Flow Counters (M4)*):**
  - **Fonte híbrida (dupla, por consumidor):** os **3 Counters Prometheus** (entrega literal da task) são incrementados nos 3 pontos de transição e saem no `/metrics` (texto Prometheus, para Grafana) — cumulativos desde o start. O **JSON do front** (`RideFlowStats`) é **derivado do banco** via `prisma.ride.count` — robusto a restart e **naturalmente deduplicado** (o `upsert` de `receiveDelegatedRide` não cria linhas novas em re-entrega, então um `count` por `delegatedFromService` não dobra). As duas fontes respondem perguntas diferentes (fluxo cumulativo vs distribuição atual) de propósito.
  - **Endpoint próprio `GET /api/rides/stats`** (não estender `/health`): o dado é de **domínio de corridas**, então mora no módulo `rides` e mantém `/health` enxuto (pressão de fila/saúde). Declarado **antes** de `@Get(':id')` para o segmento literal `stats` não ser capturado como id (Express casa rotas na ordem de declaração). **§11 muda** (linha nova `[REAL]` + tipo `RideFlowStats`); não toca `HealthResponse`.
  - **`delegated_in` conta só na criação genuína:** `receiveDelegatedRide` é `upsert`; um `findUnique` prévio detecta existência e o **counter** só incrementa quando a corrida não existia (re-entregas da MESMA delegação não somam 2×). O JSON (count no banco) já é imune por construção.
  - **Buckets mutuamente exclusivos (prioridade in→out→local):** `delegatedFromService != null` → **in**; senão `delegatedToService != null` → **out**; senão `assignedDriverId != null` → **local**. Corridas `REQUESTED` ainda não matcheadas/delegadas ficam fora de qualquer bucket de propósito.
  - **Instrumentação isolada (não quebra o fluxo):** os increments rodam num helper `safeMetric` (try/catch + log `metric_failed`), espelhando a postura defensiva de `broadcastRideUpdate`. **Sem tocar na state machine** nem em `recordRideEvent` — counters são side-effect de instrumentação, não uma transição nova.
  - **Limitação documentada:** os Counters Prometheus são em memória e **zeram no restart** (semântica padrão de Counter); por isso o front lê o agregado do banco, não `counter.get()`.
- **Evidência:**
  - **Métricas** (`metrics.service.ts`): `ridesTotal` (`Counter` com label `type`) + `ridesDelegatedInTotal` (`Counter`), registrados no `Registry`; `onModuleInit` pré-inicializa `type=local|delegated_out` em 0 (para aparecerem no `/metrics` antes da 1ª corrida); métodos `incrementLocalRide()/incrementDelegatedOutRide()/incrementDelegatedInRide()`.
  - **Service** (`rides.service.ts`): `incrementLocalRide` em `tryMatchRide` (pós-match), `incrementDelegatedOutRide` em `markForDelegation` (pós-transição), `incrementDelegatedInRide` em `receiveDelegatedRide` (só no create, via `findUnique` prévio) — todos via `safeMetric`. `getRideFlowStats()` faz 3 `prisma.ride.count` mutuamente exclusivos e devolve `RideFlowStats`.
  - **Controller** (`rides.controller.ts`): `@Get('stats')` entre `findAll` e `@Get(':id')`, com `@ApiOperation/@ApiOkResponse({ type: RideFlowStatsResponse })` no padrão dos irmãos.
  - **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts` — state machine intacta).
- **Pendente (front, §15.3):** trocar `simFlowCounts` (`[SIM]`) por um fetch de `GET /api/rides/stats` em `QueuesCard` (passe de fiação dos KPIs); adicionar `getRideFlowStats()` em `api.ts`.

#### T-BE6 — Estado legível de leilão/locks/circuit breaker
- **Status:** `DONE` (Checkpoint BE-006) · **Tamanho:** Médio-Alto · **Depende de:** Core (parcial) · **Prioridade:** Baixa
- **Arquivos:** `src/modules/federation/{federation.module,federation.controller,federation.service}.ts` (novos), `src/modules/core-client/{circuit-breaker.ts,circuit-breaker.spec.ts}` (novos) + `core-client.service.ts` (integra breaker), `src/modules/observability/metrics.service.ts` (métricas do breaker), `src/common/swagger/api-models.ts` (`CircuitBreakerSnapshotResponse`/`CircuitBreakerTransitionModel`/`DelegationAttemptResponse`), `src/app.module.ts` (registra `FederationModule`), `packages/shared/src/index.ts` (`CircuitBreakerState`/`CircuitBreakerTransition`/`CircuitBreakerSnapshot`/`DelegationAttemptView`).
- **Entrega:** novo controller de leitura `GET /api/federation/delegations` e `GET /api/federation/breakers` (locks **não** expostos — `BLOCKED_BY_CORE`).
- **Aceite:** as sub-telas trocam `[SIM]` por real **onde o Core permitir** — leilão→delegações reais, breaker→breaker real; locks ficam `[SIM]`. (A troca em si é o passe de fiação §15.3, front, não esta task.)
- **Decisões tomadas (escopo local-honesto — confirmadas no início da sessão; registradas em `docs/decisions.md` → *Federation Read Surface + Client-side Circuit Breaker (T-BE6)*):**
  - **Por mecanismo, o que é local-honesto:** o front (`sim-data.ts`) modela §7.3–7.5 como a **visão global do Core/parceiros** — que este nó (um *spoke*) não tem. Então T-BE6 expõe a **fatia que é genuinamente nossa**, sem fabricar a visão do Core (§10.7):
    - **Leilão (§7.3) → REAL via `DelegationAttempt`:** `GET /api/federation/delegations` devolve `DelegationAttemptView[]` (nossas tentativas reais: PENDING/SUBMITTED/FAILED, `targetService`, `failureReason`, `rideStatus` da corrida) — mais recente primeiro. As **propostas de parceiro e o vencedor** são do Core (`BLOCKED_BY_CORE`); a proposta de **entrada** segue fixa (300/25), não confundir com leilão calculado.
    - **Breaker (§7.5/REQ 4 «se for do cliente») → REAL client-side:** `CircuitBreaker` hand-rolled (sem nova dependência), em volta de **todos** os `fetch` ao Core no `CoreClientService` (`registerGroup`/`requestAuction`/`acquireLock`/`releaseLock`/`notifyStatus`). **1 breaker por dependência** (o Core), não por parceiro — os por-parceiro são do Core. Exposto em `GET /api/federation/breakers` (forma idêntica ao `SimBreaker`).
    - **Locks (§7.4) → enforcement real / leitura `BLOCKED_BY_CORE`:** `acquireLock` controla o aceite do assignment, mas não há list/read nem persistência local para montar uma tabela global honesta. **Sem migration**. `LocksTable` segue `[SIM]`.
  - **Superfície = novo controller** `FederationController` (`@Controller('federation')`), não eventos WS — leitura sob demanda, no padrão dos irmãos. **§11 mudou** (2 linhas `[REAL]` + nota de locks `BLOCKED_BY_CORE` + 2 tipos novos).
  - **Breaker hand-rolled (não `opossum`):** isolado e defensivo (CLOSED/OPEN/HALF-OPEN, `failureThreshold=5`, `cooldownSeconds=30`, `historyLimit=10`); `execute<T>` adiciona só fast-fail + bookkeeping, **re-lança o erro original** para o `try/catch` existente continuar degradando para `null`/`undefined` (um short-circuit é indistinguível de uma chamada falha — o fluxo da corrida nunca quebra). `onTransition` é defensivo (try/catch).
  - **Instrumentação Prometheus (bônus, combina com observabilidade):** Gauge `ridefleet_core_breaker_state` (0/1/2) + Counter `ridefleet_core_breaker_transitions_total{to}`, atualizados via hook defensivo (`MetricsService` é `@Global`, sem ciclo).
- **Evidência:**
  - **Breaker** (`circuit-breaker.ts`): classe pura `CircuitBreaker` + `CircuitOpenError`. `snapshot()` devolve `CircuitBreakerSnapshot`. **Testado** (`circuit-breaker.spec.ts`, 8 casos: abre no limiar, short-circuita sem chamar `fn`, half-open→closed no sucesso, re-abre no trial falho, reset no sucesso, histórico/hook, hook que lança não quebra o breaker).
  - **Core client** (`core-client.service.ts`): breaker `{serviceId:'core', serviceName:'Core Mediator'}` envolve os 4 fetches; `getBreakerState()` → `[snapshot]`; `onBreakerTransition` reporta métricas defensivamente.
  - **Federation** (`federation.service.ts`/`.controller.ts`): `getDelegationAttempts()` (`findMany` ordenado desc, `take 100`, `include ride.status`) e `getBreakers()` (delega ao core client). Controller com 2 `@Get` Swagger-documentados + comentário explicando a ausência de locks.
  - **Validação:** `pnpm --filter @ridefleet/shared build` ✅ · `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**16/16** — 8 novos do breaker + 8 da state machine).
- **Pendente (front, §15.3):** ligar `AuctionPanel`→`GET /api/federation/delegations` e `CircuitBreakerPanel`→`GET /api/federation/breakers` (trocando `simAuction`/`simBreakers`); `LocksTable` permanece `[SIM]` (`BLOCKED_BY_CORE`).

---

### 15.3 FASE 3 — Integração e troca de [SIM] por real

#### T-FE8 — Tempo real (WebSocket) no front
- **Status:** `DONE` (Checkpoint FE-009) · **Tamanho:** Médio · **Depende de:** T-BE1 ✅ · **Roda hoje?** Sim
- **Objetivo:** §8 — substituir polling por eventos empurrados, com fallback.
- **Instalar:** `pnpm --filter @ridefleet/web add socket.io-client` ✅ (`socket.io-client@^4.8.3`).
- **Arquivos:** criados `src/lib/socket.ts` e `src/components/ConnectionIndicator.tsx`; editados `src/context/RideContext.tsx`, `src/pages/Track.tsx`, `src/components/AppHeader.tsx` (+ `AppShell.css`) e `src/vite-env.d.ts`.
- **Evidência:**
  - **`socket.ts`** — singleton `io(VITE_WS_URL ?? 'http://localhost:3000', { transports: ['websocket'], reconnection: true })` com `subscribeToRide`/`unsubscribeFromRide` (emitem `ride.subscribe`/`ride.unsubscribe {rideId}`). **Conecta DIRETO à instância (`:3000`), fora do LB** — o Nginx é round-robin **sem sticky session e sem upgrade de WS** (`infra/docker/nginx/nginx.conf` confirmado), então o socket pelo LB cairia (armadilha §8 resolvida).
  - **`RideContext`** — efeito do socket trata `connect`/`disconnect`/`connect_error` (→ `socketConnected`) e `ride.updated` (→ `upsertRide(ride)`, com o `Ride` completo que T-BE1 emite); efeito separado faz `ride.subscribe {activeRide.id}` ao conectar/trocar de corrida e `ride.unsubscribe` na saída (re-assina ao reconectar). `connection` virou **derivado**: `socketConnected ? 'websocket' : apiReachable ? 'polling' : 'offline'` (removido o `setConnection`; ninguém o chamava de fora).
  - **`Track`** — o polling de fallback (~2,5s) agora **não corre quando `connection === 'websocket'`** (sem updates duplicados); religa sozinho se o socket cair (a `connection` volta a `'polling'`). Para em estado terminal como antes.
  - **`ConnectionIndicator`** (no header) — WS (verde, "Tempo real", pulso) / polling (âmbar, "Periódico") / offline (vermelho), sempre **cor+ícone+texto** (§9.3); pulso degrada em `prefers-reduced-motion`.
- **Aceite:** T5.2 completo — com WS, o status muda sem recarregar; derrubar o socket cai para polling sem quebrar a UX. ⚠️ **Smoke test ao vivo NÃO executado nesta sessão** (Docker daemon fora do ar); validado por `typecheck`/`lint`/`build` ✅ e revisão do contrato (gateway T-BE1).
- **Armadilhas tratadas:** LB sem sticky/upgrade → socket direto à instância (`VITE_WS_URL`); em `docker compose` (instância sem `:3000` publicado) o socket não conecta e o front **cai para polling** — fallback honesto previsto na §8; não duplicar updates (polling desligado sob WS).

#### Passes de fiação (pequenos, após as BE correspondentes) — **`DONE` (Checkpoint FE-009)**
Novos no `api.ts`: `cancelRide`, `getRideEvents`, `getRideFlowStats`, `getDelegations`, `getBreakers`. Infra de UI: `SdCard` ganhou selo **`[REAL]`** (verde) vs **`[SIM]`** (âmbar); hook `src/lib/useApiResource.ts` (loading/erro/dado + reload + intervalo opcional) e `SdState` (estados §9.2 dentro do card).
- **Cancelar (T-FE4 ⟵ T-BE2):** ✅ botão "Cancelar corrida" habilitado em `DemoActions` (estados não-terminais de posse local; `DELEGATED_OUT` fica desabilitado com tooltip honesto) e ligado a `POST /api/rides/:id/cancel` em `Track` (`api.cancelRide`). Removido o tooltip "em breve (T-BE2)".
- **ETA (T-FE4 ⟵ T-BE3):** ✅ mantido `ride.etaMinutes ?? 8` — agora o valor é **real** (estimado no match); o fallback 8 só vale para corridas delegadas (ETA nulo). Comentário `[DEP]` atualizado.
- **Lamport (T-FE7 ⟵ T-BE4):** ✅ `LamportTimeline` busca `GET /api/rides/:id/events` da `activeRide` (ordem de Lamport já vem do back); removidos `simLamportEvents`/`sortByLamport`. Selo `[REAL]`.
- **KPIs locais vs delegadas (T-FE7 ⟵ T-BE5):** ✅ `QueuesCard` busca `GET /api/rides/stats` (`RideFlowStats`); removido `simFlowCounts`. Selo `[REAL]`.
- **Leilão → delegação real (T-FE7 ⟵ T-BE6):** ✅ `AuctionPanel` **reapresentado** como *tentativas reais de delegação* de `GET /api/federation/delegations` (PENDING/SUBMITTED/FAILED + destino/motivo/status da corrida). Propostas de parceiro e vencedor **não são exibidos nem fabricados** (BLOCKED_BY_CORE, §10.7). Selo `[REAL]`.
- **Circuit breaker (T-FE7 ⟵ T-BE6):** ✅ `CircuitBreakerPanel` busca `GET /api/federation/breakers` (`CircuitBreakerSnapshot[]`, 1 breaker = dependência Core); última transição = último item do `history` (oldest-first). Selo `[REAL]`.
- **Locks (T-FE7):** **PERMANECE `[SIM]`** — BLOCKED_BY_CORE. `sim-data.ts` foi podado para conter **apenas** o bloco de locks (`simLocks`/`SimLock`/`LockState` + marcador `SIM`).

---

## 16. Reconciliação protótipo × spec × código

Registro do que mudou ao unificar, e divergências resolvidas:

1. **Marca RideFleet → RideBridge** (F7). UI usa RideBridge + logo ponte; pacotes/repo permanecem `ridefleet` (não renomear `@ridefleet/shared`). A identidade externa do serviço para o Core agora é `group-17`.
2. **Mapa** (F1). Spec sempre pediu Leaflet+OSM; o protótipo desenhou um **mapa vetorial estilizado** (SVG sem tiles). Produção **porta o estilo** (marcadores, rota, pulso do motorista, animação ambiente) para cima do **Leaflet real**. T-FE1.
3. **Controle da Frota é `[REAL]`** — confirmado: todos os endpoints de driver existem (`drivers.controller.ts`, incl. `PATCH /:id/availability`). **SUPERSEDED:** `IMPLEMENTATION_SPEC` já foi atualizado após a entrega T-FE6.
4. **WebSocket** — **SUPERSEDED por T-BE1/T-FE8:** o gateway agora tem subscribe/unsubscribe, é injetado no domínio e o front assina `ride.updated` com fallback polling.
5. **Roteamento** (F8). Protótipo usa `useState('screen')`; produção usa `react-router` + `RideContext` para não perder a corrida ativa ao navegar (§5).
6. **Painel de tweaks** (`tweaks-panel.jsx`) é ferramenta do Claude Design — **não vai para produção**. Capacidades úteis (forçar overflow, auto-avançar a saga) podem virar atalhos discretos no Controle da Frota, se desejado.
7. **Números cosméticos** na Home/Federação (offsets `60+`/`10+`, latência "148 ms", throughput "34 req/s") são `[SIM]`. **SUPERSEDED em parte:** T-BE5 substituiu locais/delegadas por dados reais; throughput HTTP ainda é pendência da Semana 5 e não deve ser fabricado.
8. **Localidades**: protótipo usa endereços de **Patos de Minas/MG** nas sugestões; a spec original citava Viçosa/UFV. Com Leaflet real, centro inicial e sugestões são configuráveis — alinhar com a cidade da demo.
9. **Campos do passageiro**: o protótipo simplificou para pills "Para mim/Agendar"; produção mantém **nome (obrigatório) + telefone (opcional)** reais, pois alimentam `POST /api/passengers`.

---

## 17. Checkpoint atual

> Bloco de retomada no estilo do [`IMPLEMENTATION_SPEC §5`](IMPLEMENTATION_SPEC.md). Atualizar a cada entrega de task (§15).

### Checkpoint FE-009 — T-FE8 + passes de fiação (§15.3) entregues — **FASE 3 do front: tempo real (WebSocket) + troca de `[SIM]` por dado real; Fase do front FECHADA (só Locks segue `[SIM]`)**

> Numeração: o checkpoint segue índice-da-task + 1 (T-FE7 → FE-008), então T-FE8 → **FE-009**. (O briefing da sessão dizia "FE-008", mas esse número já era do T-FE7.)

- **Data:** 2026-06-05
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:**
  - **T-FE8 (WebSocket):** `socket.io-client@^4.8.3`; `src/lib/socket.ts` (singleton conectando **direto à instância `:3000`**, fora do LB — Nginx sem sticky/upgrade de WS) + `subscribe/unsubscribe`; `RideContext` trata `connect`/`disconnect`/`ride.updated` (→ `upsertRide` do `Ride` completo de T-BE1), assina a sala da `activeRide`, e deriva `connection` de `socketConnected`/`apiReachable`; `Track` desliga o polling quando WS ativo (e religa se cai); `ConnectionIndicator` no header (WS/polling/offline, cor+ícone+texto).
  - **Fiação `[SIM]→[REAL]`:** 5 métodos novos no `api.ts`; selo `[REAL]`/`[SIM]` no `SdCard`; hook `useApiResource` + `SdState` (§9.2). **Cancelar** real (T-BE2), **ETA** real (T-BE3, fallback só p/ delegadas), **Lamport** (T-BE4), **KPIs locais×delegadas** (T-BE5), **leilão→tentativas reais de delegação** e **circuit breaker** (T-BE6). `sim-data.ts` podado para **só Locks**.
- **Decisões registradas:**
  - **Socket fora do LB:** o Nginx (`infra/docker/nginx/nginx.conf`) é round-robin **sem `ip_hash` e sem `proxy_set_header Upgrade`** — WS pelo LB cairia. O socket vai direto à instância via `VITE_WS_URL` (default `:3000`). No `docker compose` cheio a instância não publica `:3000`, então o socket não conecta e o front **cai para polling** — fallback honesto da §8, não um bug.
  - **`connection` derivado, não setado:** removido `setConnection` (ninguém chamava de fora); `connection = WS ? 'websocket' : API ? 'polling' : 'offline'`. Polling e WS nunca rodam juntos (sem updates duplicados).
  - **Leilão reapresentado, não fabricado (§10.7):** `AuctionPanel` virou "tentativas reais de delegação" (`/api/federation/delegations`). Propostas de parceiro e vencedor são a visão do Core (**BLOCKED_BY_CORE**) — não exibidos nem inventados.
  - **Porta do LB alinhada:** `apps/web/.env` (gitignored) corrigido — `VITE_API_BASE_URL` saiu de `:8080` (não escutava) para `:3000` (dev direto), com `:8081` documentado p/ a stack compose; `+VITE_WS_URL=:3000`.
  - **Locks `[SIM]` é gap intencional**, não esquecimento: a posse é validada no assignment, mas sem list/read no Core nem persistência local não existe uma visão global para a tabela. Selo "dado de exemplo" mantido.
- **Validação:** `pnpm --filter @ridefleet/web typecheck` ✅ (tsc limpo) · `lint` ✅ (eslint sem queixas) · `build` ✅ (**1775 módulos**; aviso de chunk >500 kB é pré-existente — Leaflet+socket.io). ⚠️ **Smoke test de runtime NÃO executado** — o Docker daemon estava fora do ar nesta sessão. Para rodar: `docker network create infra_ridefleet-net` → `docker compose -f infra/compose/docker-compose.yml up -d postgres redis` → `pnpm --filter @ridefleet/api dev` (API em `:3000`) → `pnpm --filter @ridefleet/web dev`. Esperado: status empurrado por WS (indicador "Tempo real"); matar a API → cai para "Periódico" (polling) sem quebrar; sem o Core no ar, o breaker abre de propósito.
- **Docs sincronizados:** `FRONTEND_SPEC` §15.3 (T-FE8 + passes → `DONE` com evidência), §14 (11/11 critérios `[x]`), §17 (este checkpoint + relatório de cobertura abaixo). `sim-data.ts` e a copy da seção SD da `Federation` refletem `[REAL]` vs `[SIM]`.
- **Próxima frente:** Locks seguem `[SIM]` até o Core expor list/read. Itens conhecidos no relatório abaixo (geocoding opcional, movimento `[SIM]`, propostas/vencedor BLOCKED_BY_CORE). Falta o **smoke test de runtime** quando o Docker subir.

#### Relatório de cobertura do FRONTEND_SPEC (§1→§17)

> Varredura de validação de escopo pedida no briefing. Legenda: ✅ **DONE** (com evidência) · 🟡 **PARCIAL** · ⛔ **FALTANDO** · 🧪 **`[SIM]`/gap intencional**.

**Requisito oficial T5 (§3) — obrigatório, 4,0 pts**

| Item | Estado | Evidência |
|------|--------|-----------|
| T5.1 Solicitar corrida (origem/destino) | ✅ | T-FE3 — mapa Leaflet, clique/arrasto A/B, `POST /api/passengers`→`/api/rides`. |
| T5.2 Status em tempo real (inclusive delegada) | ✅ | **T-FE8** — WS `ride.updated` + fallback polling; badge de delegação atualiza junto. |
| T5.3 Acompanhar o motorista (mapa) | ✅ / 🧪 | T-FE4 — mapa real; posição do motorista interpolada `[SIM]` (sem GPS no back — §6.2). |
| T5.4 De qual serviço veio o motorista | ✅ | `DelegationBadge` (cor+ícone), T-FE4. |
| Desejável: Histórico | ✅ | T-FE5 — lista + `FleetTag` de delegação. |

**Decisões de front (§4)**

| F | Estado | Nota |
|---|--------|------|
| F1 Leaflet+OSM | ✅ | T-FE1, sem token/billing. |
| F2 WebSocket | ✅ | **T-FE8** (Socket.IO; polling = fallback). |
| F3 Escopo passageiro+federação | ✅ | Sem visão de motorista/operador. |
| F4 Direção visual fechada | ✅ | Design system §10 implementado. |
| F5 Sem auth · F6 PT-BR · F7 RideBridge/ridefleet · F8 react-router | ✅ | Sem login; UI PT-BR; pacotes `@ridefleet/*` intactos; rotas reais. |

**Telas do passageiro (§6) e Federação (§7)**

| Seção | Estado | Evidência |
|-------|--------|-----------|
| §6.0 Início | ✅ | T-FE2; métricas cosméticas do protótipo ocultadas (§10.7). |
| §6.1 Solicitar | ✅ | T-FE3; geocoding Nominatim é `[DEP]` opcional — não implementado (texto = rótulo). |
| §6.2 Acompanhar | ✅ | T-FE4 + **T-FE8**; ETA real (T-BE3), Cancelar real (T-BE2); motorista 🧪`[SIM]`. |
| §6.3 Histórico | ✅ | T-FE5. |
| §6.4 Ações de demo | ✅ | Demo segregada; `tweaks-panel` não portado (intencional, §16.6). |
| §7.1 Saúde + filas | ✅ | Saúde REAL (T-FE6); locais×delegadas REAL (T-BE5); latência/throughput cosméticos ocultados. |
| §7.2 Lamport | ✅ | REAL — `GET /api/rides/:id/events` (T-BE4). |
| §7.3 Leilão | ✅ / 🧪 | Tentativas reais de delegação (T-BE6); propostas/vencedor seguem 🧪 BLOCKED_BY_CORE — não fabricados. |
| §7.4 Locks | 🧪 | `[SIM]` intencional — BLOCKED_BY_CORE (sem list/read no Core nem persistência local). |
| §7.5 Circuit breaker | ✅ | REAL (T-BE6) — 1 breaker (dependência Core), não por parceiro. |
| §7.6 Controle da Frota | ✅ | REAL (T-FE6) — toggle/criar/remover/bulk. |

**Transversais**

| Seção | Estado | Evidência |
|-------|--------|-----------|
| §8 Tempo real | ✅ | WS direto à instância + fallback automático + `ConnectionIndicator`; armadilha LB/sticky tratada. |
| §9.2 Estados obrigatórios | ✅ | loading/vazio/erro/sucesso/terminal em todas as superfícies; `SdState` nos cards de SD. |
| §9.3 Plataforma/a11y | ✅ | Desktop; estado por **cor+ícone+texto** (badges, selos REAL/SIM, indicador de conexão); foco/contraste. |
| §10.7 Honestidade de dados | ✅ | Selos `[REAL]`/`[SIM]` por card; nada apresentado como real sem dado; movimento e locks marcados. |
| §11 Contrato | ✅ | Endpoints novos no `api.ts`; tipos de `@ridefleet/shared`. |
| §14 Checklist | ✅ | 11/11 marcados. |

**Gaps conhecidos (todos intencionais ou de backend — nenhum é esquecimento)**

- 🧪 **Locks `[SIM]`** — BLOCKED_BY_CORE; vira real só quando o Core expuser list/read.
- 🧪 **Movimento do motorista `[SIM]`** — backend não emite GPS contínuo (decisão §6.2).
- 🧪 **Propostas/vencedor do leilão** — visão do Core (BLOCKED_BY_CORE). Limitação correlata: a proposta de entrada do `delegation.controller` é fixa (eta 300/price 25) — não afeta a tela de delegação real do front.
- 🟡 **Geocoding (Nominatim)** — `[DEP]` opcional, não implementado; origem/destino vêm do clique/arrasto no mapa.
- ⚠️ **Smoke test de runtime** — não executado (Docker daemon fora do ar); pendente para confirmar WS push + fallback ao vivo.

### Checkpoint BE-006 — T-BE6 entregue (leilão/locks/breaker — escopo local-honesto) — **`GET /api/federation/delegations` (histórico real de delegação) + `GET /api/federation/breakers` (breaker client-side real sobre o Core); locks `BLOCKED_BY_CORE`**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **Decisão de escopo (confirmada no início da sessão):** o front (`sim-data.ts`) modela §7.3–7.5 como a **visão global do Core/parceiros**, que um *spoke* não possui. T-BE6 então expõe **a fatia genuinamente local**, sem fabricar a visão do Core (§10.7). Por mecanismo:
  - **Leilão (§7.3) → REAL:** novo `GET /api/federation/delegations` devolve `DelegationAttemptView[]` (nossas tentativas reais: PENDING/SUBMITTED/FAILED + `targetService`/`failureReason`/`rideStatus`). Propostas de parceiro e vencedor seguem `BLOCKED_BY_CORE`.
  - **Breaker (§7.5/REQ 4 «se for do cliente») → REAL:** `CircuitBreaker` hand-rolled (sem nova dependência) em volta de **todos** os `fetch` ao Core no `CoreClientService`; **1 breaker** sobre a dependência Core (não por parceiro). Exposto em `GET /api/federation/breakers` (forma idêntica ao `SimBreaker`) + métricas Prometheus (`ridefleet_core_breaker_state` Gauge, `ridefleet_core_breaker_transitions_total{to}` Counter).
  - **Locks (§7.4) → enforcement real / leitura `BLOCKED_BY_CORE`:** o assignment só é aceito quando `acquireLock` confirma a posse; sem list/read no Core nem persistência local, ainda não há tabela global honesta. **Sem migration**. `LocksTable` segue `[SIM]`.
- **O que entrou:** novo módulo `FederationModule` (controller de leitura + service) — `PrismaService`/`MetricsService` são `@Global`, então só importa `CoreClientModule`. Breaker isolado/defensivo: `execute<T>` adiciona só fast-fail + bookkeeping e **re-lança o erro original**, então um short-circuit é indistinguível de uma chamada falha e o fluxo da corrida nunca quebra (padrão `safeMetric`/`broadcastRideUpdate`). 4 tipos novos em `@ridefleet/shared` (`CircuitBreakerState`/`CircuitBreakerTransition`/`CircuitBreakerSnapshot`/`DelegationAttemptView`) — as formas que o passe de fiação (§15.3) vai consumir.
- **Validação:** `pnpm --filter @ridefleet/shared build` ✅ · `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**16/16** — 8 novos do breaker em `circuit-breaker.spec.ts` + 8 da state machine intacta).
- **Docs sincronizados:** `FRONTEND_SPEC` §15.2/T-BE6 → `DONE` com evidência + decisões; §12 → 🟡 PARCIAL (leilão/breaker real, locks `BLOCKED_BY_CORE`); §11 (2 endpoints `[REAL]` + nota de locks + tipos `CircuitBreakerSnapshot`/`DelegationAttemptView`). `docs/decisions.md` → nova seção *Federation Read Surface + Client-side Circuit Breaker (T-BE6)*. `IMPLEMENTATION_SPEC` §7.5/§7.6/§9 + Semana 6.
- **Próxima frente:** **T-FE8** (WebSocket no front, desbloqueado por T-BE1) e os **passes de fiação §15.3** (Cancelar→T-BE2, ETA→T-BE3, Lamport→T-BE4, KPIs→T-BE5, leilão/breaker→T-BE6). Locks ficam `[SIM]` até o Core expor list/read.

### Checkpoint BE-005 — T-BE5 entregue (M4 · counters de domínio) — **locais vs delegadas (in/out) com dados reais: 3 Counters no `/metrics` + JSON do banco em `GET /api/rides/stats`**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** os KPIs de domínio (locais vs delegadas in/out), antes só `[SIM]` no front (`simFlowCounts` 42/9/5), agora têm fonte real **dupla por consumidor**. (1) **3 Counters Prometheus** em `MetricsService` — `ridefleet_rides_total{type=local|delegated_out}` e `ridefleet_rides_delegated_in_total` — incrementados nos 3 pontos de transição de `RidesService` (`tryMatchRide`→local, `markForDelegation`→delegated_out, `receiveDelegatedRide`→delegated_in **só no create**) e expostos no `/metrics` para o Grafana; cumulativos desde o start. (2) **`GET /api/rides/stats`** devolve `RideFlowStats { local, delegatedOut, delegatedIn }` **derivado do banco** (`prisma.ride.count`) — robusto a restart e deduplicado — para a UI ao vivo.
- **Decisões registradas:**
  - **Híbrido (Counters p/ `/metrics`, JSON do banco p/ a UI):** entrega os nomes literais de counter da task **e** dá ao front um número honesto que sobrevive a restart e não dobra em re-entrega. As fontes respondem perguntas diferentes (fluxo cumulativo × distribuição atual) — documentado.
  - **Endpoint próprio (não `/health`):** dado de domínio mora em `rides`; `/health` segue enxuto. `@Get('stats')` **antes** de `@Get(':id')` para não ser capturado como id. **§11 mudou** (linha `[REAL]` + tipo `RideFlowStats`); `HealthResponse` intacto.
  - **`delegated_in` idempotente:** `findUnique` prévio ao `upsert` garante incremento só na criação genuína; o `count` do banco já é imune por construção.
  - **Buckets mutuamente exclusivos (in→out→local)** e **instrumentação isolada** (`safeMetric`, try/catch) — um increment/agregado que falhe **não quebra o fluxo da corrida**. **Sem tocar na state machine** nem em `recordRideEvent`.
- **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts` — state machine intacta, sem testes novos).
- **Docs sincronizados:** `FRONTEND_SPEC` §15.2/T-BE5 → `DONE` com evidência + decisões; §12/M4 → DONE; §11 (nova linha `GET /api/rides/stats` + tipo `RideFlowStats`). `docs/decisions.md` → nova seção *Domain Flow Counters (M4)*. `IMPLEMENTATION_SPEC` §7.1 (rides — endpoint de stats + instrumentação), §7.7 (observability — counters de domínio entregues) e Semana 5 (métricas de corridas locais/delegadas → `DONE`).
- **Próxima frente:** **T-BE6** (leilão/locks/circuit breaker) → **T-FE8** (WebSocket no front). No front, passe de fiação dos KPIs (§15.3): trocar `simFlowCounts` por fetch de `GET /api/rides/stats` em `QueuesCard` e adicionar `getRideFlowStats()` em `api.ts`.

### Checkpoint BE-004 — T-BE3 entregue (M9 · `etaMinutes`) — **ETA real estimado no match e exposto em `GET /api/rides/:id`**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** `etaMinutes` (campo `Int?` que **já existia** no model `Ride` e em `RideResponse`, mas nunca era populado) passa a ser **estimado server-side no match local** e persistido. (1) Em `RidesService.tryMatchRide`, após achar motorista, `estimateRideEta(id)` calcula o ETA e ele entra no `transitionRide(... { assignedDriverId, etaMinutes })` — **espalhado no `ride.update` da transição existente**. (2) Heurística pura: `haversineKm(origin, destination)` (distância em linha reta) ÷ `AVERAGE_URBAN_SPEED_KMH` (30 km/h) × 60, arredondado; **default 8 min** quando faltam `lat/lng` (colunas Json frouxas, coords opcionais) ou a distância degenera.
- **Decisões registradas:**
  - **Só popular um campo numa transição existente:** sem migration (campo já existia), sem endpoint novo, sem broadcast novo, **sem tocar na state machine** nem em `recordRideEvent`. §11 não muda — `etaMinutes` é campo de `GET /api/rides/:id`.
  - **Velocidade média urbana = 30 km/h:** constante nomeada `AVERAGE_URBAN_SPEED_KMH`, documentada em `docs/decisions.md` (seção *ETA Estimation (M9)*). Sem serviço de roteamento, haversine + velocidade média é a heurística mais simples que entrega valor real.
  - **Default 8 min = espelho do fallback do front:** `Track.tsx` usa `etaMinutes ?? 8`; alinhar o default do back evita "saltos" visuais e mantém o `?? 8` como rede de segurança. `estimateRideEta` é tolerante (nunca lança, ride ausente → default).
  - **Corridas delegadas seguem com ETA nulo:** `delegated_in`/`delegated_out` não passam por `tryMatchRide` — aceitável (o aceite só exige corrida local matcheada não-nula); fluxos de delegação intactos.
- **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts` — state machine intacta, sem testes novos).
- **Docs sincronizados:** `FRONTEND_SPEC` §15.2/T-BE3 → `DONE` com evidência + decisões; §12/M9 → DONE. `docs/decisions.md` → nova seção *ETA Estimation (M9)*. `IMPLEMENTATION_SPEC` §7.1 (rides — pendência de `etaMinutes`/T-BE3 removida do "o que ainda falta") e §15.2/M9 → resolvido. §11 inalterada (não é endpoint novo).
- **Próxima frente:** **T-BE5** (counters de domínio) → **T-BE6** (leilão/locks/breaker) → **T-FE8** (WebSocket no front). No front, passe de fiação do ETA: remover o `?? 8` de `Track.tsx:193` onde o valor real já vier do back (junto de T-FE4).

### Checkpoint BE-003 — T-BE4 entregue (`GET /api/rides/:id/events`) — **log causal de Lamport exposto para auditoria/timeline**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** o `RideEvent` persistido (com `serviceOrigin`/`logicalTimestamp`), antes só gravado, agora é **legível** via `GET /api/rides/:id/events`. (1) `RidesService.getRideEvents(id)` valida a existência da corrida (404 se ausente, espelhando `findById`), faz uma **consulta dedicada** `rideEvent.findMany({ where: { rideId } })` e ordena pelo **relógio de Lamport**. (2) `@Get(':id/events')` no controller logo após `@Get(':id')`, com Swagger no padrão dos irmãos e `@ApiOkResponse({ type: [RideEventResponse] })` (model **já existia** em `api-models.ts` — nada recriado).
- **Decisões registradas:**
  - **Ordenação numérica com fallback:** `logicalTimestamp` é coluna `String` mas numérica por dentro — uma ordenação lexicográfica quebra (`"10" < "2"`). Ordenamos por `Number(logicalTimestamp)`; eventos **com** relógio vêm antes dos **sem** (`null`), que caem para `createdAt`. Critério **idêntico** ao `sortByLamport` de `apps/web/src/lib/sim-data.ts` (que tem um evento `logicalTimestamp: null` de propósito) — o front troca a fonte `[SIM]` pela real sem surpresa.
  - **Consulta dedicada, não o include de `findById`:** o include de `findById` só ordena `events` por `createdAt`; a task pede Lamport, então `getRideEvents` consulta e ordena por conta própria.
  - **Read-only:** nenhum broadcast WS novo, nenhuma mudança na state machine — é endpoint de leitura. A rota `:id/events` convive com `:id` (segmentos distintos → sem conflito de roteamento NestJS/Express).
- **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts`).
- **Docs sincronizados:** `FRONTEND_SPEC` §15.2/T-BE4 → `DONE` com evidência + decisões; §11 (endpoint agora `[REAL]`); §12 (linha do log causal → DONE/T-BE4). `IMPLEMENTATION_SPEC` §7.1 (rides — "o que já faz" inclui o endpoint; pendência de T-BE4 removida do "o que ainda falta").
- **Próxima frente:** **T-BE3** (popular `etaMinutes`, prioridade Baixa) → **T-BE5** (counters) → **T-BE6** (leilão/locks/breaker). No front, o passe de fiação da Federação (§15.3) liga o `LamportTimeline` (T-FE7) a este endpoint, removendo `simLamportEvents`/`sortByLamport` de `sim-data.ts`.

### Checkpoint BE-002 — T-BE2 entregue (endpoint de cancelamento) — **`*→CANCELLED` exposto + ação do passageiro destravada**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** corrida agora pode ser **cancelada** via `POST /api/rides/:id/cancel`. (1) **State machine:** `IN_TRANSIT → CANCELLED` adicionado — `CANCELLED` passa a ser alcançável de **todos os estados não-terminais de posse local** (`REQUESTED/MATCHED/CONFIRMED/IN_TRANSIT`). (2) `RidesService.cancelRide(id, reason?)` roteia pelo chokepoint `transitionRide`, herdando **de graça** o `RideEvent` persistido (`ride_cancelled`) e o broadcast WS `ride.updated` que T-BE1 instalou. (3) Libera o motorista atribuído (`drivers.markAvailable`) e notifica o Core (`'cancel'`) se a corrida for delegada-in — **espelhando `completeRide`**. (4) `POST :id/cancel` no controller com as anotações Swagger no padrão dos irmãos (body opcional `CancelRideRequest { reason? }`).
- **Decisões registradas:**
  - **Quais não-terminais cancelar:** incluído `IN_TRANSIT` (leitura literal de "não-terminais"); **`DELEGATED_OUT` deixado de fora de propósito** — a corrida está sob custódia do Core e cancelá-la exige compensação/notificação coordenada (território de T-BE6 / contrato do Core). O racional está em comentário no próprio `ride-state.ts` (fonte da verdade) e nos testes.
  - **`reason` só logado:** aparece como `motivo` (campo que **já existia** em `RideLogFields`) na linha de log do `ride_cancelled`, threaded por `transitionRide`→`recordRideEvent`. **Sem migration** e **sem estender** `RideEvent` (que não tem coluna de motivo).
  - **Sem broadcast WS separado:** a regra "só passar por `transitionRide`" do checkpoint BE-001 se confirmou — o `cancel` herdou o broadcast sem nenhuma linha extra.
- **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo) · `pnpm --filter @ridefleet/api test` ✅ (**8/8** em `ride-state.spec.ts`; eram 5, +3 de cancelamento).
- **Docs sincronizados:** `FRONTEND_SPEC` §15.2/T-BE2 → `DONE` com evidência + decisões; §12/M8 → DONE. `IMPLEMENTATION_SPEC` §7.1 (rides), §15.2/M8 (pendência resolvida no backend; resta o passe de fiação no front).
- **Próxima frente:** **T-BE4** (eventos/Lamport — alta prioridade, ordem §15.0). No front, o passe de fiação de cancelamento (§15.3) entra junto de **T-FE4**: habilitar o botão "Cancelar" e ligar a `POST /api/rides/:id/cancel` (remover o tooltip "em breve (T-BE2)").

### Checkpoint BE-001 — T-BE1 entregue (WebSocket gateway conectado) — **tempo real habilitado no backend**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** o `RideStatusGateway`, antes **órfão e sem subscribe**, agora está **vivo e fiado ao domínio**. (1) Gateway ganhou `@SubscribeMessage('ride.subscribe')` e `('ride.unsubscribe')` — o cliente entra/sai da sala `ride:${rideId}` (aceita `{ rideId }` ou string nua, devolve ACK). (2) `RealtimeModule` importado em `RidesModule` e `RideStatusGateway` injetado em `RidesService`. (3) Após **cada transição de estado** a service faz broadcast do `Ride` completo (mesma forma do `GET /api/rides/:id`) na sala da corrida via `ride.updated`.
- **Onde o broadcast dispara:** helper privado `broadcastRideUpdate(id)` no `RidesService`, chamado no chokepoint central `transitionRide` (cobre `match/confirm/start/complete`) + nos pontos que mexem no status fora dele: `markForDelegation` (`DELEGATED_OUT`), `compensateDelegationFailure` (volta a `REQUESTED`) e `receiveDelegatedRide` (delegated-in). `request` é coberto transitivamente (sempre desemboca em match ou delegate). `cancel` entrará de graça por `transitionRide` quando T-BE2 chegar. O broadcast é **defensivo** (try/catch + `logger.warn` com `evento: ride_broadcast_failed`): uma falha de emissão **nunca** quebra a transição HTTP.
- **Decisão de tipagem (registrada):** `socket.io` é dependência **apenas transitiva** (via `@nestjs/platform-socket.io`); sob o pnpm estrito, `import … from 'socket.io'` não resolveria. Mantido o padrão do gateway original: **tipos estruturais** para `server` e para o cliente (`{ join, leave }`). NestJS injeta o `Socket` real em runtime, que satisfaz a forma. Nenhuma dependência nova no `package.json`.
- **Infra / armadilha de demo:** LB Nginx é round-robin **sem sticky session** (host `:8081`; rede Docker `api-lb:8080`). Para WS na demo, **T-FE8** deve conectar direto à instância (`:3000`) ou configurar `ip_hash` no Nginx. Registrado em `IMPLEMENTATION_SPEC` §7.9, §8 e D5.
- **Validação:** `pnpm --filter @ridefleet/api build` ✅ (tsc limpo, sem erros de tipo) · `pnpm --filter @ridefleet/api test` ✅ (5/5 em `ride-state.spec.ts`).
- **Docs sincronizados:** `FRONTEND_SPEC` §15.2/T-BE1 → `DONE` com evidência; `IMPLEMENTATION_SPEC` §7.9 (realtime), §8 (status front: WS pronto / Polling vs. WS = `DECIDED`), D5 (sticky) e M1 (pendência resolvida no backend).
- **Próxima frente:** **T-BE2** (cancelar — alta prioridade, ordem §15.0) e **T-BE4** (eventos/Lamport — alta). O consumo no front (**T-FE8**) só depois de T-BE1 (agora destravado): ao ter `activeRide`, emitir `ride.subscribe {rideId}`, tratar `ride.updated` e cair para polling se o socket não conectar.

### Checkpoint FE-008 — T-FE7 entregue (Federação: mecanismos de SD `[DEP/SIM]`) — **Fase 1 do front FECHADA**

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** os 4 slots "em breve · T-FE7" da sidebar da Federação deram lugar às **sub-telas reais dos mecanismos de SD** (§7.2–7.5) + o card de filas locais-vs-delegadas (§7.1 `[DEP]`). Com isso a **Fase 1 do front fecha**: o Painel da Federação agora tem saúde + frota `[REAL]` (T-FE6) **e** a "sala de controle" da federação distribuída visível, com toda a parte ainda não exposta pelo backend honestamente marcada como `[SIM]`.
- **Dados de exemplo isolados:** `apps/web/src/lib/sim-data.ts` — tudo tipado e marcado, **nada inline nos componentes**: `simLamportEvents` (+ `sortByLamport`, fallback `createdAt`; um evento com `logicalTimestamp: null` de propósito), `simAuction`, `simLocks`, `simBreakers`, `simFlowCounts`. Cada bloco traz o comentário do endpoint que o substitui (T-BE4 `GET /api/rides/:id/events`, T-BE5 counters, T-BE6 leilão/locks/breaker) — o passe de fiação (§15.3) é só trocar a fonte.
- **Componentes em `apps/web/src/components/federation/`:**
  - **`SdCard`** — moldura comum: ícone + título + tag REQ, **selo de honestidade "dado de exemplo · `[SIM]`"** (chip âmbar tracejado com `FlaskConical`, sempre visível) e rodapé "Vira dado real com **T-BEx**". Centraliza o critério-chave da task (§10.7) num só lugar reutilizado pelos 5 cards.
  - **`LamportTimeline`** (§7.2 / REQ 5) — timeline ordenada por relógio de Lamport (`sortByLamport`, fallback `createdAt`), número `L{n}` em destaque (`.tnum`), `evento`, `anterior → novo` (rótulos PT-BR) e `serviceOrigin`; inclui eventos de **outros serviços** (`core-mediator`, `partner-comfortcar`, `partner-citygo`) — é o ponto do `happened-before`. Usa `activeRide?.id` como corrida de referência e marca em comentário o **ponto de troca** para `GET /api/rides/:id/events` (T-BE4).
  - **`AuctionPanel`** (§7.3 / REQ 3) — tabela serviço/ETA/preço (BRL via `Intl.NumberFormat`), critério e **vencedor** (troféu + realce de linha); `partial`/`timeout` por cor + ícone.
  - **`LocksTable`** (§7.4 / REQ 1) — locks por corrida `em posse`/`aguardando`/`expirado` (cor + ícone, §9.3), lease/TTL + barra de tempo restante (`role=progressbar`).
  - **`CircuitBreakerPanel`** (§7.5 / REQ 4) — `CLOSED`/`OPEN`/`HALF-OPEN` (cor + ícone `ShieldCheck`/`ShieldAlert`/`ShieldQuestion`), contador `falhas n/limite`, timer de cooldown (OPEN) e última transição.
  - **`QueuesCard`** (§7.1 `[DEP]`) — "locais vs delegadas (in/out)" com barra empilhada + lista. **Não duplica** as filas REAIS (entrada/saída/pendentes já estão nos KPIs de `HealthCards` — T-FE6) e deixa explícito que os counters de domínio chegam na **T-BE5**.
- **Layout (decisão de grade):** seguindo a recomendação da task, os mecanismos saíram da sidebar de `320px` para uma **seção full-width** abaixo do bloco (Saúde + Frota). `FleetTable` agora ocupa a largura toda; `.federation__sd` tem header próprio + `.fed-grid` de 2 colunas — Queues/Lamport/Auction `wide` (1 / -1), Locks + CircuitBreaker lado a lado; coluna única sob 980px. HealthCards e Controle da Frota permanecem onde estavam.
- **Honestidade (§10.7 / §7 / §16.7):** todo bloco `[SIM]` carrega selo visual + rodapé de dependência; **nada apresentado como real sem dado**; dados de exemplo 100% em `sim-data.ts`; o que T-FE6 entregou de `[REAL]` (HealthCards / Controle da Frota) ficou **intacto** e as filas reais **não** foram rebaixadas para `[SIM]`.
- **Armadilhas tratadas:** cor + ícone/rótulo sempre (§9.3); PT-BR; marca "RideBridge", pacote `@ridefleet/web`, ícones `lucide-react`; **`api.ts` não editado** (tudo `[SIM]` hoje) e **nenhum endpoint novo no backend**; ponto de troca de `LamportTimeline` para `GET /api/rides/:id/events` deixado óbvio (comentário + `sortByLamport` reutilizável).
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam (1737 módulos).
- **Próxima frente:** a Fase 1 do front está completa. As próximas tasks são as **backend habilitadoras** (§15.2) — `T-BE1` (WebSocket), `T-BE2` (cancelar), `T-BE4` (eventos/Lamport), `T-BE5` (counters), `T-BE6` (leilão/locks/breaker) — e depois **T-FE8** (WebSocket no front) + os **passes de fiação** (§15.3): ligar `LamportTimeline` a `GET /api/rides/:id/events`, KPIs aos counters e leilão/locks/breaker ao Core, removendo os `[SIM]` correspondentes de `sim-data.ts`.

### Checkpoint FE-007 — T-FE6 entregue (Federação: Saúde + Controle da Frota `[REAL]`)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** a rota `/federacao` deixou de ser `Placeholder` e passou a ser o **Painel da Federação** real — §7.1 (parte `[REAL]`) + §7.6 inteiro. É a **parte 100% real da Federação** e marca o ponto **"demo-ready"** (após T-FE6 o app cobre T5 inteiro com polling + Controle da Frota para encenar overflow ao vivo). `apps/web/src/pages/{Federation.tsx,Federation.css}` em grade: KPIs de saúde no topo (full-width), **Controle da Frota** à esquerda (`minmax(0,1fr)`) e **slots dos mecanismos de SD** à direita (`320px`, empilha sob 980px). A função `Placeholder` foi **removida** de `routes.tsx` (nenhuma outra rota a usava; `NotFound` mantida). Componentes em `apps/web/src/components/federation/`:
  - **`HealthCards`** (§7.1 `[REAL]`) — lê `/health` de `useRide().health`: **Status do serviço** com **semáforo cor + ÍCONE** (§9.3: `CheckCircle2`/`AlertTriangle`/`XCircle` + `healthStatusColor`/`healthStatusLabels`), **Motoristas livres**, **Latência média** (`recentAverageLatencyMs`, ms) e **filas** (entrada/saída/pendentes). Counters de domínio "locais vs delegadas" (M4/T-BE5) **omitidos** — não fabricados (§10.7, §7.1 `[DEP]` fica para T-FE7). Estados: skeleton; erro (`!health` ou offline → cartão âmbar + retry).
  - **`FleetTable`** (§7.6) — cabeçalho com **indicador agregado "N/M disponíveis"** (vira âmbar e dispara faixa **"frota esgotada — próximas corridas serão delegadas"** ao chegar a 0) + atalhos de demo **"Tornar todos indisponíveis"/"Restaurar frota"** (loop de `updateDriverAvailability` só nos não-BUSY); corpo com a lista de motoristas (skeleton/`EmptyState` "Nenhum motorista cadastrado"); rodapé com **`CreateDriverForm`** (nome + placa → `createDriver`; sem modelo no tipo `Driver`).
  - **`DriverRow`** — avatar de iniciais, placa, **localização marcada `[SIM]`** (`MapPinOff`, sem GPS no backend), **LED de status** por disponibilidade (cor + rótulo `driverAvailabilityLabels`, nunca cor sozinha), **toggle** (switch `role="switch"`/`aria-checked`) alternando AVAILABLE↔OFFLINE via `updateDriverAvailability`, **desabilitado quando `BUSY`** (3 estados, não booleano), e **remoção com confirmação inline** (Remover/Cancelar).
  - **`CreateDriverForm`** — nome (obrigatório) + placa (obrigatória, upper-case), loading no submit, limpa ao concluir.
- **api.ts (1ª edição da task):** adicionados **`createDriver`** (POST), **`updateDriver`** (PATCH `:id`), **`updateDriverAvailability`** (PATCH `:id/availability`, corpo `{availability}`) e **`deleteDriver`** (DELETE `:id`) seguindo o helper `request<T>`. `deleteDriver` **não força `response.json()`** (trata 204/corpo vazio). `getHealth` já existia — **não duplicado**.
- **Tempo real no `RideContext`:** cada mutação faz **`setDrivers(...)` otimista** (tabela e agregado N/M respondem na hora) **+ `refresh()`** para reconciliar `/health` — necessário porque o header (`AppHeader`) usa `health.availableDrivers` (não a lista). Resultado: **zerar a frota muda o contador no header** e **dispara o pré-aviso de delegação em Solicitar** (`availableDrivers === 0`). Operações em lote não tocam motoristas `BUSY`.
- **Estrutura para T-FE7:** a coluna de SD traz um cartão-intro + 4 slots (Lamport/Leilão/Locks/Circuit breaker) marcados **"em breve · T-FE7"** — a grade já está pronta, mas as sub-telas `[DEP/SIM]` **não** foram implementadas (são a próxima task).
- **Armadilhas tratadas (§7.6 / §16.3):** localização do motorista **`[SIM]`** (marcada, não apresentada como real); `availability` tratada como **3 estados** (toggle bloqueado em `BUSY`); **nada fabricado** ("locais vs delegadas" e números cosméticos omitidos, §10.7); confirmação antes de remover; nenhum endpoint novo no backend (os de driver já existiam — só faltavam em `api.ts`). Marca "RideBridge"; pacote `@ridefleet/web`; ícones `lucide-react`.
- **Estados §9.2:** loading (`Skeleton` em KPIs e linhas enquanto `loading` e sem dados) · vazio (`EmptyState` + form de criar) · erro (`connection==='offline'` → cartão âmbar + retry) · sucesso.
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam (1730 módulos).
- **Próxima task:** **T-FE7** (Federação: mecanismos de SD `[DEP/SIM]` — Lamport/leilão/locks/breaker) — preencher os slots já reservados na grade com `LamportTimeline`/`AuctionPanel`/`LocksTable`/`CircuitBreakerPanel` + cards de filas, usando dados de exemplo isolados em `src/lib/sim-data.ts` e **selo visual "dado de exemplo"** até T-BE4/5/6. Ordem da §15.0: T-FE7 fecha a Fase 1 do front.

### Checkpoint FE-006 — T-FE5 entregue (Histórico de corridas)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** a rota `/historico` deixou de ser `Placeholder` e passou a ser a tela real de **Histórico de corridas** (§6.3) — lista filtrável com marca de delegação por item + sidebar de resumo. `apps/web/src/pages/{History.tsx,History.css}` em grade de duas colunas (lista `minmax(0,1fr)` + sidebar `320px`, empilha sob 980px). Componentes em `apps/web/src/components/history/`:
  - **`FleetTag`** — marca de frota por item, decidida por `delegationInfo(ride)` (cor + **ícone** + texto, nunca cor sozinha, §9.3): `local` laranja "Frota local RideBridge"; `in` azul / `out` âmbar "Delegada · {serviço}". Resolve a transparência de delegação no histórico (§6.3 / T5.4).
  - **`SegTabs`** — tabs segmentadas próprias (inspiradas no `PillSelect`, mas com **chip de contagem real**), `role=tablist`/`aria-selected`: Todas | Locais | Delegadas.
- **Lista:** lê `useRide().rides` (carregado no mount pelo `RideContext`, sem novo fetch). Por corrida: **origem → destino** com conector visual (pinos A/B + seta), **status** via `Badge` (`rideStatusColor` + dot + `rideStatusLabels` PT-BR), **horário** a partir do `createdAt` **REAL** com `Intl.DateTimeFormat('pt-BR')` (dia + hora) e **`FleetTag`**. Ordenada por `createdAt` desc.
- **Filtros + paginação:** `SegTabs` (delegada = `delegatedFromService` **OU** `delegatedToService`); **"Carregar mais"** com paginação **client-side** (page size 10), que reinicia ao trocar de categoria.
- **Sidebar de resumo:** tiles **Concluídas / Em trânsito / Canceladas / Total** com **contagens REAIS** derivadas de `rides` (batem com os dados — §10.7) + cartão de **transparência** linkando a `/federacao`. **Mini-mapa de atividade [SIM] não incluído** (opcional/decorativo — preferiu-se não adicionar elemento cosmético).
- **Interação:** clicar num item → `setActiveRide(ride)` + `navigate('/acompanhar')` (§6.2). Linha como `role=button`, `tabIndex=0`, foco visível e Enter/Espaço.
- **Estados §9.2:** loading (`Skeleton` enquanto `loading` e sem `rides`) · erro (`connection==='offline'` com lista vazia → cartão âmbar + retry `refresh`) · **vazio por categoria** (EmptyState distinto para Todas/Locais/Delegadas) · sucesso.
- **Armadilhas tratadas (§6.3):** datas/horários do **`createdAt` real** (não os `day/at` mock do protótipo); **sem campo de "motivo de cancelamento"** no tipo `Ride` → **não fabricado** (documentado [DEP]); contagens da sidebar derivadas dos mesmos `rides` (honestidade §10.7). Marca textual "RideBridge"; pacote `@ridefleet/web`; ícones `lucide-react`; **`api.ts` não editado** (`listRides` já existia).
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam (1724 módulos).
- **Próxima task:** **T-FE6** (Federação: Saúde + Controle da Frota `[REAL]`) — `GET /health` + endpoints de driver (`POST`/`PATCH`/`PATCH :id/availability`/`DELETE`, a adicionar em `api.ts`), KPIs de saúde, tabela de motoristas com toggle de disponibilidade, criar/remover, "tornar todos indisponíveis"/"restaurar"; zerar a frota reflete no header e dispara o aviso de overflow em Solicitar. Marca o ponto **"demo-ready"**. Ordem da §15.0: T-FE6 → T-FE7.

### Checkpoint FE-005 — T-FE4 entregue (Acompanhar corrida ativa)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** a rota `/acompanhar` deixou de ser o `TrackPlaceholder` e passou a ser a tela real de **Acompanhar corrida ativa** (§6.2) — a mais importante para a nota visual e para a transparência da delegação. `apps/web/src/pages/{Track.tsx,Track.css}` em grade de duas colunas (mapa protagonista `minmax(0,1fr)` + painel de acompanhamento `400px`, `height: calc(100vh - 136px)`, empilha sob 980px). Componentes em `apps/web/src/components/track/`:
  - **`RideMap` (`mode='track'`)** com pins origem/destino [REAL], linha de rota com pulso [SIM] e **marcador do motorista interpolado [SIM]** — a página calcula a posição por `lerp(origin, destination, fraction)` com um `setInterval` (140 ms; rampa até `0.92` enquanto `IN_TRANSIT`); sob `prefers-reduced-motion` a fração é **estática** (hook `usePrefersReducedMotion` local, espelhando o da Home) e nenhum timer roda. O timer **só corre em `IN_TRANSIT`** e é encerrado em estado terminal. Honestidade: marcado como demonstrativo no código + nota flutuante "Posição do motorista simulada (demo — sem GPS real)".
  - **`RideStatusStepper`** (saga §11): 5 passos lineares com subtítulos PT-BR e estados `done`/`current`/`idle` (conector vertical + pulso no passo atual). `CANCELLED`/`FAILED` → banner de encerramento (passos esmaecidos); `DELEGATED_OUT` → banner próprio remetendo ao badge.
  - **`DelegationBadge`** [REAL] de `delegationInfo(ride)` — destaque visual com **cor + ícone** (nunca cor sozinha, §9.3): `in` azul "Motorista da Frota {delegatedFromService}", `out` âmbar "Procurando parceiro via {delegatedToService}" + aviso "Buscando parceiro através do Core", `local` laranja "Frota local RideBridge".
  - **`EtaPill`** "N min · ETA" usando `ride.etaMinutes ?? 8` ([DEP] T-BE3), oculto em estado terminal.
  - **`DriverCard`** (avatar de iniciais, nome, placa, frota por `delegationInfo`, localização [SIM]) — só quando há `assignedDriverId` resolvido em `drivers` e a corrida não delega para fora.
  - **routebox** com origem→destino (pinos A/B) e **`DemoActions`** (`demobox` segregado, borda tracejada): Confirmar/Iniciar/Concluir habilitados conforme a state machine real (`MATCHED`/`CONFIRMED`/`IN_TRANSIT` → `confirm`/`start`/`complete`), spinner por ação; **Cancelar desabilitado** com tooltip "em breve (T-BE2)".
- **"Simular delegação" — honestidade (§10.7):** como **não há endpoint** de simulação no backend, o toggle é tratado como ação **[SIM] do front**: renderiza uma **pré-visualização segregada** dentro do demobox (card âmbar tracejado com `DelegationBadge sim` e selo `[SIM]`) que explica que **nenhuma chamada ao backend** é feita e que a delegação real é disparada por overflow (zerar a frota no Controle da Frota + nova corrida). A transparência real do passageiro (badge no topo do painel) continua dirigida **só por dado real** — nada fabricado.
- **Tempo real (polling):** `getRide(id)` a ~2,5s via `upsertRide` enquanto a corrida **não** for terminal (mesma lógica do `App.tsx` antigo, linhas ~74-93), parando em `isTerminal`. Transições de status/stepper/motorista animadas, sem "pulo" brusco. WebSocket fica para T-FE8.
- **Armadilhas tratadas (§6.2):** `etaMinutes` pode ser `null` → **sempre** `?? 8`; movimento do motorista **não** apresentado como GPS real (rotulado [SIM] no mapa e no DriverCard); **Cancelar não chama endpoint inexistente** (desabilitado até T-BE2); estado terminal encerra o timer do motorista e desabilita as ações de demo; demobox visualmente segregado da UX do passageiro. `api.ts` **não** foi editado (`getRide`/`confirm`/`start`/`complete` já existiam — diverge da indicação de "não editar api.ts", que foi respeitada). Marca textual "RideBridge"; pacote `@ridefleet/web`; ícones `lucide-react`; nenhum endpoint novo.
- **Estados §9.2:** vazio (sem `activeRide` → `EmptyState` + atalho "Pedir corrida" → `/solicitar`) · carregando (`Skeleton`) · sucesso (acompanhando) · terminal (animações encerradas + ações de demo desabilitadas).
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam (1720 módulos).
- **Próxima task:** **T-FE5** (Histórico) — `GET /api/rides`, filtros Todas/Locais/Delegadas, `FleetTag`, resumo; clicar seleciona `activeRide` → `/acompanhar`. Ordem da §15.0: T-FE5 → T-FE6.

### Checkpoint FE-004 — T-FE3 entregue (Solicitar corrida)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** a rota `/solicitar` deixou de ser placeholder e passou a ser a tela real de **Solicitar corrida** (§6.1). `apps/web/src/pages/{Request.tsx,Request.css}` — `RideMap` (`mode='request'`) em **tela cheia** com **painel flutuante** (`floatpanel`) sobreposto no canto superior esquerdo (blur + `--sh-pop`, scroll interno). Origem/destino definidos por **clique no mapa** (1º clique = origem, 2º = destino, via estado `pickRole`) e por marcadores **A/B arrastáveis** (`onDrag` reaplica `lat/lng` preservando o rótulo). `apps/web/src/components/request/{AddressField.tsx,AddressField.css}` — campo de endereço com dropdown de **ações especiais** "Usar minha localização" (`navigator.geolocation`) e "Definir no mapa", **navegação por teclado ↑/↓/Enter/Esc** (Esc fecha; ARIA `combobox`/`listbox` + `aria-activedescendant`). Campos **reais** do passageiro — **Nome (obrigatório)** e **Telefone (opcional)** — alimentam `POST /api/passengers`. Contador **[REAL]** "N livres" (`health.availableDrivers`, fallback frota `AVAILABLE`). **Pré-aviso de delegação** âmbar quando `availableDrivers === 0` ou serviço `DEGRADED`. Botão primário "Solicitar corrida" com estado de loading.
- **Fluxo de envio (ordem crítica respeitada):** `createPassenger({name, phone?})` → `requestRide({passengerId, origin, destination})` com `lat/lng` do mapa nos `GeoPoint`s → `setActiveRide(ride)` + `upsertRide(ride)` → `navigate('/acompanhar')`. A corrida criada sobrevive à navegação e aparece em Acompanhar.
- **Armadilhas tratadas (§6.1 / §16.9):** passageiro **sempre** criado antes da corrida; **não** se assumiu geocoding — sem Nominatim, o texto digitado vira `GeoPoint.label` e a coordenada vem do clique/arrasto (rótulo de fallback = coordenada `lat, lng`); mantidos os **campos reais** de passageiro (não as pills "Para mim/Agendar" do protótipo); submit só habilita com nome + pinos de origem/destino, com hints guiando o estado vazio/preenchendo; loader usa `request-spin` (sem animação infinita sob `prefers-reduced-motion`, zerada globalmente em `base.css`). Marca textual "RideBridge"; pacote `@ridefleet/web`; ícones `lucide-react`; `tweaks-panel.jsx` não portado; **nenhum endpoint novo** (`api.ts` intacto — `createPassenger`/`requestRide` já existiam).
- **Estados §9.2:** vazio (sem pinos → hint de clique) · preenchendo · enviando (botão em loading + desabilitado) · erro (`role=alert` + toast `danger`) · sucesso (toast `success` + transição automática para Acompanhar).
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam (1713 módulos).
- **Próxima task:** **T-FE4** (Acompanhar corrida ativa) — consome `RideMap` (`mode='track'`), polling ~2,5s, saga/delegação/ETA/modo demo. Ordem da §15.0: T-FE4 → T-FE5.

### Checkpoint FE-003 — T-FE2 entregue (Início / Home)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** a rota index (`/`) deixou de ser placeholder e passou a ser a **Home real** (§6.0), o cartão de visita do RideBridge. `apps/web/src/pages/{Home.tsx,Home.css}` — hero com `BridgeMark` (72px) + wordmark "RideBridge" + frase-guia, e três atalhos: **Pedir corrida** (→ `/solicitar`), **Painel da Federação** (→ `/federacao`) e **Acompanhar corrida** (só quando há `activeRide`, → `/acompanhar`). `apps/web/src/components/home/{AmbientLayer.tsx,AmbientLayer.css}` — camada de fundo decorativa (`aria-hidden`, `pointer-events:none`): hubs de frota (central grafite + 5 parceiros laranja) ligados por arcos quadráticos tracejados, com **pacotes de delegação** em `--urban-teal` percorrendo os arcos via CSS `offset-path` + `@keyframes ambient-flow` (sentidos de saída/volta, durações e atrasos desencontrados). **Saúde `[REAL]`** lida de `useRide().health` (carregado no mount pelo `RideContext`): cards de *Status do serviço* (`Badge` com `healthStatusColor`/`healthStatusLabels`) e *Motoristas disponíveis* (`availableDrivers`).
- **Armadilhas tratadas (§15.1 / §10.7 / §16.7):** `prefers-reduced-motion` **zera a animação** — hook `usePrefersReducedMotion` deixa de renderizar os pacotes animados (degradam para dots estáticos no arco) e há media query em `AmbientLayer.css` como backstop (nenhuma animação infinita roda). **Nenhuma métrica fabricada**: locais/delegadas, latência cosmética e throughput foram **ocultados** (sem os offsets `60+`/`10+` nem "148 ms"/"34 req/s" do protótipo). Estados §9.2 cobertos: loading → `Skeleton`, saúde indisponível (`!health` ou `connection==='offline'`) → cartão âmbar com botão "Tentar de novo" (`refresh`). `getHealth()` já existia em `api.ts` desde T-FE0, então **`api.ts` não precisou de edição** (diverge da indicação original da task, registrado na evidência). Marca textual "RideBridge", pacote `@ridefleet/web`, ícones `lucide-react`; `tweaks-panel.jsx` não portado; nenhum endpoint novo.
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam (1662 módulos).
- **Próxima task:** **T-FE3** (Solicitar corrida) — já pode consumir o `RideMap` (`mode='request'`). Ordem da §15.0: T-FE3 → T-FE4.

### Checkpoint FE-002 — T-FE1 entregue (RideMap Leaflet+OSM)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** componente de mapa **real** `RideMap` (Leaflet + OpenStreetMap, decisão F1), reutilizável por Solicitar (T-FE3) e Acompanhar (T-FE4). `apps/web/src/components/map/RideMap.tsx` (mapa + cliques + arrasto + rota + reenquadramento `AutoFit`), `markers.ts` (ícones A/B/motorista via `L.divIcon`, sem assets), `RideMap.css` (pinos "gota" laranja/grafite, motorista com pulso teal, rota com pulso tracejado, ajustes dos controles/attribution ao design system §10). Props `origin?/destination?/driver?` (GeoPoint), `mode: 'request'|'track'`, callbacks `onPick(point)`/`onDrag(role, point)`. Centro/zoom default na **cidade da demo (Patos de Minas/MG, §16.8)**. Deps adicionadas: `leaflet`, `react-leaflet@5` (compat. React 19), `@types/leaflet`.
- **Armadilhas tratadas (§15.1):** `import 'leaflet/dist/leaflet.css'` obrigatório (presente); ícones default do Leaflet evitados via `L.divIcon` 100% HTML/CSS (não quebram sob Vite e casam com a marca); cor da `Polyline` como hex literal (`stroke` SVG não resolve CSS var); movimento do motorista marcado como `[SIM]` no código (não há GPS no backend); sem Mapbox/Google e sem token/billing.
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam. Componente ainda **não montado em rota** — será consumido por T-FE3 (`mode='request'`) e T-FE4 (`mode='track'`).
- **Próxima task:** **T-FE2** (Início/Home) ou direto **T-FE3** (Solicitar — já pode usar o `RideMap`). Ordem recomendada da §15.0: T-FE2 → T-FE3 → T-FE4.

### Checkpoint FE-001 — T-FE0 entregue (fundação)

- **Data:** 2026-06-04
- **Branch:** `feat/front-end`
- **Responsável:** Julio Cezar
- **O que entrou:** `apps/web` deixou de ser SPA de tela única. Agora há shell roteado (`react-router-dom`) com header persistente (nav §5 + health-pill que lê `/health`), estado global `RideContext` (`activeRide`/`rides`/`drivers`/`health`/`connection`, carga no mount via `Promise.allSettled`), design system RideBridge (tokens §10.2–10.4 em `styles/tokens.css`, base/reset + Inter + `prefers-reduced-motion` em `styles/base.css`), primitivos `ui/*`, `BridgeMark` SVG, `lib/labels.ts` (rótulos PT-BR + `delegationInfo`). Rotas `/`, `/solicitar`, `/acompanhar`, `/historico`, `/federacao` com **placeholders** — `activeRide` sobrevive à navegação.
- **Validação:** `pnpm --filter @ridefleet/web typecheck`, `lint` e `build` passam.
- **Próxima task:** **T-FE1** (`RideMap` Leaflet+OSM) — pré-requisito de T-FE3/T-FE4.

### Checkpoint FE-000 — Spec de front unificada (protótipo + spec + código)

- **Data de criação:** 2026-06-04
- **Branch atual:** `feat/front-end`
- **Último commit relevante:** `073f716 — fix(ci): sincroniza pnpm-lock e build do Docker`
- **Responsável:** Julio Cezar
- **Semana do cronograma:** Semana 4 (Front-end, 29/05–04/06) → início da Semana 5

#### Resumo técnico do estado do front

Na criação deste checkpoint, existia uma prototipação aprovada (Claude Design, bundle `RideFleet-handoff/ridefleet/project`) com 5 telas e o front real ainda era a SPA de tela única `App.tsx`. **SUPERSEDED:** os checkpoints FE-001..FE-009 e QA posteriores integraram o design novo em `apps/web` com rotas reais, mapa, WebSocket e painel de Federação.

#### Decisões registradas nesta unificação

- **F1** Mapa Leaflet+OSM (porta o estilo do SVG do protótipo).
- **F4** Direção visual FECHADA (§10 concreta).
- **F7** Marca RideBridge na UI, `ridefleet` técnico.
- **F8** react-router + `RideContext` (substitui `useState('screen')`).
- Ver §16 para as 9 divergências reconciliadas.

#### Pendências críticas (para começar a implementar)

1. **T-FE0** é a fundação — destrava todas as outras telas. Começar por ela.
2. **T-FE1** (mapa) é pré-requisito de T-FE3/T-FE4.
3. No backend, **T-BE1/T-BE2/T-BE4** são prioritárias (tempo real, cancelar, eventos/Lamport).
4. Nenhuma task de front está bloqueada por backend **exceto T-FE8** (requer T-BE1).

#### Riscos abertos

- **WebSocket via LB sem sticky session** (host `:8081`; rede Docker `api-lb:8080`) — pode exigir `ip_hash` ou conexão direta `:3000` (§8).
- **Counters de domínio ausentes** — KPIs de locais/delegadas ficam `[SIM]` até T-BE5.
- **Leilão/locks/breaker** dependem do contrato do Core (`BLOCKED_BY_CORE`) — T-BE6.
- **Geocoding inexistente** — autocomplete textual fica como rótulo até decidir Nominatim (opcional).
- **Ícones default do Leaflet quebram sob Vite** — armadilha conhecida em T-FE1.

#### Próximas ações recomendadas (prioridade)

1. **Julio:** implementar **T-FE0** (fundação) numa sessão dedicada; depois T-FE1.
2. **Backend (Luiz/Hercules/Arthur):** em paralelo, **T-BE1**, **T-BE2**, **T-BE4**.
3. Seguir a ordem da §15.0 (1 task por sessão) até T-FE6 (ponto "demo-ready"), depois Federação `[SIM]` (T-FE7).
4. Integrar tempo real (**T-FE8**) após T-BE1 e fazer os passes de fiação (§15.3).
5. A cada task concluída: atualizar o `Status` na §15, este checkpoint, e o `IMPLEMENTATION_SPEC §8`.

#### Arquivos relevantes analisados

- Protótipo: `RideFleet-handoff/ridefleet/project/{Shell,Home,Request,Track,History,Federation,Map,lib,tweaks-panel}.jsx`, `app.css`, `screens.css`, `RideFleet Web.html`.
- **SUPERSEDED:** neste checkpoint inicial, o front atual era `apps/web/src/{App.tsx, api.ts, main.tsx, styles.css}`. Hoje o estado vivo está nas seções anteriores e nos checkpoints FE/QA posteriores.
- Backend: `apps/api/src/modules/{drivers,rides,realtime}/*` (controllers + gateway), `passengers`, `health`.
- Tipos: `packages/shared/src/index.ts`.
- Specs: `docs/specs/{PROJECT_SPEC,IMPLEMENTATION_SPEC}.md`.

---

## 18. Testes — caça a bugs do que foi entregue (§15)

> Bloco vivo de **tasks de teste**, no mesmo espírito da §15. O objetivo **não é cobertura por cobertura**, e sim **encontrar bugs reais** no que as Fases 1–3 entregaram (front `apps/web` + backend habilitadoras `apps/api`), antes dos ajustes finos. Cada task abaixo é um briefing autossuficiente; status segue a mesma convenção da §15.
>
> **Por que agora:** o Checkpoint FE-009 fechou a Fase 3 com a ressalva ⚠️ *"smoke test de runtime NÃO executado — Docker fora do ar"*. Vários defeitos só aparecem com a stack no ar (contratos HTTP front×back, ordenação real, ciclo de vida da corrida, WebSocket). Esta seção sobe o ambiente e exercita esses caminhos.

### 18.0 Estratégia em camadas

| Camada | Onde | Precisa de infra? | O que pega |
|--------|------|-------------------|------------|
| **L1 — Unidade (puro)** | `apps/api/src/**/*.spec.ts`, `apps/web/src/**/*.spec.ts` | Não | Lógica de algoritmo: state machine, política de overflow, ETA (haversine), ordenação de Lamport, circuit breaker, handlers do gateway, rótulos/`delegationInfo`, contrato do `api.ts`. |
| **L2 — E2E / contrato HTTP** | `apps/api/test/e2e/*.e2e-spec.ts` | **Sim** (Postgres + Redis + API no ar) | Fiação real: ciclo de vida da corrida, cancelamento, ETA populado no match, `:id/events` ordenado, `/stats`, federação, **contrato de rotas que o front consome** (`api.ts`), push por WebSocket. |

Runner: **Vitest** (já é a base do repo). L1 roda no `pnpm test` (sem infra). L2 roda em `pnpm --filter @ridefleet/api test:e2e` (config dedicada `vitest.e2e.config.ts`, exige a stack no ar).

### 18.1 Ambiente de teste (subir antes do L2)

> A camada de dados estava **fora do ar** (containers `postgres`/`redis` `Exited`), o que mantinha `api-1`/`api-2` em *crash loop*. Runbook confirmado para L2:

```bash
# 1. rede externa que o compose espera
docker network create infra_ridefleet-net           # idempotente; ignore se já existe

# 2. só a camada de dados (a API roda local, mais controlável para teste)
docker compose -f infra/compose/docker-compose.yml up -d postgres redis

# 3. schema no Postgres local
DATABASE_URL="postgresql://ridefleet:ridefleet@localhost:5432/ridefleet" \
  pnpm --filter @ridefleet/api db:push

# 4. API local em :3000 (Core NÃO precisa estar no ar — o breaker degrada de propósito)
npx turbo run build --filter=@ridefleet/api
( cd apps/api && DATABASE_URL="postgresql://ridefleet:ridefleet@localhost:5432/ridefleet" \
  REDIS_HOST=localhost REDIS_PORT=6379 PORT=3000 node dist/main.js )

# 5. confirmar
curl -s http://localhost:3000/health      # → 200 {"status":"DEGRADED",...} (DEGRADED só por 0 motoristas)
```

> **Nota:** sem Core no ar, `CORE_BASE_URL` aponta para um host inexistente — esperado. O registro inicial falha (apiKey nula), o breaker contabiliza a falha e os leilões de saída resultam em `DelegationAttempt` `FAILED`. É justamente o cenário que os testes de delegação/breaker validam.

### 18.2 Tasks de teste

#### T-QA1 — Unidade backend: máquina de estados + overflow (reforço)
- **Status:** `DONE` · **Camada:** L1 · **Arquivos:** `apps/api/src/modules/rides/ride-state.spec.ts` (estende).
- **Entrega:** matriz completa de transições válidas/invalidas; `isTerminalRideStatus`; `DELEGATED_OUT → {REQUESTED,FAILED}` e a rejeição explícita de `DELEGATED_OUT → CANCELLED` (regra de compensação via Core, §T-BE2); `FAILED → REQUESTED` (re-fila). Overflow: limiar de fila (`maxPendingRides=5`), latência degradada (`degradedAverageLatencyMs=1000`) e `availableDrivers===0`.
- **Aceite:** todas as arestas do `allowedTransitions` cobertas (positiva e negativa).

#### T-QA2 — Unidade backend: ETA (haversine) `[T-BE3]`
- **Status:** `DONE` · **Camada:** L1 · **Arquivos:** extrair helpers puros de `rides.service.ts` para `apps/api/src/modules/rides/eta.ts` (refactor sem mudança de comportamento) + `eta.spec.ts`.
- **Entrega:** `haversineKm` (distância conhecida ~ Patos de Minas, tolerância) e retorno `null` quando falta `lat/lng`/`NaN`; `estimateEtaMinutes` cai no default 8 sem coords e quando distância degenera (`0`/`NaN`), arredonda e nunca retorna `≤ 0`.
- **Armadilha:** `origin/destination` são `Json` frouxos (`as any`) — testar com pontos só-rótulo (sem coords) e com coords parciais.

#### T-QA3 — Unidade backend: ordenação de Lamport `[T-BE4]`
- **Status:** `DONE` · **Camada:** L1 · **Arquivos:** extrair o comparador de `getRideEvents` para `apps/api/src/modules/rides/ride-event-sort.ts` + `ride-event-sort.spec.ts`.
- **Entrega:** ordenação **numérica** (não lexicográfica: `"10"` depois de `"2"`); eventos **com** relógio antes dos **sem** relógio (`null`); empate cai em `createdAt`. Critério idêntico ao antigo `sortByLamport` do front.

#### T-QA4 — Unidade backend: gateway WebSocket (subscribe/emit)
- **Status:** `DONE` · **Camada:** L1 · **Arquivos:** `apps/api/src/modules/realtime/ride-status.gateway.spec.ts`.
- **Entrega:** `handleSubscribe` faz `join('ride:{id}')` e ACK `{ok:true}`; aceita `{rideId}` **e** id nu; rejeita vazio (`ok:false`); `handleUnsubscribe` faz `leave`; `emitRideUpdated` chama `server.to('ride:{id}').emit('ride.updated', payload)` (com servidor fake) e **não quebra** se `server` indefinido.

#### T-QA5 — Unidade frontend: rótulos, `delegationInfo`, contrato do `api.ts`
- **Status:** `DONE` · **Camada:** L1 · **Arquivos:** `apps/web/vitest.config.ts` (novo, env `node`), `apps/web/src/lib/labels.spec.ts`, `apps/web/src/api.spec.ts`.
- **Entrega:** `delegationInfo` respeita a prioridade **in → out → local**; `isTerminal`; mapas de rótulo/cor cobrem todos os `RideStatus`/`ServiceHealthStatus`/`DriverAvailability`. `api.ts`: `fetch` mockado verifica **path + método + corpo** de cada método (incl. `cancelRide` com/sem `reason`, `deleteDriver` tolerando 204, lançar em `!response.ok`).
- **Valor:** o `api.spec.ts` documenta os paths que o front realmente chama — base do contrato verificado em **T-QA8**.

#### T-QA6 — E2E: ciclo de vida da corrida + ETA + eventos
- **Status:** `DONE` · **Camada:** L2 · **Arquivos:** `apps/api/test/e2e/rides.e2e-spec.ts` (+ `vitest.e2e.config.ts`, script `test:e2e`).
- **Entrega:** criar passageiro → motorista → corrida com coords → assertar `MATCHED` + `assignedDriverId` + **`etaMinutes` real** (> 0, coerente com haversine); `confirm`/`start`/`complete` seguem a saga e liberam o motorista (`AVAILABLE`) no fim; `GET /api/rides/:id/events` volta ordenado por Lamport; transição inválida → **400**.
- **Aceite:** cada passo confere o `Ride` retornado e o efeito colateral (motorista, evento).

#### T-QA7 — E2E: cancelamento `[T-BE2]` + overflow→delegação `[T-BE5]`
- **Status:** `DONE` · **Camada:** L2 · **Arquivos:** `apps/api/test/e2e/cancel-delegation.e2e-spec.ts`.
- **Entrega:** `POST /api/rides/:id/cancel` em corrida não-terminal → `CANCELLED` + motorista liberado; cancelar **terminal** → 400; com **0 motoristas**, a corrida vai a `DELEGATED_OUT` e nasce um `DelegationAttempt`; `GET /api/rides/stats` reflete o incremento de `delegatedOut`/`local`. com o **Core fora do ar**, a corrida em `DELEGATED_OUT` é **compensada para `FAILED`** após esgotar as tentativas da fila (OBS-04 corrigido — Checkpoint QA-003; o teste foi flipado de "permanece `DELEGATED_OUT`" para "vira `FAILED`", com polling — ver §18.3/§18.4).

#### T-QA8 — E2E: contrato de rotas front × back (caça-bug de prefixo)
- **Status:** `DONE` · **Camada:** L2 · **Arquivos:** `apps/api/test/e2e/contract.e2e-spec.ts`.
- **Entrega:** para **cada** path que `apps/web/src/api.ts` consome, assertar que o backend responde `≠ 404`. Cobre `/health`, `/api/passengers`, `/api/drivers*`, `/api/rides*`, `/api/rides/stats`, `/api/rides/:id/events`, **`/api/federation/delegations`**, **`/api/federation/breakers`**.
- **Aceite:** o teste **deve falhar** nas duas rotas de federação enquanto o **BUG-01** (prefixo) não for corrigido — é o sinal vermelho que justifica esta seção. Ao corrigir, vira verde.

#### T-QA9 — E2E: WebSocket push `[T-BE1]`
- **Status:** `DONE` · **Camada:** L2 · **Arquivos:** `apps/api/test/e2e/realtime.e2e-spec.ts` (+ `socket.io-client` como devDep da API).
- **Entrega:** conectar em `:3000`, emitir `ride.subscribe {rideId}`, disparar uma transição via HTTP (`confirm`) e **receber `ride.updated`** com o `Ride` completo (mesma forma do `GET`); confirmar que estado terminal encerra o fluxo. Inclui o isolamento por sala (cliente não inscrito não recebe o push) e, desde o Checkpoint QA-004, um teste que **prova o ACK** de `ride.subscribe`/`ride.unsubscribe` com callback (BUG-02).
- **Armadilha:** conectar **direto à instância** (`:3000`), não pelo LB (Nginx sem upgrade de WS — §8).

### 18.3 Achados (preencher conforme os testes rodam)

> Registro vivo dos bugs/erros encontrados. Severidade: 🔴 quebra função · 🟠 degrada UX/observabilidade · 🟡 cosmético/robustez.

| ID | Sev | Onde | Sintoma | Causa-raiz | Evidência (teste) | Status |
|----|-----|------|---------|------------|--------------------|--------|
| **BUG-01** | 🔴 | `federation.controller.ts` × `apps/web/src/api.ts` | Telas de **Leilão** (§7.3) e **Circuit Breaker** (§7.5) nunca carregam — `/api/federation/*` → **404**. | Controller era `@Controller('federation')` (sem `api/`); todos os outros controllers consumidos pelo front usam prefixo `api/`. Nunca pego porque o smoke test de runtime não rodou (FE-009). | T-QA8 (`contract.e2e-spec.ts`) + `curl` | ✅ **CORRIGIDO** (QA-002) — prefixo ajustado para `@Controller('api/federation')`; `curl /api/federation/breakers` → 200. *(detalhe no Checkpoint QA-002)* |
| **BUG-02** | 🟡 | `ride-status.gateway.ts` (`handleSubscribe`/`handleUnsubscribe`) | O valor de retorno do handler (`{ ok, rideId }`) **nunca chega como ACK** ao cliente que emite `ride.subscribe` com callback. | Os 3 retornos incluíam a chave **`event`** (ex.: `{ event: 'ride.subscribe', ok: true, rideId }`). O adaptador socket.io do NestJS (`bindMessageHandlers`) trata um retorno com `event` como `WsResponse` e o **re-emite** (`client.emit(response.event, response.data)`) em vez de chamar o callback de ACK; sem `event`, ele faz `ack(response)`. **Não quebra o app**: o front (`socket.ts`) emite *fire-and-forget* e o **join + push funcionam** (verificado). | Probe standalone (`ACK-TIMEOUT` mas `GOT ride.updated`) + T-QA9 | ✅ **CORRIGIDO** (QA-004) — **decisão A**: removida a chave `event` dos 3 retornos → ACK passa a `{ ok, rideId }` / `{ ok:false, error }`; provado por probe + novo E2E. *(detalhe no Checkpoint QA-004)* |
| **BUG-03** | 🟡 | `delegation.controller.ts`, `rides.service.ts` | `pnpm lint` da API **vermelho** (7 imports mortos) — gate de CI quebra apesar do checkpoint dizer "lint ✅". | Imports não usados acumulados (`ApiParam`, `DelegatedRideDto`, `RideResponse`, etc.) após a fase T-BE6. | `pnpm --filter @ridefleet/api lint` | ✅ **CORRIGIDO** (QA-001) — remoção de código morto (risco zero); lint volta a verde. |
| **OBS-04** | 🟠 | `rides.service.ts` (`processOutboundRide`/`compensateDelegationFailure`) + `outbound-ride.processor.ts` | Com o **Core fora do ar**, uma corrida em overflow ficava **presa em `DELEGATED_OUT`** para sempre (passageiro via "Procurando parceiro…" sem fim). | `processOutboundRide` **engolia** a falha do leilão (retornava sem lançar) → o worker BullMQ não falhava → `compensateDelegationFailure` **nunca disparava**. | T-QA7 (`cancel-delegation.e2e-spec.ts`) | ✅ **CORRIGIDO** (QA-003) — **decisão A: `DELEGATED_OUT → FAILED` terminal**; `processOutboundRide` passa a **lançar** ao degradar → esgota `attempts:3` → compensação leva a `FAILED` (sem laço infinito). *(detalhe no Checkpoint QA-003)* |
| **OBS-05** | 🟡 | dados legados em `delegation_attempts` | Registros antigos com `status: "PENDING_CONTRACT"` (o código atual só gera `PENDING/SUBMITTED/FAILED`). | Dados de execuções de versões anteriores no volume do Postgres — **não é bug do código atual**. | `curl /api/federation/delegations` | ✅ **LIMPO** (QA-005) — **decisão A: DELETE cirúrgico** das 2 linhas legadas (histórico real de 17 FAILED preservado); sem mudança de código. *(detalhe no Checkpoint QA-005)* |

### 18.4 Checkpoint de QA

#### Checkpoint QA-000 — Especificação dos testes + ambiente no ar
- **Data:** 2026-06-05 · **Branch:** `feat/front-end` · **Responsável:** Julio Cezar
- **Ambiente:** rede `infra_ridefleet-net` criada; `postgres`/`redis` no ar (healthy) via compose; schema aplicado (`db:push`); API local em `:3000` (`/health` → 200). Core ausente de propósito (cenário de breaker/delegação degradada).
- **Pré-execução:** **BUG-01** já confirmado em runtime via `curl` (`/api/federation/breakers` → 404 vs `/federation/breakers` → 200). Espera-se que T-QA8 o reproduza como teste vermelho.
- **Próximo:** implementar T-QA1..T-QA9, rodar L1 + L2, preencher §18.3 e abrir o checkpoint QA-001 com o placar.

#### Checkpoint QA-001 — T-QA1..T-QA9 implementadas e executadas — **85 testes (66 unidade + 19 E2E), 4 achados**
- **Data:** 2026-06-05 · **Branch:** `feat/front-end` · **Responsável:** Julio Cezar
- **Placar:**
  - **L1 unidade — API:** 43/43 ✅ (`ride-state` 12, `circuit-breaker` 8, `eta` 10, `ride-event-sort` 6, `ride-status.gateway` 7) — `pnpm --filter @ridefleet/api test`.
  - **L1 unidade — Web:** 23/23 ✅ (`labels` 9, `api` 14) — `pnpm --filter @ridefleet/web test` (novo `vitest.config.ts`).
  - **L2 E2E — API:** 19/19 ✅ (`rides` 5, `cancel-delegation` 4, `contract` 8, `realtime` 2) — `pnpm --filter @ridefleet/api test:e2e` (stack no ar).
  - **Gates:** `typecheck` (api+web) ✅ · `lint` (api+web) ✅ (era vermelho — ver BUG-03).
- **O que entrou:**
  - **Refactors p/ testabilidade (sem mudança de comportamento):** ETA → `apps/api/src/modules/rides/eta.ts`; ordenação de Lamport → `ride-event-sort.ts`. `rides.service.ts` passou a importá-los.
  - **Specs L1:** `eta.spec.ts`, `ride-event-sort.spec.ts`, `ride-status.gateway.spec.ts`, `ride-state.spec.ts` (estendido); front `labels.spec.ts`, `api.spec.ts` + `apps/web/vitest.config.ts`.
  - **Specs L2:** `apps/api/test/e2e/{helpers,rides,cancel-delegation,contract,realtime}.e2e-spec.ts` + `vitest.e2e.config.ts` + script `test:e2e` + `socket.io-client` (devDep da API).
- **Achados (§18.3):** **BUG-01** 🔴 rota da federação (`/api/federation/*` 404 — ABERTO, ajuste fino); **BUG-02** 🟡 ACK do `ride.subscribe` não entregue (inofensivo — front é fire-and-forget); **BUG-03** 🟡 lint vermelho por imports mortos (**CORRIGIDO** nesta passada); **OBS-04** 🟠 corrida presa em `DELEGATED_OUT` sem Core (compensação não dispara); **OBS-05** 🟡 dados legados `PENDING_CONTRACT` (higiene, não-bug).
- **Validações que PASSARAM ao vivo (o smoke test pendente da FE-009):** ciclo de vida da corrida com ETA real (haversine), saga + liberação do motorista, `:id/events` ordenado por Lamport, cancelamento + rejeição em terminal, overflow→delegação + `/stats`, **push de `ride.updated` por WebSocket** (T-BE1 confirmado ao vivo) e isolamento por sala.
- **Ambiente:** `infra_ridefleet-net` criada; `postgres`/`redis` healthy (compose); schema aplicado; API local em `:3000`. Core ausente de propósito.
- **Próximo (ajustes finos, fora do escopo desta passada):** corrigir **BUG-01** (`@Controller('api/federation')`) e flipar os `it.fails` de T-QA8; decidir tratamento de **OBS-04** (timeout/compensação na delegação sem Core).

#### Checkpoint QA-002 — BUG-01 CORRIGIDO (rota da federação) — **`/api/federation/*` agora 200; T-QA8 sem `it.fails`; 62 testes verdes (43 unidade + 19 E2E)**
- **Data:** 2026-06-05 · **Branch:** `feat/front-end` · **Responsável:** Julio Cezar
- **Escopo:** apenas o ajuste fino do **BUG-01** (§18.3). **OBS-04/OBS-05** e **BUG-02** seguem abertos, fora desta passada.
- **Correção:**
  - `apps/api/src/modules/federation/federation.controller.ts`: `@Controller('federation')` → **`@Controller('api/federation')`** (alinha ao prefixo `api/` dos demais controllers). Sem mexer em `federation.service.ts` nem `apps/web/src/api.ts` — o contrato do front já estava certo.
  - `apps/api/test/e2e/contract.e2e-spec.ts` (T-QA8): os **2 `it.fails`** do BUG-01 viraram `it` normais (validam ≠ 404); o 3º teste (dado da federação) passou a apontar **`/api/federation/*`**.
  - `apps/api/test/e2e/cancel-delegation.e2e-spec.ts` (T-QA7): a asserção do `DelegationAttempt` lia a rota antiga `/federation/delegations` (workaround que citava o próprio BUG-01) → realinhada para **`/api/federation/delegations`** (quebraria 404 após a correção).
- **Validação (tudo verde):**
  - `curl /api/federation/breakers` → **200** (era 404); `curl /api/federation/delegations` → **200**; rota antiga `/federation/*` → 404 (esperado, o controller mudou).
  - `pnpm --filter @ridefleet/api lint` ✅ · `typecheck` ✅.
  - `pnpm --filter @ridefleet/api test` → **43/43** ✅ (L1 unidade API).
  - `pnpm --filter @ridefleet/api test:e2e` → **19/19** ✅ (L2 E2E, agora **sem `it.fails`**; `contract` 8/8).
- **Impacto funcional:** as telas de **Leilão** (§7.3) e **Circuit Breaker** (§7.5) passam a carregar dados reais do back (fim do 404 que as deixava vazias).
- **Próximo:** avaliar **OBS-04** (corrida presa em `DELEGATED_OUT` sem Core — timeout/compensação) e, se necessário, **BUG-02** (ACK do `ride.subscribe`).

#### Checkpoint QA-003 — OBS-04 CORRIGIDO (corrida não fica mais presa em `DELEGATED_OUT` sem Core) — **decisão A: `→ FAILED` terminal; 19/19 E2E (com o teste do OBS-04 flipado)**
- **Data:** 2026-06-05 · **Branch:** `feat/front-end` · **Responsável:** Julio Cezar
- **Escopo:** apenas o **OBS-04** (§18.3). **BUG-02** (cosmético) e **OBS-05** (higiene de dados) seguem abertos, fora desta passada.
- **Decisão de design:** **(A) `DELEGATED_OUT → FAILED` terminal** — falha honesta para o passageiro, sem re-enfileirar. A alternativa (B) `→ REQUESTED` faria overflow→delegação de novo → laço infinito de tentativas enquanto o Core estiver fora. Consolidação: **1 `DelegationAttempt` FAILED por corrida** (marcado no dispatch; a compensação não cria um 2º).
- **Causa-raiz:** `processOutboundRide` chamava `coreClient.requestAuction()`, que com o Core fora **degrada via circuit breaker e retorna vazio (não lança)**. O método marcava o attempt como FAILED mas **retornava normalmente** → o job da fila outbound **não falhava** → `worker.on('failed')` nunca disparava → `compensateDelegationFailure` (dead-end). Passageiro preso em "Procurando parceiro…".
- **Correção:**
  - `apps/api/src/modules/rides/rides.service.ts` → `processOutboundRide`: quando `requestAuction` retorna vazio, marca a tentativa `PENDING → FAILED` (idempotente nas re-tentativas — `updateMany` por `status:'PENDING'`) e **lança**, para o job esgotar `attempts:3` (backoff exp. ~1s+2s) e acionar `worker.on('failed')`. O evento `ride_outbound_dispatched` só é registrado no caminho de **sucesso** (re-tentativas não duplicam a timeline).
  - `rides.service.ts` → `compensateDelegationFailure`: destino **`REQUESTED` → `FAILED`**; **removida** a criação de um 2º `DelegationAttempt` (consolidação); evento `delegation_compensated` → **`delegation_failed`**; `delegatedToService` **preservado** (a corrida realmente foi enviada para fora → segue contando em `getRideFlowStats().delegatedOut`).
  - `apps/api/src/modules/rides/ride-state.ts`: **sem mudança** — `DELEGATED_OUT → FAILED` já era aresta válida em `allowedTransitions` (T-QA1); `ride-state.spec.ts` já cobre.
  - `apps/api/test/e2e/cancel-delegation.e2e-spec.ts` (T-QA7): o teste do OBS-04 foi **flipado** — antes asseverava que a corrida **permanecia** `DELEGATED_OUT` após 2 s (achado documentado); agora valida que ela **é compensada para `FAILED`** + **exatamente 1** `DelegationAttempt` FAILED. Sleep fixo trocado por **polling** (`pollRideStatus` em `helpers.ts`, timeout 20 s; teste 30 s) porque a compensação só dispara após ~3-4 s.
- **Validação (tudo verde, Core ausente — `CORE_BASE_URL` inalcançável, cenário do OBS-04):**
  - `pnpm --filter @ridefleet/api lint` ✅ · `typecheck` ✅.
  - `pnpm --filter @ridefleet/api test` → **43/43** ✅ (L1 unidade API; `ride-state` inalterado).
  - `pnpm --filter @ridefleet/api test:e2e` → **19/19** ✅ (L2 E2E; teste do OBS-04 flipado verde em ~3,7 s).
  - **Smoke manual:** frota zerada (`availableDrivers=0`) → `POST /api/rides` nasce `DELEGATED_OUT` → após ~4 s `GET /api/rides/:id` = **`FAILED`**; `GET /api/federation/delegations` mostra **1** attempt `FAILED` (`targetService` do Core, `motivo: overflow`).
- **Impacto funcional:** com o Core fora, a corrida em overflow agora termina em `FAILED` (UX honesta — "não foi possível encontrar parceiro") em vez de girar para sempre em "Procurando parceiro…".
- **Próximo:** **BUG-02** 🟡 (ACK do `ride.subscribe` — cosmético) e **OBS-05** 🟡 (limpeza de `PENDING_CONTRACT` legado — higiene de dados), se desejado antes da demo.

#### Checkpoint QA-004 — BUG-02 CORRIGIDO (ACK do `ride.subscribe` agora entregue) — **decisão A: remover a chave `event`; 44 unidade + 20 E2E verdes; ACK provado por probe + E2E**
- **Data:** 2026-06-05 · **Branch:** `feat/front-end` · **Responsável:** Julio Cezar
- **Escopo:** apenas o **BUG-02** (§18.3, cosmético). **OBS-05** (higiene de dados — `PENDING_CONTRACT` legado) segue aberto, fora desta passada, por decisão.
- **Causa-raiz confirmada empiricamente:** os 3 retornos de `handleSubscribe`/`handleUnsubscribe` incluíam a chave **`event`**. O adaptador socket.io do NestJS, em `bindMessageHandlers`, faz `if (response.event) client.emit(response.event, response.data)` **senão** `ack(response)` — ou seja, um retorno com `event` é **re-emitido como nova mensagem** e o callback de ACK **nunca** é chamado. Por isso o cliente via `ACK-TIMEOUT` mas recebia bem o `ride.updated` (o push usa `server.to(room).emit`, caminho independente).
- **Decisão de design:** **(A) remover a chave `event`** dos retornos — alinhado ao padrão NestJS, superfície mínima. O shape do ACK muda para `{ ok, rideId }` (sucesso) / `{ ok: false, error }` (sem `rideId`). A alternativa (B) — manter `event` e capturar o callback explicitamente — seria mais verbosa e contra o idioma do framework. O front (`socket.ts`) é fire-and-forget, então a mudança de shape não tem impacto na UI.
- **Correção:**
  - `apps/api/src/modules/realtime/ride-status.gateway.ts`: removida a chave `event` dos **3** retornos (`ok:true` sucesso, `ok:false` rideId-required, `unsubscribe`). Comentário documenta o porquê (regra do `bindMessageHandlers`).
  - `apps/api/src/modules/realtime/ride-status.gateway.spec.ts` (T-QA4): asserção `toEqual` realinhada para o novo shape (`{ ok: true, rideId: 'r-1' }`, sem `event`); os `toMatchObject` seguem válidos.
  - `apps/api/test/e2e/realtime.e2e-spec.ts` (T-QA9): **novo teste** com cliente `socket.io-client` que emite `ride.subscribe`/`ride.unsubscribe` **com callback** e assevera o ACK (`{ ok:true, rideId }`) + o caso de erro (`{ ok:false, error }`), via helper `emitWithAck` (timeout 5 s). Comentário do teste fire-and-forget existente atualizado (BUG-02 não está mais "aberto").
- **Prova empírica (probe socket.io-client real, com callback, antes e depois):**
  - **ANTES** (build antigo em `:3000`): `ride.subscribe`/`ride.unsubscribe`/`ride.subscribe(no-id)` → **3× `ACK-TIMEOUT(4000ms)`**.
  - **DEPOIS** (build com o fix): `subscribe` → `{ok:true, rideId:"probe-r1"}`; `unsubscribe` → `{ok:true, rideId:"probe-r1"}`; `subscribe(no-id)` → `{ok:false, error:"rideId required"}`. ACK entregue nos 3 casos.
- **Validação (tudo verde, Core ausente):**
  - `pnpm --filter @ridefleet/api lint` ✅ · `typecheck` ✅.
  - `pnpm --filter @ridefleet/api test` → **43/43** ✅ (L1 unidade API; `ride-status.gateway` realinhado).
  - `pnpm --filter @ridefleet/api test:e2e` → **20/20** ✅ (L2 E2E; `realtime` agora **3/3** com o novo teste de ACK; era 19/19).
- **Impacto funcional:** nenhum na UI atual (front fire-and-forget). O ACK passa a estar **disponível e correto** para qualquer cliente que venha a depender dele (ex.: confirmar o join antes de disparar uma transição), fechando o último achado de comportamento das Fases 1–3.
- **Próximo:** **OBS-05** 🟡 (limpeza de `PENDING_CONTRACT` legado — higiene de dados, não-código) — decidir com o time se vale limpar/recriar o volume antes da demo.

#### Checkpoint QA-005 — OBS-05 RESOLVIDO (higiene de dados, não-código) — **decisão A: DELETE cirúrgico; 2 linhas legadas removidas, 17 FAILED preservados; §18 fechada (0 achados em aberto)**
- **Data:** 2026-06-05 · **Branch:** `feat/front-end` · **Responsável:** Julio Cezar
- **Escopo:** apenas o **OBS-05** (§18.3), último achado em aberto das Fases 1–3. **Não é bug de código** — limpeza one-off no volume do Postgres local, motivada por estética da tela de Leilão (§7.3) na demo.
- **Decisão (do time, não-técnica):** **(A) DELETE cirúrgico** — apagar só as linhas com `status='PENDING_CONTRACT'`, preservando o histórico real (FAILED/overflow) que alimenta §7.3/§7.5. Alternativas descartadas: (B) recriar o volume (`down -v` + `db:push`) zeraria também o histórico real; (C) não fazer nada deixaria o ruído na demo.
- **Execução:** `docker exec compose-postgres-1 psql -U ridefleet -d ridefleet -c "DELETE FROM delegation_attempts WHERE status = 'PENDING_CONTRACT';"` → `DELETE 2`. Nenhuma migração nem saneamento automático no app (one-off, conforme combinado).
- **Evidência (antes → depois):**
  - **ANTES:** `GET /api/federation/delegations` e `psql GROUP BY status` → **17 FAILED + 2 PENDING_CONTRACT** (19 total).
  - **DEPOIS:** ambos → **17 FAILED, 0 PENDING_CONTRACT** (17 total). Endpoint não traz mais o status fantasma.
- **Validação:** nenhuma mudança de código ⇒ sem novos testes. Placar das Fases 1–3 permanece o do QA-004 (**43/43 unidade + 20/20 E2E**); o DELETE cirúrgico não toca a suíte (os E2E criam seus próprios dados).
- **Impacto:** tela de Leilão (§7.3) exibe só status reais na demo. **§18 fecha: 0 achados em aberto nas Fases 1–3** (BUG-01/02/03, OBS-04, OBS-05 todos resolvidos).
