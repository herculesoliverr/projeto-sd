# PROJECT_SPEC — RideFleet (SIN 142 / UFV 2026-1)

> Especificação **oficial e contratual** do projeto. Este arquivo é a fonte de verdade do que a disciplina exige.
> Não documenta o estado do nosso código — para isso, ver [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md).
> Atualizar somente se o enunciado oficial mudar (ex.: nota oficial do Core ou do professor).

---

## 1. Identificação do projeto

| Campo                | Valor                                                                          |
| -------------------- | ------------------------------------------------------------------------------ |
| Nome do projeto      | **RideFleet — Federação Distribuída de Serviços de Transporte por Aplicativo** |
| Disciplina           | SIN 142 — Sistemas Distribuídos                                                |
| Instituição          | UFV — Campus Rio Paranaíba, MG                                                 |
| Semestre             | 2026/1                                                                         |
| Professores          | Rodrigo Moreira, Ph.D. e Pedro Damaso, Ph.D.                                   |
| Valor total          | **40 pontos**                                                                  |
| Composição da equipe | 4 alunos por grupo + 1 representante no subgrupo Core                          |
| Repositórios         | Cada grupo mantém o seu; Core tem repositório próprio                          |

**Objetivo geral.** Reproduzir, em escala acadêmica, os problemas reais de coordenação distribuída enfrentados por plataformas de transporte (Uber, 99, Lyft), forçando a implementação **explícita** de mecanismos clássicos de Sistemas Distribuídos: travas distribuídas, commit distribuído / saga, consenso / leilão, circuit breaker e relógios lógicos.

**Descrição resumida do problema distribuído.** Cada grupo implementa um serviço de transporte independente. Quando um serviço está congestionado ou indisponível, ele **delega** corridas a outros serviços via API padronizada negociada e mantida pelo subgrupo Core. A federação obriga consistência de estado, controle de concorrência, detecção de falhas e ordenação causal entre serviços de grupos diferentes.

---

## 2. Contexto e motivação

Plataformas de transporte por aplicativo enfrentam, em produção, problemas fundamentais que o projeto reproduz em escala didática:

- **Corridas concorrentes:** evitar que dois motoristas (do mesmo serviço ou de serviços distintos) aceitem a mesma corrida simultaneamente.
- **Delegação entre serviços:** transferir uma solicitação de um serviço congestionado para outro de forma confiável, sem perda nem duplicação.
- **Consistência entre subsistemas:** manter o estado de uma corrida coerente quando ela atravessa múltiplos serviços (request → match → confirm → in_transit → complete) com compensação em caso de falha.
- **Falhas parciais:** lidar com indisponibilidade de parceiros sem cascatear o problema (circuit breaker, fallback gracioso).
- **Latência variável:** decidir leilões/consensos mesmo quando alguns parceiros respondem lentamente ou não respondem.
- **Interoperabilidade entre grupos:** todos os serviços, escritos em linguagens e stacks potencialmente distintas, precisam conversar via contrato comum definido pelo Core.

---

## 3. Arquitetura esperada pelo enunciado

O ecossistema RideFleet tem **três camadas**:

```txt
+--------------------------------------------------------+
|             Camada de Observabilidade                  |
|        Prometheus  ->  Grafana  ->  Audit Log          |
+--------------------------------------------------------+
                         ^
                         |
+--------------------------------------------------------+
|                    Camada Core                         |
|   API Spec/Contrato | Orquestração (Compose)           |
|   Testes de contrato | Stack de observabilidade base   |
+--------------------------------------------------------+
                         ^
                         |
+--------------------------------------------------------+
|   Serviços de transporte (1 por grupo)                 |
|   Front-end + Back-end independentes                   |
|   Conectados via API do Core; podem delegar entre si   |
+--------------------------------------------------------+
```

### 3.1 Serviços de transporte

- Um serviço por grupo, com **front-end e back-end independentes**.
- Cada serviço possui passageiros, motoristas, corridas, política de overflow, fila local de entrada e saída e load balancer interno.
- Linguagem e stack **livres**, desde que conformes ao contrato Core.
- Devem subir conteinerizados e ser visíveis ao Core apenas pelo load balancer interno.

