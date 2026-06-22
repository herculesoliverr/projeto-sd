import { beforeAll, describe, expect, it } from 'vitest';
import { assertApiUp, DESTINATION, get, ORIGIN, post, uniq } from './helpers';

type Ride = {
  id: string;
  status: string;
  assignedDriverId?: string | null;
  etaMinutes?: number | null;
};
type Driver = { id: string; availability: string };
type RideEvent = { event: string; logicalTimestamp: string | null };

async function newPassenger() {
  const { body } = await post<{ id: string }>('/api/passengers', {
    name: uniq('Passageiro'),
  });
  return body.id;
}

async function newAvailableDriver() {
  const { body } = await post<Driver>('/api/drivers', {
    name: uniq('Motorista'),
    vehiclePlate: uniq('PL').slice(0, 8).toUpperCase(),
  });
  return body;
}

describe('E2E ciclo de vida da corrida (T-QA6 / T5 + T-BE3/T-BE4)', () => {
  beforeAll(assertApiUp);

  it('matcheia localmente com motorista atribuído e ETA real', async () => {
    const passengerId = await newPassenger();
    await newAvailableDriver(); // garante ≥1 disponível → sem overflow

    const { status, body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });

    expect(status).toBe(201);
    expect(ride.status).toBe('MATCHED');
    expect(ride.assignedDriverId).toBeTruthy();
    // T-BE3: ETA populado no match, coerente com haversine (~1.7 km / 30 km/h).
    expect(typeof ride.etaMinutes).toBe('number');
    expect(ride.etaMinutes as number).toBeGreaterThan(0);
    expect(ride.etaMinutes as number).toBeLessThan(60);
  });

  it('avança a saga confirm→start→complete e libera o motorista no fim', async () => {
    const passengerId = await newPassenger();
    await newAvailableDriver();

    const { body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    expect(ride.status).toBe('MATCHED');
    const driverId = ride.assignedDriverId as string;

    // o motorista atribuído fica BUSY durante a corrida
    const busy = await get<Driver>(`/api/drivers/${driverId}`);
    expect(busy.body.availability).toBe('BUSY');

    expect(
      (await post<Ride>(`/api/rides/${ride.id}/confirm`)).body.status,
    ).toBe('CONFIRMED');
    expect((await post<Ride>(`/api/rides/${ride.id}/start`)).body.status).toBe(
      'IN_TRANSIT',
    );
    expect(
      (await post<Ride>(`/api/rides/${ride.id}/complete`)).body.status,
    ).toBe('COMPLETED');

    // ao concluir, o motorista volta a ficar AVAILABLE
    const freed = await get<Driver>(`/api/drivers/${driverId}`);
    expect(freed.body.availability).toBe('AVAILABLE');
  });

  it('GET /api/rides/:id/events volta ordenado por Lamport e com a trilha da saga', async () => {
    const passengerId = await newPassenger();
    await newAvailableDriver();
    const { body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    await post(`/api/rides/${ride.id}/confirm`);

    const { status, body: events } = await get<RideEvent[]>(
      `/api/rides/${ride.id}/events`,
    );
    expect(status).toBe(200);
    expect(events.length).toBeGreaterThanOrEqual(3); // requested, matched, confirmed
    expect(events.map((e) => e.event)).toContain('ride_requested');
    expect(events.map((e) => e.event)).toContain('ride_matched');

    // ordenação numérica não-decrescente de Lamport (clock-bearing primeiro)
    const clocks = events
      .map((e) =>
        e.logicalTimestamp != null ? Number(e.logicalTimestamp) : null,
      )
      .filter((n): n is number => n != null);
    const sorted = [...clocks].sort((a, b) => a - b);
    expect(clocks).toEqual(sorted);
  });

  it('rejeita transição inválida com 400 (start sem confirmar)', async () => {
    const passengerId = await newPassenger();
    await newAvailableDriver();
    const { body: ride } = await post<Ride>('/api/rides', {
      passengerId,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    expect(ride.status).toBe('MATCHED');

    // MATCHED → IN_TRANSIT não é permitido (precisa CONFIRMED antes)
    const { status } = await post(`/api/rides/${ride.id}/start`);
    expect(status).toBe(400);
  });

  it('404 ao buscar corrida inexistente', async () => {
    const { status } = await get('/api/rides/nao-existe-uuid');
    expect(status).toBe(404);
  });
});
