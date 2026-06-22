import { beforeAll, describe, expect, it } from 'vitest';
import {
  CoreSession,
  createSession,
  DESTINATION,
  ORIGIN,
  uniqueId,
} from './core-helpers';

/**
 * T-CORE-22 — Determinismo do leilão (seleção de vencedor). **REQ 3.**
 *
 * Prova o critério de seleção do Core: **menor-preço → (empate) menor-ETA →
 * (empate) ordem lexicográfica de `groupId`**. Cada RUN exercita UMA combinação;
 * o orquestrador recria o Core ENXUTO e reconfigura o mock-partner (PRICE/ETA/
 * MODE/GROUP_ID) ENTRE combinações (ver spec §7/§10). Core fresh por leilão
 * elimina carry-over de breaker/lock-expirado (o vencedor que não dirige a saga
 * deixa o lock expirar; em Core fresh isso nunca contamina o próximo caso).
 *
 * EXPERIMENTO CONTROLADO (anti-confound de `responseTimeMs`): como group-17b e o
 * mock são ambos containers locais (latências parecidas), provar o desempate por
 * ETA/groupId num único leilão é confundível com "venceu por ser mais rápido".
 * Por isso o orquestrador roda PARES-ESPELHO que mantêm a topologia e invertem só
 * o campo decisivo — o vencedor VIRA com o campo, não com a latência:
 *   - preço:   PRICE=10 (mock vence) ↔ PRICE=30 (group-17b vence)
 *   - ETA:     PRICE=25/ETA=100 (mock vence) ↔ PRICE=25/ETA=500 (group-17b vence)
 *   - groupId: PRICE=25/ETA=300, mock='mock-partner' (group-17b vence) ↔
 *              mesmo preço/ETA, MOCK_GROUP_ID='aaa-mock-partner' (mock vence,
 *              pois 'aaa-…' < 'group-17b'). A virada com a ordem lexicográfica,
 *              topologia constante, descarta `responseTime` como explicação.
 *
 * PROPONENTES num Core enxuto (group-17b + mock + originador):
 *   - **group-17b** (api-b, motorista semeado) → proposta FIXA `price=25 / eta=300` (GAP-5; âncora).
 *   - **mock-partner** (MODE=accept) → `price=MOCK_PRICE / eta=MOCK_ETA` (levers do caso).
 *   - originador (`CoreSession fed-auction-22-orig`) é **EXCLUÍDO do próprio leilão** (firsthand §10.1).
 *
 * ASSERÇÕES (afirmam o REAL do Core, não a premissa da spec):
 *   - **contest real**: ≥2 propostas `accepted` é a DEFINIÇÃO do teste, não um
 *     skip — < 2 vira FALHA dura (mock que não propôs, driver não semeado, etc.).
 *   - **REGRA**: recomputa o vencedor a partir das propostas REAIS `accepted`
 *     (min price → min eta → min groupId) e exige `=== proposals.winner` do Core.
 *   - **NOMEADO (obrigatório)**: `AUCTION_EXPECT` (o orquestrador declara o vencedor
 *     do caso) deve estar setado e bater com `proposals.winner` — sob-especificar a
 *     run FALHA alto, não passa oco. As viradas dos pares-espelho (nível de
 *     orquestração, verificadas firsthand) é que descartam o confound de latência.
 *
 * Guards (pula limpo, NÃO falha) — só precondições de AMBIENTE: Core fora
 *   (`CORE_UP!=1`); mock fora de `accept`; Core poluído (> limiar de scatter, ENV-3).
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
/** api-b = proponente fixo (price=25/eta=300) com motorista semeado. */
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
/** Mock-partner: precisa estar em MODE=accept p/ haver uma disputa de 2 proponentes. */
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

/** group id da api-b (proponente fixo / âncora GAP-5). */
const API_B_GROUP_ID = 'group-17b';
/** group id do originador (estável, re-registro idempotente; excluído do leilão). */
const ORIGIN_GROUP_ID = 'fed-auction-22-orig';
/** Limiar de saturação do scatter (ENV-3). */
const MAX_GROUPS_FOR_FEDERATION = 8;

/** Vencedor nomeado esperado pelo orquestrador p/ este caso (OBRIGATÓRIO ao rodar live). */
const AUCTION_EXPECT = process.env.AUCTION_EXPECT ?? null;
/** Rótulo do caso (só para logs). */
const AUCTION_CASE = process.env.AUCTION_CASE ?? '(sem rótulo)';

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

