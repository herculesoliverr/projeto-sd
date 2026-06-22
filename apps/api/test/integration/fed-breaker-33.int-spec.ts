import { beforeAll, describe, expect, it } from 'vitest';
import {
  CORE_BASE_URL,
  createSession,
  uniqueGroupId,
  uniqueId,
  ORIGIN,
  DESTINATION,
  type CoreSession,
} from './core-helpers';

/**
 * T-CORE-33 — Circuit breaker do Core POR GRUPO. **REQ 4, T4.**
 *
 * Objetivo (spec §7): "N falhas (locks expirados) de um grupo → Core abre breaker (503)
 * → recuperação CLOSED→OPEN→HALF_OPEN→CLOSED." + (b) "validar que o NOSSO
 * CoreClientService lida com 503 sem quebrar (degrada)."
 *
 * ── ESCOPO ──
 * Cobre o **breaker do CORE (parte a)**: o ciclo CLOSED→OPEN→HALF_OPEN→CLOSED de um grupo
 * faltoso + o efeito **503** em `POST /locks`. A **parte (b)** ("nosso cliente lida com
 * 503") é client-side e é coberta por UNIT — `core-client.contract.spec.ts` ("degrades on
 * Core 503 …"): um 503 é classificado como falha pelo nosso breaker e `acquireLock`
 * degrada para `false` sem lançar.
 *
 * ── Caracterização firsthand (código + sondas; ver spec §10.1) ──
 *  - `circuit_breaker_manager.py`: `FAILURE_THRESHOLD=2` (`# temporario`),
 *    `RECOVERY_TIMEOUT=20`. Trip = `fail_counter > threshold` (`circuit_breaker.py:36`) →
 *    abre na **3ª** falha (counter>2). 🔴 a spec/contrato §2 diz "2 falhas" → discrepância.
 *  - Métrica: `ridefleet_circuit_breaker_state{service="<group>"}` (0/1/2).
 *  - `lock_monitor`(5s) faz `fail_increment(held_by)` p/ QUALQUER lock expirado — inclusive
 *    de uma corrida em estado TERMINAL (o `fail_increment` da linha 57 do `lock_monitor.py`
 *    roda ANTES do skip-de-terminal da linha 66). O breaker gateia POST /locks e PATCH
 *    /status com 503 `CIRCUIT_BREAKER_OPEN`; `success()` (acquire/patch OK) reseta p/ CLOSED;
 *    o getter `state` faz lazy OPEN→HALF_OPEN após `RECOVERY_TIMEOUT`.
 *
 * ── Indução das falhas — TERMINAL-RIDE (firsthand: confiável, sem corrida com o leilão) ──
 * O desafio: induzir a expiração de um lock SEM que o ciclo de vida do leilão o remova
 * antes do monitor contá-lo. Firsthand: num lock de corrida ATIVA, o leilão TRANSFERE o
 * lock ao vencedor (se casa) ou o cancelamento o REMOVE, racing o `lock_monitor` (5s) de
 * forma não-determinística. **Solução:** a vítima CANCELA a própria corrida primeiro
 * (`request→cancelled`, transição de cliente sem lock — T-CORE-13) e SÓ ENTÃO adquire um
 * lock curto na corrida TERMINAL. Sem leilão ativo → sem match/transfer, sem cancel-racing
 * → o lock expira limpo e o monitor conta (`fail_increment`). Provado firsthand (probe:
 * 4 expirações terminal-ride → OPEN em ~5s → HALF_OPEN em ~25s).
 *
 * `LOCK_TTL` > duração da fase de setup (cancel+acquire chamam `success()`/reset): todos
 * os resets terminam ANTES de qualquer expiração → o monitor acumula sem reset intercalar.
 *
 * Só precisa do Core no ar (vítima é `CoreSession`; NÃO usa overlay/mock — não há leilão a
 * manter aberto). Pré-condição: Core enxuto.
 */
const RUN = process.env.CORE_UP === '1';

const EXPIRATIONS = 5; // > threshold real (3 = counter>2); margem
const LOCK_TTL = 8; // s — > duração do setup (cancel+acquire de N corridas) p/ não haver reset
const RECOVERY_TIMEOUT = 20; // s (espelha o Core)
const MAX_GROUPS = 12;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Estado do breaker de `service` em /metrics (0/1/2); null se a série não existe. Parser defensivo. */
async function breakerState(service: string): Promise<number | null> {
  const res = await fetch(`${CORE_BASE_URL}/metrics`);
  if (!res.ok) return null;
  const txt = await res.text();
  const re = new RegExp(
    `^ridefleet_circuit_breaker_state\\{[^}]*service="${service.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^}]*\\}\\s+([0-9eE.+-]+)`,
    'm',
  );
  const m = txt.match(re);
  if (!m) return null;
  const v = Number.parseFloat(m[1]);
  return Number.isFinite(v) ? v : null;
}

async function pollBreaker(
  service: string,
  want: number,
  maxTries: number,
  intervalMs: number,
): Promise<number | null> {
  let last: number | null = null;
  for (let i = 0; i < maxTries; i++) {
    last = await breakerState(service);
    if (last === want) return last;
    await sleep(intervalMs);
  }
  return last;
}

