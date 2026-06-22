import { execSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { coreUp, createSession, type CoreSession } from './core-helpers';

/**
 * T-CORE-40 — Core/parceiro fora do ar (degradação graciosa). **REQ 2, REQ 4, T4.**
 *
 * ── ESCOPO (decisão firsthand; ver spec §10.1) ──
 * Automatiza o cenário ÚNICO e não-redundante: **o Core fica inalcançável no meio
 * de delegações → o NOSSO cliente (api-a) degrada graciosamente e RETOMA quando o
 * Core volta.** Isto é genuinamente nível-integração (breaker + fila + compensação +
 * rede real) e não é coberto por unit.
 *
 * O outro sub-cenário da spec — "derrubar a api-b no meio → o Core compensa" — é o
 * mecanismo INTERNO do Core (lock_monitor → `lock_expired` → re-leilão), já
 * automatizado em **T-CORE-31** (mock `crash-after-win`). Foi também PROVADO firsthand
 * aqui com kill REAL de container (`docker stop ridefleet-api-b` após a api-b vencer →
 * `lock_expired(group-17b)` → re-`auction_closed` → `cancelled` em ~61s; ver §10.1).
 * Como o Core é IMUTÁVEL ([[core-is-immutable]]) e sua compensação independe de o
 * parceiro ser um mock ou um container morto, NÃO re-automatizamos o lado-Core aqui.
 *
 * ── Comportamento provado firsthand (probe-40.mjs; ver spec §10.1) ──
 *  - Core parado + N corridas na api-a (sem frota) → todas `DELEGATED_OUT` (overflow
 *    é LOCAL → marca mesmo com o Core fora; nenhuma corrida perdida nesse ponto).
 *  - Cada job de saída chama `requestAuction` (fila: 3 attempts) → `fetch` ao Core
 *    falha (timeout `CORE_HTTP_TIMEOUT_MS`=5s) → o NOSSO breaker conta falhas; em
 *    **5 falhas consecutivas → OPEN** (threshold 5, cooldown 30s — defaults do
 *    `CircuitBreaker`). Uma vez OPEN, chamadas curto-circuitam (`CircuitOpenError`)
 *    → `requestAuction` degrada p/ `undefined` SEM lançar.
 *  - `processOutboundRide` vê `undefined` → marca o `DelegationAttempt` FAILED e
 *    LANÇA → a fila esgota attempts → `worker.on('failed')` → `compensateDelegationFailure`
 *    → corrida **`DELEGATED_OUT → FAILED`** (decisão A). Nenhuma fica presa.
 *  - Core volta (DB intacto no `stop/start` → grupos/apiKeys preservados) → após o
 *    cooldown, uma nova delegação faz o breaker HALF_OPEN→CLOSED (trial bem-sucedido).
 *
 * ── Segurança do teste ──
 * O corpo PARA o Core (`docker stop ridefleet-core`); um `try/finally` GARANTE que ele
 * volte (e fique saudável) mesmo se uma asserção falhar — senão quebraria o ambiente
 * compartilhado p/ os demais testes. Guard: pula limpo se `docker` indisponível ou
 * api-a fora (precondição de AMBIENTE).
 */
const RUN = process.env.CORE_UP === '1';

const API_A_URL = process.env.API_A_BASE_URL ?? 'http://localhost:3200';
const CORE_CONTAINER = process.env.CORE_CONTAINER ?? 'ridefleet-core';
const BREAKER_THRESHOLD = 5; // default do CircuitBreaker (não sobrescrito no CoreClientService)
const N_RIDES = 3; // garante ≥5 falhas (3 corridas × até 3 attempts) → breaker abre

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

function docker(args: string): { ok: boolean; out: string } {
  try {
    return {
      ok: true,
      out: execSync(`docker ${args}`, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim(),
    };
  } catch (e) {
    return { ok: false, out: String((e as Error)?.message ?? e) };
  }
}
function dockerAvailable(): boolean {
  return docker(`inspect -f '{{.Name}}' ${CORE_CONTAINER}`).ok;
}

type BreakerTransition = { at: string; from: string; to: string };
type BreakerSnap = {
  state: string;
  failureCount: number;
  failureThreshold: number;
  cooldownSeconds?: number;
  history: BreakerTransition[];
};
async function breaker(): Promise<BreakerSnap | null> {
  const { status, body } = await apiA<BreakerSnap[]>(
    'GET',
    '/api/federation/breakers',
  );
  if (status !== 200 || !Array.isArray(body) || !body[0]) return null;
  return body[0];
}
/** Quantas transições `→open` há no histórico (prova de CAUSAÇÃO: cresce a cada trip). */
function openTransitions(snap: BreakerSnap | null): number {
  return (snap?.history ?? []).filter((t) => t.to === 'open').length;
}
/**
 * Garante o breaker CLOSED antes do cenário (o Core está NO AR aqui). Se um run
 * anterior o deixou OPEN, a transição `→open` que observaremos depois precisa ser
 * CAUSADA pela nossa queda — não herdada. Self-heal: espera o cooldown e dispara
 * delegações (trial HALF_OPEN bem-sucedido fecha). Devolve `true` se ficou closed.
 */
async function ensureBreakerClosed(passengerId: string): Promise<boolean> {
  for (let i = 0; i < 45; i++) {
    const s = await breaker();
    if (s?.state === 'closed') return true;
    // open/half-open: dispara um gatilho de sucesso (Core no ar → fecha após cooldown).
    await apiA('POST', '/api/rides', {
      passengerId,
      origin: { label: 'warmup', lat: -18.5789, lng: -46.5181 },
      destination: { label: 'warmup', lat: -18.5912, lng: -46.5076 },
    });
    await sleep(2000);
  }
  return (await breaker())?.state === 'closed';
}
/** Gauge `ridefleet_core_breaker_state` (0 closed / 1 half-open / 2 open) do /metrics da api-a. */
async function breakerMetric(): Promise<number | null> {
  const { status, body } = await apiA<string>('GET', '/metrics');
  if (status !== 200 || typeof body !== 'string') return null;
  const m = body.match(/^ridefleet_core_breaker_state\s+([0-9.eE+-]+)/m);
  return m ? Number.parseFloat(m[1]) : null;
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

async function waitCoreDown(maxTries = 20): Promise<boolean> {
  for (let i = 0; i < maxTries; i++) {
    if (!(await coreUp())) return true;
    await sleep(500);
  }
  return false;
}
async function waitCoreUp(maxTries = 40): Promise<boolean> {
  for (let i = 0; i < maxTries; i++) {
    if (await coreUp()) return true;
    await sleep(1000);
  }
  return false;
}

describe.skipIf(!RUN)(
  'T-CORE-40 · Core fora do ar → degradação graciosa do cliente + retomada — REQ 2/4, T4',
  () => {
    beforeAll(() => {
      // nada: o guard de docker/ambiente é por-teste (ctx.skip).
    });

    it('Core parado no meio de delegações → breaker abre + corridas compensam (FAILED) sem perda/crash; Core volta → recupera', async (ctx) => {
      if (!dockerAvailable()) {
        ctx.skip(
          `[T-CORE-40] docker indisponível ou container ${CORE_CONTAINER} ausente — caos não-orquestrável.`,
        );
        return;
      }
      if (!(await alive())) {
        ctx.skip(
          `[T-CORE-40] api-a fora em ${API_A_URL} (GET /health != 200). Suba o overlay.`,
        );
        return;
      }
      const driversA = await availableDriversA();
      if (driversA !== 0) {
        ctx.skip(
          `[T-CORE-40] api-a tem ${driversA} motorista(s) AVAILABLE → corridas casariam local em vez de delegar.`,
        );
        return;
      }
      const pax = await apiA<{ id: string }>('POST', '/api/passengers', {
        name: 'Chaos Pax 40',
      });
      expect([200, 201]).toContain(pax.status);
      const passengerId = pax.body.id;

      // CAUSAÇÃO (review H1): o breaker DEVE estar CLOSED antes da queda — senão a
      // transição `→open` que vamos exigir poderia ser herdada de um run anterior, não
      // causada pela nossa queda. Com o Core no ar, fechamos (self-heal) ou pulamos.
      const becameClosed = await ensureBreakerClosed(passengerId);
      if (!becameClosed) {
        ctx.skip(
          '[T-CORE-40] não consegui levar o breaker da api-a a CLOSED com o Core no ar — ambiente fora.',
        );
        return;
      }
      const openTransBefore = openTransitions(await breaker());

      let coreStopped = false;
      try {
        // ── 1) PARA o Core ────────────────────────────────────────────────
        const stop = docker(`stop ${CORE_CONTAINER}`);
        // Marca ANTES de qualquer asserção: se o stop chegou a parar o Core mas algo
        // falhar adiante, o finally precisa saber que pode haver Core parado. (O finally
        // também é defensivo por si — checa coreUp — mas o flag é um sinal extra.)
        coreStopped = true;
        expect(
          stop.ok,
          `docker stop ${CORE_CONTAINER} falhou: ${stop.out}`,
        ).toBe(true);
        expect(
          await waitCoreDown(),
          'Core deveria ficar inalcançável após o stop',
        ).toBe(true);

        // ── 2) Dispara N corridas na api-a → overflow LOCAL → DELEGATED_OUT ─
        // (marca mesmo com o Core fora: a delegação é decidida localmente; o Core
        //  só é chamado no job de saída assíncrono.) Nenhuma corrida perdida aqui.
        const ids: string[] = [];
        for (let i = 0; i < N_RIDES; i++) {
          const c = await apiA<{ id: string; status: string }>(
            'POST',
            '/api/rides',
            {
              passengerId,
              origin: { label: 'Centro', lat: -18.5789, lng: -46.5181 },
              destination: { label: 'Bairro', lat: -18.5912, lng: -46.5076 },
            },
          );
          expect([200, 201]).toContain(c.status);
          expect(
            c.body.status,
            'corrida sem frota deveria ir p/ DELEGATED_OUT (overflow local)',
          ).toBe('DELEGATED_OUT');
          ids.push(c.body.id);
        }

        // ── 3) Degradação: o breaker ABRE (≥threshold falhas) e o /metrics reflete 2 ─
        let snap: BreakerSnap | null = await breaker();
        for (let i = 0; i < 40; i++) {
          snap = await breaker();
          if (snap?.state === 'open') break;
          await sleep(2000);
        }
        expect(
          snap?.state,
          `breaker deveria ABRIR com o Core fora (estado=${snap?.state}, fc=${snap?.failureCount})`,
        ).toBe('open');
        expect(
          snap!.failureCount,
          `breaker abre em ${BREAKER_THRESHOLD} falhas consecutivas (firsthand: fc=5)`,
        ).toBeGreaterThanOrEqual(BREAKER_THRESHOLD);
        expect(
          await breakerMetric(),
          '/metrics ridefleet_core_breaker_state deveria ser 2 (OPEN)',
        ).toBe(2);
        // CAUSAÇÃO (review H1): uma transição `→open` NOVA aconteceu DEPOIS de fecharmos
        // o breaker → o open foi causado por ESTA queda, não herdado.
        expect(
          openTransitions(snap),
          'deveria haver uma transição closed→open NOVA causada pela queda do Core',
        ).toBeGreaterThan(openTransBefore);

        // ── 4) Compensação: TODAS as corridas → FAILED (nenhuma presa em DELEGATED_OUT) ─
        const finalStates: string[] = [];
        for (let i = 0; i < 35; i++) {
          finalStates.length = 0;
          for (const id of ids) {
            const r = await apiA<{ status: string }>('GET', `/api/rides/${id}`);
            finalStates.push(r.body?.status ?? `http${r.status}`);
          }
          if (finalStates.every((s) => s === 'FAILED')) break;
          await sleep(2000);
        }
        expect(
          finalStates,
          'toda corrida delegada deveria compensar p/ FAILED (decisão A) — nenhuma perdida',
        ).toEqual(ids.map(() => 'FAILED'));

        // DelegationAttempt de cada corrida → FAILED (registro honesto da falha).
        const dels = await apiA<Array<{ rideId: string; status: string }>>(
          'GET',
          '/api/federation/delegations',
        );
        const failedForOurs = (dels.body ?? []).filter(
          (d) => ids.includes(d.rideId) && d.status === 'FAILED',
        );
        expect(
          failedForOurs.length,
          'cada corrida deveria ter um DelegationAttempt FAILED',
        ).toBe(ids.length);

        // SEM crash: a api-a segue viva durante toda a degradação.
        expect(
          await alive(),
          'api-a deveria continuar VIVA (sem crash) sob o Core fora',
        ).toBe(true);

        // ── 5) Core VOLTA (stop/start preserva o DB → grupos/apiKeys intactos) ─
        const startCore = docker(`start ${CORE_CONTAINER}`);
        expect(
          startCore.ok,
          `docker start ${CORE_CONTAINER} falhou: ${startCore.out}`,
        ).toBe(true);
        coreStopped = false;
        expect(
          await waitCoreUp(),
          'Core deveria voltar a responder /health',
        ).toBe(true);

        // Grupos preservados (DB do Core intacto no stop/start): group-17 (api-a) ainda registrado.
        const probe: CoreSession = await createSession({
          groupId: 'fed-chaos-40-probe',
          groupName: 'Chaos40 Probe',
          serviceUrl: 'http://fed-chaos-40-probe:9999',
        });
        const groupsRes = await fetch(
          `${process.env.CORE_BASE_URL ?? 'http://localhost:8080'}/api/v1/groups`,
          {
            headers: { 'X-API-Key': probe.apiKey },
          },
        );
        const groups = groupsRes.ok
          ? ((await groupsRes.json()) as Array<{ groupId: string }>)
          : [];
        expect(
          groups.some((g) => g.groupId === 'group-17'),
          'group-17 (api-a) deveria seguir registrado após o restart (DB do Core preservado)',
        ).toBe(true);

        // ── 6) Recuperação: após o cooldown, uma nova delegação fecha o breaker ─
        // Espera o cooldown elapsar (snapshot expõe cooldownSeconds quando OPEN).
        for (let i = 0; i < 40; i++) {
          const s = await breaker();
          if (!s || s.state !== 'open' || (s.cooldownSeconds ?? 0) <= 0) break;
          await sleep(1000);
        }
        // Dispara uma corrida de recuperação: o requestAuction (Core no ar) é o trial
        // HALF_OPEN bem-sucedido → o breaker FECHA. (O desfecho da corrida é irrelevante.)
        let closed = false;
        for (let i = 0; i < 25; i++) {
          const s = await breaker();
          if (s?.state === 'closed') {
            closed = true;
            break;
          }
          // Enquanto não fechou, mantém disparando gatilhos de sucesso (idempotente).
          await apiA('POST', '/api/rides', {
            passengerId,
            origin: { label: 'C', lat: -18.5789, lng: -46.5181 },
            destination: { label: 'B', lat: -18.5912, lng: -46.5076 },
          });
          await sleep(2000);
        }
        expect(
          closed,
          'breaker deveria FECHAR após o Core voltar + um trial bem-sucedido (recuperação)',
        ).toBe(true);
        expect(
          await breakerMetric(),
          '/metrics ridefleet_core_breaker_state deveria voltar a 0 (CLOSED)',
        ).toBe(0);
        expect(
          await alive(),
          'api-a deveria continuar viva após a retomada',
        ).toBe(true);

        console.warn(
          `[T-CORE-40] RAN — Core fora: breaker abriu (fc=${snap!.failureCount}, metric=2), ${ids.length} corridas → FAILED ` +
            `(0 perdidas, api-a viva); Core voltou (grupos intactos) → breaker FECHOU (metric=0).`,
        );
      } finally {
        // SEGURANÇA (review H2): garante o Core de volta INCONDICIONALMENTE — se ele
        // estiver fora no fim (asserção falhou no meio, ou o `docker stop` parou o Core
        // mas o execSync lançou antes de setar a flag), re-sobe e espera saudável. Não
        // depende do flag `coreStopped` (que pode estar dessincronizado do estado real).
        void coreStopped;
        if (!(await coreUp())) {
          docker(`start ${CORE_CONTAINER}`);
          await waitCoreUp();
        }
      }
    }, 240000);
  },
);
