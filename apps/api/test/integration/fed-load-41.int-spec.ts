import { describe, expect, it } from 'vitest';

/**
 * T-CORE-41 — Carga / stress. **T1, T4.**
 *
 * ── ESCOPO (decisão firsthand; ver spec §10.1) ──
 * A spec pede "100–500 solicitações concorrentes na api-a → overflow + delegação;
 * sem perda/duplicação; contadores Core vs cliente batem; sem locks órfãos".
 *
 * 🔴 **Constraint firsthand que define o escopo:** o worker BullMQ de saída roda com
 * `concurrency` DEFAULT (=1; `ride-queue.service.ts` não passa a opção) e cada job
 * faz polling de `/status` (GAP-2; api-a `CORE_STATUS_POLL_ATTEMPTS=40`). Logo a
 * **delegação é SERIAL** (~1 corrida a cada ~4.5s firsthand) — drenar 100–500 corridas
 * ponta-a-ponta levaria 7–40min. Não é um defeito p/ este teste: é a forma do pipeline.
 *
 * Portanto o teste prova a invariante de carga onde ela é verificável de forma robusta:
 * **a CAMADA DE INGRESSO/MARCAÇÃO não perde nem duplica sob N requests concorrentes.**
 *   - **Sem perda:** as N corridas são criadas (N linhas, todas distintas) e TODAS vão
 *     a `DELEGATED_OUT` (overflow é decidido localmente — robusto mesmo sob concorrência).
 *   - **Sem duplicação:** o counter Prometheus `ridefleet_rides_total{type="delegated_out"}`
 *     (1 inc por `markForDelegation`) sobe EXATAMENTE N, e o `/api/rides/stats.delegatedOut`
 *     (DB, linhas distintas com `delegatedToService` setado) sobe EXATAMENTE N → nem a mais
 *     (dup) nem a menos (perda).
 *   - **Drain SERIAL sem corromper:** numa janela de observação, NENHUMA das N corridas some
 *     ou cai em estado errado — cada uma fica sempre em {DELEGATED_OUT, FAILED} (à medida que
 *     o pipeline serial as processa → no_proposals → compensação → FAILED). O drain E2E
 *     completo é bounded pelo concurrency=1 (documentado, não asserido por inteiro).
 *
 * 🔎 **Contadores Core vs cliente (firsthand — corrige premissa):** o counter do Core que
 * corresponde a "corridas recebidas" é **`ridefleet_rides_local_total{service="core"}`**
 * (inc em CADA `POST /rides` aceito — `ride_service.py:182`), NÃO `ridefleet_rides_delegated_total`
 * (esse só incrementa no caminho de COMPENSAÇÃO/re-leilão — `ride_service.py:324` — e por
 * ser um Counter LABELED nem aparece em /metrics até o 1º compensation). Como o Core conta
 * GLOBAL (todos os grupos) e o drain é serial, o `rides_local_total` reflete só o SUBCONJUNTO
 * já drenado num dado instante → reconciliação plena exige drain completo. Aqui observamos
 * (bounded) que ele CRESCE conforme as corridas chegam ao Core, sem asserir igualdade plena.
 *
 * "Sem locks órfãos": coberto INDIRETAMENTE — corridas sem proposta vão a `cancelled` e o
 * Core LIBERA o lock do originador (`lockHeldBy→null`; provado em T-CORE-23/30). Não há
 * endpoint de listagem de locks p/ uma varredura global (BLOCKED_BY_CORE).
 *
 * Guard: pula limpo se api-a fora ou com motorista (precondição de ambiente).
 */
const RUN = process.env.CORE_UP === '1';

