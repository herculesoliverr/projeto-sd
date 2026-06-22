import { beforeAll, describe, expect, it } from 'vitest';
import {
  CoreSession,
  createSession,
  DESTINATION,
  ORIGIN,
  uniqueId,
} from './core-helpers';

/**
 * T-CORE-31 — Saga + compensação por EXPIRAÇÃO DE LOCK. **REQ 2, T4.**
 *
 * Objetivo (spec §7): "vencedor cai após match → lock_monitor detecta → compensa →
 * re-leilão exclui o faltoso → outro parceiro conclui."
 *
 * ── Caracterização firsthand do Core v0.4.0 (sonda antes de codar; ver spec §10.1) ──
 * Topologia (Core enxuto): originador (`CoreSession`, EXCLUÍDO do próprio leilão) +
 *   - **mock-partner** em **MODE=crash-after-win** (price=20 < 25 → VENCE o 1º leilão; em
 *     `/assigned` responde 200 mas NÃO dirige a saga → o lock dele EXPIRA).
 *   - **group-17b** (api-b, motorista semeado, price=25) → perde o 1º leilão, mas é o
 *     proponente do RE-leilão e VENCE quando o mock é excluído.
 *
 * FLUXO REAL (firsthand, /audit): `ride_created`(orig) → `auction_closed`(core) →
 *   `lock_acquired`(mock) → **`lock_expired`(mock)** → `state_transition`(core,
 *   →compensating) → `auction_closed`(core, RE-leilão) → `lock_acquired`(group-17b)×2 →
 *   `state_transition`(group-17b)×3 (confirm/in_transit/complete) → Core **`complete`**.
 *   O lock do vencedor tem TTL **60s** (Core) → a expiração+detecção (monitor a cada 5s)
 *   leva ~60-65s; o re-leilão e a conclusão vêm logo depois. Teste ~70s.
 *
 * ── Premissas da spec CORRIGIDAS ao real (ver §10.1) ──
 *  - O **`compensation_triggered` NÃO está no `/audit`** — é evento de RabbitMQ
 *    (broker `ridefleet.compensations`), não de auditoria. A evidência de compensação no
 *    `/audit` é **`lock_expired` (pelo grupo faltoso)** + o RE-`auction_closed` + a troca
 *    de vencedor. Asserimos isso, NÃO `compensation_triggered`.
 *  - O estado **`compensating` é TRANSIENTE** (o Core caminha rápido p/ o re-leilão) →
 *    asserimos o DESFECHO (vencedor muda mock→group-17b; `complete`), não o intermediário.
 *
 * Saga-driving (FED-1): a api-b NÃO auto-dirige a corrida delegada-de-entrada; o teste
 *   SIMULA o motorista via `POST /api/rides/{rideUuid}/confirm|start|complete` (a corrida
 *   local tem `id === rideUuid`), DENTRO da janela do lock (60s, imagem com fix GAP-3).
 *
 * Guards (pula limpo): Core fora (`CORE_UP!=1`); mock fora de `crash-after-win`; Core
 *   poluído (> limiar de scatter).
 *
 * Pré-requisito de ambiente: Core ENXUTO + api-b (driver semeável) + mock em
 *   **MODE=crash-after-win** com PRICE < 25 (default 20). Suba:
 *   MOCK_MODE=crash-after-win docker compose -f infra/compose/docker-compose.integration.yml up -d --force-recreate mock-partner
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

const ORIGIN_GROUP_ID = 'fed-compensation-31-orig';
const FAULTY_GROUP = 'mock-partner'; // vence o 1º leilão e crasha
const RECOVERY_WINNER = 'group-17b'; // vence o re-leilão e conclui
const MAX_GROUPS_FOR_FEDERATION = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type FetchResult<T> = { status: number; body: T };
async function apiB<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<FetchResult<T>> {
  const res = await fetch(`${API_B_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return { status: res.status, body: parsed as T };
}

type LocalRide = {
  id: string;
  status: string;
  delegatedFromService: string | null;
  assignedDriverId: string | null;
};

async function mockMode(): Promise<string | null> {
  try {
    const res = await fetch(`${MOCK_URL}/health`);
    if (!res.ok) return null;
    const body = (await res.json()) as { mode?: string };
    return body?.mode ?? null;
  } catch {
    return null;
  }
}

async function seedDriverB(): Promise<string> {
  const { status, body } = await apiB<{ id: string }>('POST', '/api/drivers', {
    name: 'Motorista B (T-CORE-31)',
    vehiclePlate: 'COMP3B31',
  });
  expect([200, 201]).toContain(status);
  expect(body?.id).toBeTruthy();
  return body.id;
}
async function removeDriverB(id: string): Promise<void> {
  await apiB('DELETE', `/api/drivers/${id}`);
}

/** Conta motoristas AVAILABLE na api-b (precondição: ≥1 p/ vencer o re-leilão). -1 se falhar. */
async function countAvailableDriversB(): Promise<number> {
  const { status, body } = await apiB<Array<{ availability?: string }>>(
    'GET',
    '/api/drivers',
  );
  if (status !== 200 || !Array.isArray(body)) return -1;
  return body.filter(
    (d) => (d.availability ?? '').toUpperCase() === 'AVAILABLE',
  ).length;
}

