import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RideStatus } from '@ridefleet/shared';
import { RidesService } from './rides.service';

/**
 * GAP-2 (CORE_INTEGRATION_TEST_SPEC §3): após delegar uma corrida de SAÍDA, o
 * cliente marcava `delegatedToService:'core-pending'` e NUNCA consultava o
 * desfecho no Core. Estes testes provam que `processOutboundRide` agora faz
 * polling leve de `GET /rides/{uuid}/status` para (a) gravar o vencedor real
 * (`assignedServiceId`) e (b) sincronizar o estado terminal do Core
 * (`complete` informativo; `cancelled`/`compensating` → compensação local).
 *
 * `RidesService` não tinha suíte de unidade — montamos um harness com mocks
 * mínimos (mesmo estilo de `core-client.contract.spec.ts`).
 */

const env = {
  NODE_ENV: 'test' as const,
  PORT: 3000,
  SERVICE_ID: 'group-17',
  SERVICE_NAME: 'Grupo 17',
  SERVICE_CONTACT_EMAIL: 'grupo-17@example.com',
  PUBLIC_SERVICE_URL: 'http://ridefleet.example.com',
  DATABASE_URL: 'postgresql://unused',
  REDIS_HOST: 'localhost',
  REDIS_PORT: 6379,
  CORE_BASE_URL: 'http://core.example.com',
  CORE_HTTP_TIMEOUT_MS: 5000,
  CORE_STATUS_POLL_ATTEMPTS: 5,
  // 0ms → o polling não bloqueia o teste com timers reais.
  CORE_STATUS_POLL_INTERVAL_MS: 0,
};

type CoreStatusSnapshot = {
  state: string;
  assignedServiceId: string | null;
  lockHeldBy: string | null;
  lockExpiresAt: string | null;
  logicalTimestamp: number;
};

function setup() {
  // Estado da corrida (delegada para fora, aguardando desfecho).
  const ride: Record<string, any> = {
    id: 'ride-1',
    passengerId: 'pax-1',
    origin: { lat: -18.57, lng: -46.51 },
    destination: { lat: -18.59, lng: -46.5 },
    status: RideStatus.DELEGATED_OUT,
    delegatedToService: 'core-pending',
    delegatedFromService: null,
    assignedDriverId: null,
    events: [],
  };

  const prisma = {
    ride: {
      findUnique: vi.fn(async () => ({ ...ride })),
      update: vi.fn(async ({ data }: { data: Record<string, any> }) => {
        Object.assign(ride, data);
        return { ...ride };
      }),
    },
    delegationAttempt: { updateMany: vi.fn(async () => ({ count: 1 })) },
    rideEvent: { create: vi.fn(async () => ({})) },
  };

  const coreClient = {
    requestAuction: vi.fn(async () => ({
      rideUuid: 'core-uuid-1',
      logicalTimestamp: 5,
    })),
    getRideStatus: vi.fn<[], Promise<CoreStatusSnapshot | undefined>>(),
  };

  const queues = { enqueueOutboundRide: vi.fn(async () => undefined) };
  const drivers = {};
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const metrics = {
    incrementDelegatedOutRide: vi.fn(),
    incrementLocalRide: vi.fn(),
  };
  const lamport = { tick: vi.fn(() => 1), update: vi.fn() };
  const gateway = { emitRideUpdated: vi.fn() };

  const service = new RidesService(
    prisma as any,
    drivers as any,
    queues as any,
    logger as any,
    coreClient as any,
    metrics as any,
    lamport as any,
    gateway as any,
  );
  (service as unknown as { env: typeof env }).env = { ...env };

  return { service, prisma, coreClient, gateway, ride, metrics };
}

const snapshot = (over: Partial<CoreStatusSnapshot>): CoreStatusSnapshot => ({
  state: 'request',
  assignedServiceId: null,
  lockHeldBy: null,
  lockExpiresAt: null,
  logicalTimestamp: 8,
  ...over,
});