/** Proposta como o Core a expõe em /proposals (firsthand §6). */
type Proposal = {
  groupId: string;
  serviceUrl?: string;
  status: 'passed' | 'accepted' | 'error' | string;
  estimatedEta: number | string | null;
  estimatedPrice: number | string | null;
  logicalTimestamp?: number;
  responseTimeMs?: number;
};

/** Lê o `mode` reportado pelo mock-partner (precondição: deve ser 'accept'). */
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

/** Semeia um motorista AVAILABLE na api-b → ela propõe (200, eta=300/price=25). */
async function seedDriverB(): Promise<string> {
  const { status, body } = await apiB<{ id: string }>('POST', '/api/drivers', {
    name: 'Motorista B (T-CORE-22)',
    vehiclePlate: 'AUC2B22',
  });
  expect([200, 201]).toContain(status);
  expect(body?.id).toBeTruthy();
  return body.id;
}

async function removeDriverB(id: string): Promise<void> {
  await apiB('DELETE', `/api/drivers/${id}`);
}

async function coreGroupCount(session: CoreSession): Promise<number> {
  const res = await fetch(`${CORE_BASE_URL}/api/v1/groups`, {
    headers: { 'X-API-Key': session.apiKey },
  });
  if (!res.ok) return -1;
  const groups = (await res.json()) as unknown[];
  return Array.isArray(groups) ? groups.length : -1;
}

/** Poll do estado da corrida no Core até `predicate(state)` ou esgotar. */
async function pollCoreState(
  session: CoreSession,
  rideUuid: string,
  predicate: (state: string) => boolean,
  maxTries = 40,
  intervalMs = 500,
): Promise<string> {
  let last = 'unknown';
  for (let i = 0; i < maxTries; i++) {
    const { body } = await session.getStatus(rideUuid);
    last = body.state;
    if (predicate(body.state)) return last;
    await sleep(intervalMs);
  }
  return last;
}

/** Lê /proposals após a resolução do leilão, aguardando `closed` + `winner` (curto). */
async function readClosedProposals(
  session: CoreSession,
  rideUuid: string,
  maxTries = 12,
  intervalMs = 500,
): Promise<{ status: string; winner: string | null; proposals: Proposal[] }> {
  let last = {
    status: 'unknown',
    winner: null as string | null,
    proposals: [] as Proposal[],
  };
  for (let i = 0; i < maxTries; i++) {
    const { body } = await session.getProposals(rideUuid);
    last = {
      status: body.status,
      winner: body.winner,
      proposals: (body.proposals ?? []) as Proposal[],
    };
    if (body.status === 'closed' && body.winner) return last;
    await sleep(intervalMs);
  }
  return last;
}

/**
 * Vencedor previsto pela REGRA do Core, computado a partir das propostas REAIS
 * `accepted`: menor `estimatedPrice` → (empate) menor `estimatedEta` → (empate)
 * menor `groupId` lexicográfico. Lança se uma proposta aceita tiver preço/ETA
 * não-finito (payload degenerado não pode ser ordenado por 0/NaN — M1).
 */
function expectedWinnerByRule(proposals: Proposal[]): string | null {
  const accepted = proposals.filter((p) => p.status === 'accepted');
  if (accepted.length === 0) return null;
  for (const p of accepted) {
    const price = Number(p.estimatedPrice);
    const eta = Number(p.estimatedEta);
    if (!Number.isFinite(price) || !Number.isFinite(eta)) {
      throw new Error(
        `proposta aceita com preço/ETA não-finito: ${p.groupId} ` +
          `price=${p.estimatedPrice} eta=${p.estimatedEta}`,
      );
    }
  }
  const sorted = [...accepted].sort((a, b) => {
    const pa = Number(a.estimatedPrice);
    const pb = Number(b.estimatedPrice);
    if (pa !== pb) return pa - pb;
    const ea = Number(a.estimatedEta);
    const eb = Number(b.estimatedEta);
    if (ea !== eb) return ea - eb;
    return a.groupId < b.groupId ? -1 : a.groupId > b.groupId ? 1 : 0;
  });
  return sorted[0].groupId;
}

