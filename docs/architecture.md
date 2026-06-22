# Arquitetura — RideBridge

O RideBridge é o serviço de transporte do grupo cliente para a disciplina SIN 142. O serviço é responsável por corridas, motoristas, passageiros, filas locais, saúde, logs, métricas e o frontend. Os mecanismos distribuídos — locks, orquestração de saga, circuit breaker, consenso e relógios lógicos — são **consumidos pelo Core** e implementados explicitamente no lado do cliente (não reimplementados do zero): o circuit breaker é client-side (`CircuitBreaker` em `core-client/circuit-breaker.ts`), o relógio de Lamport é sincronizado a cada mensagem trocada com o Core (`LamportClockService`), e locks são adquiridos antes de aceitar uma corrida delegada.

## Topologia em Execução

- `api-lb`: load balancer Nginx round-robin visível ao Core.
- `api-1` e `api-2`: instâncias do serviço NestJS por trás do balanceador.
- `postgres`: dados de domínio, eventos de corrida e tentativas de delegação.
- `redis`: filas BullMQ para corridas de entrada e saída.
- `web`: cliente React/Vite (desenvolvimento local ou build estático).
- `prometheus` + `grafana`: observabilidade local (scrape, dashboards, alertas).

## Módulos do Backend

- `rides`: máquina de estados da corrida, atribuição, conclusão, overflow e compensação.
- `drivers`: CRUD, disponibilidade (AVAILABLE/BUSY/OFFLINE) e suporte à atribuição.
- `passengers`: criação e busca de passageiros.
- `queues`: filas de corridas de entrada e saída (Redis/BullMQ).
- `delegation`: endpoints voltados ao Core para leilão e atribuição de corridas delegadas.
- `core-client`: boundary de adaptação para o protocolo do Core; inclui circuit breaker client-side, relógio de Lamport e cliente HTTP com timeout e propagação de `X-Correlation-Id`.
- `federation`: superfície de leitura do painel de Federação (tentativas de delegação, estado do circuit breaker, log causal cross-serviço via `/audit`).
- `observability`: logging estruturado JSON (Pino) e métricas Prometheus.
- `health`: snapshot de saúde do serviço para Docker e verificações de integração; retorna `DOWN` (503) quando o banco ou o Redis estão inacessíveis.
- `realtime`: WebSocket gateway (Socket.io) para atualizações ao vivo de corridas.

## Fluxo de Domínio

O fluxo local feliz obrigatório é `REQUESTED → MATCHED → CONFIRMED → IN_TRANSIT → COMPLETED`. Transições inválidas falham como erros de domínio e são registradas como avisos no log.

Corridas delegadas de entrada são armazenadas como `REQUESTED` e enfileiradas em `ride-inbound`. O processador local consome essa fila e reutiliza o fluxo normal de atribuição — corridas delegadas competem pelos mesmos motoristas disponíveis das corridas locais, pelas mesmas regras.

O overflow é decidido antes da atribuição local. O serviço delega quando não há motoristas disponíveis, quando o contador de corridas pendentes atinge `maxPendingRides`, ou quando a latência média recente atinge `degradedAverageLatencyMs`. Corridas em overflow são marcadas como `DELEGATED_OUT`, registradas em `delegation_attempts` e enfileiradas uma vez em `ride-outbound` para delegação ao Core.

## Mecanismos de Sistemas Distribuídos (Implementados no Cliente)

- **Circuit breaker client-side (REQ 4):** `CircuitBreaker` em `core-client/circuit-breaker.ts` envolve todas as chamadas ao Core. Estados CLOSED/OPEN/HALF-OPEN; abre na 3ª falha consecutiva (`FAILURE_THRESHOLD=2`, condição `counter > threshold`); reabre após 30s. Estado exposto em `GET /api/federation/breakers` e em métricas Prometheus.
- **Relógio de Lamport (REQ 5):** `LamportClockService` carimba cada evento significativo (transição de estado, delegação) e é sincronizado com mensagens recebidas do Core (`update(receivedTimestamp)`). Log causal local em `GET /api/rides/:id/events`; log causal cross-serviço em `GET /api/federation/rides/:uuid/audit`.
- **Locks distribuídos (REQ 3):** adquiridos via `POST /locks` do Core antes de aceitar uma corrida delegada. Se o lock for negado, o callback retorna `409` e nenhuma corrida local é criada. Liberados na conclusão/cancelamento.
- **Leilão/consenso (REQ 2):** o serviço participa como solicitante (quando congestionado, `POST /rides` ao Core) e como participante (responde `POST /rides/incoming` com proposta de ETA e preço calculados pela heurística haversine).
