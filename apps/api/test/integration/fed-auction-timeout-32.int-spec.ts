import { beforeAll, describe, expect, it } from 'vitest';
import {
  CoreSession,
  createSession,
  DESTINATION,
  ORIGIN,
  uniqueId,
} from './core-helpers';

/**
 * T-CORE-32 — Leilão sob latência/timeout. **REQ 3, T4.**
 *
 * Objetivo (spec §7): "parceiro lento não trava o leilão; decisão com propostas
 * parciais. mock `MODE=slow` (responde após `auctionDeadline`); A + B rápidos;
 * verificar que a proposta tardia é ignorada e o vencedor sai dos que responderam a
 * tempo."
 *
 * ── Caracterização firsthand do Core v0.4.0 (sonda antes de codar; ver spec §10.1) ──
 * Topologia (Core enxuto): originador (`CoreSession`, EXCLUÍDO do próprio leilão) +
 *   - **group-17b** (api-b, motorista semeado) → proponente RÁPIDO (rt~10ms),
 *     `accepted` price=25/eta=300 (GAP-5).
 *   - **group-17** (api-a, sem frota) → declina rápido (`passed`, rt~38ms).
 *   - **mock-partner** (MODE=slow, SLEEP_MS=15000) → dorme 15s e só então responde 200.
 *
 * RESULTADO REAL (firsthand): o `slow` (15s) ESTOURA o timeout HTTP do scatter do Core
 * (~7s) → a proposta do mock NUNCA chega a tempo → o Core a registra como
 * **`status:"timeout"`** (rt~7005ms), NÃO `accepted`. O leilão FECHA em ~7s (duração <
 * SLEEP_MS — o parceiro lento NÃO arrasta o leilão para os seus 15s) com
 * **winner=group-17b**. Mesmo relendo `/proposals` DEPOIS dos 15s (quando o 200 tardio
 * do mock finalmente chega), o resultado é **idêntico**: mock segue `timeout`, winner
 * segue `group-17b` — a resposta tardia é **descartada** (chegou após o fechamento).
 *
 * ── O que este arquivo prova ──
 *  1. winner = **group-17b** (proponente em-tempo), via seleção REAL do Core.
 *  2. group-17b = `accepted` com responseTimeMs PEQUENO (respondeu dentro da janela).
 *  3. mock-partner = `timeout` (NÃO `accepted`) — proposta tardia ignorada.
 *  4. duração do leilão < SLEEP_MS do mock → o parceiro lento não TRAVA/arrasta o leilão.
 *  5. **descartada de fato:** relendo `/proposals` DEPOIS de SLEEP_MS, o 200 tardio do
 *     mock não vira `accepted` nem muda o vencedor.
 *
 * Guards (pula limpo, NÃO falha) — só precondições de AMBIENTE: Core fora
 *   (`CORE_UP!=1`); mock fora de `slow`; Core poluído (> limiar de scatter, ENV-3).
 *
 * Pré-requisito de ambiente: Core ENXUTO + api-b (driver semeável) + mock em
 * **MODE=slow** com SLEEP_MS > timeout HTTP do scatter (default 15000 > ~7000). Suba:
 *   MOCK_MODE=slow docker compose -f infra/compose/docker-compose.integration.yml up -d
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
/** api-b = proponente RÁPIDO (price=25/eta=300) com motorista semeado. */
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
/** Mock-partner: precisa estar em MODE=slow (dorme antes do 200). */
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

const API_B_GROUP_ID = 'group-17b';
const MOCK_GROUP_ID = 'mock-partner';
const ORIGIN_GROUP_ID = 'fed-auction-timeout-32-orig';
const MAX_GROUPS_FOR_FEDERATION = 8;
/** SLEEP_MS do mock-partner no overlay (MODE=slow). O teste afirma "duração < isto". */
const MOCK_SLEEP_MS = Number(process.env.MOCK_SLEEP_MS ?? 15000);
/** Resposta do proponente rápido deve estar MUITO abaixo do SLEEP_MS do lento. */
const FAST_RESPONSE_MAX_MS = 3000;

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

