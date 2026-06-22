import { describe, expect, it } from 'vitest';

/**
 * T-CORE-50 — Correlação de métricas cliente ↔ Core. **T1.**
 *
 * Reconcilia as superfícies de observabilidade dos DOIS lados após delegações
 * controladas, com a semântica REAL provada firsthand (ver spec §10.1):
 *
 *  (1) **Auto-consistência do CLIENTE (saída):** as duas superfícies do cliente p/ a
 *      mesma realidade concordam — `/api/rides/stats.delegatedOut` (DB-derived: linhas
 *      com `delegatedToService` setado) e o counter Prometheus
 *      `ridefleet_rides_total{type="delegated_out"}` (cumulativo, 1 inc por
 *      `markForDelegation`) sobem AMBOS por K.
 *
 *  (2) **Correlação CLIENTE ↔ CORE:** cada delegação que chega ao Core é 1 `POST /rides`
 *      aceito → o counter do Core `ridefleet_rides_local_total{service="core"}` sobe por
 *      K. 🔴 É ESTE o counterpart de "delegações recebidas" — NÃO `ridefleet_rides_delegated_total`
 *      (que só incrementa no caminho de COMPENSAÇÃO/re-leilão — `ride_service.py:324` — e
 *      por ser Counter LABELED nem aparece até a 1ª compensação). O Core também adquire 1
 *      lock do originador por corrida → `ridefleet_locks_acquired_total{service="core"}` ≥ K.
 *
 *  (3) **Consistência das superfícies do BREAKER:** o estado em `/api/federation/breakers`
 *      e o gauge `/metrics ridefleet_core_breaker_state` do cliente são a MESMA verdade
 *      em duas formas (closed↔0, half-open↔1, open↔2). Em repouso (Core no ar) concordam.
 *
 * 🔎 **Discrepâncias ESPERADAS (documentadas, não são bug):**
 *   - Counters do Core são GLOBAIS (label `service="core"` constante, somam TODOS os
 *     grupos) e CUMULATIVOS desde o boot → zeram no restart do Core. Os do cliente idem
 *     (cumulativos) zeram no restart do cliente. Por isso comparamos por DELTA, não absoluto.
 *   - `/api/rides/stats` do cliente é DB-derived (snapshot do estado atual, deduplicado por
 *     linha) ≠ counter cumulativo (conta o FLUXO desde o boot). Coincidem em DELTA p/
 *     corridas que delegam uma única vez (caso deste teste).
 *   - O Core conta no INSTANTE do `POST /rides`; como a entrega é SERIAL (concurrency=1 +
 *     polling GAP-2; ver T-CORE-41), o `rides_local_total` do Core só alcança +K após as K
 *     corridas drenarem → este teste ESPERA por isso (poll), com K pequeno.
 *
 * Ambiente: Core ENXUTO/quieto (sem backlog drenando — senão o `rides_local_total` do Core
 * cresceria por corridas de outro run). Guard: pula limpo se api-a fora/com frota.
 */
const RUN = process.env.CORE_UP === '1';

const API_A_URL = process.env.API_A_BASE_URL ?? 'http://localhost:3200';
const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
const K = 3; // pequeno → drena (serial) em tempo razoável p/ a reconciliação cliente↔Core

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

type RideFlowStats = {
  local: number;
  delegatedOut: number;
  delegatedIn: number;
};
type BreakerSnap = { state: string; failureCount: number };

function parseMetric(text: string, re: RegExp): number | null {
  const m = text.match(re);
  return m ? Number.parseFloat(m[1]) : null;
}
async function clientMetrics(): Promise<string | null> {
  const { status, body } = await apiA<string>('GET', '/metrics');
  return status === 200 && typeof body === 'string' ? body : null;
}
async function coreMetrics(): Promise<string | null> {
  try {
    const res = await fetch(`${CORE_BASE_URL}/metrics`);
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}
async function alive(): Promise<boolean> {
  return (await apiA('GET', '/health')).status === 200;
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

const RE_DELEGATED_OUT =
  /^ridefleet_rides_total\{[^}]*type="delegated_out"[^}]*\}\s+([0-9.eE+-]+)/m;
const RE_CORE_BREAKER = /^ridefleet_core_breaker_state\s+([0-9.eE+-]+)/m;
const RE_CORE_LOCAL = /^ridefleet_rides_local_total\{[^}]*\}\s+([0-9.eE+-]+)/m;
const RE_CORE_LOCKS =
  /^ridefleet_locks_acquired_total\{[^}]*\}\s+([0-9.eE+-]+)/m;