### 3.2 Camada Core

- Construída colaborativamente pelos representantes dos grupos (modelo IETF/W3C).
- Define o contrato comum de integração, schema de mensagens, orquestração e stack de observabilidade base.
- Mantém testes de contrato executados continuamente sobre cada serviço cliente.
- Mediadora obrigatória: **toda mensagem de delegação entre serviços passa pelo Core**.

### 3.3 Camada de Observabilidade

- Prometheus para coleta de métricas (endpoint padronizado pelo Core).
- Grafana com dashboards base.
- Audit Log com relógios lógicos para reconstrução causal.

> O professor atua como **arquiteto sênior** (poder de veto e desempate) e como **agente de stress** (injeção de falhas e testes de carga).

---

## 4. Responsabilidades do Core (subgrupo)

Conforme tabela do enunciado:

| ID  | Responsabilidade         | Descrição                                                                               |
| --- | ------------------------ | --------------------------------------------------------------------------------------- |
| C1  | API de integração        | Definir contrato comum (protocolo a negociar: REST, gRPC, GraphQL, mensageria etc.)     |
| C2  | Schema de mensagens      | Formatos de payloads para delegação, aceite, status e auditoria                         |
| C3  | Orquestração             | Infraestrutura para subir todos os serviços na mesma rede (Docker Compose / Kubernetes) |
| C4  | Stack de observabilidade | Prometheus + Grafana com dashboards base; endpoint de métricas padronizado              |
| C5  | Testes de contrato       | CI automatizado verificando conformidade de cada serviço com a spec                     |

Atribuições adicionais:

- Manter a spec da API **fechada e versionada** em repositório compartilhado conforme cronograma.
- Funcionar como comitê inter-equipes (modelo IETF/W3C).
- Mediar conflitos entre grupos e levar impasses ao arquiteto sênior.

### Papel do professor como arquiteto sênior

- Valida decisões arquiteturais do Core.
- Exerce **poder de veto** sobre decisões que comprometam qualidade ou viabilidade.
- **Desempata** quando o Core não alcança consenso.
- **Não fornece** spec da API, bibliotecas prontas nem infraestrutura — os alunos constroem tudo.

---

## 5. Responsabilidades do grupo cliente

Conforme tabela do enunciado e do cronograma `docs/client.md`:

| Responsabilidade                                                      | Quem implementa |
| --------------------------------------------------------------------- | --------------- |
| Back-end do serviço de transporte (corridas, motoristas, passageiros) | Grupo cliente   |
| Lógica de delegação para outros grupos via API do Core                | Grupo cliente   |
| Front-end (web ou mobile)                                             | Grupo cliente   |
| Pipeline CI/CD do próprio serviço                                     | Grupo cliente   |
| Expor e consumir a API padronizada do Core                            | Grupo cliente   |
| Endpoint de **health check** próprio                                  | Grupo cliente   |
| **Logging estruturado** dos eventos internos                          | Grupo cliente   |
| Métricas expostas no padrão Prometheus definido pelo Core             | Grupo cliente   |
| **Fila de corridas** local (buffer de entrada e de saída)             | Grupo cliente   |
| **Load balancer** interno entre instâncias do próprio serviço         | Grupo cliente   |
| Documentação do próprio repositório                                   | Grupo cliente   |

---

## 6. Mecanismos obrigatórios de Sistemas Distribuídos

> **PONTO CRÍTICO DE VALIDAÇÃO — ver Seção 12.** O enunciado oficial diz que "cada grupo implementa **explicitamente** todos os cinco" e veda bibliotecas que abstraiam completamente o mecanismo. Já o cronograma `docs/client.md` diz que os mecanismos são implementados **pelo Core** e o cliente apenas os consome. Essa divergência precisa ser resolvida com o Core e o professor antes da Semana 3.

Para cada mecanismo abaixo, o grupo deve estar preparado para demonstrar implementação ou integração demonstrável.

### REQ 1 — Travas Distribuídas (4,0 pts)