function eventNames(prisma: ReturnType<typeof setup>['prisma']) {
  return prisma.rideEvent.create.mock.calls.map(
    ([arg]: any) => arg.data.event as string,
  );
}

describe('RidesService outbound outcome tracking (GAP-2)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('polls the Core for the delegated ride and records the winning service', async () => {
    const { service, coreClient, ride } = setup();
    coreClient.getRideStatus
      .mockResolvedValueOnce(
        snapshot({ state: 'match', assignedServiceId: 'group-17b' }),
      )
      .mockResolvedValueOnce(snapshot({ state: 'complete' }));

    await service.processOutboundRide('ride-1', 'overflow');

    // Consultou o Core pelo UUID retornado no leilão.
    expect(coreClient.getRideStatus).toHaveBeenCalledWith('core-uuid-1');
    // Vencedor real gravado — não fica mais preso em 'core-pending'.
    expect(ride.delegatedToService).toBe('group-17b');
  });

  it('updates delegatedToService away from core-pending on assignment', async () => {
    const { service, prisma, coreClient, ride } = setup();
    coreClient.getRideStatus.mockResolvedValue(
      snapshot({ state: 'match', assignedServiceId: 'group-17b' }),
    );

    await service.processOutboundRide('ride-1', 'overflow');

    expect(prisma.ride.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ride-1' },
        data: expect.objectContaining({ delegatedToService: 'group-17b' }),
      }),
    );
    expect(ride.delegatedToService).toBe('group-17b');
    expect(eventNames(prisma)).toContain('ride_outbound_assigned');
  });

  it('records a completion event when the Core reports complete (stays DELEGATED_OUT)', async () => {
    const { service, prisma, coreClient, ride } = setup();
    coreClient.getRideStatus.mockResolvedValueOnce(
      snapshot({ state: 'complete', assignedServiceId: 'group-17b' }),
    );

    await service.processOutboundRide('ride-1', 'overflow');

    expect(ride.delegatedToService).toBe('group-17b');
    expect(ride.status).toBe(RideStatus.DELEGATED_OUT);
    expect(eventNames(prisma)).toContain('ride_outbound_completed');
  });

  it('compensates locally (DELEGATED_OUT → FAILED) when the Core cancels the ride', async () => {
    const { service, prisma, coreClient, ride } = setup();
    coreClient.getRideStatus.mockResolvedValueOnce(
      snapshot({ state: 'cancelled' }),
    );

    await service.processOutboundRide('ride-1', 'overflow');

    expect(ride.status).toBe(RideStatus.FAILED);
    expect(eventNames(prisma)).toContain('delegation_failed');
  });

  it('does not throw when the Core status read keeps failing (breaker open)', async () => {
    const { service, coreClient, ride } = setup();
    coreClient.getRideStatus.mockResolvedValue(undefined);

    await expect(
      service.processOutboundRide('ride-1', 'overflow'),
    ).resolves.toBeDefined();
    // Sem desfecho conhecido: permanece delegada (não regride para core-pending
    // forçado nem quebra o job).
    expect(ride.status).toBe(RideStatus.DELEGATED_OUT);
  });
});

// ──────────────────────────────────────────────────────────────────
// Helpers de setup para os novos blocos de testes
// ──────────────────────────────────────────────────────────────────

const requestedRide = {
  id: 'new-ride-99',
  passengerId: 'pax-1',
  origin: { label: 'A', lat: -18.57, lng: -46.51 },
  destination: { label: 'B', lat: -18.59, lng: -46.5 },
  status: RideStatus.REQUESTED,
  delegatedFromService: null,
  delegatedToService: null,
  assignedDriverId: null,
  assignedDriver: null,
  passenger: { id: 'pax-1', name: 'Passageiro Teste' },
  events: [],
};

