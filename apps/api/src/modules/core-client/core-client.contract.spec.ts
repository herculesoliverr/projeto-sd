import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetricsService } from '../observability/metrics.service';
import { CoreClientService } from './core-client.service';
import { LamportClockService } from './lamport-clock.service';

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
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('CoreClientService consumer contract', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let service: CoreClientService;
  let lamport: LamportClockService;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    lamport = new LamportClockService();

    const metrics = {
      setCoreBreakerState: vi.fn(),
      incrementCoreBreakerTransition: vi.fn(),
    } as unknown as MetricsService;

    service = new CoreClientService(lamport, metrics);
    (
      service as unknown as {
        env: typeof env;
      }
    ).env = { ...env };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function register() {
    fetchMock.mockResolvedValueOnce(jsonResponse({ apiKey: 'core-api-key' }));
    await service.onModuleInit();
  }

  it('registers the group using the agreed route and callback payload', async () => {
    await register();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://core.example.com/api/v1/groups/register');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      groupId: 'group-17',
      groupName: 'Grupo 17',
      serviceUrl: 'http://ridefleet.example.com',
      contactEmail: 'grupo-17@example.com',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('requests an auction with API key, locations and Lamport timestamp', async () => {
    await register();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ rideUuid: 'core-ride-1', logicalTimestamp: 8 }),
    );

    await expect(
      service.requestAuction('local-ride-1', {
        passengerId: 'passenger-1',
        origin: { lat: -18.57, lng: -46.51, label: 'Origem' },
        destination: { lat: -18.59, lng: -46.5, label: 'Destino' },
      }),
    ).resolves.toMatchObject({ rideUuid: 'core-ride-1' });

    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('http://core.example.com/api/v1/rides');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'X-API-Key': 'core-api-key' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      originServiceId: 'group-17',
      passengerId: 'passenger-1',
      origin: { lat: -18.57, lng: -46.51, street: 'Origem' },
      destination: { lat: -18.59, lng: -46.5, street: 'Destino' },
      logicalTimestamp: 1,
      auctionTimeoutSeconds: 10,
    });
    expect(lamport.getClock()).toBe(9);
  });

  it('acquires and releases the distributed lock through the Core', async () => {
    await register();
    fetchMock.mockResolvedValueOnce(jsonResponse({ acquired: true }));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(service.acquireLock('ride-1')).resolves.toBe(true);
    await expect(service.releaseLock('ride-1')).resolves.toBe(true);

    const [lockUrl, lockInit] = fetchMock.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(lockUrl).toBe('http://core.example.com/api/v1/locks/ride-1');
    expect(lockInit.method).toBe('POST');
    expect(JSON.parse(lockInit.body as string)).toEqual({
      serviceId: 'group-17',
      ttlSeconds: 30,
    });

    const [releaseUrl, releaseInit] = fetchMock.mock.calls[2] as [
      string,
      RequestInit,
    ];
    expect(releaseUrl).toBe('http://core.example.com/api/v1/locks/ride-1');
    expect(releaseInit.method).toBe('DELETE');
    expect(JSON.parse(releaseInit.body as string)).toEqual({
      serviceId: 'group-17',
    });
  });

  it('notifies ride status using the authenticated Core route', async () => {
    await register();
    fetchMock.mockResolvedValueOnce(jsonResponse({ logicalTimestamp: 12 }));

    await service.notifyStatus('ride-1', 'IN_TRANSIT');

    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('http://core.example.com/api/v1/rides/ride-1/status');
    expect(init.method).toBe('PATCH');
    expect(init.headers).toMatchObject({ 'X-API-Key': 'core-api-key' });
    expect(JSON.parse(init.body as string)).toEqual({
      newState: 'IN_TRANSIT',
      serviceId: 'group-17',
      logicalTimestamp: 1,
    });
    expect(lamport.getClock()).toBe(13);
  });

  it('aborts a Core request after the configured HTTP timeout', async () => {
    await register();
    (
      service as unknown as {
        env: typeof env;
      }
    ).env = { ...env, CORE_HTTP_TIMEOUT_MS: 10 };

    let requestSignal: AbortSignal | undefined;
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          requestSignal = init.signal as AbortSignal;
          requestSignal.addEventListener('abort', () => {
            reject(requestSignal?.reason);
          });
        }),
    );

    await expect(
      service.requestAuction('local-ride-timeout', {
        passengerId: 'passenger-1',
        origin: { lat: -18.57, lng: -46.51 },
        destination: { lat: -18.59, lng: -46.5 },
      }),
    ).resolves.toBeUndefined();
    expect(requestSignal?.aborted).toBe(true);
  });

  // T-CORE-33 parte (b): "o nosso CoreClientService lida com 503 do Core sem quebrar o
  // fluxo (degrada)". Um 503 (ex.: CIRCUIT_BREAKER_OPEN do Core, quando o breaker do NOSSO
  // grupo está aberto lá) é classificado como falha pelo nosso breaker (throw dentro do
  // breaker.execute) e o método degrada para `false` SEM lançar — a saga continua.
  it('degrades on Core 503 (CIRCUIT_BREAKER_OPEN) — acquireLock returns false without throwing', async () => {
    await register();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { error: 'CIRCUIT_BREAKER_OPEN', message: 'serviço temporariamente bloqueado', recovery_time: 20 },
        503,
      ),
    );

    // NÃO lança; degrada para false (o fluxo de corrida não quebra).
    await expect(service.acquireLock('ride-503')).resolves.toBe(false);
  });

  it('stays resilient under repeated Core 503s — successive acquireLock calls degrade to false', async () => {
    await register();
    // Vários 503 seguidos: cada um conta como falha do NOSSO breaker e degrada p/ false,
    // sem vazar exceção (resiliência ao 503 do Core).
    for (let i = 0; i < 3; i++) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ error: 'CIRCUIT_BREAKER_OPEN', message: 'bloqueado' }, 503),
      );
      await expect(service.acquireLock(`ride-503-${i}`)).resolves.toBe(false);
    }
  });
});
