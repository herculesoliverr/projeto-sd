# Product

## Register

product

## Users

Dois públicos coexistem na mesma SPA, e o design serve aos dois sem diluir nenhum:

1. **Passageiro** — pessoa pedindo e acompanhando uma corrida (telas `/`, `/solicitar`,
   `/acompanhar`, `/historico`). Contexto: quer confiança e clareza ("minha corrida vai
   acontecer, e eu sei onde ela está"). Tarefa primária por tela: marcar origem/destino,
   acompanhar o motorista em tempo real, ver de qual frota ele veio.
2. **Avaliador / engenheiro** — professor na arguição da disciplina (SIN142 — Sistemas
   Distribuídos) e, fora dela, recrutadores olhando isto como portfólio. Contexto: precisa
   *ver os mecanismos de SD funcionando* — relógios de Lamport, delegação/leilão, circuit
   breaker, locks. Tela primária: `/federacao` (a "sala de controle"). A régua dele é
   "isto demonstra domínio real de sistemas distribuídos", não "é bonito".

A barra de qualidade é **dupla e igual**: precisa brilhar na arguição acadêmica *e* sustentar
um portfólio de front-end. Ou seja, o padrão é "produto de verdade", não "trabalho de faculdade".

## Product Purpose

O **RideBridge** é um app de transporte (estilo Uber/99) que pertence a uma **federação** de
serviços. Quando a frota local lota ou cai, a corrida é **delegada** automaticamente a um
parceiro, por um leilão mediado pelo **Core**. A promessa de produto é: *"quando a frota local
lota, a corrida continua."*

O front tem dois objetivos que coexistem deliberadamente:

1. **App de transporte crível** para o passageiro — pedir, acompanhar no mapa, ver ETA e a
   procedência do motorista.
2. **Sala de controle da federação** para o avaliador — tornar *visíveis* os mecanismos de
   Sistemas Distribuídos que normalmente ficam escondidos no backend.

> *"Um app de corrida bonito por fora, com uma sala de controle da federação distribuída
> por dentro."*

Sucesso = o avaliador entende e confia nos mecanismos de SD ao vivo **e** um estranho olharia
a tela e diria "isto é um produto real", não "isto é um projeto acadêmico".

Stack (não reabrir): React 19 + Vite 6 + TypeScript, react-router, Leaflet + OpenStreetMap
(sem token), OSRM (rota real) e Nominatim (geocoding) como serviços `[EXT]` com fallback,
Socket.IO para tempo real, `lucide-react`, tipos em `@ridefleet/shared`. UI 100% PT-BR.

## Brand Personality

**Moderno · ousado · distinto** — mas com a **identidade atual como base e keeper**. O laranja
de marca (`#f04e23`), o off-white quente (`#faf8f5`), o Inter e o **showcase ilustrado** da Home
são o que dá *calor e personalidade* ao produto — e o usuário gosta deles. A régua é **"Calor
honesto"**: um app de corrida crível e caloroso que nunca esconde a federação por baixo (ver
`DESIGN.md`).

**Correção de rumo (2026-06-12):** uma tentativa de rebrand "SaaS premium / Linear-Stripe"
(paleta cyan-azure + console escuro + tema dual + tiras de gauges em mono) foi **testada ao vivo
e rejeitada pelo usuário como slop** — perdeu o calor que faz o original funcionar. Lição: a
ambição "ousado/distinto" continua válida, mas **evolução ≠ rebrand**. Qualquer direção nova tem
de *partir* da identidade calorosa atual (laranja + ilustração + honestidade), não substituí-la
por um look de dashboard genérico. "Liberdade de cor" existe, mas o ônus é provar que algo é
**mais caloroso e mais distinto** que o original — não mais "premium-genérico".

Voz: direta, confiante, honesta sobre a procedência de cada dado. Português do Brasil natural,
sem corporativês.

## Anti-references

- **Trabalho de faculdade / Bootstrap genérico.** Cards idênticos, azul-padrão, espaçamento
  sem ritmo, cara de template. É exatamente o "slop" a evitar.
- **Dashboard de IA genérico / "SaaS premium" genérico.** O segundo-reflexo: paleta cyan-azure +
  console escuro, hero-metric template (número gigante + label + stats), tiras de gauges em mono,
  cartões de pipeline empilhados, gradientes decorativos, glassmorphism, eyebrows minúsculas em
  maiúsculas sobre toda seção, marcadores 01/02/03 como scaffold. **Banidos — e este já foi
  testado ao vivo e rejeitado** (ver Correção de rumo na Brand Personality).
- **Frio/corporativo demais.** Tão sóbrio que perde a alma. Precisão sem personalidade falha
  tanto quanto enfeite sem propósito. O calor da marca é parte da identidade, não acessório.
- **Maquiar a demo.** Regra de ouro do projeto: nunca fabricar dado. Cada superfície marca a
  procedência (`[REAL]` / `[SIM]` / `[DEP]` / `[EXT]`). Honestidade > impressão.

## Design Principles

1. **Tornar o invisível visível.** O diferencial do projeto é expor mecanismos de Sistemas
   Distribuídos que normalmente ficam escondidos. Causalidade, delegação e falha são o
   *conteúdo* — devem ser legíveis, não enfeite. Quando em dúvida, favoreça a clareza do
   mecanismo.
2. **Honestidade de dados acima de impressão.** Nada de maquiar. Cada dado declara sua
   procedência (`[REAL]`/`[SIM]`/`[DEP]`/`[EXT]`). Um `[SIM]` bem marcado vale mais que um
   `[REAL]` falso. Isso é credibilidade técnica, e credibilidade é o produto.
3. **Duas vozes, um sistema.** App do passageiro (humano, claro, tranquilizador) e sala de
   controle (técnico, escuro, denso) são personalidades distintas — mas saem dos *mesmos*
   tokens, da mesma tipografia, dos mesmos primitivos. A dualidade é tese, não inconsistência.
4. **Precisão com caráter.** Rigor de Linear/Stripe (alinhamento, números tabulares,
   hierarquia firme) sem cair no cinza-corporativo. Cada tela deve ter *uma* decisão de design
   com opinião — não ser segura até virar genérica.
5. **Acessível por padrão, não por remendo.** Contraste WCAG AA já estabelecido (commit
   `645022c`); estado nunca comunicado só por cor (sempre cor + ícone/rótulo); foco visível;
   `prefers-reduced-motion` respeitado. A nova direção visual herda isso como piso, não como
   meta.

## Accessibility & Inclusion

- **WCAG AA** como piso (corpo ≥4.5:1; texto grande ≥3:1), já vigente desde a Semana 4. A nova
  paleta (clara e escura) precisa passar nesse contraste antes de ser aprovada — incluindo
  placeholders e texto de apoio sobre fundos tintados.
- **Estado nunca só por cor** — sempre cor + ícone + rótulo (badges de delegação, status de
  saúde, circuit breaker).
- **`prefers-reduced-motion`** com alternativa para toda animação (o motorista `[SIM]` fica
  estático; reveals viram crossfade/instantâneo).
- **Navegação por teclado** preservada nos componentes interativos (combobox/listbox do
  `AddressField`, ações, steppers).
- Plataforma-alvo é desktop/web (inclusive projetor na arguição), com reflow elegante para
  larguras menores.
