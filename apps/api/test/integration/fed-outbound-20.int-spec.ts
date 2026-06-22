import { beforeAll, describe, expect, it } from 'vitest';
import { CoreSession, createSession } from './core-helpers';

/**
 * T-CORE-20 — Delegação de **SAÍDA** (happy path E2E). **Fecha GAP-1, exercita GAP-2/GAP-3.**
 *
 * Cenário (provado firsthand por curl antes de codar — ver spec §10.1):
 *   1. api-a (`group-17`, SEM frota) recebe um pedido de passageiro → overflow →
 *      `DELEGATED_OUT` (`delegatedToService:'core-pending'`) → fila `ride-outbound` →
 *      `CoreClient.requestAuction` → `POST /api/v1/rides` no Core (com `passengerName`,
 *      GAP-1; `auctionTimeoutSeconds:10`).
 *   2. O Core faz *scatter* do leilão. O mock-partner está em MODE=pass (declina) e
 *      api-a não tem motorista (passa), então a api-b (`group-17b`, com motorista
 *      semeado) é a ÚNICA proponente → VENCE (estado `match`, `assignedServiceId=group-17b`).
 *   3. O Core transfere o lock à api-b (TTL **60s** — GAP-3 na imagem combinada) e
 *      chama `/rides/{uuid}/assigned`. A api-b persiste a corrida delegada-de-entrada
 *      e o processor inbound a casa com o motorista (MATCHED). FED-1: ela não dirige
 *      a saga sozinha → o teste SIMULA o motorista (`confirm/start/complete`), RÁPIDO,
 *      dentro da janela do lock. Cada transição local dispara `notifyStatus` ao Core →
 *      o Core avança até `complete`.
 *   4. **GAP-2 (o foco desta task):** o `processOutboundRide` da api-a faz polling de
 *      `GET /rides/{uuid}/status` (janela ~60s, env `CORE_STATUS_POLL_ATTEMPTS=40`):
 *      grava o vencedor real (`delegatedToService` deixa de ser `core-pending` e vira
 *      `group-17b`, evento `ride_outbound_assigned`) e sincroniza o desfecho terminal
 *      (`complete` → evento `ride_outbound_completed`, mantém `DELEGATED_OUT`).
 *   5. Asserções: Core em `complete` com `assignedServiceId=group-17b`; `/audit` mostra
 *      a cadeia causal ENTRE serviços (group-17 cria → group-17b dirige) ordenada por
 *      `logicalTimestamp`; e a api-a (originadora) reflete o vencedor + a conclusão.
 *
 * CORRELAÇÃO (firsthand): no caminho de SAÍDA o id LOCAL da api-a NÃO é o `rideUuid`
 * do Core (api-a cria a corrida local e só depois o Core cunha o uuid). O `GET /rides`
 * do Core é paginado `{total,limit,offset,rides:[{rideUuid,state,assignedServiceId,...}]}`
 * e NÃO ecoa `passengerId`. Então correlacionamos por **diff de snapshot**: tiramos o
 * conjunto de `rideUuid` (originServiceId=group-17) ANTES de originar e pegamos o uuid
 * NOVO depois. O id local da api-b (vencedora) === `rideUuid` (upsert por PK).
 *
 * Guards: pula limpo (verde) se o Core estiver fora (`CORE_UP!=1`), se o mock-partner
 * não estiver em MODE=pass, ou se o Core estiver poluído (> limiar de scatter). NÃO falha.
 *
 * Pré-requisito de ambiente: Core ENXUTO + api-a/api-b da imagem combinada com os fixes
 * (ridefleet-api-fixed:int) registradas como group-17 / group-17b. Ver header do overlay
 * infra/compose/docker-compose.integration.yml e spec §10.
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
/** api-a = ORIGINADOR sem frota (SERVICE_ID=group-17). */
const API_A_URL = process.env.API_A_BASE_URL ?? 'http://localhost:3200';
/** api-b = VENCEDOR-CONDUTOR (SERVICE_ID=group-17b). */
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
/** Mock-partner: precisa estar em MODE=pass p/ a api-b ser a única proponente e vencer. */
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

const ORIGINATOR_GROUP_ID = 'group-17';
const WINNER_GROUP_ID = 'group-17b';
/** Grupo observador (só para LER o Core — getStatus/proposals/audit exigem X-API-Key). */
const OBS_GROUP_ID = 'fed-obs-20';
/** Limiar de saturação do scatter (ENV-3): acima disso o leilão não fecha de forma confiável. */
const MAX_GROUPS_FOR_FEDERATION = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type FetchResult<T> = { status: number; body: T };

/** GET/POST/DELETE JSON em uma das nossas instâncias, tolerando corpo vazio (204). */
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