- **Objetivo conceitual:** impedir que dois ou mais serviços aceitem ou manipulem a mesma corrida simultaneamente.
- **O que deve existir:** aquisição e liberação de lock por `rideId`; expiração (lease/TTL) para evitar locks eternos; tratamento de contenção quando dois serviços tentam o lock ao mesmo tempo.
- **Opções:** Redis (Redlock), etcd, ZooKeeper ou algoritmo próprio (ex.: Ricart–Agrawala).
- **Como será avaliado:** concorrência simulada com múltiplas requisições tentando aceitar a mesma corrida; Grafana exibe locks adquiridos, em contenção e expirados.
- **Evidências esperadas no repositório:** módulo de lock com testes; métricas Prometheus de locks; logs de aquisição/expiração.

### REQ 2 — Commit Distribuído / Saga Pattern (4,0 pts)

- **Objetivo conceitual:** consistência do ciclo de vida de uma corrida que atravessa múltiplos serviços, com compensação em falhas.
- **O que deve existir:** máquina de estados `request → match → confirm → in_transit → complete` com transições explícitas; protocolo 2PC **ou** Saga com compensações; em falha em qualquer etapa, compensação reverte estado consistentemente (ex.: corrida volta ao pool do serviço original).
- **Como será avaliado:** professor injeta falhas em etapas intermediárias; log de auditoria deve registrar cada transição e cada compensação.
- **Evidências esperadas no repositório:** state machine explícita, transições rejeitadas como erro de domínio, eventos de compensação persistidos, testes do happy path e dos caminhos de falha.

### REQ 3 — Consenso / Leilão de Corrida (4,0 pts)

- **Objetivo conceitual:** serviço congestionado faz broadcast para parceiros, coleta propostas e escolhe vencedor de forma determinística.
- **O que deve existir:** broadcast, coleta de propostas (ETA, preço), critério de seleção determinístico, tratamento de timeout (decisão com propostas parciais), desempate reproduzível, proteção contra propostas duplicadas/atrasadas.
- **Como será avaliado:** professor injeta latência em parceiros; log deve registrar propostas recebidas, critério aplicado e resultado.
- **Evidências esperadas no repositório:** lógica de leilão (no cliente ou no Core), registro auditável de propostas, política de timeout configurável.

### REQ 4 — Circuit Breaker (3,0 pts)

- **Objetivo conceitual:** isolar parceiros falhos para evitar cascata.
- **O que deve existir:** máquina de estados com três estados explícitos — `CLOSED` → (falhas ≥ threshold) → `OPEN` → (timeout) → `HALF-OPEN` → (sucesso) → `CLOSED`; se teste em HALF-OPEN falha, volta a `OPEN`. Contadores de falha, threshold e timer configuráveis. Comportamento degradado com fallback (tentar outro parceiro, enfileirar localmente).
- **Como será avaliado:** professor derruba parceiros; Grafana exibe estado atual de cada circuit breaker e histórico de transições.
- **Evidências esperadas no repositório:** módulo de circuit breaker (ou integração com o do Core), métricas de estado, logs de transição, fallback observável.

### REQ 5 — Relógios Lógicos e Ordenação Causal (3,0 pts)

- **Objetivo conceitual:** sem relógio global, cada evento carrega timestamp lógico para reconstruir ordem causal.
- **O que deve existir:** relógio lógico de **Lamport** ou **vetorial** em cada serviço; todo evento significativo (solicitação, delegação, aceite, cancelamento, mudança de estado) carimbado com timestamp lógico; endpoint de auditoria que retorne o log causal completo de uma corrida (inclusive eventos de outros serviços); capacidade de reconstruir `happened-before` para corridas que cruzaram múltiplos serviços.
- **Como será avaliado:** professor solicita log causal de corridas com delegação e verifica ordenação correta e consistente entre serviços.
- **Evidências esperadas no repositório:** campo `logicalTimestamp` em eventos persistidos, endpoint de auditoria, geração e propagação do timestamp em delegações de entrada e saída.

---

## 7. Requisitos transversais