const API_A_URL = process.env.API_A_BASE_URL ?? 'http://localhost:3200';
const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
const N = Number(process.env.LOAD_N ?? 100); // honra o piso "100" da spec; marcação é concorrente/rápida

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type FetchResult<T> = { status: number; body: T };
async function apiA<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<FetchResult<T>> {
  try {
    const res = await fetch(`${API_A_URL}${path}`, {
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
  } catch (e) {
    return { status: 0, body: String((e as Error)?.message ?? e) as T };
  }
}

type LocalRide = {
  id: string;
  passengerId: string;
  status: string;
  delegatedToService: string | null;
};
type RideFlowStats = {
  local: number;
  delegatedOut: number;
  delegatedIn: number;
};

/** Counter do cliente `ridefleet_rides_total{type="delegated_out"}` (cumulativo). */
async function clientDelegatedOutCounter(): Promise<number | null> {
  const { status, body } = await apiA<string>('GET', '/metrics');
  if (status !== 200 || typeof body !== 'string') return null;
  const m = body.match(
    /^ridefleet_rides_total\{[^}]*type="delegated_out"[^}]*\}\s+([0-9.eE+-]+)/m,
  );
  return m ? Number.parseFloat(m[1]) : null;
}
/** Counter do Core `ridefleet_rides_local_total{service="core"}` (corridas que o Core ACEITOU; global). */
async function coreAcceptedCounter(): Promise<number | null> {
  try {
    const res = await fetch(`${CORE_BASE_URL}/metrics`);
    if (!res.ok) return null;
    const txt = await res.text();
    const m = txt.match(
      /^ridefleet_rides_local_total\{[^}]*\}\s+([0-9.eE+-]+)/m,
    );
    return m ? Number.parseFloat(m[1]) : null;
  } catch {
    return null;
  }
}

async function availableDriversA(): Promise<number> {
  const { status, body } = await apiA<Array<{ availability?: string }>>(
    'GET',
    '/api/drivers',
  );
  if (status !== 200 || !Array.isArray(body)) return -1;
  return body.filter(
    (d) => (d.availability ?? '').toUpperCase() === 'AVAILABLE',
  ).length;
}
async function alive(): Promise<boolean> {
  return (await apiA('GET', '/health')).status === 200;
}
/** Estados das corridas DESTE run (filtradas por passengerId) — robusto a backlog/histórico. */
async function ourRideStates(
  passengerId: string,
): Promise<Map<string, string>> {
  const { status, body } = await apiA<LocalRide[]>('GET', '/api/rides');
  const map = new Map<string, string>();
  if (status === 200 && Array.isArray(body)) {
    for (const r of body)
      if (r.passengerId === passengerId) map.set(r.id, r.status);
  }
  return map;
}

