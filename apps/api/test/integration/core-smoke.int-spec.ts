import { describe, it, expect } from 'vitest';
import {
  coreHttp,
  registerGroup,
  createSession,
  uniqueGroupId,
} from './core-helpers';

/**
 * T-CORE-01 — smoke do contrato vivo do Core. Prova que o harness funciona e que
 * o Core responde ao contrato básico. Se o Core estiver fora, todo o describe é
 * pulado (global-setup marca CORE_UP=0).
 */
const RUN = process.env.CORE_UP === '1';

describe.skipIf(!RUN)('T-CORE-01 · smoke do contrato do Core', () => {
  it('GET /api/v1/health → 200 {status:"ok"}', async () => {
    const { status, body } = await coreHttp<{ status: string; version: string }>(
      'GET',
      '/api/v1/health',
    );
    expect(status).toBe(200);
    expect(body.status).toBe('ok');
  });

  it('POST /groups/register → 201 + apiKey (rfk_*) e é idempotente', async () => {
    const gid = uniqueGroupId('smoke');
    const reg = {
      groupId: gid,
      groupName: 'Smoke Test SD',
      serviceUrl: `http://${gid}:8080`,
      contactEmail: `${gid}@ufv.br`,
    };
    const r1 = await registerGroup(reg);
    expect([200, 201]).toContain(r1.status);
    expect(r1.apiKey).toMatch(/^rfk_/);

    const r2 = await registerGroup(reg); // mesma identidade → idempotente
    expect([200, 201]).toContain(r2.status);
    expect(r2.groupId).toBe(gid);
  });

  it('GET /groups exige X-API-Key (401 sem header)', async () => {
    const { status } = await coreHttp('GET', '/api/v1/groups');
    expect(status).toBe(401);
  });

  it('sessão autenticada lê GET /groups (200) e enxerga o próprio grupo', async () => {
    const gid = uniqueGroupId('smoke');
    const session = await createSession({
      groupId: gid,
      groupName: 'Smoke Test SD',
      serviceUrl: `http://${gid}:8080`,
    });
    const { status, body } = await coreHttp<Array<{ groupId: string }>>(
      'GET',
      '/api/v1/groups',
      { apiKey: session.apiKey },
    );
    expect(status).toBe(200);
    expect(Array.isArray(body)).toBe(true);
    expect(body.some((g) => g.groupId === gid)).toBe(true);
  });
});