| ID  | Item                       | Pts | Resumo                                                                                                                                                                                                                      |
| --- | -------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **Observabilidade**        | 3,0 | Endpoint `/metrics` Prometheus; dashboards Grafana com locks, transições da saga, estado dos circuit breakers, latência/throughput, corridas delegadas vs. locais                                                           |
| T2  | **CI/CD**                  | 2,0 | Pipeline com build, testes unitários, testes de integração, deploy automatizado; CI do Core executa testes de contrato contra todos os serviços                                                                             |
| T3  | **Interoperabilidade**     | 3,0 | Nota compartilhada — verificada em sessão de integração com todos os serviços simultâneos                                                                                                                                   |
| T4  | **Resiliência sob stress** | 2,0 | Stress test e injeção de falhas; degradação **graciosa**, não falha total                                                                                                                                                   |
| T5  | **Front-end**              | 4,0 | Solicitar corrida (origem/destino), status em tempo real (inclusive quando delegada), acompanhar motorista (mapa ou progresso), indicar de qual serviço veio o motorista. Avaliado por funcionalidade e qualidade visual/UX |
| T6  | **Documentação**           | —   | Instruções de execução, arquitetura interna, decisões de implementação no repositório                                                                                                                                       |
| T7  | **Containerização**        | —   | Todos os serviços conteinerizados (Docker ou equivalente)                                                                                                                                                                   |

---

## 8. Critérios de avaliação

### 8.1 Distribuição de pontos (Total: 40 pts)

| Dimensão                                     | Item                                    | Pts      |
| -------------------------------------------- | --------------------------------------- | -------- |
| **Mecanismos de SD** (nota do grupo)         | Req. 1 — Travas distribuídas            | 4,0      |
|                                              | Req. 2 — Commit distribuído / Saga      | 4,0      |
|                                              | Req. 3 — Consenso / Leilão              | 4,0      |
|                                              | Req. 4 — Circuit Breaker                | 3,0      |
|                                              | Req. 5 — Relógios Lógicos               | 3,0      |
| **Requisitos Transversais** (nota do grupo)  | Observabilidade (Grafana + métricas)    | 3,0      |
|                                              | CI/CD (pipeline automatizado)           | 2,0      |
|                                              | Front-end (funcionalidade + design)     | 4,0      |
|                                              | Resiliência sob stress                  | 2,0      |
| **Integração e Core** (notas compartilhadas) | Qualidade da spec do Core (API, schema) | 3,0      |
|                                              | Testes de contrato e orquestração       | 2,0      |
|                                              | Interoperabilidade entre serviços       | 3,0      |
| **Apresentação**                             | Apresentação oral para a turma          | 3,0      |
| **TOTAL**                                    |                                         | **40,0** |

### 8.2 Eixos de avaliação para cada mecanismo de SD

- **E1. Correção** — Funciona no cenário feliz e nos cenários de falha?
- **E2. Fidelidade ao conceito de SD** — Implementação fiel à teoria ou workaround que esconde o problema distribuído?
- **E3. Observabilidade** — É verificável via Grafana, logs e endpoint de auditoria?

### 8.3 Apresentação oral (3,0 pts)

A apresentação deve:

- Demonstrar o sistema funcionando nos cenários de delegação e falha.
- Explicar decisões de arquitetura e escolhas de implementação.
- Mostrar dashboards de observabilidade.
- Responder perguntas dos professores e colegas.

---

## 9. Cronograma oficial

### 9.1 Cronograma macro do enunciado (UFV/disciplina)

| Período       | Atividade                                                                                                | Entregável                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 27/03 – 03/04 | Apresentação do projeto; formação dos grupos e do subgrupo Core; início da negociação da API             | Grupos e Core definidos                                       |
| 04/04 – 18/04 | Core finaliza spec da API e schema de mensagens; grupos iniciam arquitetura interna                      | Spec da API versionada e aprovada pelo arquiteto sênior       |
| 19/04 – 16/05 | Implementação dos mecanismos de SD (Reqs. 1–5); desenvolvimento do front-end; pipeline CI/CD             | Protótipo funcional com ≥ 3 mecanismos implementados          |
| 17/05 – 30/05 | Integração entre serviços; Core configura orquestração e testes de contrato; setup Grafana e dashboards  | Primeira sessão de integração entre grupos                    |
| 31/05 – 13/06 | Refinamento; testes de resiliência; ajustes de observabilidade; correção de falhas de interoperabilidade | Sistema estável e integrado                                   |
| 14/06 – 27/06 | Apresentações orais; avaliação final com stress test e injeção de falhas pelo professor                  | Projeto entregue; peer review e `CONTRIBUTIONS.md` submetidos |
| **02/07**     | **Deadline absoluto** para entregas atrasadas ou pendências                                              | —                                                             |