const apiA = <T = unknown>(method: string, path: string, body?: unknown) =>
  httpJson<T>(API_A_URL, method, path, body);
const apiB = <T = unknown>(method: string, path: string, body?: unknown) =>
  httpJson<T>(API_B_URL, method, path, body);

type LocalRide = {
  id: string;
  passengerId: string;
  status: string;
  delegatedToService: string | null;
  delegatedFromService: string | null;
  assignedDriverId: string | null;
};

type LocalEvent = {
  event: string;
  serviceOrigin: string;
  logicalTimestamp: string | null;
};

/** Lê o `mode` reportado pelo mock-partner (precondição: deve ser 'pass'). */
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

/** Semeia um motorista AVAILABLE na api-b → ela passa a propor no leilão e vence. */
async function seedDriverB(): Promise<string> {
  const { status, body } = await apiB<{ id: string }>('POST', '/api/drivers', {
    name: 'Motorista B (T-CORE-20)',
    vehiclePlate: 'OUT2B20',
  });
  expect([200, 201]).toContain(status);
  expect(body?.id).toBeTruthy();
  return body.id;
}

async function removeDriverB(id: string): Promise<void> {
  await apiB('DELETE', `/api/drivers/${id}`);
}

/** Quantos grupos o Core conhece agora (precondição ENV-3: scatter satura com Core poluído). */
async function coreGroupCount(session: CoreSession): Promise<number> {
  const res = await fetch(`${CORE_BASE_URL}/api/v1/groups`, {
    headers: { 'X-API-Key': session.apiKey },
  });
  if (!res.ok) return -1;
  const groups = (await res.json()) as unknown[];
  return Array.isArray(groups) ? groups.length : -1;
}

/** Conjunto atual de `rideUuid` originados por group-17 (lista paginada do Core). */
async function coreOutboundRideUuids(
  session: CoreSession,
): Promise<Set<string>> {
  const res = await fetch(
    `${CORE_BASE_URL}/api/v1/rides?originServiceId=${ORIGINATOR_GROUP_ID}&limit=50`,
    { headers: { 'X-API-Key': session.apiKey } },
  );
  if (!res.ok) return new Set();
  const body = (await res.json()) as { rides?: Array<{ rideUuid?: string }> };
  const rides = Array.isArray(body?.rides) ? body.rides : [];
  return new Set(rides.map((r) => r.rideUuid).filter((u): u is string => !!u));
}

/** Poll até aparecer um `rideUuid` (originServiceId=group-17) que NÃO estava no snapshot. */
async function pollNewOutboundRideUuid(
  session: CoreSession,
  before: Set<string>,
  maxTries = 25,
  intervalMs = 1000,
): Promise<string | null> {
  for (let i = 0; i < maxTries; i++) {
    const now = await coreOutboundRideUuids(session);
    for (const u of now) if (!before.has(u)) return u;
    await sleep(intervalMs);
  }
  return null;
}

/** Poll do estado da corrida no Core até `predicate(state)` ou esgotar. */
async function pollCoreState(
  session: CoreSession,
  rideUuid: string,
  predicate: (state: string) => boolean,
  maxTries = 30,
  intervalMs = 500,
): Promise<{ state: string; assignedServiceId: string | null }> {
  let last = { state: 'unknown', assignedServiceId: null as string | null };
  for (let i = 0; i < maxTries; i++) {
    const { body } = await session.getStatus(rideUuid);
    last = { state: body.state, assignedServiceId: body.assignedServiceId };
    if (predicate(body.state)) return last;
    await sleep(intervalMs);
  }
  return last;
}

/** Poll de uma corrida local (api-a ou api-b) até `predicate(ride)` ou esgotar. */
async function pollLocalRide(
  base: string,
  rideId: string,
  predicate: (r: LocalRide) => boolean,
  maxTries = 40,
  intervalMs = 750,
): Promise<LocalRide | null> {
  let last: LocalRide | null = null;
  for (let i = 0; i < maxTries; i++) {
    const { status, body } = await httpJson<LocalRide>(
      base,
      'GET',
      `/api/rides/${rideId}`,
    );
    if (status === 200) {
      last = body;
      if (predicate(body)) return body;
    }
    await sleep(intervalMs);
  }
  return last;
}

/** Poll dos eventos locais de uma corrida até conter todos os `events` esperados. */
async function pollLocalEventsContain(
  base: string,
  rideId: string,
  wanted: string[],
  maxTries = 40,
  intervalMs = 750,
): Promise<Set<string>> {
  let seen = new Set<string>();
  for (let i = 0; i < maxTries; i++) {
    const { status, body } = await httpJson<LocalEvent[]>(
      base,
      'GET',
      `/api/rides/${rideId}/events`,
    );
    if (status === 200 && Array.isArray(body)) {
      seen = new Set(body.map((e) => e.event));
      if (wanted.every((w) => seen.has(w))) return seen;
    }
    await sleep(intervalMs);
  }
  return seen;
}

