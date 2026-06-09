/**
 * DADOS DE EXEMPLO ([SIM]) restantes do Painel da Federação — APENAS §7.4 Locks.
 *
 * Os demais mecanismos foram ligados ao backend no passe de fiação (§15.3) e
 * DEIXARAM de ser [SIM] — cada card lê do endpoint real e exibe o selo "[REAL]":
 *   - §7.2 Lamport  → GET /api/rides/:id/events        (T-BE4)  [REAL]
 *   - §7.1 counters → GET /api/rides/stats             (T-BE5)  [REAL]
 *   - §7.3 leilão   → GET /api/federation/delegations  (T-BE6)  [REAL]
 *   - §7.5 breaker  → GET /api/federation/breakers     (T-BE6)  [REAL]
 *
 * §7.4 Locks PERMANECE [SIM] (BLOCKED_BY_CORE): o Core não expõe list/read e não
 * persistimos os locks que adquirimos (`CoreClientService.acquireLock` descarta a
 * resposta), então não há estado local honesto a expor. `LocksTable` mantém o selo
 * "dado de exemplo · [SIM]". NÃO apresentar como real e NÃO inventar (§10.7).
 */

/** Marcador de honestidade — o dado de locks abaixo é simulado. */
export const SIM = true as const;

/* ------------------------------------------------------------------ */
/* §7.4 — Locks distribuídos (BLOCKED_BY_CORE — segue [SIM])          */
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