function setupForDelegation() {
  const base = setup();
  const { service, prisma } = base;

  (service as any).drivers = {
    countAvailableDrivers: vi.fn(async () => 0),
    findAvailableDriver: vi.fn(async () => null),
    markBusy: vi.fn(async () => undefined),
  };
  (service as any).metrics = {
    getRecentAverageLatencyMs: vi.fn(() => 0),
    incrementDelegatedOutRide: vi.fn(),
    incrementLocalRide: vi.fn(),
    incrementDelegatedInRide: vi.fn(),
  };
  (prisma.ride as any).create = vi.fn(async () => ({ ...requestedRide }));
  (prisma.ride as any).count = vi.fn(async () => 0);
  prisma.ride.findUnique = vi.fn(async () => ({ ...requestedRide }));
  prisma.ride.update = vi.fn(async ({ data }: any) => ({
    ...requestedRide,
    ...data,
  }));
  (prisma as any).delegationAttempt = {
    create: vi.fn(async () => ({})),
    updateMany: vi.fn(async () => ({ count: 1 })),
  };

  return base;
}

const delegatedInRide = {
  id: 'del-uuid-1',
  passengerId: 'pax-ext',
  origin: { label: '-18.57000, -46.51000', lat: -18.57, lng: -46.51 },
  destination: { label: '-18.59000, -46.50000', lat: -18.59, lng: -46.5 },
  status: RideStatus.REQUESTED,
  delegatedFromService: 'group-external',
  delegatedToService: null,
  assignedDriverId: null,
  assignedDriver: null,
  passenger: { id: 'pax-ext', name: 'Passageiro delegado del-uuid' },
  events: [],
  etaMinutes: 8,
};

function setupForReceive() {
  const base = setup();
  const { service, prisma } = base;

  (prisma as any).passenger = { upsert: vi.fn(async () => ({})) };
  (prisma.ride as any).upsert = vi.fn(async (args: any) => ({
    ...delegatedInRide,
    id: args.where.id ?? 'del-uuid-1',
  }));
  // Default: findUnique returns null on first call (not found) then the full ride
  prisma.ride.findUnique = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValue({ ...delegatedInRide });

  (service as any).queues = {
    enqueueInboundRide: vi.fn(async () => undefined),
    enqueueOutboundRide: vi.fn(async () => undefined),
  };
  (service as any).metrics = {
    getRecentAverageLatencyMs: vi.fn(() => 0),
    incrementDelegatedOutRide: vi.fn(),
    incrementLocalRide: vi.fn(),
    incrementDelegatedInRide: vi.fn(),
  };

  return base;
}

// ──────────────────────────────────────────────────────────────────
// compensateDelegationFailure
// ──────────────────────────────────────────────────────────────────

describe('RidesService.compensateDelegationFailure', () => {
  beforeEach(() => vi.clearAllMocks());

  it('transitions DELEGATED_OUT ride to FAILED', async () => {
    const { service, prisma } = setup();

    await service.compensateDelegationFailure('ride-1', 'core-cancelled');

    expect(prisma.ride.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ride-1' },
        data: expect.objectContaining({ status: RideStatus.FAILED }),
      }),
    );
  });

  it('persists delegation_failed event', async () => {
    const { service, prisma } = setup();

    await service.compensateDelegationFailure('ride-1', 'core-cancelled');

    expect(eventNames(prisma)).toContain('delegation_failed');
  });

  it('broadcasts ride update after compensation', async () => {
    const { service, gateway } = setup();

    await service.compensateDelegationFailure('ride-1', 'core-cancelled');

    expect(gateway.emitRideUpdated).toHaveBeenCalled();
  });

  it('throws BadRequestException when ride is in terminal state (COMPLETED → FAILED invalid)', async () => {
    const { service, prisma } = setup();
    prisma.ride.findUnique = vi.fn(async () => ({
      id: 'ride-1',
      status: RideStatus.COMPLETED,
      passengerId: 'pax-1',
      origin: { lat: -18.57, lng: -46.51 },
      destination: { lat: -18.59, lng: -46.5 },
      delegatedFromService: null,
      delegatedToService: null,
      assignedDriverId: null,
      assignedDriver: null,
      passenger: { id: 'pax-1', name: 'Teste' },
      events: [],
    }));

    await expect(
      service.compensateDelegationFailure('ride-1', 'reason'),
    ).rejects.toThrow();
  });
});