describe.skipIf(!RUN)(
  'T-CORE-50 · correlação de métricas cliente ↔ Core — T1',
  () => {
    it('após K delegações: stat == counter (cliente), Core rides_local_total += K, breaker em duas superfícies coerente', async (ctx) => {
      if (!(await alive())) {
        ctx.skip(
          `[T-CORE-50] api-a fora em ${API_A_URL} (GET /health != 200). Suba o overlay.`,
        );
        return;
      }
      if ((await availableDriversA()) !== 0) {
        ctx.skip(
          '[T-CORE-50] api-a tem motorista AVAILABLE → corridas casariam local em vez de delegar.',
        );
        return;
      }
      const cm0 = await clientMetrics();
      const km0 = await coreMetrics();
      if (!cm0 || !km0) {
        ctx.skip(
          '[T-CORE-50] /metrics do cliente ou do Core ilegível — ambiente fora.',
        );
        return;
      }

      // ── Baselines (DELTA → robusto a estado cumulativo pré-existente) ─────
      const statsBefore = (await apiA<RideFlowStats>('GET', '/api/rides/stats'))
        .body;
      const clientDelOutBefore = parseMetric(cm0, RE_DELEGATED_OUT) ?? 0;
      const coreLocalBefore = parseMetric(km0, RE_CORE_LOCAL) ?? 0; // pode não existir ainda (Counter labeled) → 0
      const coreLocksBefore = parseMetric(km0, RE_CORE_LOCKS) ?? 0;

      // ── 1) Dirige K delegações na api-a (sem frota → DELEGATED_OUT → Core) ─
      const pax = await apiA<{ id: string }>('POST', '/api/passengers', {
        name: `Metrics Pax 50 ${Date.now()}`,
      });
      expect([200, 201]).toContain(pax.status);
      const passengerId = pax.body.id;
      for (let i = 0; i < K; i++) {
        const c = await apiA<{ status: string }>('POST', '/api/rides', {
          passengerId,
          origin: { label: 'Centro', lat: -18.5789, lng: -46.5181 },
          destination: { label: 'Bairro', lat: -18.5912, lng: -46.5076 },
        });
        expect([200, 201]).toContain(c.status);
        expect(c.body.status).toBe('DELEGATED_OUT');
      }

      // ── 2) Auto-consistência do CLIENTE: stat DB-derived == counter cumulativo ─
      const statsAfter = (await apiA<RideFlowStats>('GET', '/api/rides/stats'))
        .body;
      const cm1 = await clientMetrics();
      const clientDelOutAfter = parseMetric(cm1!, RE_DELEGATED_OUT) ?? 0;
      const dStat = statsAfter.delegatedOut - statsBefore.delegatedOut;
      const dCounter = clientDelOutAfter - clientDelOutBefore;
      expect(dStat, '/api/rides/stats.delegatedOut deveria subir por K').toBe(
        K,
      );
      expect(
        dCounter,
        '/metrics ridefleet_rides_total{type=delegated_out} deveria subir por K',
      ).toBe(K);
      expect(
        dStat,
        'as duas superfícies do CLIENTE p/ delegação de saída concordam (DELTA)',
      ).toBe(dCounter);

      // ── 3) Correlação CLIENTE ↔ CORE: cada delegação que chega ao Core = +1 em
      //       rides_local_total. Entrega SERIAL → ESPERA até alcançar +K (poll). ─
      let coreLocalAfter = coreLocalBefore;
      for (let i = 0; i < 40; i++) {
        const km = await coreMetrics();
        coreLocalAfter = parseMetric(km!, RE_CORE_LOCAL) ?? 0;
        if (coreLocalAfter - coreLocalBefore >= K) break;
        await sleep(2000);
      }
      // `>= K` (não `== K`): o counter do Core é GLOBAL (todos os grupos) → exigir
      // igualdade exata seria frágil a qualquer atividade concorrente no Core (mesmo
      // achado M2 do review da T-CORE-42). O invariante robusto é "as minhas K delegações
      // chegaram ao Core". Em ambiente perfeitamente quieto o delta é exatamente K (logado).
      expect(
        coreLocalAfter - coreLocalBefore,
        'Core ridefleet_rides_local_total{service=core} ≥ K (cada delegação = 1 POST /rides aceito)',
      ).toBeGreaterThanOrEqual(K);

      // O Core adquire 1 lock do originador por corrida → locks_acquired sobe ≥ K.
      const kmLocks = await coreMetrics();
      const coreLocksAfter = parseMetric(kmLocks!, RE_CORE_LOCKS) ?? 0;
      expect(
        coreLocksAfter - coreLocksBefore,
        'Core ridefleet_locks_acquired_total{service=core} ≥ K (auto-lock do originador por corrida)',
      ).toBeGreaterThanOrEqual(K);

      // ── 4) Consistência das DUAS superfícies do BREAKER do cliente ─────────
      const fed = await apiA<BreakerSnap[]>('GET', '/api/federation/breakers');
      expect(fed.status).toBe(200);
      const fedState = fed.body[0]?.state;
      const breakerGauge = parseMetric(
        (await clientMetrics())!,
        RE_CORE_BREAKER,
      );
      const expectedGauge =
        fedState === 'open' ? 2 : fedState === 'half-open' ? 1 : 0;
      expect(
        breakerGauge,
        `o gauge ridefleet_core_breaker_state (${breakerGauge}) deveria refletir o estado de /api/federation/breakers ('${fedState}'→${expectedGauge})`,
      ).toBe(expectedGauge);

      console.warn(
        `[T-CORE-50] RAN — CLIENTE saída: stat Δ=${dStat} == counter Δ=${dCounter} (=K=${K}); ` +
          `CORE rides_local_total Δ=${coreLocalAfter - coreLocalBefore} (=K), locks_acquired Δ=${coreLocksAfter - coreLocksBefore} (≥K); ` +
          `breaker '${fedState}'↔gauge ${breakerGauge} coerente. Discrepâncias esperadas (global/cumulativo/restart) em §10.1.`,
      );
    }, 150000);
  },
);
