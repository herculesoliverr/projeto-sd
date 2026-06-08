import { beforeAll, describe, expect, it } from 'vitest';
import { assertApiUp, DESTINATION, get, ORIGIN, post, uniq } from './helpers';

/**
 * Contrato de rotas FRONT × BACK (T-QA8). Para cada GET que `apps/web/src/api.ts`
 * consome, o backend deve responder ≠ 404. É aqui que mora o BUG-01: o front
 * chama `/api/federation/*`, mas o controller é `@Controller('federation')`.
 */

let rideId: string;

describe('E2E contrato de rotas (T-QA8)', () => {
  beforeAll(async () => {
    await assertApiUp();
    const { body: passenger } = await post<{ id: string }>('/api/passengers', {
      name: uniq('Pass'),
    });
    await post('/api/drivers', {
      name: uniq('Drv'),
      vehiclePlate: uniq('PL').slice(0, 8).toUpperCase(),
    });
    const { body: ride } = await post<{ id: string }>('/api/rides', {
      passengerId: passenger.id,
      origin: ORIGIN,
      destination: DESTINATION,
    });
    rideId = ride.id;
  });

  it.each([
    ['/health'],
    ['/api/drivers'],
    ['/api/rides'],
    ['/api/rides/stats'],
  ])('GET %s existe (≠ 404)', async (path) => {
    const { status } = await get(path);
    expect(status).not.toBe(404);
  });

  it('GET /api/rides/:id/events existe (≠ 404)', async () => {
    const { status } = await get(`/api/rides/${rideId}/events`);
    expect(status).toBe(200);
  });

  // ── BUG-01 (🔴): CORRIGIDO. O front chama /api/federation/*; o controller foi
  // movido de `@Controller('federation')` para `@Controller('api/federation')`,
  // alinhando o prefixo aos demais controllers (api/rides, api/drivers, ...).
  // Estes testes (antes `it.fails`) agora validam que as rotas existem (≠ 404).
  it('BUG-01: GET /api/federation/delegations (contrato do front) existe (≠ 404)', async () => {
    const { status } = await get('/api/federation/delegations');
    expect(status).not.toBe(404);
  });

  it('BUG-01: GET /api/federation/breakers (contrato do front) existe (≠ 404)', async () => {
    const { status } = await get('/api/federation/breakers');
    expect(status).not.toBe(404);
  });

  // Prova de que o DADO existe no prefixo correto (`api/`) após a correção do BUG-01.
  it('os dados de federação existem no prefixo correto do back (/api/federation/*)', async () => {
    expect((await get('/api/federation/delegations')).status).toBe(200);
    expect((await get('/api/federation/breakers')).status).toBe(200);
  });
});
