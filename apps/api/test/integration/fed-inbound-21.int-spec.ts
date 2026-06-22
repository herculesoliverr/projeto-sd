import { beforeAll, describe, expect, it } from 'vitest';
import {
  CoreSession,
  createSession,
  DESTINATION,
  ORIGIN,
  uniqueId,
} from './core-helpers';

/**
 * T-CORE-21 — Delegação de **ENTRADA** (happy path E2E).
 *
 * Cenário (provado firsthand por curl antes de codar):
 *   1. Um originador estável (`fed-origin-a`) cria uma corrida no Core.
 *   2. O Core faz *scatter* do leilão; o mock-partner está em MODE=pass (declina),
 *      então a NOSSA 2ª instância (api-b, `group-17b`, com motorista semeado) é a
 *      ÚNICA proponente → VENCE.
 *   3. O Core transfere o lock à api-b e chama o callback `/rides/{uuid}/assigned`.
 *      A api-b adquire o lock + persiste a corrida delegada-de-entrada — mas NÃO
 *      dirige a saga sozinha (achado FED-1). O lock tem TTL 30s (GAP-3 não está
 *      corrigido na imagem viva).
 *   4. O teste SIMULA o motorista dirigindo a saga via os endpoints LOCAIS da api-b
 *      (`POST /api/rides/{localId}/confirm|start|complete`), DENTRO da janela do
 *      lock, RÁPIDO. Cada transição local, por a corrida ter `delegatedFromService`,
 *      dispara `coreClient.notifyStatus` → o Core avança `confirm→in_transit→complete`.
 *   5. Asserções: Core chega a `complete` com `assignedServiceId=group-17b`; o
 *      `/audit` mostra a cadeia causal entre serviços (fed-origin-a → core →
 *      group-17b) ordenada por `logicalTimestamp` crescente.
 *
 * CORRELAÇÃO da corrida local (firsthand): a api-b cria a corrida local com
 *   `id === rideUuid` do Core. Em `rides.service.receiveDelegatedRide`,
 *   `rideId = data.rideId || data.rideUuid` e o `prisma.ride.upsert` usa esse id
 *   como PK; o `DelegationController` chama `receiveDelegatedRide({ rideId: rideUuid })`.
 *   Logo `GET http://localhost:3100/api/rides/{coreRideUuid}` retorna a corrida
 *   delegada-de-entrada DIRETAMENTE — não é preciso varrer `GET /api/rides`.
 *
 * Guards: pula limpo (verde) se o Core estiver fora (`CORE_UP!=1`) ou se o
 * mock-partner não estiver em MODE=pass (precondição de ambiente — NÃO falha).
 *
 * IDs ESTÁVEIS: `fed-origin-a` é re-registrado idempotente para NÃO poluir o Core
 * (poluição satura o scatter — ENV-3). `passengerId` é único por run (só dados de
 * corrida, não cria grupos).
 */
const RUN = process.env.CORE_UP === '1';

/** Base dos endpoints da api-b (host → container). Callbacks na raiz; recursos sob /api. */
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
/** Mock-partner: precisa estar em MODE=pass p/ a api-b ser a única proponente e vencer. */
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';
/** group id do originador estável (re-registro idempotente; NÃO usar uniqueGroupId — ENV-3). */
const ORIGIN_GROUP_ID = 'fed-origin-a';
/** group id da api-b (SERVICE_ID), o vencedor esperado do leilão. */
const WINNER_GROUP_ID = 'group-17b';

type FetchResult<T> = { status: number; body: T };

/** GET/POST/DELETE JSON na api-b, tolerando corpo vazio (204). */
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

/** Semeia um motorista AVAILABLE na api-b → ela passa a propor no leilão (200, eta=300/price=25). */
async function seedDriverB(): Promise<string> {
  const { status, body } = await apiB<{ id: string }>('POST', '/api/drivers', {
    name: 'Motorista B',
    vehiclePlate: 'FED1B23',
  });
  expect([200, 201]).toContain(status);
  expect(body?.id).toBeTruthy();
  return body.id;
}

/** Remove o motorista semeado (cleanup — não deixa lixo que altere outros leilões). */
async function removeDriverB(id: string): Promise<void> {
  await apiB('DELETE', `/api/drivers/${id}`);
}