// ──────────────────────────────────────────────────────────────────
// requestRide (path de delegação — frota vazia)
// ──────────────────────────────────────────────────────────────────

describe('RidesService.requestRide (path de delegação)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a ride in REQUESTED status', async () => {
    const { service, prisma } = setupForDelegation();

    await service.requestRide({
      passengerId: 'pax-1',
      origin: { label: 'A', lat: -18.57, lng: -46.51 },
      destination: { label: 'B', lat: -18.59, lng: -46.5 },
    });

    expect((prisma.ride as any).create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: RideStatus.REQUESTED }),
      }),
    );
  });

  it('persists ride_requested event', async () => {
    const { service, prisma } = setupForDelegation();

    await service.requestRide({
      passengerId: 'pax-1',
      origin: { label: 'A', lat: -18.57, lng: -46.51 },
      destination: { label: 'B', lat: -18.59, lng: -46.5 },
    });

    expect(eventNames(prisma)).toContain('ride_requested');
  });

  it('sets delegatedToService to core-pending when no drivers available', async () => {
    const { service, prisma } = setupForDelegation();

    await service.requestRide({
      passengerId: 'pax-1',
      origin: { label: 'A', lat: -18.57, lng: -46.51 },
      destination: { label: 'B', lat: -18.59, lng: -46.5 },
    });

    expect(prisma.ride.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ delegatedToService: 'core-pending' }),
      }),
    );
  });

  it('enqueues an outbound job when delegating', async () => {
    const { service } = setupForDelegation();
    const enqueueSpy = vi.fn(async () => undefined);
    (service as any).queues = {
      enqueueOutboundRide: enqueueSpy,
      enqueueInboundRide: vi.fn(async () => undefined),
    };

    await service.requestRide({
      passengerId: 'pax-1',
      origin: { label: 'A', lat: -18.57, lng: -46.51 },
      destination: { label: 'B', lat: -18.59, lng: -46.5 },
    });

    expect(enqueueSpy).toHaveBeenCalled();
  });
});

// ──────────────────────────────────────────────────────────────────
// receiveDelegatedRide
// ──────────────────────────────────────────────────────────────────

describe('RidesService.receiveDelegatedRide', () => {
  beforeEach(() => vi.clearAllMocks());

  const payload = {
    rideUuid: 'del-uuid-1',
    passengerId: 'pax-ext',
    origin: { lat: -18.57, lng: -46.51 },
    destination: { lat: -18.59, lng: -46.5 },
    delegatedFromService: 'group-external',
  };

  it('upserts the ride with correct delegatedFromService', async () => {
    const { service, prisma } = setupForReceive();

    await service.receiveDelegatedRide(payload);

    expect((prisma.ride as any).upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'del-uuid-1' },
        create: expect.objectContaining({
          delegatedFromService: 'group-external',
        }),
      }),
    );
  });

  it('increments delegated-in counter when ride is new', async () => {
    const { service } = setupForReceive();

    await service.receiveDelegatedRide(payload);

    expect(
      (service as any).metrics.incrementDelegatedInRide,
    ).toHaveBeenCalledOnce();
  });

  it('does NOT increment counter on re-delivery (idempotency)', async () => {
    const { service, prisma } = setupForReceive();
    // Override findUnique: first call returns existing ride (re-delivery)
    prisma.ride.findUnique = vi
      .fn()
      .mockResolvedValueOnce({ id: 'del-uuid-1' })
      .mockResolvedValue({ ...delegatedInRide });

    await service.receiveDelegatedRide(payload);

    expect(
      (service as any).metrics.incrementDelegatedInRide,
    ).not.toHaveBeenCalled();
  });

  it('persists ride_delegated_in event', async () => {
    const { service, prisma } = setupForReceive();

    await service.receiveDelegatedRide(payload);

    expect(eventNames(prisma)).toContain('ride_delegated_in');
  });

  it('enqueues an inbound job for processing', async () => {
    const { service } = setupForReceive();

    await service.receiveDelegatedRide(payload);

    expect((service as any).queues.enqueueInboundRide).toHaveBeenCalledWith(
      'del-uuid-1',
    );
  });

  it('throws BadRequestException when rideUuid is missing', async () => {
    const { service } = setupForReceive();

    await expect(
      service.receiveDelegatedRide({ passengerId: 'pax-ext' }),
    ).rejects.toThrow('rideUuid');
  });

  it('throws BadRequestException when passengerId is missing', async () => {
    const { service } = setupForReceive();

    await expect(
      service.receiveDelegatedRide({ rideUuid: 'del-uuid-1' }),
    ).rejects.toThrow('passengerId');
  });
});

