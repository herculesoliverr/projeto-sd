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

  return { service, prisma, coreClient, gateway, ride };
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
