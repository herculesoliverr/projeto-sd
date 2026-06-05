/**
 * DADOS DE EXEMPLO ([SIM]) do Painel da Federação — §7.2–7.5 + §7.1 [DEP].
 *
 * Tudo neste arquivo é ILUSTRATIVO. Existe só enquanto o backend não expõe o
 * estado real dos mecanismos de SD:
 *   - §7.2 Lamport  → GET /api/rides/:id/events            (T-BE4)
 *   - §7.1 counters → locais vs delegadas (in/out)         (T-BE5 / M4)
 *   - §7.3–7.5      → leilão / locks / circuit breaker      (T-BE6, parte BLOCKED_BY_CORE)
 *
 * Mantenha os dados de exemplo AQUI (tipados) — nunca inline nos componentes —
 * para que o passe de fiação (§15.3) seja só trocar a fonte por um fetch real.
 * Honestidade de dados é o critério central da T-FE7: cada bloco exibe o selo
 * "dado de exemplo · [SIM]". NÃO apresentar nada disto como real (§10.7).
 */
import { RideStatus } from '@ridefleet/shared';
import type { RideEvent } from '@ridefleet/shared';

/** Marcador global de honestidade — todo dado abaixo é simulado. */
export const SIM = true as const;

/* ------------------------------------------------------------------ */
/* §7.2 — Linha causal (relógios de Lamport)                          */
/* ------------------------------------------------------------------ */

/** Corrida de exemplo cujos eventos a timeline reconstrói. */
export const SIM_LAMPORT_RIDE_ID = 'sim-ride-0427';

/**
 * Eventos de exemplo de UMA corrida delegada, incluindo eventos de OUTROS
 * serviços (core + parceiro) — é isso que o relógio de Lamport permite ordenar
 * em `happened-before` mesmo sem relógio físico sincronizado.
 *
 * Propositalmente FORA de ordem no array (e com um `logicalTimestamp` nulo) para
 * exercitar a ordenação por `logicalTimestamp` com fallback em `createdAt`.
 */
export const simLamportEvents: RideEvent[] = [
  {
    id: 'evt-08',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'ride.accepted',
    previousStatus: RideStatus.DELEGATED_OUT,
    nextStatus: RideStatus.MATCHED,
    serviceOrigin: 'partner-comfortcar',
    logicalTimestamp: '8',
    createdAt: '2026-06-04T13:20:09.400Z',
  },
  {
    id: 'evt-01',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'ride.requested',
    previousStatus: null,
    nextStatus: RideStatus.REQUESTED,
    serviceOrigin: 'ridefleet-client',
    logicalTimestamp: '1',
    createdAt: '2026-06-04T13:20:01.000Z',
  },
  {
    id: 'evt-04',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'auction.opened',
    previousStatus: RideStatus.DELEGATED_OUT,
    nextStatus: RideStatus.DELEGATED_OUT,
    serviceOrigin: 'core-mediator',
    logicalTimestamp: '4',
    createdAt: '2026-06-04T13:20:04.120Z',
  },
  {
    id: 'evt-02',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'match.failed',
    previousStatus: RideStatus.REQUESTED,
    nextStatus: RideStatus.REQUESTED,
    serviceOrigin: 'ridefleet-client',
    // Evento legado sem relógio lógico — ordena pelo createdAt (fallback).
    logicalTimestamp: null,
    createdAt: '2026-06-04T13:20:02.300Z',
  },
  {
    id: 'evt-03',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'delegation.requested',
    previousStatus: RideStatus.REQUESTED,
    nextStatus: RideStatus.DELEGATED_OUT,
    serviceOrigin: 'ridefleet-client',
    logicalTimestamp: '3',
    createdAt: '2026-06-04T13:20:03.050Z',
  },
  {
    id: 'evt-06',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'proposal.sent',
    previousStatus: RideStatus.DELEGATED_OUT,
    nextStatus: RideStatus.DELEGATED_OUT,
    serviceOrigin: 'partner-citygo',
    logicalTimestamp: '6',
    createdAt: '2026-06-04T13:20:06.660Z',
  },
  {
    id: 'evt-05',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'proposal.sent',
    previousStatus: RideStatus.DELEGATED_OUT,
    nextStatus: RideStatus.DELEGATED_OUT,
    serviceOrigin: 'partner-comfortcar',
    logicalTimestamp: '5',
    createdAt: '2026-06-04T13:20:05.480Z',
  },
  {
    id: 'evt-07',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'auction.awarded',
    previousStatus: RideStatus.DELEGATED_OUT,
    nextStatus: RideStatus.DELEGATED_OUT,
    serviceOrigin: 'core-mediator',
    logicalTimestamp: '7',
    createdAt: '2026-06-04T13:20:08.010Z',
  },
  {
    id: 'evt-09',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'ride.confirmed',
    previousStatus: RideStatus.MATCHED,
    nextStatus: RideStatus.CONFIRMED,
    serviceOrigin: 'partner-comfortcar',
    logicalTimestamp: '9',
    createdAt: '2026-06-04T13:20:14.900Z',
  },
  {
    id: 'evt-10',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'ride.started',
    previousStatus: RideStatus.CONFIRMED,
    nextStatus: RideStatus.IN_TRANSIT,
    serviceOrigin: 'partner-comfortcar',
    logicalTimestamp: '10',
    createdAt: '2026-06-04T13:21:02.500Z',
  },
  {
    id: 'evt-11',
    rideId: SIM_LAMPORT_RIDE_ID,
    event: 'ride.completed',
    previousStatus: RideStatus.IN_TRANSIT,
    nextStatus: RideStatus.COMPLETED,
    serviceOrigin: 'partner-comfortcar',
    logicalTimestamp: '11',
    createdAt: '2026-06-04T13:34:48.700Z',
  },
];

