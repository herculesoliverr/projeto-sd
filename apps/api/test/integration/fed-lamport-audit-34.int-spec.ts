import { beforeAll, describe, expect, it } from 'vitest';
import {
  CoreSession,
  createSession,
  DESTINATION,
  ORIGIN,
  uniqueId,
} from './core-helpers';

/**
 * T-CORE-34 — Relógio de Lamport / **log causal ENTRE SERVIÇOS** via `/audit` (REQ 5).
 *
 * Objetivo (spec §7): reconstruir o `happened-before` de uma corrida que cruzou DOIS
 * serviços (originador + vencedor) lendo `GET /api/v1/rides/{uuid}/audit`, e provar a
 * regra de Lamport `max(local, recebido)+1` ENTRE serviços — uma reconstrução causal
 * MAIS PROFUNDA do que T-CORE-21/31 (que só asseriam ordenação básica não-decrescente).
 *
 * Cenário (reusa o de ENTRADA já provado em `fed-inbound-21.int-spec.ts`): um originador
 * estável (`fed-lamport-34-orig`, `CoreSession`) cria a corrida; mock-partner em MODE=pass
 * declina; a NOSSA 2ª instância (api-b, `group-17b`, com motorista semeado) é a única
 * proponente → VENCE; o teste SIMULA o motorista dirigindo a saga via os endpoints LOCAIS
 * da api-b (`confirm|start|complete`), DENTRO da janela do lock, RÁPIDO. Cada transição
 * local dispara `notifyStatus` → o Core avança `confirm→in_transit→complete`.
 *
 * ── Caracterização firsthand do `/audit` do Core v0.4.0 (2 sondas, Core com baselines de
 *    relógio distintos; ver spec §10.1) ──
 * A cadeia causal cruza **TRÊS** serviceId (mais rica que 21):
 *   `ride_created`(fed-lamport-34-orig) → `auction_closed`(**core**) →
 *   `lock_acquired`(group-17b)×2 → `state_transition`(group-17b)×3.
 *
 *   Cada `state_transition` carrega **AMBOS**: no `payload`, `clientLogicalTimestamp` (o
 *   relógio LOCAL que a api-b emitiu no PATCH /status — a "timeline local", registrada PELO
 *   Core ao auditar) e, no topo, `logicalTimestamp` (o relógio que o Core REGISTROU ao
 *   receber). A regra `recorded = max(local,recebido)+1` GARANTE **`recorded >= clientSent+1`
 *   SEMPRE** — esta é a invariante ROBUSTA que asserimos como prova da regra ENTRE serviços
 *   (cross-service de verdade: `clientSent` é gerado pelo VENCEDOR, não pelo Core).
 *   Firsthand (3/3 runs em Core isolado): o "+1" foi EXATO (run A 12→13/16→17/20→21; run B
 *   33→34/37→38/41→42; run C 54→55/58→59/62→63) porque o relógio do vencedor LIDERA o do
 *   Core na saga. Mas o "+1 exato" NÃO é invariante (o relógio GLOBAL do Core avança por
 *   OUTRAS corridas) → fica como OBSERVAÇÃO não-fatal, não asserção (review adversarial H1).
 *
 *   No handoff originador→Core: o originador ENVIOU `logicalTimestamp=1`; o Core registrou
 *   `ride_created` com um relógio ESTRITAMENTE MAIOR (run A=2, run B=23 — quando o relógio
 *   do PRÓPRIO Core já estava à frente). Logo a invariante robusta é `recorded > sent`
 *   (a regra de recebimento), NÃO `sent+1`. O eco da resposta do `POST /rides` é o MESMO
 *   relógio que o `/audit` registra (consistência entre as duas superfícies do Core).
 *
 *   Os "buracos" nos timestamps (2→7, 9→13, …) são ESPERADOS: o relógio do Core avança com
 *   eventos internos do leilão (propostas, grupos mortos que dão timeout) não ligados a
 *   ESTA corrida — é exatamente por isso que relógios de Lamport têm lacunas.
 *
 * Guards (pula limpo, verde): Core fora (`CORE_UP!=1`); mock fora de MODE=pass; Core poluído
 *   (> limiar de scatter). Pré-requisito de ambiente: Core ENXUTO + api-b (driver semeável)
 *   + mock em MODE=pass. Suba:
 *   MOCK_MODE=pass docker compose -f infra/compose/docker-compose.integration.yml up -d
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

/** Originador estável (re-registro idempotente → NÃO polui o Core; ver ENV-3). */
const ORIGIN_GROUP_ID = 'fed-lamport-34-orig';
/** group id da api-b (SERVICE_ID), o vencedor esperado do leilão. */
const WINNER_GROUP_ID = 'group-17b';
/** serviceId que o Core usa para os SEUS próprios eventos de auditoria (ex.: auction_closed). */
const CORE_SERVICE_ID = 'core';
/** Limiar de saturação do scatter (ENV-3): acima disso o leilão não fecha de forma confiável. */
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
    name: 'Motorista B (T-CORE-34)',
    vehiclePlate: 'LMP3B34',
  });
  expect([200, 201]).toContain(status);
  expect(body?.id).toBeTruthy();
  return body.id;
}
async function removeDriverB(id: string): Promise<void> {
  await apiB('DELETE', `/api/drivers/${id}`);
}

