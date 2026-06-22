import { describe, it, expect, beforeAll } from 'vitest';
import {
  createSession,
  waitForAuctionDone,
  uniqueGroupId,
  uniqueId,
  ORIGIN,
  DESTINATION,
  type CoreSession,
} from './core-helpers';

/**
 * T-CORE-12 — Locks distribuídos (POST/DELETE /api/v1/locks/{uuid}) — inclui GAP-3.
 *
 * Verificação adversarial: cada asserção reflete o comportamento REAL do Core vivo
 * (v0.4.0), observado firsthand via curl ANTES de escrever o teste. Divergências da
 * spec §2/§7 estão anotadas inline e em specDivergences do retorno estruturado.
 *
 * Matriz coberta (REQ 1 — exclusão mútua):
 *   acquire(A) → renew(A) → conflict(B) → release(A) → release-não-dono(403) → GAP-3(TTL).
 *
 * ISOLAMENTO: dois grupos únicos (A, B) e um rideUuid próprio por bloco; o Core é estado
 * compartilhado, então nunca reusamos uuids/grupos fixos.
 */
const RUN = process.env.CORE_UP === '1';

/** Parse de ISO do Core ("2026-06-17T21:30:53.827503", UTC sem 'Z') → epoch ms. */
const toMs = (iso: string) => Date.parse(`${iso}Z`);

describe.skipIf(!RUN)(
  'T-CORE-12 · contrato de locks (POST/DELETE /locks/{uuid})',
  () => {
    let A: CoreSession;
    let B: CoreSession;

    beforeAll(async () => {
      A = await createSession({
        groupId: uniqueGroupId('lock-a'),
        groupName: 'Lock Owner A',
        serviceUrl: `http://lock-a:8080`,
      });
      B = await createSession({
        groupId: uniqueGroupId('lock-b'),
        groupName: 'Lock Contender B',
        serviceUrl: `http://lock-b:8080`,
      });
    });

    /** Cria uma corrida real (via A) e devolve um rideUuid válido p/ travar. */
    async function freshRideUuid(): Promise<string> {
      const { status, body } = await A.createRide({
        passengerId: uniqueId('pax-lock'),
        passengerName: 'Lock Pax',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 10,
      });
      // Real: POST /rides → 202 {rideUuid, logicalTimestamp}. (§2 documenta 202.)
      expect(status).toBe(202);
      const uuid = (body as { rideUuid: string }).rideUuid;
      expect(uuid).toMatch(/^[0-9a-f-]{36}$/);
      return uuid;
    }

    it('acquire (dono A, ttl) → 200 {rideUuid, serviceId, expiresAt}', async () => {
      const uuid = await freshRideUuid();
      const { status, body } = await A.acquireLock(uuid, 30);

      // Real: 200 + corpo com rideUuid/serviceId/expiresAt.
      // DIVERGÊNCIA vs §2 (que só cita {expiresAt}): o Core devolve TAMBÉM rideUuid+serviceId.
      expect(status).toBe(200);
      expect(body.rideUuid).toBe(uuid);
      expect(body.serviceId).toBe(A.groupId);
      expect(body.expiresAt).toBeTruthy();
      expect(Number.isFinite(toMs(body.expiresAt))).toBe(true);

      await A.releaseLock(uuid); // limpeza
    });

    it('renew (mesmo dono A) → 200 com expiresAt >= o anterior', async () => {
      const uuid = await freshRideUuid();

      const first = await A.acquireLock(uuid, 30);
      expect(first.status).toBe(200);
      const firstExp = toMs(first.body.expiresAt);

      const renew = await A.acquireLock(uuid, 30); // re-aquisição pelo dono = renovação
      expect(renew.status).toBe(200);
      expect(renew.body.serviceId).toBe(A.groupId);
      const renewExp = toMs(renew.body.expiresAt);

      // Real: renovação empurra (ou mantém) a expiração para frente — nunca recua.
      expect(renewExp).toBeGreaterThanOrEqual(firstExp);

      await A.releaseLock(uuid);
    });

    it('conflito: 2º serviço B no mesmo ride → 409 {heldBy: A}', async () => {
      const uuid = await freshRideUuid();

      const acq = await A.acquireLock(uuid, 30);
      expect(acq.status).toBe(200);

      const conflict = await B.acquireLock(uuid, 30);
      // Real: 409 com corpo {rideUuid, heldBy, expiresAt}.
      expect(conflict.status).toBe(409);
      const c = conflict.body as unknown as {
        rideUuid: string;
        heldBy: string;
        expiresAt: string;
      };
      expect(c.heldBy).toBe(A.groupId);
      expect(c.rideUuid).toBe(uuid);
      expect(c.expiresAt).toBeTruthy();

      await A.releaseLock(uuid);
    });

    it('release pelo dono A → 204 (corpo vazio)', async () => {
      const uuid = await freshRideUuid();

      expect((await A.acquireLock(uuid, 30)).status).toBe(200);

      const rel = await A.releaseLock(uuid);
      // Real: 204 No Content.
      expect(rel.status).toBe(204);
    });

    it('release por NÃO-dono → 403 (após A readquirir); detail nomeia o detentor', async () => {
      const uuid = await freshRideUuid();

      // Aguarda o auction_worker fechar o leilão (URLs fictícias → fecha em <100ms,
      // deletando o lock). Só então A readquire para garantir lock estável.
      await waitForAuctionDone(A, uuid);

      // A é o dono atual do lock.
      expect((await A.acquireLock(uuid, 30)).status).toBe(200);

      const rel = await B.releaseLock(uuid);
      // Real: 403 Forbidden, corpo {error, detail, rideUuid:null}.
      // DIVERGÊNCIA vs §7 (que sugere {heldBy}): no DELETE 403 o detentor vem em `detail`
      // (texto pt-BR "... Detentor: 'A'."), NÃO num campo `heldBy`.
      expect(rel.status).toBe(403);
      const e = rel.body as { error?: string; detail?: string };
      expect(e.error).toBe('Forbidden');
      expect(e.detail).toContain(A.groupId); // identidade do dono real aparece no texto

      await A.releaseLock(uuid); // A (o verdadeiro dono) libera de fato
    });

    it('GAP-3: o ttlSeconds pedido determina a janela do expiresAt (30 vs 60)', async () => {
      const uuid = await freshRideUuid();

      // ttl=30
      const before30 = Date.now();
      const r30 = await A.acquireLock(uuid, 30);
      expect(r30.status).toBe(200);
      const win30 = toMs(r30.body.expiresAt) - before30;
      await A.releaseLock(uuid);

      // ttl=60 (mesmo ride, lock liberado)
      const before60 = Date.now();
      const r60 = await A.acquireLock(uuid, 60);
      expect(r60.status).toBe(200);
      const win60 = toMs(r60.body.expiresAt) - before60;
      await A.releaseLock(uuid);

      // Real: a janela cresce ~1:1 com o ttl pedido. Cada janela fica perto do seu ttl
      // (folga de relógio/latência) e a de 60 é claramente maior que a de 30.
      expect(win30).toBeGreaterThan(25_000);
      expect(win30).toBeLessThan(40_000);
      expect(win60).toBeGreaterThan(55_000);
      expect(win60).toBeLessThan(70_000);
      // A diferença das janelas reflete a diferença dos ttls (~30s), provando que
      // pedir 30 ENCURTA o lock vs pedir 60. (Ver gapNotes p/ impacto no /assigned.)
      expect(win60 - win30).toBeGreaterThan(20_000);
    });
  },
);