/**
 * Quantos grupos o Core conhece agora. PRECONDIÇÃO de ambiente (ENV-3): o scatter
 * do leilão satura com Core poluído (~40 grupos mortos travam a coleta — provado
 * firsthand: leilão fica `open`/0 propostas e nem fecha, OU a proposta real da
 * api-b é starved e o leilão fecha `no_proposals`→`cancelled`). A federação exige
 * Core ENXUTO (≤~5 grupos). Acima disso, o E2E pula (não falha) com mensagem clara.
 */
async function coreGroupCount(session: CoreSession): Promise<number> {
  const base = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
  const res = await fetch(`${base}/api/v1/groups`, {
    headers: { 'X-API-Key': session.apiKey },
  });
  if (!res.ok) return -1;
  const groups = (await res.json()) as unknown[];
  return Array.isArray(groups) ? groups.length : -1;
}

/** Limiar de saturação do scatter (ENV-3): acima disso o leilão não fecha de forma confiável. */
const MAX_GROUPS_FOR_FEDERATION = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll do estado da corrida no Core até `predicate(state)` ou esgotar `maxTries`. */
async function pollCoreState(
  session: CoreSession,
  rideUuid: string,
  predicate: (state: string) => boolean,
  maxTries = 20,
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

/** Poll da corrida local na api-b (id === rideUuid) até `predicate(status)` ou esgotar. */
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
  'T-CORE-21 · delegação de ENTRADA (happy path E2E)',
  () => {
    // Precondição de ambiente: mock-partner em MODE=pass (declina) → api-b é a única
    // proponente e VENCE. Se não estiver, pulamos com mensagem clara (não falhamos).
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('fed-origin-a origina → group-17b vence → api-b dirige a saga → Core chega a complete; /audit mostra a cadeia causal', async () => {
      if (mode !== 'pass') {
        // Precondição não satisfeita: o mock poderia também propor (ou estar fora),
        // tornando o vencedor não-determinístico. Documenta e pula (verde).
        console.warn(
          `[T-CORE-21] PULADO: mock-partner mode='${mode}' (esperado 'pass' p/ a api-b ` +
            `ser a única proponente e vencer). Suba o mock em MODE=pass: ` +
            `infra/compose/docker-compose.integration.yml. Precondição de ambiente.`,
        );
        return;
      }

      // 1) Originador estável (re-registro idempotente — NÃO polui o Core).
      const session = await createSession({
        groupId: ORIGIN_GROUP_ID,
        groupName: 'Fed Origin A',
        serviceUrl: `http://${ORIGIN_GROUP_ID}:8080`,
        contactEmail: `${ORIGIN_GROUP_ID}@ufv.br`,
      });

      // PRECONDIÇÃO de ambiente (ENV-3): Core ENXUTO. Com Core poluído (~40 grupos
      // mortos) o scatter satura e o leilão não fecha de forma confiável (provado
      // firsthand). NÃO falhamos — pulamos com mensagem clara (igual ao guard do
      // mock mode). O caminho feliz já foi provado com Core enxuto (3 grupos).
      const groupCount = await coreGroupCount(session);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-21] PULADO: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `O scatter do leilão satura com grupos mortos (ENV-3) → leilão não fecha. ` +
            `Recrie o Core ENXUTO (ciclo de vida do Core: down -v && up + re-subir o overlay) ` +
            `e rode SÓ este arquivo (vitest filter 'fed-inbound-21', NÃO a suíte inteira — ` +
            `as suítes de contrato usam uniqueGroupId e poluem o Core). Precondição de ambiente.`,
        );
        return;
      }

      // 2) Semeia motorista na api-b (sem ele, a api-b passa o leilão → não vence).
      const driverId = await seedDriverB();
      let rideUuid: string | undefined;
      try {
        // 3) Cria a corrida no Core a partir de fed-origin-a (auction timeout curto).
        const passengerId = uniqueId('pax-fed21');
        const created = await session.createRide({
          passengerId,
          passengerName: 'Pax Fed Inbound 21',
          origin: ORIGIN,
          destination: DESTINATION,
          auctionTimeoutSeconds: 8,
        });
        expect([200, 201, 202]).toContain(created.status);
        rideUuid = created.body.rideUuid;
        expect(rideUuid).toBeTruthy();

        // 4) Poll até `match` — o Core enxuto fecha o leilão em <1s (provado).
        const matched = await pollCoreState(
          session,
          rideUuid,
          (s) => s === 'match' || s === 'cancelled' || s === 'compensating',
        );
        // A api-b VENCEU: estado `match` e vencedor `group-17b`.
        expect(matched.state).toBe('match');
        expect(matched.assignedServiceId).toBe(WINNER_GROUP_ID);

        // 4b) Confirma o vencedor pelas propostas (api-b accepted; mock passed).
        const { body: proposals } = await session.getProposals(rideUuid);
        expect(proposals.status).toBe('closed');
        expect(proposals.winner).toBe(WINNER_GROUP_ID);

        // 5) Correlação DIRETA: a corrida local na api-b tem id === rideUuid do Core.
        //    Ela é criada em REQUESTED e o processor inbound a leva a MATCHED (driver
        //    semeado). Esperamos MATCHED p/ poder confirmar (estado local exigido).
        const localMatched = await pollLocalRide(
          rideUuid,
          (s) => s === 'MATCHED' || s === 'CONFIRMED',
        );
        expect(localMatched).not.toBeNull();
        expect(localMatched!.id).toBe(rideUuid); // PK local == rideUuid (correlação)
        expect(localMatched!.delegatedFromService).toBe(ORIGIN_GROUP_ID);
        expect(localMatched!.assignedDriverId).toBeTruthy();
        expect(localMatched!.status).toBe('MATCHED');

        // 6) Dirige a saga via endpoints LOCAIS da api-b, RÁPIDO (janela do lock 30s,
        //    GAP-3 não corrigido na imagem viva). Cada transição local dispara
        //    `notifyStatus` ao Core (a corrida tem `delegatedFromService`).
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

        // 7) O Core reflete a conclusão: estado terminal `complete`, vencedor preservado.
        const finalState = await pollCoreState(
          session,
          rideUuid,
          (s) => s === 'complete',
          10,
          400,
        );
        expect(finalState.state).toBe('complete');
        expect(finalState.assignedServiceId).toBe(WINNER_GROUP_ID);

        // 8) /audit — cadeia causal ENTRE serviços, ordenada por logicalTimestamp.
        const { body: audit } = await session.getAudit(rideUuid);
        expect(Array.isArray(audit.events)).toBe(true);
        const events = audit.events;
        expect(events.length).toBeGreaterThanOrEqual(4);

        // Ordenação causal: logicalTimestamp NÃO-decrescente (Lamport entre serviços).
        const tss = events.map((e) => Number(e.logicalTimestamp));
        for (let i = 1; i < tss.length; i++) {
          expect(tss[i]).toBeGreaterThanOrEqual(tss[i - 1]);
        }

        // A cadeia cruza os dois serviços: criação por fed-origin-a, depois eventos
        // do vencedor group-17b — e o evento de origem PRECEDE os do vencedor.
        const services = new Set(events.map((e) => e.serviceId));
        expect(services.has(ORIGIN_GROUP_ID)).toBe(true);
        expect(services.has(WINNER_GROUP_ID)).toBe(true);

        const created_ev = events.find(
          (e) =>
            e.eventType === 'ride_created' && e.serviceId === ORIGIN_GROUP_ID,
        );
        expect(created_ev).toBeTruthy();
        const winnerEvents = events.filter(
          (e) => e.serviceId === WINNER_GROUP_ID,
        );
        expect(winnerEvents.length).toBeGreaterThanOrEqual(1);
        // happened-before: a criação (origem) precede causalmente os eventos do vencedor.
        const firstWinnerTs = Math.min(
          ...winnerEvents.map((e) => Number(e.logicalTimestamp)),
        );
        expect(Number(created_ev!.logicalTimestamp)).toBeLessThan(
          firstWinnerTs,
        );

        // O Core registra >=3 transições de estado do vencedor (confirm/in_transit/complete).
        const winnerTransitions = events.filter(
          (e) =>
            e.serviceId === WINNER_GROUP_ID &&
            e.eventType === 'state_transition',
        );
        expect(winnerTransitions.length).toBeGreaterThanOrEqual(3);
      } finally {
        // 9) Cleanup: remove o motorista semeado (não vaza estado p/ outros leilões).
        await removeDriverB(driverId);
      }
    }, 28000); // dentro do testTimeout (30s) e da janela do lock (30s, GAP-3): agir rápido.
  },
);