// ──────────────────────────────────────────────────────────────────
// C-BE-05: persistência de coreRideUuid + processOutboundOutcome
// ──────────────────────────────────────────────────────────────────

describe('RidesService: coreRideUuid persistence (C-BE-05)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('persists coreRideUuid after a successful auction', async () => {
    const { service, prisma, coreClient } = setup();
    coreClient.getRideStatus.mockResolvedValue(undefined);

    await service.processOutboundRide('ride-1', 'overflow');

    expect(prisma.ride.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ride-1' },
        data: expect.objectContaining({ coreRideUuid: 'core-uuid-1' }),
      }),
    );
  });
});

describe('RidesService.processOutboundOutcome (C-BE-05 scheduler entry-point)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('records the winner when Core reports assignedServiceId', async () => {
    const { service, prisma, coreClient, ride } = setup();
    coreClient.getRideStatus = vi.fn(async () =>
      snapshot({ state: 'match', assignedServiceId: 'group-winner' }),
    );

    await service.processOutboundOutcome('ride-1', 'core-uuid-1');

    expect(coreClient.getRideStatus).toHaveBeenCalledWith('core-uuid-1');
    expect(ride.delegatedToService).toBe('group-winner');
    expect(eventNames(prisma)).toContain('ride_outbound_assigned');
  });

  it('applies terminal complete: records event and clears coreRideUuid', async () => {
    const { service, prisma, coreClient, ride } = setup();
    coreClient.getRideStatus = vi.fn(async () =>
      snapshot({ state: 'complete', assignedServiceId: 'group-winner' }),
    );

    await service.processOutboundOutcome('ride-1', 'core-uuid-1');

    expect(ride.status).toBe(RideStatus.DELEGATED_OUT);
    expect(ride.coreRideUuid).toBeNull();
    expect(eventNames(prisma)).toContain('ride_outbound_completed');
  });

  it('compensates locally when Core state is cancelled', async () => {
    const { service, prisma, coreClient, ride } = setup();
    coreClient.getRideStatus = vi.fn(async () =>
      snapshot({ state: 'cancelled' }),
    );

    await service.processOutboundOutcome('ride-1', 'core-uuid-1');

    expect(ride.status).toBe(RideStatus.FAILED);
    expect(eventNames(prisma)).toContain('delegation_failed');
  });

  it('is a no-op when Core returns undefined (breaker open)', async () => {
    const { service, coreClient, ride } = setup();
    coreClient.getRideStatus = vi.fn(async () => undefined);

    await expect(
      service.processOutboundOutcome('ride-1', 'core-uuid-1'),
    ).resolves.toBeUndefined();
    expect(ride.status).toBe(RideStatus.DELEGATED_OUT);
  });

  it('does not record winner again when delegatedToService already updated', async () => {
    const { service, prisma, coreClient, ride } = setup();
    ride.delegatedToService = 'already-set';
    coreClient.getRideStatus = vi.fn(async () =>
      snapshot({ state: 'match', assignedServiceId: 'group-winner' }),
    );

    await service.processOutboundOutcome('ride-1', 'core-uuid-1');

    const assignedEvents = prisma.rideEvent.create.mock.calls.filter(
      ([arg]: any) => arg.data.event === 'ride_outbound_assigned',
    );
    expect(assignedEvents).toHaveLength(0);
  });
});
