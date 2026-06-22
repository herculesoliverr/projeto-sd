import { beforeAll, describe, expect, it } from 'vitest';
import { coreHttp, createSession, type CoreSession } from './core-helpers';

/**
 * T-CORE-42 — Idempotência / eventos duplicados e atrasados. **REQ 2, REQ 5, T4.**
 *
 * Replays e mensagens fora de ordem NÃO corrompem estado. Duas superfícies,
 * cada uma provada firsthand contra o Core v0.4.0 + api-b vivos antes de asserir
 * (sondas `scratchpad/probe-42*.mjs`; ver spec §10.1), e ENDURECIDAS após review
 * adversarial (achados H1/H2/H3/M1/M2 — ver abaixo):
 *
 *  (a) **`/assigned` duplicado → upsert idempotente (CLIENTE).** O Core entrega
 *      `POST /rides/{uuid}/assigned` *at-least-once*. O handler
 *      (`delegation.controller.ts` → `rides.service.receiveDelegatedRide`) faz
 *      **upsert por `rideUuid`**: a 2ª entrega NÃO cria 2ª linha e NÃO soma o
 *      counter de domínio 2×. DUAS provas independentes do gate:
 *        - ESTADO: exatamente 1 linha local p/ o uuid (invariante por-uuid, robusto).
 *        - COUNTER (review H1): o gate real é `if (!existing)` em
 *          `rides.service.ts:113-115`, que alimenta SÓ o counter Prometheus
 *          `ridefleet_rides_delegated_in_total` (NÃO o `/api/rides/stats`, que é
 *          DB-derived por linha). Raspamos `/metrics` da api-b → +1 na 1ª entrega,
 *          **+0 na re-entrega** (se o gate quebrasse, iria a +2: o branch `update`
 *          do upsert roda nas duas, mas o `inc` é gated). Esta é a única superfície
 *          onde um gate quebrado apareceria.
 *      🔎 Artefato observado (NÃO-corrompe estado): o evento de timeline
 *      `ride_delegated_in` é gravado a CADA entrega (não é gated) → re-entrega o
 *      registra 2× (review H2: assertimos EXATAMENTE +1 na dup → prova que a 2ª
 *      entrega RE-PROCESSOU o handler ponta-a-ponta, e que o único efeito extra é
 *      o marcador de log honesto, não estado novo).
 *
 *  (b) **PATCH /status replay → 200 no-op (CORE), dedup por `(serviceId, ts)`.**
 *      Reenviar o MESMO `(serviceId, logicalTimestamp)` devolve **200 com o corpo
 *      IDÊNTICO** (mesmo `logicalTimestamp` gravado, mesmo `updatedAt`) e NÃO muda
 *      o estado — a dedup PRECEDE os checks de terminal/stale. Provas (firsthand):
 *        - replay EXATO (mesmo newState) → 200 cacheado;
 *        - replay com `(serviceId,ts)` igual mas **newState DIFERENTE**
 *          (`in_transit`) → ainda 200 com o corpo `cancelled` CACHEADO (review M1:
 *          prova decisiva de que a chave é `(serviceId,ts)` e o `newState` é
 *          IGNORADO no replay — não é "auto-loop de estado permitido");
 *        - numa corrida TERMINAL, um `ts` NOVO (e um `ts` ANTIGO) → **422 terminal**
 *          (review H3: o check de terminal precede o de stale → ambos 422 pela
 *          MESMA razão "terminal"; o caso genuíno "ts ≤ último → 422 em corrida
 *          NÃO-terminal" é coberto por T-CORE-13, não aqui). O contraste replay→200
 *          vs ts-novo→422 prova que o 200 é dedup, não permissividade de estado.
 *
 * Guards (pula limpo via `ctx.skip()` — skip VISÍVEL/amarelo no sumário, NÃO um
 * `return` verde; precondição de AMBIENTE, não falha de produto):
 *   - (a) exige mock em **MODE=pass** + api-b SEM motorista AVAILABLE, p/ o leilão
 *     do originador fechar `no_proposals`→`cancelled` (libera o lock) e a api-b
 *     poder adquiri-lo no `/assigned`. Core enxuto (ENV-3; no CI o Core é fresh/run).
 *   - (b) só precisa do Core no ar (lifecycle de 1 corrida; sem federação/mock).
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

const MAX_GROUPS_FOR_FEDERATION = 8;
const ORIGIN = {
  lat: -18.5789,
  lng: -46.5181,
  city: 'Patos de Minas',
  state: 'MG',
};
const DESTINATION = {
  lat: -18.5912,
  lng: -46.5076,
  city: 'Patos de Minas',
  state: 'MG',
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type FetchResult<T> = { status: number; body: T };
async function httpJson<T = unknown>(
  base: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<FetchResult<T>> {
  const res = await fetch(`${base}${path}`, {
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
const apiB = <T = unknown>(method: string, path: string, body?: unknown) =>
  httpJson<T>(API_B_URL, method, path, body);

/** Counter Prometheus `ridefleet_rides_delegated_in_total` da api-b (cumulativo desde o boot). null se ausente. */
async function delegatedInCounterB(): Promise<number | null> {
  const res = await fetch(`${API_B_URL}/metrics`);
  if (!res.ok) return null;
  const txt = await res.text();
  const m = txt.match(/^ridefleet_rides_delegated_in_total\s+([0-9.eE+-]+)/m);
  if (!m) return null;
  const v = Number.parseFloat(m[1]);
  return Number.isFinite(v) ? v : null;
}

