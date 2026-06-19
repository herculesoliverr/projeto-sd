export enum RideStatus {
  REQUESTED = 'REQUESTED',
  MATCHED = 'MATCHED',
  CONFIRMED = 'CONFIRMED',
  IN_TRANSIT = 'IN_TRANSIT',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  DELEGATED_OUT = 'DELEGATED_OUT',
  FAILED = 'FAILED',
}

export enum DriverAvailability {
  AVAILABLE = 'AVAILABLE',
  BUSY = 'BUSY',
  OFFLINE = 'OFFLINE',
}

export enum ServiceHealthStatus {
  UP = 'UP',
  DEGRADED = 'DEGRADED',
  DOWN = 'DOWN',
}

export type GeoPoint = {
  label: string;
  lat?: number;
  lng?: number;
};

export type Passenger = {
  id: string;
  name: string;
  phone?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Driver = {
  id: string;
  name: string;
  vehiclePlate: string;
  availability: DriverAvailability;
  createdAt: string;
  updatedAt: string;
};

export type Ride = {
  id: string;
  passengerId: string;
  origin: GeoPoint;
  destination: GeoPoint;
  status: RideStatus;
  assignedDriverId?: string | null;
  delegatedToService?: string | null;
  delegatedFromService?: string | null;
  etaMinutes?: number | null;
  priceCents?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type RideEvent = {
  id: string;
  rideId: string;
  event: string;
  previousStatus?: RideStatus | null;
  nextStatus?: RideStatus | null;
  serviceOrigin: string;
  logicalTimestamp?: string | null;
  createdAt: string;
};

export type CreatePassengerDto = {
  name: string;
  phone?: string;
};

export type CreateDriverDto = {
  name: string;
  vehiclePlate: string;
};

export type UpdateDriverDto = Partial<CreateDriverDto> & {
  availability?: DriverAvailability;
};

export type CreateRideDto = {
  passengerId: string;
  origin: GeoPoint;
  destination: GeoPoint;
};

export type DelegatedRideDto = CreateRideDto & {
  externalRideId: string;
  delegatedFromService: string;
  logicalTimestamp?: string;
};

export type CoreDelegationProposal = {
  rideId: string;
  etaMinutes: number;
  priceCents: number;
  serviceId: string;
};

export type HealthResponse = {
  status: ServiceHealthStatus;
  availableDrivers: number;
  inboundQueueSize: number;
  outboundQueueSize: number;
  pendingRideQueueSize: number;
  recentAverageLatencyMs: number;
};

/**
 * Domain flow breakdown (M4 / T-BE5): local fleet vs delegated (in/out).
 * Counts are mutually exclusive and DB-derived (robust to restart), feeding the
 * Federation KPIs (§7.1). Distinct from the cumulative `/metrics` counters.
 */
export type RideFlowStats = {
  /** Rides matched by the local fleet. */
  local: number;
  /** Rides delegated out to partner services. */
  delegatedOut: number;
  /** Rides received from partner services. */
  delegatedIn: number;
};

/**
 * Circuit breaker (§7.5 / REQ 4 — "circuit breaker se for do cliente").
 * RideFleet runs ONE client-side breaker around its outbound calls to the Core
 * mediator (the only remote dependency this node talks to). This is genuinely
 * local state — distinct from the per-partner breakers the Core itself would own
 * (those stay BLOCKED_BY_CORE). See
 * `apps/api/src/modules/core-client/circuit-breaker.ts` (T-BE6).
 */
export type CircuitBreakerState = 'closed' | 'open' | 'half-open';

export type CircuitBreakerTransition = {
  /** ISO timestamp of the transition. */
  at: string;
  from: CircuitBreakerState;
  to: CircuitBreakerState;
};

export type CircuitBreakerSnapshot = {
  /** Stable id of the guarded dependency (e.g. `core`). */
  serviceId: string;
  /** Human-readable dependency name (e.g. `Core Mediator`). */
  serviceName: string;
  state: CircuitBreakerState;
  /** Consecutive recent failures counted toward the open threshold. */
  failureCount: number;
  /** Failures that trip the breaker open. */
  failureThreshold: number;
  /** Seconds left before the breaker probes again (only present while `open`). */
  cooldownSeconds?: number;
  /** Most recent transitions, oldest first. */
  history: CircuitBreakerTransition[];
};

/**
 * A read view of a local delegation attempt (§7.3). This is the honest,
 * locally-owned slice of "the auction": OUR attempts to hand a ride to the Core,
 * with their lifecycle (PENDING → SUBMITTED/FAILED). The partner proposals and
 * the auction winner are the Core's to expose (BLOCKED_BY_CORE) — never
 * fabricated here. Fed by `GET /api/federation/delegations` (T-BE6).
 */
export type DelegationAttemptView = {
  id: string;
  rideId: string;
  /** PENDING | SUBMITTED | FAILED. */
  status: string;
  /** Target the ride was dispatched to (the Core base URL), if dispatched. */
  targetService?: string | null;
  /** Reason recorded for the attempt (e.g. `overflow`, `no-available-driver`). */
  failureReason?: string | null;
  /** Current status of the underlying ride, for context. */
  rideStatus?: RideStatus | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * One event of the Core's CROSS-SERVICE causal log (`GET /api/v1/rides/{uuid}/audit`,
 * REQ 5 / GAP-4). The Core stamps every audited event with a Lamport `logicalTimestamp`
 * from its global clock (`max(local, received)+1`); reading this log is how a node
 * reconstructs the distributed `happened-before` across the federation. `serviceId` is
 * the originator/winner/`core` mediator that produced the event.
 */
export type CoreAuditEvent = {
  eventType: string;
  serviceId: string;
  logicalTimestamp: number;
  /** ISO wall-clock (informativo; a ordenação causal usa `logicalTimestamp`). */
  wallClockTime?: string | null;
  /**
   * Event payload. For `state_transition`, includes `clientLogicalTimestamp` — the LOCAL
   * clock the emitting service sent — so the causal log can be compared against a node's
   * own timeline (the Lamport receive rule `recorded >= clientLogicalTimestamp + 1`).
   */
  payload?: Record<string, unknown> | null;
};

/**
 * The Core's causal log for a ride, MERGED with our locally-owned timeline (REQ 5 / GAP-4).
 * Closes the gap where the client never consumed `/audit`: the Federation panel can now show
 * the cross-service `happened-before` (`coreEvents`) alongside what THIS node recorded
 * (`localEvents`/`localStatus`). The local slice is only present when we can correlate the
 * Core `rideUuid` to a local ride (delegated-IN rides persist with `id === rideUuid`);
 * for delegated-OUT rides we never minted the uuid, so `localEvents` is empty (honest).
 */
export type RideCausalAuditView = {
  rideUuid: string;
  /** Core's cross-service causal log, ordered by `logicalTimestamp`. `[]` if unavailable. */
  coreEvents: CoreAuditEvent[];
  /** `true` if the Core's `/audit` was successfully consumed (breaker closed + ride known). */
  coreAvailable: boolean;
  /** Our local ride timeline (`RideEvent`s) when correlatable; `[]` otherwise. */
  localEvents: RideEvent[];
  /** Our local ride status for context; `null` when we hold no local ride for this uuid. */
  localStatus?: RideStatus | null;
};