describe.skipIf(!RUN)(
  'T-CORE-22 · determinismo do leilão (seleção de vencedor) — REQ 3',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it(`seleção do Core segue preço→ETA→groupId [caso=${AUCTION_CASE}, esperado=${AUCTION_EXPECT ?? '(NÃO SETADO!)'}]`, async () => {
      // ── Precondições de AMBIENTE (pulam limpo; não são falha do produto) ──────
      if (mode !== 'accept') {
        console.warn(
          `[T-CORE-22] PULADO: mock-partner mode='${mode}' (esperado 'accept' p/ existir ` +
            `disputa entre group-17b e mock-partner). Suba o overlay com ` +
            `MOCK_MODE=accept MOCK_PRICE=<n> MOCK_ETA=<n>. Precondição de ambiente.`,
        );
        return;
      }

      const session = await createSession({
        groupId: ORIGIN_GROUP_ID,
        groupName: 'Fed Auction 22 Origin',
        serviceUrl: `http://${ORIGIN_GROUP_ID}:9999`,
        contactEmail: `${ORIGIN_GROUP_ID}@ufv.br`,
      });

      const groupCount = await coreGroupCount(session);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-22] PULADO: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `O scatter do leilão satura com grupos mortos (ENV-3). Recrie o Core ENXUTO e ` +
            `rode SÓ este arquivo. Precondição de ambiente.`,
        );
        return;
      }

      // ── O orquestrador DEVE declarar o vencedor do caso. Sub-especificar = FALHA
      //    (não passar oco no cross-check da regra) — finding H2 do review adversarial.
      expect(
        AUCTION_EXPECT,
        'AUCTION_EXPECT não setado: o orquestrador deve declarar o vencedor esperado do caso ' +
          '(ex.: AUCTION_EXPECT=mock-partner). Rodar sem ele não prova o desempate.',
      ).toBeTruthy();

      // Sem motorista a api-b passa o leilão → não há disputa. Semeia 1 AVAILABLE.
      const driverId = await seedDriverB();
      try {
        const created = await session.createRide({
          passengerId: uniqueId('pax-auc22'),
          passengerName: 'Pax Auction 22',
          origin: ORIGIN,
          destination: DESTINATION,
          auctionTimeoutSeconds: 10,
        });
        expect([200, 201, 202]).toContain(created.status);
        const rideUuid = created.body.rideUuid;
        expect(rideUuid).toBeTruthy();

        // Espera a RESOLUÇÃO do leilão; só então lemos /proposals (winner finalizado — M2).
        const state = await pollCoreState(
          session,
          rideUuid,
          (s) => s === 'match' || s === 'cancelled' || s === 'compensating',
          40,
        );
        const proposalsRes = await readClosedProposals(session, rideUuid);
        const proposals = proposalsRes.proposals;
        const accepted = proposals.filter((p) => p.status === 'accepted');
        const acceptedSummary = accepted
          .map(
            (p) =>
              `${p.groupId}(price=${p.estimatedPrice},eta=${p.estimatedEta},rt=${p.responseTimeMs}ms)`,
          )
          .join(', ');
        console.warn(
          `[T-CORE-22] caso=${AUCTION_CASE} state=${state} winner=${proposalsRes.winner} | accepted: ${acceptedSummary}`,
        );

        // CONTEST REAL: ≥2 aceitas é a DEFINIÇÃO do teste (não um skip) — finding H3.
        expect(
          accepted.length,
          `caso=${AUCTION_CASE}: esperado ≥2 propostas aceitas (group-17b + mock-partner) ` +
            `p/ haver desempate a provar; obtidas: [${acceptedSummary}]. ` +
            `Verifique driver semeado na api-b e MODE=accept.`,
        ).toBeGreaterThanOrEqual(2);

        // Houve VENCEDOR (match), não cancelamento.
        expect(state).toBe('match');
        expect(proposalsRes.status).toBe('closed');
        expect(proposalsRes.winner).toBeTruthy();

        // group-17b participou com a proposta fixa âncora (GAP-5: price=25/eta=300).
        const bProposal = accepted.find((p) => p.groupId === API_B_GROUP_ID);
        expect(bProposal).toBeTruthy();
        expect(Number(bProposal!.estimatedPrice)).toBe(25);
        expect(Number(bProposal!.estimatedEta)).toBe(300);

        // (a) REGRA: vencedor do Core == previsto pela regra sobre as propostas REAIS.
        const ruleWinner = expectedWinnerByRule(proposals);
        expect(ruleWinner).toBeTruthy();
        expect(proposalsRes.winner).toBe(ruleWinner);

        // (b) NOMEADO (autoridade): bate com o vencedor declarado pelo orquestrador.
        expect(proposalsRes.winner).toBe(AUCTION_EXPECT);
      } finally {
        await removeDriverB(driverId);
      }
    }, 90000); // auction (10s) + polling — folgado.
  },
);