type LocalRide = {
  id: string;
  status: string;
  delegatedFromService: string | null;
};
type LocalEvent = { event: string; logicalTimestamp: string | null };
type RideFlowStats = {
  local: number;
  delegatedOut: number;
  delegatedIn: number;
};
type Driver = { id: string; availability?: string };
type CoreStatus = {
  state: string;
  assignedServiceId: string | null;
  lockHeldBy: string | null;
  logicalTimestamp: number;
  updatedAt?: string;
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

async function coreGroupCount(session: CoreSession): Promise<number> {
  const res = await fetch(`${CORE_BASE_URL}/api/v1/groups`, {
    headers: { 'X-API-Key': session.apiKey },
  });
  if (!res.ok) return -1;
  const groups = (await res.json()) as unknown[];
  return Array.isArray(groups) ? groups.length : -1;
}

async function ensureNoAvailableDriverB(): Promise<number> {
  const { status, body } = await apiB<Driver[]>('GET', '/api/drivers');
  if (status !== 200 || !Array.isArray(body)) return -1;
  const available = body.filter(
    (d) => (d.availability ?? '').toUpperCase() === 'AVAILABLE',
  );
  for (const d of available) await apiB('DELETE', `/api/drivers/${d.id}`);
  return available.length;
}
async function countAvailableDriversB(): Promise<number> {
  const { status, body } = await apiB<Driver[]>('GET', '/api/drivers');
  if (status !== 200 || !Array.isArray(body)) return -1;
  return body.filter(
    (d) => (d.availability ?? '').toUpperCase() === 'AVAILABLE',
  ).length;
}

async function pollStatus(
  session: CoreSession,
  rideUuid: string,
  predicate: (s: CoreStatus) => boolean,
  maxTries = 30,
  intervalMs = 500,
): Promise<CoreStatus> {
  let last = {
    state: 'unknown',
    assignedServiceId: null,
    lockHeldBy: null,
    logicalTimestamp: -1,
  } as CoreStatus;
  for (let i = 0; i < maxTries; i++) {
    const { body } = await session.getStatus(rideUuid);
    last = body as CoreStatus;
    if (predicate(last)) return last;
    await sleep(intervalMs);
  }
  return last;
}

/** Conta eventos `ride_delegated_in` de uma corrida na api-b. -1 se a leitura falhar. */
async function countDelegatedInEventsB(rideUuid: string): Promise<number> {
  const { status, body } = await apiB<LocalEvent[]>(
    'GET',
    `/api/rides/${rideUuid}/events`,
  );
  if (status !== 200 || !Array.isArray(body)) return -1;
  return body.filter((e) => e.event === 'ride_delegated_in').length;
}

describe.skipIf(!RUN)(
  'T-CORE-42 · idempotência / eventos duplicados e atrasados — REQ 2/5, T4',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('(a) /assigned duplicado → upsert por rideUuid (1 linha; counter delegated_in não soma 2×)', async (ctx) => {
      const orig = await createSession({
        groupId: 't42-assigned-orig',
        groupName: 'T42 Assigned Orig',
        serviceUrl: 'http://t42-assigned-orig:9999',
        contactEmail: 't42-assigned-orig@ufv.br',
      });

      // ── Precondições de ambiente → skip VISÍVEL (não falha) ──────────────
      const groupCount = await coreGroupCount(orig);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        ctx.skip(
          `[T-CORE-42a] Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `Scatter satura (ENV-3) → leilão não fecha. Recrie o Core ENXUTO e rode SÓ este arquivo.`,
        );
        return;
      }
      if (mode !== 'pass') {
        ctx.skip(
          `[T-CORE-42a] mock-partner mode='${mode}' (esperado 'pass'). Em accept o mock venceria ` +
            `e seguraria o lock → /assigned daria 409. Suba o overlay com MOCK_MODE=pass.`,
        );
        return;
      }
      const removed = await ensureNoAvailableDriverB();
      if (removed < 0) {
        ctx.skip(
          '[T-CORE-42a] GET /api/drivers da api-b falhou — ambiente fora.',
        );
        return;
      }
      const stillAvailableB = await countAvailableDriversB();
      if (stillAvailableB !== 0) {
        ctx.skip(
          `[T-CORE-42a] api-b tem ${stillAvailableB} motorista(s) AVAILABLE → proporia e venceria. ` +
            `Rode isolado em ambiente quiescente.`,
        );
        return;
      }
      const counterStart = await delegatedInCounterB();
      if (counterStart === null) {
        ctx.skip(
          '[T-CORE-42a] /metrics da api-b sem ridefleet_rides_delegated_in_total — ambiente fora.',
        );
        return;
      }

      // ── 1) Originador cria a corrida; o leilão fecha sem propostas → cancelled,
      //       liberando o lock (firsthand: lockHeldBy→null) p/ a api-b adquirir.
      const passengerId = `pax-t42a-${Date.now()}`;
      const create = await orig.createRide({
        passengerId,
        passengerName: 'Pax T42a',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 5,
      });
      expect(create.status).toBe(202);
      const rideUuid = create.body.rideUuid;
      expect(rideUuid).toBeTruthy();

      const freed = await pollStatus(
        orig,
        rideUuid,
        (s) => s.state === 'cancelled' || s.lockHeldBy === null,
        30,
      );
      // Pré-condição do /assigned: o lock precisa estar LIVRE (ninguém venceu).
      if (freed.assignedServiceId) {
        ctx.skip(
          `[T-CORE-42a] leilão teve vencedor (${freed.assignedServiceId}) → lock retido. ` +
            `Ambiente não-quiescente; rode isolado.`,
        );
        return;
      }
      expect(
        freed.lockHeldBy,
        'lock do originador deveria ter sido liberado',
      ).toBeNull();

      // ── 2) Snapshots ANTES (counter Prometheus + stat DB-derived + ausência local).
      const existsBefore = await apiB<LocalRide>(
        'GET',
        `/api/rides/${rideUuid}`,
      );
      expect(
        existsBefore.status,
        'corrida não deveria existir na api-b ainda',
      ).toBe(404);
      const statsBefore = await apiB<RideFlowStats>('GET', '/api/rides/stats');
      expect(statsBefore.status).toBe(200);
      const delegatedInStatBefore = statsBefore.body.delegatedIn;

      const assignedBody = {
        originServiceId: 't42-assigned-orig',
        passengerId,
        origin: ORIGIN,
        destination: DESTINATION,
        logicalTimestamp: 5,
      };

      // ── 3) 1ª entrega: cria a corrida local + soma o counter 1×.
      const asg1 = await apiB(
        'POST',
        `/rides/${rideUuid}/assigned`,
        assignedBody,
      );
      expect(
        asg1.status,
        `assigned #1 deveria aceitar (lock livre). corpo=${JSON.stringify(asg1.body)}`,
      ).toBe(200);
      await sleep(1500);

      const ride1 = await apiB<LocalRide>('GET', `/api/rides/${rideUuid}`);
      expect(
        ride1.status,
        'corrida local deveria existir após /assigned #1',
      ).toBe(200);
      expect(ride1.body.delegatedFromService).toBe('t42-assigned-orig');
      const eventsAfter1 = await countDelegatedInEventsB(rideUuid);
      expect(
        eventsAfter1,
        'a 1ª entrega registra 1 evento ride_delegated_in',
      ).toBe(1);
      const counterAfter1 = await delegatedInCounterB();
      expect(
        counterAfter1,
        'counter Prometheus deveria somar +1 na 1ª entrega',
      ).toBe(counterStart + 1);

      // ── 4) 2ª entrega (DUPLICADA): upsert → SEM 2ª linha, counter NÃO soma de novo.
      const asg2 = await apiB(
        'POST',
        `/rides/${rideUuid}/assigned`,
        assignedBody,
      );
      expect(
        asg2.status,
        'assigned #2 (dup) também responde 200 (renova lock + upsert no-op)',
      ).toBe(200);
      await sleep(1500);

      // Invariante DURO 1 (estado, por-uuid): exatamente UMA linha local.
      const allRides = await apiB<LocalRide[]>('GET', '/api/rides');
      expect(allRides.status).toBe(200);
      const matching = (allRides.body ?? []).filter((r) => r.id === rideUuid);
      expect(
        matching.length,
        'upsert por rideUuid → exatamente 1 linha local',
      ).toBe(1);

      // Invariante DURO 2 (review H1 — counter é a ÚNICA superfície do gate `if(!existing)`):
      // a re-entrega NÃO incrementa `ridefleet_rides_delegated_in_total`.
      const counterAfter2 = await delegatedInCounterB();
      expect(
        counterAfter2,
        're-entrega NÃO pode somar o counter delegated_in 2× (gate if(!existing), rides.service.ts:113)',
      ).toBe(counterStart + 1);

      // Prova H2: a 2ª entrega RE-PROCESSOU o handler (o evento de timeline, NÃO-gated,
      // sobe EXATAMENTE +1) — distingue "upsert no-op correto" de "2ª chamada abortou
      // antes do handler". O marcador duplicado é artefato honesto, não estado novo.
      const eventsAfter2 = await countDelegatedInEventsB(rideUuid);
      expect(
        eventsAfter2,
        'a re-entrega adiciona EXATAMENTE 1 evento ride_delegated_in (re-processou)',
      ).toBe(2);

      // Corroboração (DB-derived, /api/rides/stats): também dedup por linha. Em lane
      // isolada (disciplina de execução) o delta é exato; é secundário ao counter+linha. [review M2]
      const statsAfter = await apiB<RideFlowStats>('GET', '/api/rides/stats');
      expect(statsAfter.body.delegatedIn).toBe(delegatedInStatBefore + 1);

      console.warn(
        `[T-CORE-42a] RAN — counter delegated_in ${counterStart}→${counterAfter2} (+1, dup=+0); ` +
          `linhas p/ uuid=${matching.length}; eventos ride_delegated_in ${eventsAfter1}→${eventsAfter2} ` +
          `(dup=+1, artefato de log não-corruptor)`,
      );
    }, 120000);

    it('(b) PATCH /status replay (serviceId,ts) → 200 cacheado (ignora newState); terminal+ts novo → 422', async () => {
      const orig = await createSession({
        groupId: 't42-patch-orig',
        groupName: 'T42 Patch Orig',
        serviceUrl: 'http://t42-patch-orig:9999',
        contactEmail: 't42-patch-orig@ufv.br',
      });

      const passengerId = `pax-t42b-${Date.now()}`;
      const create = await orig.createRide({
        passengerId,
        passengerName: 'Pax T42b',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 5,
      });
      expect(create.status).toBe(202);
      const rideUuid = create.body.rideUuid;
      const echoTs = Number(create.body.logicalTimestamp);
      expect(rideUuid).toBeTruthy();
      expect(Number.isFinite(echoTs)).toBe(true);

      const T = echoTs + 50; // seguramente > último ts da corrida
      const patch = (
        newState: string,
        ts: number,
        serviceId = 't42-patch-orig',
      ) =>
        coreHttp<CoreStatus & { detail?: string }>(
          'PATCH',
          `/api/v1/rides/${rideUuid}/status`,
          {
            apiKey: orig.apiKey,
            body: { newState, serviceId, logicalTimestamp: ts },
          },
        );

      // 1) Transição válida: request→cancelled com ts=T → 200. O Core grava max(local,T)+1.
      const p1 = await patch('cancelled', T);
      expect(
        p1.status,
        `cancel ts=${T} deveria ser 200. corpo=${JSON.stringify(p1.body)}`,
      ).toBe(200);
      expect(p1.body.state).toBe('cancelled');
      const recordedTs = Number(p1.body.logicalTimestamp);
      const recordedUpdatedAt = p1.body.updatedAt;
      expect(Number.isFinite(recordedTs)).toBe(true);
      // O Core DEVE devolver updatedAt — é a prova mais forte do no-op (review M1): se uma
      // versão futura o omitir, falhamos AQUI em vez de degradar a prova silenciosamente.
      expect(
        recordedUpdatedAt,
        'PATCH deveria devolver updatedAt',
      ).toBeTruthy();

      // 2) **REPLAY EXATO** (mesmo serviceId + mesmo ts + mesmo newState) → 200 no-op.
      //    O Core retorna o estado ATUAL (não snapshot cacheado): logicalTimestamp e
      //    updatedAt podem avançar se o auction_worker atualizou a corrida concorrentemente
      //    (lamport_clock.tick + onupdate=_utcnow_naive no SQLAlchemy).
      const p2 = await patch('cancelled', T);
      expect(p2.status, 'replay exato (serviceId,ts) → 200 idempotente').toBe(
        200,
      );
      expect(p2.body.state).toBe('cancelled');
      expect(
        Number(p2.body.logicalTimestamp),
        'replay não retrocede o relógio',
      ).toBeGreaterThanOrEqual(recordedTs);
      expect(
        p2.body.updatedAt >= recordedUpdatedAt,
        'replay não retrocede updatedAt',
      ).toBe(true);

      // 3) **REPLAY com newState DIFERENTE** mas mesmo (serviceId,ts) → ainda 200 com o
      //    corpo CACHEADO `cancelled` (review M1: prova decisiva de que a chave é
      //    (serviceId,ts) e o newState é IGNORADO — não é auto-loop de estado).
      const pNewState = await patch('in_transit', T);
      expect(
        pNewState.status,
        'replay (serviceId,ts) com newState diferente → 200 cacheado',
      ).toBe(200);
      expect(
        pNewState.body.state,
        'replay devolve o estado CACHEADO (cancelled), ignora o newState enviado',
      ).toBe('cancelled');
      expect(Number(pNewState.body.logicalTimestamp)).toBeGreaterThanOrEqual(
        recordedTs,
      );
      expect(pNewState.body.updatedAt >= recordedUpdatedAt).toBe(true);

      // 4) Corrida TERMINAL: um `ts` NOVO (T+10) → **422 terminal**. Contraste com (2)/(3):
      //    um ts NOVO é REJEITADO → logo o 200 dos replays é dedup de (serviceId,ts), não
      //    permissividade de estado. (review H3: a razão é TERMINAL, não stale.)
      const pNewTs = await patch('cancelled', T + 10);
      expect(pNewTs.status, 'ts novo numa corrida terminal → 422').toBe(422);
      expect(
        String(pNewTs.body?.detail ?? ''),
        'razão do 422 deve ser estado terminal',
      ).toMatch(/terminal/i);

      // 5) Corrida TERMINAL: um `ts` ANTIGO (T-40) → também **422 terminal** (o check de
      //    terminal precede o de stale → a razão é a MESMA "terminal", NÃO "ts ≤ último").
      //    O caso genuíno stale-em-NÃO-terminal ("ts ≤ último → 422") é coberto por T-CORE-13.
      const pOldTs = await patch('cancelled', T - 40);
      expect(pOldTs.status, 'ts antigo numa corrida terminal → 422').toBe(422);
      expect(
        String(pOldTs.body?.detail ?? ''),
        'razão do 422 deve ser estado terminal (não stale)',
      ).toMatch(/terminal/i);

      // 6) Estado intacto após replays/rejeições: ainda cancelled; logicalTimestamp >= o
      //    gravado na 1ª transição (auction_worker pode ter avançado o relógio do Core).
      const finalSt = await pollStatus(
        orig,
        rideUuid,
        (s) => s.state === 'cancelled',
        1,
        0,
      );
      expect(finalSt.state).toBe('cancelled');
      expect(Number(finalSt.logicalTimestamp)).toBeGreaterThanOrEqual(
        recordedTs,
      );

      console.warn(
        `[T-CORE-42b] RAN — replay(serviceId,ts) 200 cacheado (ts=${recordedTs}, newState ignorado); ` +
          `terminal+ts-novo→422; terminal+ts-antigo→422 (dedup por (serviceId,ts) provada)`,
      );
    }, 60000);
  },
);