/** Proposta como o Core a expõe em /proposals (firsthand §6/§10.1). */
type Proposal = {
  groupId: string;
  serviceUrl?: string;
  status: 'passed' | 'accepted' | 'error' | 'timeout' | string;
  estimatedEta: number | string | null;
  estimatedPrice: number | string | null;
  responseTimeMs?: number | null;
  respondedAt?: string | null;
};
type ProposalsBody = {
  status: string;
  winner: string | null;
  auctionOpenedAt?: string;
  auctionClosedAt?: string;
  proposals: Proposal[];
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

/** Semeia um motorista AVAILABLE na api-b → ela propõe rápido (200, eta=300/price=25). */
async function seedDriverB(): Promise<string> {
  const { status, body } = await apiB<{ id: string }>('POST', '/api/drivers', {
    name: 'Motorista B (T-CORE-32)',
    vehiclePlate: 'SLOW3T32',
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

async function pollCoreState(
  session: CoreSession,
  rideUuid: string,
  predicate: (state: string) => boolean,
  maxTries = 30,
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

async function readClosedProposals(
  session: CoreSession,
  rideUuid: string,
  maxTries = 24,
  intervalMs = 500,
): Promise<ProposalsBody> {
  let last: ProposalsBody = { status: 'unknown', winner: null, proposals: [] };
  for (let i = 0; i < maxTries; i++) {
    const { body } = await session.getProposals(rideUuid);
    last = body as unknown as ProposalsBody;
    if (last.status === 'closed' && last.winner) return last;
    await sleep(intervalMs);
  }
  return last;
}

function auctionDurationMs(p: ProposalsBody): number | null {
  if (!p.auctionOpenedAt || !p.auctionClosedAt) return null;
  // ISO do Core sem 'Z' (UTC) → forçamos 'Z'.
  const dur =
    Date.parse(`${p.auctionClosedAt}Z`) - Date.parse(`${p.auctionOpenedAt}Z`);
  return Number.isFinite(dur) ? dur : null; // timestamps não-parseáveis → null (review M2)
}

describe.skipIf(!RUN)(
  'T-CORE-32 · leilão sob latência/timeout — REQ 3/T4',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('parceiro lento (slow) é IGNORADO (timeout) e o leilão decide nos que responderam a tempo', async () => {
      // ── Precondições de AMBIENTE (pulam limpo) ──────────────────────────────
      if (mode !== 'slow') {
        console.warn(
          `[T-CORE-32] PULADO: mock-partner mode='${mode}' (esperado 'slow'). Suba o overlay com ` +
            `MOCK_MODE=slow (SLEEP_MS default 15000 > ~7s do timeout HTTP do scatter). Precondição de ambiente.`,
        );
        return;
      }

      const session = await createSession({
        groupId: ORIGIN_GROUP_ID,
        groupName: 'Fed Auction Timeout 32 Origin',
        serviceUrl: `http://${ORIGIN_GROUP_ID}:9999`,
        contactEmail: `${ORIGIN_GROUP_ID}@ufv.br`,
      });

      const groupCount = await coreGroupCount(session);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-32] PULADO: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `Scatter satura com grupos mortos (ENV-3). Recrie o Core ENXUTO e rode SÓ este arquivo.`,
        );
        return;
      }

      // api-b precisa de ≥1 motorista AVAILABLE p/ propor rápido (senão passa → sem disputa).
      const driverId = await seedDriverB();
      try {
        const created = await session.createRide({
          passengerId: uniqueId('pax-auc32'),
          passengerName: 'Pax Auction Timeout 32',
          origin: ORIGIN,
          destination: DESTINATION,
          auctionTimeoutSeconds: 5, // << SLEEP_MS do mock (15s) → mock é definitivamente tardio
        });
        expect([200, 201, 202]).toContain(created.status);
        const rideUuid = created.body.rideUuid;
        expect(rideUuid).toBeTruthy();

        // O leilão deve RESOLVER (match) sem esperar os 15s do mock.
        const state = await pollCoreState(
          session,
          rideUuid,
          (s) => s === 'match' || s === 'cancelled' || s === 'compensating',
          30,
        );
        const proposals = await readClosedProposals(session, rideUuid);
        const byGroup = new Map(proposals.proposals.map((p) => [p.groupId, p]));
        const dur = auctionDurationMs(proposals);
        console.warn(
          `[T-CORE-32] state=${state} winner=${proposals.winner} durMs=${dur} | ` +
            proposals.proposals
              .map((p) => `${p.groupId}:${p.status}(rt=${p.responseTimeMs}ms)`)
              .join(', '),
        );

        // 1) Decidiu por VENCEDOR (não cancelou): o parceiro lento não derrubou o leilão.
        expect(state).toBe('match');
        expect(proposals.status).toBe('closed');
        expect(proposals.winner).toBe(API_B_GROUP_ID);

        // 2) O proponente RÁPIDO (api-b) foi aceito DENTRO da janela (rt pequeno).
        const bp = byGroup.get(API_B_GROUP_ID);
        expect(
          bp,
          'group-17b ausente das propostas — driver não semeado?',
        ).toBeTruthy();
        expect(bp!.status).toBe('accepted');
        expect(Number(bp!.estimatedPrice)).toBe(25);
        expect(Number(bp!.estimatedEta)).toBe(300);
        expect(
          bp!.responseTimeMs ?? Number.POSITIVE_INFINITY,
          'group-17b não respondeu rápido — não prova "respondeu a tempo"',
        ).toBeLessThan(FAST_RESPONSE_MAX_MS);

        // 3) O parceiro LENTO foi IGNORADO. A propriedade que importa é "NÃO aceito e
        //    NÃO venceu" — o label exato ('timeout') é detalhe de timing do Core
        //    (deadline 5s vs timeout HTTP ~7s), frágil de asserir duro (review H2).
        const mp = byGroup.get(MOCK_GROUP_ID);
        expect(mp, 'mock-partner ausente das propostas').toBeTruthy();
        expect(mp!.status).not.toBe('accepted');
        expect(proposals.winner).not.toBe(MOCK_GROUP_ID);
        console.warn(
          `[T-CORE-32] mock-partner status=${mp!.status} rt=${mp!.responseTimeMs}ms (esperado ~timeout)`,
        );
        // PROVA DIRETA de que o 200 tardio (15s) NUNCA foi colhido: o Core CORTOU o
        // parceiro no seu timeout HTTP de scatter (~7s), MUITO antes dos SLEEP_MS=15s
        // (review H3). Se o Core tivesse esperado a resposta real, rt seria ~15000.
        expect(
          mp!.responseTimeMs,
          'mock sem responseTimeMs → não dá p/ provar o corte',
        ).not.toBeNull();
        expect(
          mp!.responseTimeMs!,
          `mock rt=${mp!.responseTimeMs}ms >= SLEEP_MS ${MOCK_SLEEP_MS} → o Core ESPEROU a resposta tardia`,
        ).toBeLessThan(MOCK_SLEEP_MS);

        // 4) O leilão decidiu BEM ANTES dos 15s do mock (não foi arrastado à latência do
        //    parceiro). FINDING firsthand (ver §10.1): o Core fecha no timeout HTTP de
        //    scatter (~7s), NÃO no `auctionTimeoutSeconds:5` — ele aguarda o HTTP em-voo
        //    do parceiro lento expirar (~2s além do deadline declarado), mas JAMAIS até
        //    os 15s reais do parceiro. Banda ancorada nesse comportamento real (~7s).
        expect(dur, 'duração do leilão indisponível/inválida').not.toBeNull();
        expect(
          dur!,
          `leilão durou ${dur}ms (>= SLEEP_MS ${MOCK_SLEEP_MS}) → o parceiro lento ARRASTOU o leilão à sua latência`,
        ).toBeLessThan(12000);
        expect(
          dur!,
          `leilão durou ${dur}ms (< 4s) → fechou cedo demais; reveja a topologia do cenário`,
        ).toBeGreaterThanOrEqual(4000);

        // 5) ESTABILIDADE pós-SLEEP: passado o instante em que o 200 tardio do mock
        //    finalmente sai (15s), o resultado do leilão (já fechado) permanece IDÊNTICO.
        //    NB (review H3): a prova de DESCARTE é o `responseTimeMs<SLEEP_MS` do item 3
        //    (o Core cortou em ~7s e nunca colheu o 200 de 15s); esta re-leitura é uma
        //    confirmação de IDEMPOTÊNCIA do leilão fechado, não a prova do descarte.
        const elapsed = dur ?? 7000;
        const waitForLate = Math.max(0, MOCK_SLEEP_MS - elapsed + 2000);
        await sleep(waitForLate);
        const after = (await session.getProposals(rideUuid))
          .body as unknown as ProposalsBody;
        const mpAfter = after.proposals.find(
          (p) => p.groupId === MOCK_GROUP_ID,
        );
        console.warn(
          `[T-CORE-32] pós-SLEEP (+${waitForLate}ms): winner=${after.winner} mock=${mpAfter?.status}`,
        );
        expect(after.winner).toBe(API_B_GROUP_ID); // vencedor inalterado
        expect(mpAfter?.status).not.toBe('accepted'); // 200 tardio NÃO virou 'accepted'
        // O conjunto de ACEITAS continua sendo só o proponente em-tempo.
        expect(
          after.proposals
            .filter((p) => p.status === 'accepted')
            .map((p) => p.groupId),
        ).toEqual([API_B_GROUP_ID]);
      } finally {
        await removeDriverB(driverId);
      }
    }, 60000); // create + auction (~7s) + espera pela resposta tardia (~15s) + folga.
  },
);
