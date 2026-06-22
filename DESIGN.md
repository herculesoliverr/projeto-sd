---
name: RideBridge
description: App de corrida caloroso e crível por fora, com uma camada honesta de observabilidade da federação por dentro.
colors:
  bridge-orange: '#f04e23'
  bridge-orange-hover: '#d9431e'
  bridge-orange-press: '#c03a1a'
  btn-primary-bg: '#c03a1a'
  btn-primary-bg-hover: '#a93316'
  btn-primary-bg-press: '#92290f'
  graphite: '#1f2328'
  urban-teal: '#17afa5'
  delegated: '#7c3aed'
  amber: '#d1972e'
  info: '#2563eb'
  success: '#15803d'
  danger: '#b42318'
  canvas: '#faf8f5'
  surface: '#ffffff'
  input: '#fcfbf9'
  tint: '#fdede9'
  track: '#e8e5e0'
  border: '#dde1e6'
  border-input: '#cdd2d8'
  border-strong: '#bcc2c9'
  ink: '#1f2328'
  body2: '#434952'
  muted: '#5e656d'
  muted2: '#7a828b'
typography:
  h1:
    fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif"
    fontSize: '32px'
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: '-0.01em'
  h2:
    fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif"
    fontSize: '20px'
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 'normal'
  body:
    fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 'normal'
  data:
    fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif"
    fontSize: '15px'
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: 'normal'
    fontFeature: 'tnum'
rounded:
  ctrl: '6px'
  card: '8px'
  panel: '14px'
  pill: '999px'
spacing:
  xs: '8px'
  sm: '12px'
  md: '16px'
  lg: '20px'
  xl: '24px'
components:
  button-primary:
    backgroundColor: '{colors.btn-primary-bg}'
    textColor: '{colors.surface}'
    rounded: '{rounded.ctrl}'
    padding: '0 16px'
    height: '42px'
  button-primary-hover:
    backgroundColor: '{colors.btn-primary-bg-hover}'
    textColor: '{colors.surface}'
  button-secondary:
    backgroundColor: '{colors.graphite}'
    textColor: '{colors.surface}'
    rounded: '{rounded.ctrl}'
    padding: '0 16px'
    height: '42px'
  button-ghost:
    backgroundColor: 'transparent'
    textColor: '{colors.ink}'
    rounded: '{rounded.ctrl}'
    padding: '0 16px'
    height: '42px'
  button-lg:
    backgroundColor: '{colors.btn-primary-bg}'
    textColor: '{colors.surface}'
    rounded: '{rounded.ctrl}'
    padding: '0 20px'
    height: '52px'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.card}'
    padding: '20px'
  badge:
    rounded: '{rounded.pill}'
    padding: '2px 10px'
    height: '26px'
  pillselect:
    backgroundColor: '{colors.track}'
    rounded: '{rounded.pill}'
    padding: '3px'
---

# Design System: RideBridge

## 1. Overview

**Creative North Star: "Calor honesto" (Honest Warmth)**

O RideBridge se parece com um app de corrida de verdade — **caloroso, confiante, familiar**
(linhagem Uber/99) — mas nunca esconde o que acontece por baixo. As duas qualidades que definem
o sistema são **calor** (o laranja de marca, a tipografia firme, o showcase ilustrado da Home) e
**honestidade** (a convenção `[REAL]`/`[SIM]`/`[DEP]`/`[EXT]` que marca a procedência de cada
dado, mais a regra de "nunca maquiar a demo"). O resultado é um app crível para o passageiro que
também serve de **camada de observabilidade** da federação para o avaliador — sem trocar de
linguagem visual entre os dois.

A densidade é de **produto**, não de marketing: tipografia única bem afinada (Inter em vários
pesos), escala fixa em px, cantos suaves, sombras discretas, cor usada com propósito (laranja
para ação primária; teal/roxo/âmbar/azul como vocabulário semântico da federação). A
personalidade vem do **uso confiante da cor de marca + a ilustração de fluxo da Home**, não de
ornamento.

Este sistema **rejeita**: cara de Bootstrap/trabalho de faculdade; cinza-sobre-cinza corporativo;
e — lição desta fase — o **reflexo "SaaS premium genérico"** (paleta cyan/console escuro, tiras
de gauges em mono, cartões de pipeline empilhados, glassmorphism). Esse caminho foi tentado e
**descartado**: ficou com cara de slop, sem o calor que faz o original funcionar.

**Key Characteristics:**

- **Caloroso e crível:** laranja de marca confiante (`#f04e23`), Inter firme, showcase ilustrado.
- **Honesto por convenção:** todo dado declara procedência (`[REAL]`/`[SIM]`/`[DEP]`/`[EXT]`).
- **Uma voz visual, dois usos:** mesmo sistema serve o passageiro e o avaliador (sem rebrand por tela).
- **Densidade de produto:** uma família tipográfica, escala fixa em px, cor com propósito.
- **Estado nunca só por cor:** sempre cor + ícone + rótulo (badges, status, delegação).
- **Sem maquiar:** honestidade de dado acima de impressão.

