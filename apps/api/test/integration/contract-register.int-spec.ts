import { describe, it, expect } from 'vitest';
import { coreHttp, createSession, uniqueGroupId } from './core-helpers';

/**
 * T-CORE-10 — Conformidade de `/api/v1/groups/register` + `GET /api/v1/groups`.
 *
 * Asserções verificadas FIRSTHAND contra o Core vivo (FastAPI v0.4.0 em :8080)
 * antes de serem escritas (regra de ouro: asserir o comportamento REAL):
 *   - registro novo de `groupId` inédito → **201** + `{groupId, apiKey:rfk_*, registeredAt}`;
 *   - re-registro do MESMO `groupId` → **200** idempotente (MESMA apiKey e MESMO registeredAt);
 *   - `groupId` inválido (maiúsculas / espaço / underscore) → **422** (pattern `^[a-z0-9-]+$`);
 *   - `groupId` vazio → **422** (min length 1, detail distinto do pattern);
 *   - `GET /groups` SEM `X-API-Key` → **401**; com apiKey inválida → **401**;
 *   - `GET /groups` COM apiKey → **200**, body é Array contendo o grupo recém-criado.
 *
 * Se o Core estiver fora, todo o describe é pulado (global-setup marca CORE_UP).
 */
const RUN = process.env.CORE_UP === '1';

type GroupListItem = {
  groupId: string;
  groupName: string;
  serviceUrl: string;
  registeredAt: string;
};

const regBody = (gid: string) => ({
  groupId: gid,
  groupName: 'T-CORE-10 Registro',
  serviceUrl: `http://${gid}:8080`,
  contactEmail: `${gid}@ufv.br`,
});

describe.skipIf(!RUN)(
  'T-CORE-10 · registro de grupo (contrato /groups)',
  () => {
    it('registro novo (groupId inédito) → 201 com apiKey no formato rfk_*', async () => {
      const gid = uniqueGroupId('t10-new');
      const { status, body } = await coreHttp<{
        groupId: string;
        apiKey: string;
        registeredAt: string;
      }>('POST', '/api/v1/groups/register', { body: regBody(gid) });

      expect(status).toBe(201);
      expect(body.groupId).toBe(gid);
      expect(body.apiKey).toMatch(/^rfk_/);
      expect(typeof body.registeredAt).toBe('string');
      expect(body.registeredAt.length).toBeGreaterThan(0);
    });

    it('re-registro do MESMO groupId → 200 idempotente (mesma apiKey e identidade)', async () => {
      const gid = uniqueGroupId('t10-idem');

      const r1 = await coreHttp<{
        groupId: string;
        apiKey: string;
        registeredAt: string;
      }>('POST', '/api/v1/groups/register', { body: regBody(gid) });
      expect(r1.status).toBe(201);
      expect(r1.body.apiKey).toMatch(/^rfk_/);

      const r2 = await coreHttp<{
        groupId: string;
        apiKey: string;
        registeredAt: string;
      }>('POST', '/api/v1/groups/register', { body: regBody(gid) });
      // Core real: re-registro devolve 200 (não 201) e a MESMA identidade/apiKey/registeredAt.
      expect(r2.status).toBe(200);
      expect(r2.body.groupId).toBe(gid);
      expect(r2.body.apiKey).toBe(r1.body.apiKey);
      expect(r2.body.registeredAt).toBe(r1.body.registeredAt);
    });

    it('groupId inválido (maiúsculas) → 422 (viola pattern ^[a-z0-9-]+$)', async () => {
      const { status, body } = await coreHttp<{ detail?: string }>(
        'POST',
        '/api/v1/groups/register',
        {
          body: {
            groupId: 'INVALID-Upper',
            groupName: 'x',
            serviceUrl: 'http://x:8080',
          },
        },
      );
      expect(status).toBe(422);
      expect(body.detail).toContain('groupId');
      expect(body.detail).toContain('^[a-z0-9-]+$');
    });

    it('groupId inválido (espaço) → 422 (viola pattern)', async () => {
      const { status, body } = await coreHttp<{ detail?: string }>(
        'POST',
        '/api/v1/groups/register',
        {
          body: {
            groupId: 'bad id',
            groupName: 'x',
            serviceUrl: 'http://x:8080',
          },
        },
      );
      expect(status).toBe(422);
      expect(body.detail).toContain('^[a-z0-9-]+$');
    });

    it('groupId inválido (underscore) → 422 (viola pattern)', async () => {
      const { status, body } = await coreHttp<{ detail?: string }>(
        'POST',
        '/api/v1/groups/register',
        {
          body: {
            groupId: 'bad_under',
            groupName: 'x',
            serviceUrl: 'http://x:8080',
          },
        },
      );
      expect(status).toBe(422);
      expect(body.detail).toContain('^[a-z0-9-]+$');
    });

    it('groupId vazio → 422 (min length 1, detail distinto do pattern)', async () => {
      const { status, body } = await coreHttp<{ detail?: string }>(
        'POST',
        '/api/v1/groups/register',
        { body: { groupId: '', groupName: 'x', serviceUrl: 'http://x:8080' } },
      );
      expect(status).toBe(422);
      expect(body.detail).toContain('groupId');
      // Core real: corpo vazio cai na regra de comprimento, não no pattern.
      expect(body.detail).toContain('at least 1 character');
    });

    it('GET /groups SEM X-API-Key → 401', async () => {
      const { status } = await coreHttp('GET', '/api/v1/groups');
      expect(status).toBe(401);
    });

    it('GET /groups com X-API-Key inválida → 401', async () => {
      const { status } = await coreHttp('GET', '/api/v1/groups', {
        apiKey: 'rfk_doesnotexist',
      });
      expect(status).toBe(401);
    });

    it('GET /groups com apiKey válida → 200 e a lista contém o grupo recém-criado', async () => {
      const gid = uniqueGroupId('t10-list');
      const session = await createSession(regBody(gid));

      const { status, body } = await coreHttp<GroupListItem[]>(
        'GET',
        '/api/v1/groups',
        {
          apiKey: session.apiKey,
        },
      );

      expect(status).toBe(200);
      expect(Array.isArray(body)).toBe(true);

      const mine = body.find((g) => g.groupId === gid);
      expect(mine).toBeDefined();
      expect(mine?.groupName).toBe('T-CORE-10 Registro');
      expect(mine?.serviceUrl).toBe(`http://${gid}:8080`);
    });
  },
);