async function coreGroupCount(session: CoreSession): Promise<number> {
  const res = await fetch(`${CORE_BASE_URL}/api/v1/groups`, {
    headers: { 'X-API-Key': session.apiKey },
  });
  if (!res.ok) return -1;
  const groups = (await res.json()) as unknown[];
  return Array.isArray(groups) ? groups.length : -1;
}

/** Poll do estado/vencedor da corrida no Core até `predicate(state, assigned)` ou esgotar. */
async function pollCore(
  session: CoreSession,
  rideUuid: string,
  predicate: (state: string, assigned: string | null) => boolean,
  maxTries: number,
  intervalMs: number,
): Promise<{ state: string; assignedServiceId: string | null }> {
  let last = { state: 'unknown', assignedServiceId: null as string | null };
  for (let i = 0; i < maxTries; i++) {
    const { body } = await session.getStatus(rideUuid);
    last = { state: body.state, assignedServiceId: body.assignedServiceId };
    if (predicate(body.state, body.assignedServiceId)) return last;
    await sleep(intervalMs);
  }
  return last;
}

async function pollLocalRide(
  rideUuid: string,
  predicate: (status: string) => boolean,
  maxTries = 20,
  intervalMs = 500,
): Promise<LocalRide | null> {
  let last: LocalRide | null = null;
  for (let i = 0; i < maxTries; i++) {
    const { status, body } = await apiB<LocalRide>(
      'GET',
      `/api/rides/${rideUuid}`,
    );
    if (status === 200) {
      last = body;
      if (predicate(body.status)) return body;
    }
    await sleep(intervalMs);
  }
  return last;
}

