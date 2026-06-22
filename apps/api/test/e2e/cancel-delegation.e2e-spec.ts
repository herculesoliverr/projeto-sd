import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertApiUp,
  DESTINATION,
  get,
  ORIGIN,
  patch,
  pollRideStatus,
  post,
  uniq,
} from './helpers';

type Ride = { id: string; status: string; assignedDriverId?: string | null };
type Driver = { id: string; availability: string };
type Stats = { local: number; delegatedOut: number; delegatedIn: number };
type Delegation = { rideId: string; status: string };

async function newPassenger() {
  const { body } = await post<{ id: string }>('/api/passengers', {
    name: uniq('Pass'),
  });
  return body.id;
}
async function newAvailableDriver() {
  const { body } = await post<Driver>('/api/drivers', {
    name: uniq('Drv'),
    vehiclePlate: uniq('PL').slice(0, 8).toUpperCase(),
  });
  return body;
}

describe('E2E cancelamento (T-QA7 / T-BE2)', () => {
  beforeAll(assertApiUp);

  it('cancela corrida não-terminal e libera o motorista', async () => {
    const passengerId = await newPassenger();
    await newAvailableDriver();
    const { body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    expect(ride.status).toBe('MATCHED');
    const driverId = ride.assignedDriverId as string;

    const { status, body: cancelled } = await post<Ride>(
      `/api/rides/${ride.id}/cancel`,
      {
        reason: 'teste e2e',
      },
    );
    expect(status).toBe(201);
    expect(cancelled.status).toBe('CANCELLED');

    const freed = await get<Driver>(`/api/drivers/${driverId}`);
    expect(freed.body.availability).toBe('AVAILABLE');
  });

  it('rejeita cancelar uma corrida terminal (400)', async () => {
    const passengerId = await newPassenger();
    await newAvailableDriver();
    const { body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    await post(`/api/rides/${ride.id}/cancel`); // → CANCELLED

    const { status } = await post(`/api/rides/${ride.id}/cancel`);
    expect(status).toBe(400);
  });
});

describe('E2E overflow → delegação (T-QA7 / T-BE5 + T-BE6)', () => {
  const offlined: string[] = [];

  beforeAll(async () => {
    await assertApiUp();
    // Zera a frota: todo motorista AVAILABLE vira OFFLINE para forçar overflow.
    const { body: drivers } = await get<Driver[]>('/api/drivers');
    for (const d of drivers.filter((x) => x.availability === 'AVAILABLE')) {
      await patch(`/api/drivers/${d.id}/availability`, {
        availability: 'OFFLINE',
      });
      offlined.push(d.id);
    }
    const { body: health } = await get<{ availableDrivers: number }>('/health');
    expect(health.availableDrivers).toBe(0);
  });

  afterAll(async () => {
    // Restaura a frota ao estado anterior (boa cidadania na base compartilhada).
    for (const id of offlined) {
      await patch(`/api/drivers/${id}/availability`, {
        availability: 'AVAILABLE',
      });
    }
  });

  it('delega para fora quando não há motoristas e registra a tentativa', async () => {
    const before = (await get<Stats>('/api/rides/stats')).body;

    const passengerId = await newPassenger();
    const { status, body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });

    expect(status).toBe(201);
    expect(ride.status).toBe('DELEGATED_OUT');

    // T-BE5: o agregado de domínio reflete o incremento de "delegada para fora".
    const after = (await get<Stats>('/api/rides/stats')).body;
    expect(after.delegatedOut).toBeGreaterThan(before.delegatedOut);

    // T-BE6: nasce um DelegationAttempt para a corrida (rota REAL do back,
    // /api/federation/* — alinhada ao contrato do front após a correção do BUG-01, ver T-QA8).
    const { body: delegations } = await get<Delegation[]>(
      '/api/federation/delegations',
    );
    expect(delegations.some((d) => d.rideId === ride.id)).toBe(true);
  });

  it('com o Core fora do ar, a corrida delegada é compensada para FAILED (OBS-04 corrigido)', async () => {
    // OBS-04 (§18.3 → QA-003): processOutboundRide agora LANÇA quando o leilão
    // falha (Core fora) → o job outbound esgota attempts:3 (backoff exponencial
    // ~1s+2s) → worker.on('failed') → compensateDelegationFailure leva a corrida
    // a FAILED (decisão A: terminal, sem re-enfileirar → sem laço infinito).
    // Antes, a corrida ficava presa em DELEGATED_OUT (achado documentado). Usamos
    // polling porque a compensação só dispara após ~3-4s (attempts + backoff).
    const passengerId = await newPassenger();
    const { body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    expect(ride.status).toBe('DELEGATED_OUT');

    const finalStatus = await pollRideStatus(ride.id, 'FAILED', 20_000);
    expect(finalStatus).toBe('FAILED');

    // Consolidação (QA-003): existe EXATAMENTE UM DelegationAttempt FAILED para a
    // corrida — marcado por processOutboundRide; compensateDelegationFailure não
    // cria um segundo registro.
    const { body: delegations } = await get<Delegation[]>(
      '/api/federation/delegations',
    );
    const failed = delegations.filter(
      (d) => d.rideId === ride.id && d.status === 'FAILED',
    );
    expect(failed.length).toBe(1);
  }, 30_000);
});