describe.skipIf(!RUN)(
  'T-CORE-20 · delegação de SAÍDA (happy path E2E) — fecha GAP-1, exercita GAP-2/3',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('api-a (sem frota) delega → group-17b vence e dirige → api-a captura o vencedor (GAP-2) e o desfecho; /audit cruza os dois serviços', async () => {
      if (mode !== 'pass') {
        console.warn(
          `[T-CORE-20] PULADO: mock-partner mode='${mode}' (esperado 'pass' p/ a api-b ` +
            `ser a única proponente e vencer determinísticamente). Suba o overlay com ` +
            `MOCK_MODE=pass. Precondição de ambiente.`,
        );
        return;
      }

      // Sessão observadora só para LER o Core (não é o originador — api-a origina via
      // sua própria API de passageiro). Re-registro idempotente (não polui).
      const obs = await createSession({
        groupId: OBS_GROUP_ID,
        groupName: 'Fed Observer 20',
        serviceUrl: `http://${OBS_GROUP_ID}:9999`,
        contactEmail: `${OBS_GROUP_ID}@ufv.br`,
      });

      const groupCount = await coreGroupCount(obs);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-20] PULADO: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `O scatter do leilão satura com grupos mortos (ENV-3). Recrie o Core ENXUTO ` +
            `(ciclo de vida do Core + re-subir o overlay) e rode SÓ este arquivo. ` +
            `Precondição de ambiente.`,
        );
        return;
      }

      // Snapshot dos uuids de saída ANTES de originar (correlação por diff).
      const before = await coreOutboundRideUuids(obs);

      // Sem ele a api-b passa o leilão → não vence. (api-a NÃO tem motorista de propósito.)
      const driverId = await seedDriverB();
      try {
        // 1) Origina na api-a → sem frota → overflow → DELEGATED_OUT (core-pending).
        const pax = await apiA<{ id: string }>('POST', '/api/passengers', {
          name: 'Pax Outbound 20',
        });
        expect([200, 201]).toContain(pax.status);
        const passengerId = pax.body.id;
        expect(passengerId).toBeTruthy();

        const created = await apiA<LocalRide>('POST', '/api/rides', {
          passengerId,
          origin: {
            label: 'Patos de Minas - Centro',
            lat: -18.5789,
            lng: -46.5181,
          },
          destination: {
            label: 'Patos de Minas - Bairro',
            lat: -18.5912,
            lng: -46.5076,
          },
        });
        expect([200, 201]).toContain(created.status);
        const localId = created.body.id;
        expect(localId).toBeTruthy();
        // Estado imediato: delegada de saída, ainda sem vencedor (placeholder).
        expect(created.body.status).toBe('DELEGATED_OUT');
        expect(created.body.delegatedToService).toBe('core-pending');

        // 2) O processor de saída chama requestAuction → o Core cunha o rideUuid.
        const rideUuid = await pollNewOutboundRideUuid(obs, before);
        expect(rideUuid).toBeTruthy();

        // 3) Leilão fecha → api-b VENCE (Core enxuto fecha rápido; auctionTimeoutSeconds=10).
        const matched = await pollCoreState(
          obs,
          rideUuid!,
          (s) => s === 'match' || s === 'cancelled' || s === 'compensating',
          40,
        );
        expect(matched.state).toBe('match');
        expect(matched.assignedServiceId).toBe(WINNER_GROUP_ID);

        const { body: proposals } = await obs.getProposals(rideUuid!);
        expect(proposals.status).toBe('closed');
        expect(proposals.winner).toBe(WINNER_GROUP_ID);
        // api-b venceu por MÉRITO (propôs e foi `accepted`), não por ser a última de pé:
        // afirmamos a presença da proposta dela no leilão (firsthand: accepted, price25/eta300).
        const proposalList = (proposals.proposals ?? []) as Array<{
          groupId: string;
          status: string;
        }>;
        const bProposal = proposalList.find(
          (p) => p.groupId === WINNER_GROUP_ID,
        );
        expect(bProposal).toBeTruthy();
        expect(bProposal!.status).toBe('accepted');

        // 4) Correlação direta na api-b (id local === rideUuid). O inbound a leva a
        //    MATCHED (motorista semeado). delegatedFromService = originador (group-17).
        const localB = await pollLocalRide(
          API_B_URL,
          rideUuid!,
          (r) => r.status === 'MATCHED' || r.status === 'CONFIRMED',
        );
        expect(localB).not.toBeNull();
        expect(localB!.id).toBe(rideUuid);
        expect(localB!.delegatedFromService).toBe(ORIGINATOR_GROUP_ID);
        expect(localB!.assignedDriverId).toBeTruthy();
        // Correlação FORTE: a corrida que cruzou a federação é a DESTE passageiro
        // (passengerId propagado api-a → Core → api-b), não um uuid qualquer do snapshot.
        expect(localB!.passengerId).toBe(passengerId);

        // 5) Dirige a saga na api-b, RÁPIDO (lock 60s GAP-3; janela de polling da api-a
        //    ~60s). Cada transição dispara notifyStatus → o Core avança.
        const confirm = await apiB<LocalRide>(
          'POST',
          `/api/rides/${rideUuid}/confirm`,
        );
        expect([200, 201]).toContain(confirm.status);
        expect(confirm.body.status).toBe('CONFIRMED');
        const start = await apiB<LocalRide>(
          'POST',
          `/api/rides/${rideUuid}/start`,
        );
        expect([200, 201]).toContain(start.status);
        expect(start.body.status).toBe('IN_TRANSIT');
        const complete = await apiB<LocalRide>(
          'POST',
          `/api/rides/${rideUuid}/complete`,
        );
        expect([200, 201]).toContain(complete.status);
        expect(complete.body.status).toBe('COMPLETED');

        // 6) O Core reflete a conclusão: terminal `complete`, vencedor preservado.
        const finalState = await pollCoreState(
          obs,
          rideUuid!,
          (s) => s === 'complete',
          20,
          500,
        );
        expect(finalState.state).toBe('complete');
        expect(finalState.assignedServiceId).toBe(WINNER_GROUP_ID);

        // 7) **GAP-2 — o originador (api-a) descobre o desfecho.** O polling de /status
        //    troca `core-pending` pelo vencedor REAL e sincroniza o terminal.
        const aFinal = await pollLocalRide(
          API_A_URL,
          localId,
          (r) => r.delegatedToService === WINNER_GROUP_ID,
        );
        expect(aFinal).not.toBeNull();
        expect(aFinal!.delegatedToService).toBe(WINNER_GROUP_ID); // saiu de 'core-pending'
        expect(aFinal!.status).toBe('DELEGATED_OUT'); // custódia do Core (ride-state.ts)

        // Eventos da api-a: vencedor capturado + conclusão sincronizada (GAP-2 ponta-a-ponta).
        const aEvents = await pollLocalEventsContain(API_A_URL, localId, [
          'ride_outbound_assigned',
          'ride_outbound_completed',
        ]);
        expect(aEvents.has('ride_outbound_assigned')).toBe(true);
        expect(aEvents.has('ride_outbound_completed')).toBe(true);

        // 8) /audit — cadeia causal ENTRE serviços, ordenada por logicalTimestamp.
        const { body: audit } = await obs.getAudit(rideUuid!);
        expect(Array.isArray(audit.events)).toBe(true);
        const events = audit.events;
        expect(events.length).toBeGreaterThanOrEqual(4);

        const tss = events.map((e) => Number(e.logicalTimestamp));
        for (let i = 1; i < tss.length; i++) {
          expect(tss[i]).toBeGreaterThanOrEqual(tss[i - 1]);
        }

        const services = new Set(events.map((e) => e.serviceId));
        expect(services.has(ORIGINATOR_GROUP_ID)).toBe(true); // group-17 criou
        expect(services.has(WINNER_GROUP_ID)).toBe(true); // group-17b dirigiu

        const created_ev = events.find(
          (e) =>
            e.eventType === 'ride_created' &&
            e.serviceId === ORIGINATOR_GROUP_ID,
        );
        expect(created_ev).toBeTruthy();
        const winnerEvents = events.filter(
          (e) => e.serviceId === WINNER_GROUP_ID,
        );
        expect(winnerEvents.length).toBeGreaterThanOrEqual(1);
        const firstWinnerTs = Math.min(
          ...winnerEvents.map((e) => Number(e.logicalTimestamp)),
        );
        // happened-before: a criação na origem precede causalmente os eventos do vencedor.
        expect(Number(created_ev!.logicalTimestamp)).toBeLessThan(
          firstWinnerTs,
        );

        const winnerTransitions = events.filter(
          (e) =>
            e.serviceId === WINNER_GROUP_ID &&
            e.eventType === 'state_transition',
        );
        expect(winnerTransitions.length).toBeGreaterThanOrEqual(3);
      } finally {
        await removeDriverB(driverId);
      }
    }, 120000); // auction (10s) + saga + janela de polling da api-a (~60s) — folgado.
  },
);