describe.skipIf(!RUN)(
  'T-CORE-33 · circuit breaker do Core por grupo — REQ 4/T4',
  () => {
    let victim: CoreSession;
    let groupCount = 0;

    beforeAll(async () => {
      victim = await createSession({
        groupId: uniqueGroupId('breaker-victim'),
        groupName: 'Breaker Victim 33',
        serviceUrl: 'http://breaker-victim:9999',
      });
      const res = await fetch(`${CORE_BASE_URL}/api/v1/groups`, {
        headers: { 'X-API-Key': victim.apiKey },
      });
      const list = res.ok ? ((await res.json()) as unknown[]) : [];
      groupCount = Array.isArray(list) ? list.length : 0;
    });

    /** Cria uma corrida, CANCELA (terminal → sem leilão ativo) e adquire um lock ttl curto. */
    async function makeExpiringLock(i: number): Promise<void> {
      const { body } = await victim.createRide({
        passengerId: uniqueId(`pax-brk-${i}`),
        passengerName: 'Breaker Pax',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 10,
      });
      const uuid = (body as { rideUuid: string }).rideUuid;
      // request→cancelled (cliente, sem lock — T-CORE-13). Best-effort: se o leilão sem
      // participantes já cancelou, a corrida já é terminal (ok).
      await victim.patchStatus(uuid, 'cancelled');
      // Lock curto numa corrida TERMINAL: expira sem match/transfer; o monitor conta.
      const acq = await victim.acquireLock(uuid, LOCK_TTL);
      expect(acq.status).toBe(200);
    }

    it('CLOSED→OPEN→HALF_OPEN→CLOSED + 503 enquanto OPEN (REQ 4, lado-Core)', async () => {
      if (groupCount > MAX_GROUPS) {
        console.warn(
          `[T-CORE-33] PULADO: Core poluído (${groupCount} > ${MAX_GROUPS}). Recrie o Core ENXUTO.`,
        );
        return;
      }

      // Estado inicial: CLOSED (0) ou série inexistente (null) — nunca OPEN.
      const before = await breakerState(victim.groupId);
      expect(before === null || before === 0).toBe(true);

      // ── 1) CLOSED→OPEN: EXPIRATIONS locks terminal-ride expiram → fail_increment ──
      // SEQUENCIAL: todos os cancel/acquire (que chamam success()/reset) terminam ANTES
      // de qualquer expiração (LOCK_TTL > setup) → o monitor acumula sem reset intercalar.
      for (let i = 0; i < EXPIRATIONS; i++) await makeExpiringLock(i);
      const opened = await pollBreaker(victim.groupId, 1, 20, 1000); // ~20s
      expect(
        opened,
        `breaker não abriu após ${EXPIRATIONS} expirações terminal-ride (estado=${opened}). Trip do Core ` +
          `é counter>2 (3 falhas); lock_monitor roda a cada 5s.`,
      ).toBe(1);
      console.warn('[T-CORE-33] CLOSED→OPEN ✓ (breaker=1 após expirações)');

      // ── 2) Efeito do OPEN: POST /locks da vítima → 503 CIRCUIT_BREAKER_OPEN ───────
      const probe = await victim.createRide({
        passengerId: uniqueId('pax-brk-503'),
        passengerName: 'Breaker Pax 503',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 10,
      });
      const probeUuid = (probe.body as { rideUuid: string }).rideUuid;
      const blocked = await victim.acquireLock(probeUuid, 30);
      expect(
        blocked.status,
        'POST /locks deveria ser 503 com o breaker OPEN',
      ).toBe(503);
      expect((blocked.body as { error?: string }).error).toBe(
        'CIRCUIT_BREAKER_OPEN',
      );
      console.warn(
        '[T-CORE-33] OPEN gateia POST /locks → 503 CIRCUIT_BREAKER_OPEN ✓',
      );

      // ── 3) OPEN→HALF_OPEN: após RECOVERY_TIMEOUT, o scrape revela 2 (HALF_OPEN) ────
      await sleep((RECOVERY_TIMEOUT + 2) * 1000);
      const half = await pollBreaker(victim.groupId, 2, 15, 1000);
      expect(
        half,
        `esperava HALF_OPEN (2) após ${RECOVERY_TIMEOUT}s; obtido ${half}`,
      ).toBe(2);
      console.warn(
        '[T-CORE-33] OPEN→HALF_OPEN ✓ (breaker=2 após RECOVERY_TIMEOUT)',
      );

      // ── 4) HALF_OPEN→CLOSED: um POST /locks BEM-SUCEDIDO chama success() → CLOSED ──
      const rec = await victim.createRide({
        passengerId: uniqueId('pax-brk-rec'),
        passengerName: 'Breaker Pax Recovery',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: 10,
      });
      const recUuid = (rec.body as { rideUuid: string }).rideUuid;
      const recAcq = await victim.acquireLock(recUuid, 30); // HALF_OPEN permite → 200 → success()
      expect(
        recAcq.status,
        'em HALF_OPEN o POST /locks deveria ser permitido (200)',
      ).toBe(200);
      const closed = await pollBreaker(victim.groupId, 0, 10, 500);
      expect(
        closed,
        `esperava CLOSED (0) após sucesso em HALF_OPEN; obtido ${closed}`,
      ).toBe(0);
      console.warn(
        '[T-CORE-33] HALF_OPEN→CLOSED ✓ (success() resetou o breaker)',
      );
    }, 120000);
  },
);