### 9.2 Cronograma semanal da aplicação cliente (`docs/client.md`)

Período de execução do cliente: **08/05/2026 a 19/06/2026.**

| Semana | Janela        | Foco                                        | Entregáveis principais                                                                                                           |
| ------ | ------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1      | 08/05 – 14/05 | Back-end do serviço de transporte           | Máquina de estados da corrida, CRUD de motoristas/passageiros, pool de corridas, política de overflow, testes unitários no CI    |
| 2      | 15/05 – 21/05 | Logging, monitoramento, fila, load balancer | Logs estruturados JSON, `/health`, fila de entrada/saída persistente, ≥ 2 instâncias atrás de LB                                 |
| 3      | 22/05 – 28/05 | Integração com o Core + delegação           | Cliente da API do Core, delegação de saída/entrada, testes de contrato locais, containerização                                   |
| 4      | 29/05 – 04/06 | Front-end                                   | Solicitar corrida, status em tempo real, indicação de delegação, acompanhamento, histórico (desejável)                           |
| 5      | 05/06 – 11/06 | Observabilidade + CI/CD                     | Endpoint de métricas no padrão Core, métricas-chave expostas, dashboards Grafana visíveis, pipeline build/test/deploy + contrato |
| 6      | 12/06 – 18/06 | Integração entre grupos + resiliência       | Subida via Compose do Core, delegação ponta-a-ponta, fallback gracioso, compensação da saga visível do cliente                   |
| 7      | 19/06         | Apresentação e avaliação final              | Demo ao vivo, cenários de delegação e falha, dashboards, checklist final                                                         |

> **Deadline absoluto para pendências do cliente: 12/06/2026.**

---

## 10. Avaliação individual

A nota é do grupo, mas pode ser **modulada individualmente** por:

- **I1. Peer review intra-grupo:** cada membro distribui 100 pontos entre os demais (sem autoavaliação). Representante do Core também passa por peer review entre membros do Core. Discrepâncias significativas são investigadas pelo professor.
- **I2. Arguição individual na apresentação:** professores direcionam perguntas a membros específicos. Incapacidade de explicar o próprio código resulta em redução da nota individual.
- **I3. Histórico de commits** no Git (volume, frequência, distribuição temporal) é usado como **indicador complementar** de desequilíbrio de contribuição — não é convertido diretamente em nota. Commits artificialmente inflados não substituem contribuição real.

---

## 11. Restrições e diretrizes

| ID  | Restrição       | Detalhe                                                                                                                                                          |
| --- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Linguagem livre | Go, Java, Python, Rust, C#, TypeScript etc.                                                                                                                      |
| R2  | Protocolo livre | Definido pelo Core por negociação; REST, gRPC, WebSockets, mensageria — todos válidos                                                                            |
| R3  | Bibliotecas     | Auxiliares: permitidas. Mecanismos centrais de SD (locks, sagas, circuit breaker, relógios): implementação **explícita** obrigatória com compreensão demonstrada |
| R4  | Repositórios    | Cada grupo mantém repositório Git acessível aos professores; Core tem repositório separado                                                                       |
| R5  | Containerização | Todos os serviços conteinerizados (Docker ou equivalente)                                                                                                        |
| R6  | Documentação    | No repositório: instruções de execução, arquitetura interna, decisões de implementação                                                                           |

---

## 12. Riscos e pontos de validação

> Esta seção é deliberadamente forte. Os itens aqui mudam o escopo do trabalho do grupo e devem ser confirmados antes de virarem decisão de arquitetura.

### 12.1 Divergência de escopo: "grupo implementa" vs. "cliente consome do Core"