describe.skipIf(!RUN)(
  'T-CORE-41 · carga/stress — ingresso/delegação sem perda nem duplicação — T1/T4',
  () => {
    it(`${N} solicitações concorrentes na api-a → todas marcadas DELEGATED_OUT (sem perda/duplicação); drain serial sem corromper`, async (ctx) => {
      if (!(await alive())) {
        ctx.skip(
          `[T-CORE-41] api-a fora em ${API_A_URL} (GET /health != 200). Suba o overlay.`,
        );
        return;
      }
      const drivers = await availableDriversA();
      if (drivers !== 0) {
        ctx.skip(
          `[T-CORE-41] api-a tem ${drivers} motorista(s) AVAILABLE → corridas casariam local em vez de delegar.`,
        );
        return;
      }

      // ── Baseline (deltas → robusto a backlog de runs anteriores) ──────────
      const statsBefore = await apiA<RideFlowStats>('GET', '/api/rides/stats');
      expect(statsBefore.status).toBe(200);
      const delOutStatBefore = statsBefore.body.delegatedOut;
      const delOutCounterBefore = await clientDelegatedOutCounter();
      expect(
        delOutCounterBefore,
        '/metrics ridefleet_rides_total{type=delegated_out} deveria ser legível',
      ).not.toBeNull();
      const coreAcceptedBefore = (await coreAcceptedCounter()) ?? 0;

      // Passageiro próprio deste run → escopo das asserções só nas NOSSAS corridas.
      const pax = await apiA<{ id: string }>('POST', '/api/passengers', {
        name: `Load Pax 41 ${Date.now()}`,
      });
      expect([200, 201]).toContain(pax.status);
      const passengerId = pax.body.id;

      // ── 1) Dispara N corridas CONCORRENTES ────────────────────────────────
      const t0 = Date.now();
      const results = await Promise.all(
        Array.from({ length: N }, () =>
          apiA<LocalRide>('POST', '/api/rides', {
            passengerId,
            origin: { label: 'Centro', lat: -18.5789, lng: -46.5181 },
            destination: { label: 'Bairro', lat: -18.5912, lng: -46.5076 },
          }),
        ),
      );
      const fireMs = Date.now() - t0;

      // ── 2) SEM PERDA no ingresso: todas as N respostas OK, todas DELEGATED_OUT ─
      const ok = results.filter((r) => r.status === 200 || r.status === 201);
      expect(
        ok.length,
        `toda solicitação deveria ser aceita (sem perda no ingresso); falhas=${N - ok.length}`,
      ).toBe(N);
      const ids = ok.map((r) => r.body.id);
      const uniqIds = new Set(ids);
      expect(
        uniqIds.size,
        'cada solicitação cria uma corrida DISTINTA (sem id duplicado)',
      ).toBe(N);
      const allDelegatedOut = ok.every(
        (r) => r.body.status === 'DELEGATED_OUT',
      );
      expect(
        allDelegatedOut,
        'sem frota → toda corrida deveria ir a DELEGATED_OUT (overflow local)',
      ).toBe(true);

      // ── 3) SEM DUPLICAÇÃO/PERDA na marcação: counter +N e stat +N (exatos) ─
      const delOutCounterAfter = await clientDelegatedOutCounter();
      expect(
        (delOutCounterAfter ?? 0) - (delOutCounterBefore ?? 0),
        'counter delegated_out deveria subir EXATAMENTE N (1 inc por markForDelegation; nem dup nem perda)',
      ).toBe(N);
      const statsAfter = await apiA<RideFlowStats>('GET', '/api/rides/stats');
      expect(
        statsAfter.body.delegatedOut - delOutStatBefore,
        'stats.delegatedOut (DB, linhas distintas) deveria subir EXATAMENTE N',
      ).toBe(N);

      console.warn(
        `[T-CORE-41] ingresso: ${N} concorrentes em ${fireMs}ms → ${ok.length} criadas, ` +
          `${uniqIds.size} distintas, todas DELEGATED_OUT; Δcounter=${(delOutCounterAfter ?? 0) - (delOutCounterBefore ?? 0)}, ` +
          `Δstat=${statsAfter.body.delegatedOut - delOutStatBefore}`,
      );

      // ── 4) Drain SERIAL sem corromper: numa janela, as N corridas NUNCA somem nem
      //       caem em estado inesperado (sempre {DELEGATED_OUT, FAILED}); contagem = N. ─
      const OBSERVE_S = 45;
      let drained = 0;
      for (let t = 0; t < OBSERVE_S / 5; t++) {
        await sleep(5000);
        const states = await ourRideStates(passengerId);
        // Sem perda: as N corridas continuam existindo.
        expect(
          states.size,
          'nenhuma corrida pode SUMIR sob carga (sem perda)',
        ).toBe(N);
        // Sem estado corrompido: cada uma só pode estar DELEGATED_OUT (esperando) ou FAILED (compensada).
        const bad = [...states.values()].filter(
          (s) => s !== 'DELEGATED_OUT' && s !== 'FAILED',
        );
        expect(
          bad,
          `corrida(s) em estado inesperado sob carga: ${bad.join(',')}`,
        ).toHaveLength(0);
        drained = [...states.values()].filter((s) => s === 'FAILED').length;
        const coreAccepted = (await coreAcceptedCounter()) ?? 0;
        console.warn(
          `[T-CORE-41] +${(t + 1) * 5}s drenadas(FAILED)=${drained}/${N} ` +
            `core_rides_local_total Δ=${coreAccepted - coreAcceptedBefore} (corridas chegando ao Core)`,
        );
      }

      // O Core RECEBEU corridas durante o drain (counter global cresceu) — reconciliação
      // bounded: não exigimos igualdade plena (drain serial → só o subconjunto drenado).
      const coreAcceptedAfter = (await coreAcceptedCounter()) ?? 0;
      expect(
        coreAcceptedAfter - coreAcceptedBefore,
        'o Core deveria ter ACEITO ≥1 corrida durante o drain (rides_local_total cresce)',
      ).toBeGreaterThanOrEqual(1);

      expect(
        await alive(),
        'api-a deveria seguir viva após a carga (degrada sem cair)',
      ).toBe(true);

      console.warn(
        `[T-CORE-41] RAN — ${N} corridas sem perda/duplicação no ingresso; drain SERIAL (concurrency=1) ` +
          `processou ${drained}/${N} em ${OBSERVE_S}s (~${(OBSERVE_S / Math.max(drained, 1)).toFixed(1)}s/corrida); ` +
          `o drain E2E completo é bounded pelo pipeline serial (finding §10.1).`,
      );
    }, 180000);
  },
);