/**
 * Ordena por relógio lógico de Lamport (string numérica) com fallback em
 * `createdAt` quando o `logicalTimestamp` é nulo/não-numérico. É exatamente a
 * regra que o endpoint real (T-BE4) deve seguir — reaproveitável após a fiação.
 */
export function sortByLamport(events: RideEvent[]): RideEvent[] {
  return [...events].sort((a, b) => {
    const na = a.logicalTimestamp != null ? Number(a.logicalTimestamp) : NaN;
    const nb = b.logicalTimestamp != null ? Number(b.logicalTimestamp) : NaN;
    const aHas = !Number.isNaN(na);
    const bHas = !Number.isNaN(nb);
    if (aHas && bHas && na !== nb) return na - nb;
    if (aHas !== bHas) return aHas ? -1 : 1; // com relógio vem antes do sem relógio
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/* ------------------------------------------------------------------ */
/* §7.3 — Leilão & propostas                                          */
/* ------------------------------------------------------------------ */

export type ProposalStatus = 'received' | 'partial' | 'timeout';

export type SimProposal = {
  serviceId: string;
  serviceName: string;
  /** ETA proposto, em minutos. */
  etaMinutes: number;
  /** Preço proposto, em centavos (formatar como BRL na UI). */
  priceCents: number;
  status: ProposalStatus;
};

export type SimAuction = {
  rideId: string;
  /** Critério de seleção do vencedor (texto curto p/ a banca). */
  criterion: string;
  proposals: SimProposal[];
  /** Serviço vencedor; null = leilão sem vencedor (todos timeout). */
  winnerServiceId: string | null;
};

export const simAuction: SimAuction = {
  rideId: SIM_LAMPORT_RIDE_ID,
  criterion: 'Menor ETA com preço dentro do teto',
  winnerServiceId: 'partner-comfortcar',
  proposals: [
    {
      serviceId: 'partner-comfortcar',
      serviceName: 'ComfortCar',
      etaMinutes: 6,
      priceCents: 2390,
      status: 'received',
    },
    {
      serviceId: 'partner-citygo',
      serviceName: 'CityGo',
      etaMinutes: 9,
      priceCents: 2150,
      status: 'received',
    },
    {
      serviceId: 'partner-metromove',
      serviceName: 'MetroMove',
      etaMinutes: 12,
      priceCents: 0,
      status: 'partial',
    },
    {
      serviceId: 'partner-rapidus',
      serviceName: 'Rapidus',
      etaMinutes: 0,
      priceCents: 0,
      status: 'timeout',
    },
  ],
};

/* ------------------------------------------------------------------ */
/* §7.4 — Locks distribuídos                                          */
/* ------------------------------------------------------------------ */

export type LockState = 'held' | 'waiting' | 'expired';

export type SimLock = {
  rideId: string;
  /** Serviço que detém (ou disputa) o lock. */
  owner: string;
  state: LockState;
  /** TTL do lease, em segundos. */
  leaseTtlSeconds: number;
  /** Tempo restante do lease, em segundos (0 quando expirado). */
  remainingSeconds: number;
};

export const simLocks: SimLock[] = [
  {
    rideId: 'sim-ride-0427',
    owner: 'partner-comfortcar',
    state: 'held',
    leaseTtlSeconds: 30,
    remainingSeconds: 21,
  },
  {
    rideId: 'sim-ride-0431',
    owner: 'ridefleet-client',
    state: 'waiting',
    leaseTtlSeconds: 30,
    remainingSeconds: 30,
  },
  {
    rideId: 'sim-ride-0419',
    owner: 'partner-citygo',
    state: 'expired',
    leaseTtlSeconds: 30,
    remainingSeconds: 0,
  },
];

/* ------------------------------------------------------------------ */
/* §7.5 — Circuit breaker                                             */
/* ------------------------------------------------------------------ */

export type BreakerState = 'closed' | 'open' | 'half-open';

export type BreakerTransition = {
  /** Horário da transição (ISO). */
  at: string;
  from: BreakerState;
  to: BreakerState;
};

export type SimBreaker = {
  serviceId: string;
  serviceName: string;
  state: BreakerState;
  /** Falhas recentes acumuladas. */
  failureCount: number;
  /** Limite que dispara a abertura do breaker. */
  failureThreshold: number;
  /** Segundos até a próxima sondagem (só faz sentido quando OPEN). */
  cooldownSeconds?: number;
  history: BreakerTransition[];
};

export const simBreakers: SimBreaker[] = [
  {
    serviceId: 'partner-comfortcar',
    serviceName: 'ComfortCar',
    state: 'closed',
    failureCount: 0,
    failureThreshold: 5,
    history: [{ at: '2026-06-04T12:58:10.000Z', from: 'half-open', to: 'closed' }],
  },
  {
    serviceId: 'partner-citygo',
    serviceName: 'CityGo',
    state: 'half-open',
    failureCount: 2,
    failureThreshold: 5,
    history: [
      { at: '2026-06-04T13:10:42.000Z', from: 'open', to: 'half-open' },
      { at: '2026-06-04T13:05:42.000Z', from: 'closed', to: 'open' },
    ],
  },
  {
    serviceId: 'partner-rapidus',
    serviceName: 'Rapidus',
    state: 'open',
    failureCount: 5,
    failureThreshold: 5,
    cooldownSeconds: 18,
    history: [{ at: '2026-06-04T13:19:55.000Z', from: 'closed', to: 'open' }],
  },
];

/* ------------------------------------------------------------------ */
/* §7.1 [DEP] — locais vs delegadas (in/out)  (M4 / T-BE5)            */
/* ------------------------------------------------------------------ */

export type SimFlowCounts = {
  /** Corridas atendidas pela frota local. */
  local: number;
  /** Corridas delegadas para parceiros (saída). */
  delegatedOut: number;
  /** Corridas recebidas de parceiros (entrada). */
  delegatedIn: number;
};

export const simFlowCounts: SimFlowCounts = {
  local: 42,
  delegatedOut: 9,
  delegatedIn: 5,
};