describe.skipIf(!RUN)(
  'T-CORE-31 · saga + compensação por lock expirado — REQ 2/T4',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('mock vence → crasha → lock expira → Core compensa → re-leilão exclui o mock → api-b conclui', async () => {
      if (mode !== 'crash-after-win') {
        console.warn(
          `[T-CORE-31] PULADO: mock-partner mode='${mode}' (esperado 'crash-after-win'). Suba o overlay ` +
            `com MOCK_MODE=crash-after-win (PRICE default 20 < 25 da api-b → mock vence o 1º leilão). ` +
            `Precondição de ambiente.`,
        );
        return;
      }

      const session = await createSession({
        groupId: ORIGIN_GROUP_ID,
        groupName: 'Fed Compensation 31 Origin',
        serviceUrl: `http://${ORIGIN_GROUP_ID}:9999`,
        contactEmail: `${ORIGIN_GROUP_ID}@ufv.br`,
      });

      const groupCount = await coreGroupCount(session);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-31] PULADO: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `Scatter satura (ENV-3). Recrie o Core ENXUTO e rode SÓ este arquivo. Precondição de ambiente.`,
        );
        return;
      }

      const driverId = await seedDriverB();
      try {
        // PRECONDIÇÃO (review M1): a api-b PRECISA de ≥1 motorista AVAILABLE para vencer o
        // RE-leilão (ela participa de DOIS leilões com este driver: perde o 1º p/ o mock,
        // deve vencer o 2º). Se perder o 1º consumisse o driver, o re-leilão cancelaria.
        const availB = await countAvailableDriversB();
        expect(
          availB,
          'api-b sem motorista AVAILABLE → não venceria o re-leilão',
        ).toBeGreaterThanOrEqual(1);

        // 1) Origina; auction curto. O mock (price 20) vence o 1º leilão sobre a api-b (25).
        const created = await session.createRide({
          passengerId: uniqueId('pax-comp31'),
          passengerName: 'Pax Compensation 31',
          origin: ORIGIN,
          destination: DESTINATION,
          auctionTimeoutSeconds: 5,
        });
        expect([200, 201, 202]).toContain(created.status);
        const rideUuid = created.body.rideUuid;
        expect(rideUuid).toBeTruthy();

        // 2) 1º match: o FALTOSO (mock) vence. (Se a api-b vencesse aqui, o cenário de
        //    crash não se exercita — falha dura com mensagem clara.)
        const first = await pollCore(
          session,
          rideUuid,
          (s) => s === 'match' || s === 'cancelled',
          30,
          500,
        );
        expect(first.state).toBe('match');
        expect(
          first.assignedServiceId,
          `1º vencedor=${first.assignedServiceId} (esperado ${FAULTY_GROUP}); o mock precisa vencer ` +
            `e crashar. Verifique MOCK_PRICE < 25.`,
        ).toBe(FAULTY_GROUP);
        console.warn(
          `[T-CORE-31] 1º match: vencedor=${first.assignedServiceId} (faltoso, vai crashar)`,
        );

        // 3) O mock não dirige → o lock (TTL 60s) EXPIRA → lock_monitor compensa →
        //    re-leilão EXCLUINDO o mock → a api-b vence. (Estado `compensating` é
        //    transiente; asserimos o DESFECHO: vencedor muda p/ group-17b.) ~60-70s.
        // Predicate ESTRITO (review H3/H4/M2): só aceita "atribuído à api-b E em `match`"
        // (lock transferido, pronto p/ dirigir) ou `cancelled` (falha → early-fail claro).
        // NÃO aceitamos `complete` aqui: dirigir a saga sobre estado terminal daria 409/422.
        const recovered = await pollCore(
          session,
          rideUuid,
          (s, asg) =>
            (asg === RECOVERY_WINNER && s === 'match') || s === 'cancelled',
          80, // 80 × 1000ms = 80s (lock expira ~60s + re-leilão)
          1000,
        );
        expect(
          recovered.assignedServiceId,
          `após a expiração do lock do mock, esperava re-atribuição a ${RECOVERY_WINNER} ` +
            `(estado=${recovered.state}). 'cancelled' indicaria re-leilão sem proponente válido.`,
        ).toBe(RECOVERY_WINNER);
        expect(recovered.state).toBe('match');
        console.warn(
          `[T-CORE-31] compensado: re-vencedor=${recovered.assignedServiceId} (estado=${recovered.state})`,
        );

        // Folga do lock antes de dirigir a saga (review H3): o lock da api-b é re-adquirido
        // no /assigned com TTL 60s. Medimos a folga e avisamos se estiver apertada (FED-1:
        // pausas longas deixam o lock expirar → re-compensação). Não falha por timing.
        const afterRec = await session.getStatus(rideUuid);
        const slackMs = afterRec.body.lockExpiresAt
          ? Date.parse(`${afterRec.body.lockExpiresAt}Z`) - Date.now()
          : null;
        if (slackMs !== null && Number.isFinite(slackMs)) {
          console.warn(
            `[T-CORE-31] folga do lock p/ dirigir a saga: ${Math.round(slackMs / 1000)}s`,
          );
          if (slackMs < 15000)
            console.warn(
              '[T-CORE-31] ATENÇÃO: folga de lock baixa (<15s) — saga-driving pode estourar a janela.',
            );
        }

        // 4) Dirige a saga da api-b (id local === rideUuid), DENTRO da janela do lock.
        const localMatched = await pollLocalRide(
          rideUuid,
          (s) => s === 'MATCHED' || s === 'CONFIRMED',
        );
        expect(
          localMatched,
          'api-b não criou a corrida local delegada-de-entrada',
        ).not.toBeNull();
        expect(localMatched!.id).toBe(rideUuid);
        expect(localMatched!.assignedDriverId).toBeTruthy();

        for (const step of ['confirm', 'start', 'complete'] as const) {
          const r = await apiB<LocalRide>(
            'POST',
            `/api/rides/${rideUuid}/${step}`,
          );
          expect([200, 201]).toContain(r.status);
        }

        // 5) O Core chega a `complete` com a api-b como vencedora final.
        const finalState = await pollCore(
          session,
          rideUuid,
          (s) => s === 'complete',
          20,
          500,
        );
        expect(finalState.state).toBe('complete');
        expect(finalState.assignedServiceId).toBe(RECOVERY_WINNER);

        // 6) /audit: a compensação é evidenciada por `lock_expired` DO GRUPO FALTOSO,
        //    seguido da re-atribuição+saga da api-b. (NÃO há `compensation_triggered` no
        //    /audit — é evento de RabbitMQ; ver §10.1.) Ordenação causal por logicalTimestamp.
        const { body: audit } = await session.getAudit(rideUuid);
        expect(Array.isArray(audit.events)).toBe(true);
        const events = audit.events;

        // Ordenação causal: logicalTimestamp NÃO-decrescente (Lamport entre serviços).
        const tss = events.map((e) => Number(e.logicalTimestamp));
        for (let i = 1; i < tss.length; i++)
          expect(tss[i]).toBeGreaterThanOrEqual(tss[i - 1]);

        // lock_expired do grupo FALTOSO (mock) — a falha que dispara a compensação.
        const lockExpired = events.find(
          (e) => e.eventType === 'lock_expired' && e.serviceId === FAULTY_GROUP,
        );
        expect(
          lockExpired,
          '/audit sem lock_expired do grupo faltoso',
        ).toBeTruthy();

        // EXATAMENTE 1 lock_expired (review M4): só o do mock. >1 indicaria que a saga
        // correu contra a janela do lock (re-re-compensação) — mascararia flaky.
        const allExpired = events.filter((e) => e.eventType === 'lock_expired');
        expect(
          allExpired.length,
          `esperava EXATAMENTE 1 lock_expired (só o do mock); ${allExpired.length} indica re-expiração`,
        ).toBe(1);
        expect(allExpired[0].serviceId).toBe(FAULTY_GROUP);

        // EXCLUSÃO do faltoso (review H2): o mock adquiriu o lock UMA vez (venceu o 1º
        // leilão) e NÃO de novo — foi excluído do re-leilão (`excluded_groups` do Core).
        // Se não fosse excluído, com price 20 < 25 venceria o re-leilão também.
        const mockAcquires = events.filter(
          (e) =>
            e.eventType === 'lock_acquired' && e.serviceId === FAULTY_GROUP,
        );
        expect(
          mockAcquires.length,
          `mock adquiriu o lock ${mockAcquires.length}× (esperado 1); >1 = NÃO foi excluído do re-leilão`,
        ).toBe(1);
        const mockAcquired = mockAcquires[0];
        // happened-before: aquisição do mock precede a expiração dele.
        expect(Number(mockAcquired.logicalTimestamp)).toBeLessThan(
          Number(lockExpired!.logicalTimestamp),
        );

        // ELO CAUSAL (review H1): há um RE-leilão (`auction_closed`) APÓS o `lock_expired`
        // → é o que distingue "compensação por lock" de "leilão comum que a api-b venceu".
        const reAuctionClosed = events
          .filter((e) => e.eventType === 'auction_closed')
          .map((e) => Number(e.logicalTimestamp))
          .filter((ts) => ts > Number(lockExpired!.logicalTimestamp));
        expect(
          reAuctionClosed.length,
          'esperava um auction_closed (re-leilão) DEPOIS do lock_expired — o elo causal da compensação',
        ).toBeGreaterThanOrEqual(1);

        // A api-b (recuperação) adquiriu o lock DEPOIS do re-leilão (causalidade completa:
        // lock_expired → re-auction_closed → api-b lock_acquired → saga).
        const bEvents = events.filter((e) => e.serviceId === RECOVERY_WINNER);
        expect(bEvents.length).toBeGreaterThanOrEqual(1);
        const bFirstTs = Math.min(
          ...bEvents.map((e) => Number(e.logicalTimestamp)),
        );
        expect(
          bFirstTs,
          'os eventos da api-b deveriam vir DEPOIS do re-leilão (causalidade da compensação)',
        ).toBeGreaterThan(Math.min(...reAuctionClosed));
        // >=3 transições de estado da api-b (confirm/in_transit/complete).
        const bTransitions = bEvents.filter(
          (e) => e.eventType === 'state_transition',
        );
        expect(bTransitions.length).toBeGreaterThanOrEqual(3);

        console.warn(
          `[T-CORE-31] /audit OK: lock_expired(${FAULTY_GROUP})@ts${lockExpired!.logicalTimestamp} → ` +
            `recuperação por ${RECOVERY_WINNER} (${bTransitions.length} transições). Compensação coerente.`,
        );
      } finally {
        await removeDriverB(driverId);
      }
    }, 150000); // 1º leilão + expiração do lock (~60s) + re-leilão + saga + folga (review M3).
  },
);