/** Conta motoristas AVAILABLE na api-b (precondição: ≥1 p/ a api-b vencer o leilão). -1 se falhar. */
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

async function pollCoreState(
  session: CoreSession,
  rideUuid: string,
  predicate: (state: string) => boolean,
  maxTries = 40,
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
  'T-CORE-34 · Lamport / log causal entre serviços via /audit (REQ 5)',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('reconstrói o happened-before via /audit: regra Lamport max+1 entre serviços + comparação com a timeline local do vencedor', async (ctx) => {
      // Preconditions de ambiente → SKIP VISÍVEL (amarelo), não `return` verde. Este é O
      // gate de REQ 5: um skip silencioso disfarçado de PASS esconderia o gate descoberto
      // em CI (review adversarial M3). `ctx.skip()` marca o teste como SKIPPED, distinto de
      // um pass — então um leilão mal-configurado nunca conta como "REQ 5 coberto".
      if (mode !== 'pass') {
        console.warn(
          `[T-CORE-34] SKIP: mock-partner mode='${mode}' (esperado 'pass' p/ a api-b ser a única ` +
            `proponente e vencer). Suba o mock em MODE=pass. Precondição de ambiente.`,
        );
        ctx.skip();
        return;
      }

      // Originador estável (re-registro idempotente — NÃO polui o Core).
      const session = await createSession({
        groupId: ORIGIN_GROUP_ID,
        groupName: 'Fed Lamport 34 Origin',
        serviceUrl: `http://${ORIGIN_GROUP_ID}:8080`,
        contactEmail: `${ORIGIN_GROUP_ID}@ufv.br`,
      });

      const groupCount = await coreGroupCount(session);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-34] SKIP: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). O scatter do ` +
            `leilão satura com grupos mortos (ENV-3) → leilão não fecha. Recrie o Core ENXUTO e rode SÓ este ` +
            `arquivo (vitest filter 'fed-lamport-audit-34', NÃO a suíte inteira). Precondição de ambiente.`,
        );
        ctx.skip();
        return;
      }

      const driverId = await seedDriverB();
      try {
        // Precondição: a api-b PRECISA de ≥1 motorista AVAILABLE para propor e vencer.
        const availB = await countAvailableDriversB();
        expect(
          availB,
          'api-b sem motorista AVAILABLE → não venceria o leilão',
        ).toBeGreaterThanOrEqual(1);

        // ── 1) Origina a corrida. O originador TICA o relógio local e ENVIA esse valor;
        //       o Core ECOA o relógio que atribuiu (regra de recebimento no lado do Core).
        const passengerId = uniqueId('pax-lamport34');
        const created = await session.createRide({
          passengerId,
          passengerName: 'Pax Lamport 34',
          origin: ORIGIN,
          destination: DESTINATION,
          auctionTimeoutSeconds: 8,
        });
        expect([200, 201, 202]).toContain(created.status);
        const rideUuid = created.body.rideUuid;
        expect(rideUuid).toBeTruthy();

        // `sentTs` = o relógio LOCAL que o originador enviou no createRide (após o tick interno
        // do helper). É a "timeline local" do originador, usada adiante p/ provar a regra de
        // recebimento do Core (recorded > sent). NÃO asserimos o valor literal (=1): isso
        // acoplaria o teste à contagem interna do harness, não ao Core (review adversarial H2).
        const sentTs = session.lamport.value;
        expect(
          sentTs,
          'originador deveria ter ticado seu relógio local ao emitir a corrida',
        ).toBeGreaterThanOrEqual(1);
        // O relógio que o Core ATRIBUIU e ecoou na resposta do POST /rides.
        const coreEcho = Number(created.body.logicalTimestamp);

        // ── 2) A api-b vence o leilão (mock=pass, originador excluído do próprio leilão).
        const matched = await pollCoreState(
          session,
          rideUuid,
          (s) => s === 'match' || s === 'cancelled' || s === 'compensating',
        );
        expect(
          matched.state,
          `esperava 'match'; obtido '${matched.state}'`,
        ).toBe('match');
        expect(matched.assignedServiceId).toBe(WINNER_GROUP_ID);

        const { body: proposals } = await session.getProposals(rideUuid);
        expect(proposals.status).toBe('closed');
        expect(proposals.winner).toBe(WINNER_GROUP_ID);

        // ── 3) Dirige a saga na api-b (id local === rideUuid), RÁPIDO (janela do lock 60s).
        const localMatched = await pollLocalRide(
          rideUuid,
          (s) => s === 'MATCHED' || s === 'CONFIRMED',
        );
        expect(
          localMatched,
          'api-b não criou a corrida local delegada-de-entrada',
        ).not.toBeNull();
        expect(localMatched!.id).toBe(rideUuid);
        expect(localMatched!.delegatedFromService).toBe(ORIGIN_GROUP_ID);
        expect(localMatched!.assignedDriverId).toBeTruthy();

        for (const step of ['confirm', 'start', 'complete'] as const) {
          const r = await apiB<LocalRide>(
            'POST',
            `/api/rides/${rideUuid}/${step}`,
          );
          expect([200, 201]).toContain(r.status);
        }

        const finalState = await pollCoreState(
          session,
          rideUuid,
          (s) => s === 'complete',
          20,
          400,
        );
        expect(finalState.state).toBe('complete');
        expect(finalState.assignedServiceId).toBe(WINNER_GROUP_ID);

        // ════════════════════════════════════════════════════════════════════════════
        //  RECONSTRUÇÃO CAUSAL PROFUNDA via /audit (o coração do T-CORE-34)
        // ════════════════════════════════════════════════════════════════════════════
        const { body: audit } = await session.getAudit(rideUuid);
        expect(Array.isArray(audit.events)).toBe(true);
        const events = audit.events;
        // ride_created + auction_closed + lock_acquired×2 + state_transition×3 = ≥6.
        expect(
          events.length,
          `/audit raso (${events.length} eventos)`,
        ).toBeGreaterThanOrEqual(6);

        // (A) A cadeia causal cruza TRÊS serviços: originador → core (mediador) → vencedor.
        //     (Mais profundo que 21, que só verifica originador+vencedor.)
        const services = new Set(events.map((e) => e.serviceId));
        expect(
          services.has(ORIGIN_GROUP_ID),
          'falta o serviceId do originador no /audit',
        ).toBe(true);
        expect(
          services.has(CORE_SERVICE_ID),
          "falta o serviceId 'core' (mediador) no /audit",
        ).toBe(true);
        expect(
          services.has(WINNER_GROUP_ID),
          'falta o serviceId do vencedor no /audit',
        ).toBe(true);

        // (A2) UM ÚNICO epoch de lock (happy path): sem `lock_expired`. Se a saga tivesse
        //      estourado a janela do lock e re-compensado (2º epoch), `clientLogicalTimestamp`
        //      reiniciaria contra um novo lock e a comparação Lamport (G/H) se corromperia em
        //      silêncio. Esta guarda garante que a reconstrução causal abaixo é sobre um único
        //      epoch limpo (review adversarial M2; espelha o `=== 1 lock_expired` do T-CORE-31).
        const lockExpired = events.filter(
          (e) => e.eventType === 'lock_expired',
        );
        expect(
          lockExpired.length,
          `esperava 0 lock_expired no happy path; ${lockExpired.length} indica que a saga correu contra a janela do lock (2º epoch) → reconstrução Lamport não-confiável`,
        ).toBe(0);

        // (B) Monotonicidade global de Lamport (NÃO-decrescente) — baseline robusto (como 21).
        const tss = events.map((e) => Number(e.logicalTimestamp));
        for (let i = 1; i < tss.length; i++) {
          expect(
            tss[i],
            `logicalTimestamp decresceu em [${i}]: ${tss}`,
          ).toBeGreaterThanOrEqual(tss[i - 1]);
        }

        // (C) PROGRAM ORDER por serviço é ESTRITAMENTE crescente (cada evento local tica o
        //     relógio → dois eventos do MESMO serviço nunca compartilham timestamp).
        const byService = new Map<string, number[]>();
        for (const e of events) {
          const arr = byService.get(e.serviceId) ?? [];
          arr.push(Number(e.logicalTimestamp));
          byService.set(e.serviceId, arr);
        }
        for (const [svc, seq] of byService) {
          for (let i = 1; i < seq.length; i++) {
            expect(
              seq[i],
              `program order de '${svc}' não é estritamente crescente: [${seq}]`,
            ).toBeGreaterThan(seq[i - 1]);
          }
        }

        // (D) HAPPENED-BEFORE de 3 saltos (as arestas de MENSAGEM), cada uma ESTRITA
        //     (Lamport: e1→e2 ⟹ C(e1) < C(e2)):
        //       ride_created(originador) → auction_closed(core) → 1º evento do vencedor.
        //     A estritude é justificada: o Core atribui um relógio GLOBAL, distinto e
        //     monotonicamente crescente a CADA evento auditado (firsthand: a sequência global
        //     é estritamente crescente em 3/3 runs — nunca há empate entre eventos distintos),
        //     então eventos causalmente ordenados nunca compartilham timestamp (review M1).
        const rideCreated = events.find(
          (e) =>
            e.eventType === 'ride_created' && e.serviceId === ORIGIN_GROUP_ID,
        );
        const auctionClosed = events.find(
          (e) =>
            e.eventType === 'auction_closed' && e.serviceId === CORE_SERVICE_ID,
        );
        expect(
          rideCreated,
          '/audit sem ride_created do originador',
        ).toBeTruthy();
        expect(
          auctionClosed,
          '/audit sem auction_closed do core (mediador)',
        ).toBeTruthy();
        const winnerEvents = events.filter(
          (e) => e.serviceId === WINNER_GROUP_ID,
        );
        expect(winnerEvents.length).toBeGreaterThanOrEqual(1);
        const firstWinnerTs = Math.min(
          ...winnerEvents.map((e) => Number(e.logicalTimestamp)),
        );
        const createdTs = Number(rideCreated!.logicalTimestamp);
        const auctionTs = Number(auctionClosed!.logicalTimestamp);
        expect(
          createdTs,
          'ride_created deveria preceder causalmente auction_closed',
        ).toBeLessThan(auctionTs);
        expect(
          auctionTs,
          'auction_closed deveria preceder causalmente o 1º evento do vencedor',
        ).toBeLessThan(firstWinnerTs);

        // (E) Regra de Lamport `max+1` no handoff ORIGINADOR → Core: o originador enviou
        //     `sentTs`; o Core registrou `ride_created` com relógio ESTRITAMENTE MAIOR
        //     (recebimento: relógio = max(local, recebido)+1 > recebido). Robusto (run B:
        //     23 > 1 mesmo com o relógio do Core já adiantado). + consistência da superfície:
        //     o /audit registra o MESMO relógio que o `POST /rides` ecoou.
        expect(
          createdTs,
          `Lamport recv (origem→core): recorded ${createdTs} deveria > sent ${sentTs}`,
        ).toBeGreaterThan(sentTs);
        expect(
          createdTs,
          'o /audit deveria registrar o mesmo relógio que o POST /rides ecoou',
        ).toBe(coreEcho);
        // (nota: o handoff do LEILÃO core→vencedor — `auction_closed` < 1º evento do vencedor —
        //  já é coberto pela aresta (D) acima; firsthand o incremento é exatamente +1.)

        // (G) ⭐ PROVA-ASSINATURA — regra de Lamport de RECEBIMENTO entre VENCEDOR e Core,
        //     COMPARADA COM A TIMELINE LOCAL do vencedor. Cada `state_transition` traz, no
        //     payload, `clientLogicalTimestamp` (o relógio LOCAL que a api-b EMITIU no PATCH
        //     /status — o Core o registra ao auditar) e, no topo, `logicalTimestamp` (o relógio
        //     que o Core REGISTROU ao receber). A regra `recorded = max(local, recebido)+1`
        //     GARANTE `recorded >= clientSent + 1` SEMPRE, independente de quem lidera o relógio
        //     — é ESTA a invariante robusta que asserimos como prova da regra ENTRE serviços
        //     (e é genuinamente cross-service: `clientSent` é gerado pelo vencedor, NÃO pelo Core).
        //     O caso "exatamente +1" só vale quando o relógio do vencedor LIDERA o do Core
        //     (firsthand 3/3 em Core isolado); o relógio GLOBAL do Core pode avançar por OUTRAS
        //     corridas (lock_monitor a cada 5s, outros leilões) e legitimamente registrar
        //     > clientSent+1 — exatamente como no handoff origem→Core (E), onde registrou 23 p/
        //     um sent=1. Por isso o "+1 exato" é OBSERVAÇÃO não-fatal, não asserção (review H1).
        const transitions = winnerEvents.filter(
          (e) => e.eventType === 'state_transition',
        );
        // EXATAMENTE 3 (confirm/in_transit/complete), não ≥3: um 4º indicaria 2º epoch de lock
        // (já barrado por A2), onde a comparação se corromperia (review M2).
        expect(
          transitions.length,
          `esperava EXATAMENTE 3 state_transition do vencedor; ${transitions.length} sugere 2º epoch de lock`,
        ).toBe(3);
        // A ordem SEMÂNTICA da saga registrada pelo Core casa com a ordem causal de Lamport.
        const toStates = transitions.map((t) =>
          String((t.payload as { toState?: unknown } | null)?.toState),
        );
        expect(
          toStates,
          `ordem da saga inesperada no /audit: [${toStates}]`,
        ).toEqual(['confirm', 'in_transit', 'complete']);

        const clientSeq: number[] = [];
        const recordedSeq: number[] = [];
        let exactPlusOne = 0;
        for (const t of transitions) {
          const clientTs = Number(
            (t.payload as { clientLogicalTimestamp?: unknown } | null)
              ?.clientLogicalTimestamp,
          );
          const recordedTs = Number(t.logicalTimestamp);
          expect(
            Number.isFinite(clientTs),
            `state_transition sem clientLogicalTimestamp numérico (o Core deveria auditar o ts do cliente): ${JSON.stringify(t.payload)}`,
          ).toBe(true);
          // INVARIANTE ROBUSTA (regra de recebimento): o relógio que o Core REGISTROU excede em
          // ≥1 o relógio LOCAL que o vencedor ENVIOU — max(local, recebido)+1 ≥ recebido+1.
          expect(
            recordedTs,
            `Lamport recv (vencedor→core): recorded ${recordedTs} deveria ser >= clientSent ${clientTs} + 1`,
          ).toBeGreaterThanOrEqual(clientTs + 1);
          if (recordedTs === clientTs + 1) exactPlusOne++;
          clientSeq.push(clientTs);
          recordedSeq.push(recordedTs);
        }

        // (H) A TIMELINE LOCAL do vencedor (clientLogicalTimestamp) é, ela própria,
        //     estritamente crescente — o relógio local do vencedor avança monotonicamente
        //     ao longo da sua saga — e o Core preserva essa ordem no que registrou.
        for (let i = 1; i < clientSeq.length; i++) {
          expect(
            clientSeq[i],
            `timeline local do vencedor não-monotônica: [${clientSeq}]`,
          ).toBeGreaterThan(clientSeq[i - 1]);
        }
        for (let i = 1; i < recordedSeq.length; i++) {
          expect(recordedSeq[i]).toBeGreaterThan(recordedSeq[i - 1]);
        }

        // OBSERVAÇÃO não-fatal do "+1 exato" + canário (à la T-CORE-30/32): em Core isolado o
        // vencedor lidera o relógio → todas exatas. Se NENHUMA for exata, o relógio GLOBAL do
        // Core liderou em todos os passos (ainda Lamport-válido, recorded>=clientSent+1 mantido)
        // — registra p/ re-validação manual, não falha.
        if (exactPlusOne === transitions.length) {
          console.warn(
            `[T-CORE-34] obs: recorded === clientSent+1 em ${exactPlusOne}/${transitions.length} transições (vencedor liderou o relógio).`,
          );
        } else {
          console.warn(
            `[T-CORE-34] obs/canário: "+1 exato" em ${exactPlusOne}/${transitions.length} transições — o relógio GLOBAL ` +
              `do Core liderou em alguns passos (Lamport-válido; recorded>=clientSent+1 mantido). Re-validar se persistir.`,
          );
        }

        console.warn(
          `[T-CORE-34] /audit causal OK: origin(ride_created)@${createdTs} → core(auction_closed)@${auctionTs} → ` +
            `winner@[${recordedSeq.join(',')}]; timeline local do vencedor=[${clientSeq.join(',')}]. ` +
            `Lamport recv entre serviços (recorded>=clientSent+1) PROVADO.`,
        );
      } finally {
        await removeDriverB(driverId);
      }
    }, 60000);
  },
);
