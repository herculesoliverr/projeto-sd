import { describe, it, expect } from 'vitest';
import {
  coreHttp,
  createSession,
  uniqueGroupId,
  uniqueId,
  ORIGIN,
  DESTINATION,
  type CoreSession,
} from './core-helpers';

/**
 * T-CORE-11 — Criação de corrida / leilão (`POST /api/v1/rides`) — inclui GAP-1.
 *
 * Conformidade do payload de leilão de saída. Cada asserção foi VERIFICADA firsthand
 * contra o Core vivo (v0.4.0) antes de ser escrita — assertimos o comportamento REAL,
 * não a premissa da spec. Divergências relevantes vs. spec/openapi:
 *
 *  - GAP-1 / openapi `passengerName` (required, minLength 1): o Core v0.4.0 NÃO valida.
 *    `POST /rides` SEM passengerName → 202 (não 422). Até `passengerName:""` → 202.
 *    Logo a §3 ("delegação de saída → 422; corrida nunca leiloada") NÃO se reproduz
 *    contra este Core. GAP-1 permanece gap de CONFORMIDADE DE CONTRATO (cliente envia
 *    payload que viola o `required` documentado), não de runtime.
 *  - O corpo de sucesso (202) inclui um campo extra `message` além de
 *    `{rideUuid, logicalTimestamp}`.
 *  - O `logicalTimestamp` devolvido é o relógio do CORE (Lamport `max(local,recebido)+1`),
 *    NÃO o `logicalTimestamp` enviado — assertimos só tipo/positividade, não igualdade.
 */
const RUN = process.env.CORE_UP === '1';

/** Monta o payload "cru" de criação de corrida (espelha o que `requestAuction` envia hoje). */
function ridePayload(
  session: CoreSession,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    originServiceId: session.groupId,
    passengerId: uniqueId('pax'),
    passengerName: 'Passageiro de Teste',
    origin: ORIGIN,
    destination: DESTINATION,
    logicalTimestamp: session.lamport.tick(),
    auctionTimeoutSeconds: 10,
    ...overrides,
  };
}

describe.skipIf(!RUN)(
  'T-CORE-11 · POST /api/v1/rides (criação de corrida / leilão)',
  () => {
    it('COM passengerName (CoreSession.createRide) → 202 {rideUuid, logicalTimestamp}', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 A',
        serviceUrl: `http://${gid}:8080`,
      });

      const { status, body } = await session.createRide({
        passengerId: uniqueId('pax'),
        passengerName: 'Ana Origem',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 10,
      });

      expect(status).toBe(202);
      expect(typeof body.rideUuid).toBe('string');
      expect(body.rideUuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      // O Core devolve o SEU próprio relógio de Lamport (max(local,recebido)+1), não o enviado.
      expect(typeof body.logicalTimestamp).toBe('number');
      expect(body.logicalTimestamp).toBeGreaterThan(0);
    });

    it('SEM passengerName → 202 (LENIÊNCIA do v0.4.0 vs openapi required) — evidência GAP-1', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 B',
        serviceUrl: `http://${gid}:8080`,
      });

      // Payload cru SEM passengerName (igual ao `requestAuction` atual do cliente — ver GAP-1).
      const { passengerName: _omit, ...withoutName } = ridePayload(session);
      void _omit;
      const { status, body } = await coreHttp<{
        rideUuid: string;
        logicalTimestamp: number;
      }>('POST', '/api/v1/rides', {
        apiKey: session.apiKey,
        body: withoutName,
      });

      // Comportamento REAL verificado: 202 (NÃO 422). O openapi exige passengerName, mas o
      // Core v0.4.0 não valida → este é o teste que documenta a leniência do contrato.
      expect(status).toBe(202);
      expect(typeof body.rideUuid).toBe('string');
      expect(body.rideUuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
    });

    it('passengerName:"" (string vazia; openapi minLength 1) → 202 (também leniente)', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 C',
        serviceUrl: `http://${gid}:8080`,
      });

      const { status } = await coreHttp('POST', '/api/v1/rides', {
        apiKey: session.apiKey,
        body: ridePayload(session, { passengerName: '' }),
      });

      // Verificado: minLength 1 do openapi NÃO é aplicado pelo Core v0.4.0 → 202.
      expect(status).toBe(202);
    });

    it('faltando origin.lat → 422 (Field required)', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 D',
        serviceUrl: `http://${gid}:8080`,
      });

      const { status, body } = await coreHttp<{
        error: string;
        detail: string;
      }>('POST', '/api/v1/rides', {
        apiKey: session.apiKey,
        body: ridePayload(session, { origin: { lng: ORIGIN.lng } }),
      });

      expect(status).toBe(422);
      expect(body.detail).toContain('origin');
      expect(body.detail).toContain('lat');
    });

    it('sem X-API-Key → 401', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 E',
        serviceUrl: `http://${gid}:8080`,
      });

      // Sem apiKey: payload válido, mas falta o header de auth.
      const { status } = await coreHttp('POST', '/api/v1/rides', {
        body: ridePayload(session),
      });

      expect(status).toBe(401);
    });

    it('auctionTimeoutSeconds = 1 (< 5) → 422', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 F',
        serviceUrl: `http://${gid}:8080`,
      });

      const { status, body } = await coreHttp<{ detail: string }>(
        'POST',
        '/api/v1/rides',
        {
          apiKey: session.apiKey,
          body: ridePayload(session, { auctionTimeoutSeconds: 1 }),
        },
      );

      expect(status).toBe(422);
      expect(body.detail).toContain('auctionTimeoutSeconds');
    });

    it('auctionTimeoutSeconds = 999 (> 60) → 422', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 G',
        serviceUrl: `http://${gid}:8080`,
      });

      const { status, body } = await coreHttp<{ detail: string }>(
        'POST',
        '/api/v1/rides',
        {
          apiKey: session.apiKey,
          body: ridePayload(session, { auctionTimeoutSeconds: 999 }),
        },
      );

      expect(status).toBe(422);
      expect(body.detail).toContain('auctionTimeoutSeconds');
    });

    it('auctionTimeoutSeconds nos limites 5 e 60 → 202 (faixa inclusiva)', async () => {
      const gid = uniqueGroupId('t11');
      const session = await createSession({
        groupId: gid,
        groupName: 'T-CORE-11 H',
        serviceUrl: `http://${gid}:8080`,
      });

      const lo = await coreHttp('POST', '/api/v1/rides', {
        apiKey: session.apiKey,
        body: ridePayload(session, { auctionTimeoutSeconds: 5 }),
      });
      expect(lo.status).toBe(202);

      const hi = await coreHttp('POST', '/api/v1/rides', {
        apiKey: session.apiKey,
        body: ridePayload(session, { auctionTimeoutSeconds: 60 }),
      });
      expect(hi.status).toBe(202);
    });
  },
);
