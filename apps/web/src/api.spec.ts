import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DriverAvailability } from '@ridefleet/shared';
import { api } from './api';

const BASE = 'http://localhost:3000';

type Call = { url: string; init?: RequestInit };
let calls: Call[];

function mockFetch(ok = true, body: unknown = {}) {
  calls = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return {
      ok,
      json: async () => body,
      text: async () =>
        typeof body === 'string' ? body : JSON.stringify(body),
    } as unknown as Response;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const last = () => calls[calls.length - 1];
const bodyOf = (c: Call) =>
  c.init?.body ? JSON.parse(c.init.body as string) : undefined;

afterEach(() => vi.unstubAllGlobals());

describe('api.ts — contrato de paths/métodos/corpo (§11)', () => {
  beforeEach(() => mockFetch(true, {}));

  it('createPassenger → POST /api/passengers', async () => {
    await api.createPassenger({ name: 'Ana', phone: '999' });
    expect(last().url).toBe(`${BASE}/api/passengers`);
    expect(last().init?.method).toBe('POST');
    expect(bodyOf(last())).toEqual({ name: 'Ana', phone: '999' });
  });

  it('listDrivers → GET /api/drivers', async () => {
    await api.listDrivers();
    expect(last().url).toBe(`${BASE}/api/drivers`);
    expect(last().init?.method ?? 'GET').toBe('GET');
  });

  it('createDriver → POST /api/drivers', async () => {
    await api.createDriver({ name: 'Bob', vehiclePlate: 'ABC1D23' });
    expect(last().url).toBe(`${BASE}/api/drivers`);
    expect(last().init?.method).toBe('POST');
  });

  it('updateDriverAvailability → PATCH /api/drivers/:id/availability', async () => {
    await api.updateDriverAvailability('d-1', DriverAvailability.OFFLINE);
    expect(last().url).toBe(`${BASE}/api/drivers/d-1/availability`);
    expect(last().init?.method).toBe('PATCH');
    expect(bodyOf(last())).toEqual({ availability: 'OFFLINE' });
  });

  it('requestRide → POST /api/rides', async () => {
    await api.requestRide({
      passengerId: 'p-1',
      origin: { label: 'A' },
      destination: { label: 'B' },
    });
    expect(last().url).toBe(`${BASE}/api/rides`);
    expect(last().init?.method).toBe('POST');
  });

  it('saga: confirm/start/complete → POST /api/rides/:id/<step>', async () => {
    await api.confirmRide('r-1');
    expect(last().url).toBe(`${BASE}/api/rides/r-1/confirm`);
    await api.startRide('r-1');
    expect(last().url).toBe(`${BASE}/api/rides/r-1/start`);
    await api.completeRide('r-1');
    expect(last().url).toBe(`${BASE}/api/rides/r-1/complete`);
  });

  it('cancelRide envia { reason } quando informado e {} quando não', async () => {
    await api.cancelRide('r-1', 'mudei de ideia');
    expect(last().url).toBe(`${BASE}/api/rides/r-1/cancel`);
    expect(bodyOf(last())).toEqual({ reason: 'mudei de ideia' });
    await api.cancelRide('r-2');
    expect(bodyOf(last())).toEqual({});
  });

  it('getRideEvents / getRideFlowStats nas rotas de rides', async () => {
    await api.getRideEvents('r-1');
    expect(last().url).toBe(`${BASE}/api/rides/r-1/events`);
    await api.getRideFlowStats();
    expect(last().url).toBe(`${BASE}/api/rides/stats`);
  });

  it('getHealth → GET /health', async () => {
    await api.getHealth();
    expect(last().url).toBe(`${BASE}/health`);
  });

  // ── Contrato da Federação (§7.3/§7.5). Estes são os paths que o FRONT chama.
  // O backend serve em /federation/* (sem 'api/') → BUG-01. O teste E2E T-QA8
  // confirma o 404; aqui apenas fixamos o contrato esperado pelo front.
  it('getDelegations → GET /api/federation/delegations (contrato do front)', async () => {
    await api.getDelegations();
    expect(last().url).toBe(`${BASE}/api/federation/delegations`);
  });

  it('getBreakers → GET /api/federation/breakers (contrato do front)', async () => {
    await api.getBreakers();
    expect(last().url).toBe(`${BASE}/api/federation/breakers`);
  });
});

describe('api.ts — tratamento de resposta', () => {
  it('lança quando response.ok é false (propaga o texto do erro)', async () => {
    mockFetch(false, 'boom');
    await expect(api.listRides()).rejects.toThrow('boom');
  });

  it('deleteDriver tolera 204 sem corpo (não chama response.json)', async () => {
    const fn = mockFetch(true, {});
    await expect(api.deleteDriver('d-1')).resolves.toBeUndefined();
    expect(last().url).toBe(`${BASE}/api/drivers/d-1`);
    expect(last().init?.method).toBe('DELETE');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('deleteDriver lança quando !ok', async () => {
    mockFetch(false, 'nope');
    await expect(api.deleteDriver('d-1')).rejects.toThrow('nope');
  });
});