- **O enunciado oficial** (Seção 6 deste documento) afirma que "cada grupo implementa **explicitamente** todos os cinco" mecanismos de SD e veda bibliotecas que abstraiam completamente o mecanismo.
- **O cronograma `docs/client.md`** (Seção 9.2) afirma que os mecanismos (locks, saga, circuit breaker, consenso, relógios lógicos) são responsabilidade do **Core**, e que o cliente apenas integra corretamente e implementa **infra própria** (logs, health, fila, LB).
- **Risco:** se o grupo seguir apenas o cronograma do cliente e o avaliador aplicar a régua do enunciado oficial, perde-se até **18 pontos** (Req. 1–5).
- **Decisão atual do repositório:** `docs/architecture.md` diz textualmente "Distributed mechanisms such as locks, saga orchestration, circuit breaker, consensus and logical clocks are consumed through the Core instead of being reimplemented here." Ou seja, o repositório hoje assume a leitura do `client.md`. Existe state machine local (saga light, REQ 2 parcial) e schema com `logicalTimestamp` (REQ 5 parcial), mas locks, leilão e circuit breaker **não existem** no cliente.
- **Ação obrigatória:** **Arthur Neto** (representante Core) deve confirmar com o subgrupo Core e com o professor:
  1. Quais dos cinco mecanismos rodam no Core e quais o cliente precisa expor.
  2. Como cada mecanismo será avaliado nota a nota e que evidências o cliente deve apresentar.
  3. Se a avaliação dos Reqs. 1–5 será compartilhada (como interoperabilidade) ou isolada por grupo.
- **Critério de aceite:** decisão registrada em `docs/decisions.md` com data, quem decidiu, e ata/print da conversa com o Core/professor referenciada.

### 12.2 Dependência da spec final do Core

- Sem a spec da API Core finalizada e versionada, o `CoreClientService` permanece como stub (`PENDING_CONTRACT`). Toda a Semana 3 do cronograma cliente fica bloqueada.
- **Marca:** monitorar a entrega prometida pelo enunciado para o período 04/04–18/04. **Status atual: NEEDS_VALIDATION com o Core.**

### 12.3 Dependência dos testes de contrato

- Sem testes de contrato do Core, não temos como validar nosso cliente antes da sessão de integração da Semana 6. Risco de descobrir incompatibilidades tarde.

### 12.4 Risco de documentação à frente ou atrás do código

- `docs/architecture.md` descreve módulos como `realtime` (gateway WebSocket) que existe apenas como stub.
- `docs/decisions.md` é curto e não reflete decisões já implementadas em código (ex.: thresholds de overflow concretos em `packages/config`).
- **Mitigação:** [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md) é a fonte de verdade viva; toda decisão nova entra lá antes de virar release.

### 12.5 Risco de bibliotecas que escondem o problema (R3)

- Mesmo se o Core implementar os mecanismos, R3 do enunciado veda esconder o mecanismo central atrás de biblioteca. Cada grupo deve estar pronto para **explicar** como o mecanismo funciona no Core e como o cliente interage com ele.
- **Implicação:** todos os 4 integrantes precisam saber, no mínimo, descrever locks, saga, leilão, circuit breaker e relógio lógico no contexto deste sistema — não apenas Arthur Neto.

### 12.6 Risco individual de arguição

- O critério I2 (Seção 10) é explícito: não saber explicar o próprio código baixa nota individual. Cada PR deve ter um responsável claro e nenhum membro deve aceitar mergear código sem entender o que está fazendo.

---

## 13. Referências internas

- Enunciado oficial: `SIN142_Projeto1_2026_1.md` (raiz do diretório `SI/SD/`).
- Cronograma do cliente: `docs/client.md`.
- Arquitetura atual (snapshot): `docs/architecture.md`.
- Decisões registradas: `docs/decisions.md`.
- Runbook: `docs/runbook.md`.
- Contribuições individuais (a preencher): `docs/CONTRIBUTIONS.md`.
- Especificação viva do grupo: [`IMPLEMENTATION_SPEC.md`](IMPLEMENTATION_SPEC.md).
- Template de checkpoint: [`CHECKPOINT_TEMPLATE.md`](CHECKPOINT_TEMPLATE.md).