## 2. Colors

Estratégia **Restrained com uma marca quente committed**: neutros levemente quentes + laranja de
marca para ação/identidade, e um vocabulário semântico nomeado para os estados da federação.

### Primary

- **Bridge Orange** (`#f04e23`): a cor da marca — logo, rota da corrida no mapa, dots, acentos,
  o `.accent` do headline. Como texto branco sobre `#f04e23` dá só 3.62:1, o **fundo do botão
  primário** usa um laranja mais profundo (`#c03a1a`, branco = 4.67:1 AA); o `#f04e23` puro fica
  para acentos/ícones/rota. Hover `#d9431e` / press `#c03a1a`.

### Secondary

- **Graphite** (`#1f2328`): texto principal (`--ink`), avatares, botão secundário sólido. O
  contraponto sóbrio ao calor do laranja.
- **Urban Teal** (`#17afa5`): acento secundário frio — vitais da federação, sinais "ok/urbano",
  a ponta de origem da rota ilustrada. Forma o gradiente de progresso com o laranja.

### Tertiary (vocabulário semântico da federação)

- **Delegated / roxo** (`#7c3aed`): corridas delegadas (genérico).
- **Amber** (`#d1972e`): aviso / overflow / delegação de **saída** (buscando parceiro).
- **Info / azul** (`#2563eb`): delegação de **entrada** (motorista de parceiro).
- **Success** (`#15803d`) · **Danger** (`#b42318`): concluída/operacional · falhou/cancelar.

### Neutral

Off-white **levemente quente** e uma rampa de cinzas para texto/bordas.

- **Canvas** (`#faf8f5`): fundo da página. _Nota honesta:_ fica na banda "off-white quente" que a
  doutrina anti-slop costuma alertar — aqui é uma escolha deliberada e madura do projeto, que
  carrega o calor da marca; mantida porque o time gosta dela e ela passa no contraste.
- **Surface** (`#ffffff`) · **Input** (`#fcfbf9`) · **Tint** (`#fdede9`, tinta laranja p/ realces).
- **Track** (`#e8e5e0`): trilhos/segmented/skeleton. **Borders:** `#dde1e6` (padrão), `#cdd2d8`
  (input), `#bcc2c9` (forte).
- **Texto:** Ink `#1f2328` (principal) · Body2 `#434952` (apoio) · Muted `#5e656d` (discreto, piso
  AA) · Muted2 `#7a828b` (chevrons/ícones decorativos — não usar como texto de corpo).

### Named Rules

**The Provenance Rule.** Toda superfície de dado declara origem (`[REAL]`/`[SIM]`/`[DEP]`/`[EXT]`)
e todo estado é cor **+ ícone + rótulo** — nunca só cor. É a assinatura de honestidade do projeto.

**The Orange-for-Action Rule.** O laranja de marca é para **ação primária, identidade e a rota da
corrida** — não para decorar. O fundo do botão usa o laranja profundo (`#c03a1a`) por contraste AA;
o `#f04e23` vívido fica para acentos, dots e a linha de rota.

**The One-Family Rule.** Uma família (Inter) carrega títulos, corpo, rótulos e dados. Hierarquia
por peso e tamanho, não por troca de fonte. Números (ETA, Lamport, contadores) usam `tabular-nums`.

## 3. Typography

**Family:** Inter (fallback `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`) —
família única, ao estilo de produto. Sem par display/corpo.

**Character:** neutra, legível em alta densidade e em projetor; a personalidade vem do peso e da
cor, não de uma fonte de exibição.

### Hierarchy

- **H1** (700, 32px, lh 1.15, tracking -0.01em): headline da Home e títulos de tela. Escala
  **fixa em px** (não fluida) — produto, não landing.
- **H2** (600, 20px, lh 1.3): títulos de seção/painel.
- **Title/Label** (600, ~15px): títulos de cartão, rótulos de campo, chips.
- **Body** (400, 15px, lh 1.5): texto corrido; máx. 65–75ch para prosa.
- **Data** (600, 15px, `.tnum` tabular-nums): ETA, Lamport (L8, L9…), latência, contadores —
  alinhados em colunas.

### Named Rules

**The Tabular-Numbers Rule.** Qualquer número que muda ao vivo ou se alinha em coluna (ETA,
Lamport, latência, contadores) usa `font-variant-numeric: tabular-nums` (`.tnum`).

## 4. Elevation

Sombras **discretas e funcionais** sobre superfícies brancas; a separação primária é a **borda
hairline** `#dde1e6`. Profundidade é leve e serve a estado (cartão que flutua, popover, toast).

### Shadow Vocabulary

- **sh-1** (`0 1px 2px rgba(31,35,40,0.06)`): cartões em repouso (`.ui-card`).
- **sh-2** (`0 4px 16px rgba(31,35,40,0.1)`): cartão elevado / em destaque (`.ui-card--pop`).
- **sh-pop** (`0 12px 32px rgba(31,35,40,0.18)`): popovers, dropdowns, toasts, painel sobre o mapa.

### Named Rules

**The Quiet-Shadow Rule.** Sombras são suaves e cinza-azuladas (alpha do graphite), nunca pesadas
ou escuras. A borda hairline faz o trabalho de separação; a sombra só sugere flutuação.

## 5. Components

### Buttons (`.ui-btn`)

- **Shape:** 6px (`r-ctrl`); alturas 34 (`--sm`) / 42 (base) / 52 (`--lg`); `font-weight: 600`;
  transição 140ms com `--ease`. `:disabled` → opacity 0.45.
- **Primary:** fundo laranja profundo (`--btn-primary-bg #c03a1a`), texto branco; hover/press mais
  profundos. **Secondary:** graphite sólido, texto branco. **Ghost:** transparente, borda `--border`,
  texto ink; hover fundo `--track`. **Danger:** contorno `--danger` → preenche no hover.
- **Block** (`--block`): largura total (usado em ações de coluna, ex.: "Cancelar corrida").

### Chips / Badges (`.ui-badge`)

- **Style:** pill (`r-pill`), `min-height` 26px. Fundo = `color-mix(--badge-color 12%, surface)`,
  borda = `color-mix(--badge-color 35%, transparent)`, **texto escurecido** =
  `color-mix(--badge-color 58%, ink)` para WCAG AA sobre a tinta clara; **dot** na cor vívida.
- **Sempre ícone + rótulo.** Usado para status de saúde e badges de delegação
  (local=laranja · saída=âmbar · entrada=azul · delegada=roxo).

### Cards / Containers (`.ui-card`)

- **Corner:** 8px (`r-card`); painéis maiores 14px (`r-panel`). **Background** `surface`, **border**
  hairline `--border`, **shadow** `sh-1` (ou `sh-2` no `--pop`). **Padding** 20px (`.ui-card__pad`).

### Inputs / Fields

- **Style:** fundo `--input` (`#fcfbf9`), borda `--border-input`, 6px. **Foco:** anel da marca —
  `box-shadow` laranja (`--bridge-orange` ~16%) no `:focus-within` do controle; o `outline` global
  azul é zerado no input (decisão `T-PF-S6`).

### Navigation (`AppHeader`)

- Barra `surface` com hairline; marca (BridgeMark + "RideBridge") à esquerda, nav central, indicador
  de conexão ("Tempo real") + health-pill à direita. Ativo = ink; inativo = muted.

### Segmented (`.ui-pillselect`)

- Trilho `--track`, pílulas internas; opção ativa = `surface` + `sh-1` + texto ink (filtros
  Todas/Locais/Delegadas do Histórico).

### Toast (`.ui-toast`)

- `surface` + borda + **acento de 4px à esquerda** na cor do tipo (info/success/danger) + `sh-pop`,
  entrada 220ms. _Nota:_ é o único lugar que usa uma tira lateral colorida; candidato a revisitar
  se a borda completa/ícone comunicar igual.

### Signature Components

- **Showcase da Home:** ilustração SVG de um mapa estilizado com a **rota** (origem teal → destino
  laranja tracejado), o nó **Core**, o **fluxo Local → Core → Parceira** e um card de "Delegada com
  sucesso" + motorista + `Lamport`. É a alma calorosa da Home — não substituir por gauges/cartões genéricos.
- **Federation Pipeline / FleetTag:** transparência da delegação (de qual frota veio o motorista),
  sempre honesta e marcada.
- **Lamport timeline:** ordenação causal real (`L<n>`) — dado `[REAL]` do back.

## 6. Do's and Don'ts

### Do:

- **Do** usar o laranja de marca para **ação primária, identidade e a rota da corrida**; semânticos (teal/roxo/âmbar/azul) para os estados da federação.
- **Do** declarar a procedência de todo dado (`[REAL]`/`[SIM]`/`[DEP]`/`[EXT]`) e comunicar estado por **cor + ícone + rótulo**.
- **Do** manter **uma família** (Inter); hierarquia por peso/tamanho; números em `tabular-nums`.
- **Do** usar fundo do botão `#c03a1a` (não `#f04e23`) para texto branco bater **WCAG AA**; `muted #5e656d` é o piso de texto.
- **Do** manter sombras discretas + bordas hairline; respeitar `prefers-reduced-motion`.
- **Do** preservar o **showcase ilustrado** como a personalidade calorosa da Home.

### Don't:

- **Don't** cair no **"SaaS premium genérico"** (paleta cyan + console escuro + tiras de gauges em mono + cartões de pipeline empilhados). Tentado nesta fase, **descartado** — vira slop sem calor.
- **Don't** entregar cara de **Bootstrap/trabalho de faculdade** nem **cinza-sobre-cinza corporativo**.
- **Don't** usar **gradientes decorativos** como fundo, **gradient text** (`background-clip: text`), nem **glassmorphism**.
- **Don't** colocar **eyebrow minúscula em maiúsculas** acima de cada seção, nem marcadores **01/02/03** como scaffold.
- **Don't** **aninhar cartões**, e **don't** comunicar estado **só por cor**.
- **Don't** trocar a linguagem visual entre passageiro e avaliador — é **uma voz, dois usos**.
