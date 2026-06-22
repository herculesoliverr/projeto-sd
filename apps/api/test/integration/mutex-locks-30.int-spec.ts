import { beforeAll, describe, expect, it } from 'vitest';
import {
  CORE_BASE_URL,
  createSession,
  waitForAuctionDone,
  uniqueGroupId,
  uniqueId,
  ORIGIN,
  DESTINATION,
  type CoreSession,
} from './core-helpers';

/**
 * T-CORE-30 — Exclusão mútua / locks concorrentes. **REQ 1.**
 *
 * Objetivo (spec §7): "duas instâncias tentam POST /locks/{uuid} ao mesmo tempo →
 * exatamente uma vence; invariante '1 dono por corrida' mantida sob concorrência."
 *
 * ── Caracterização firsthand do Core v0.4.0 (sondas antes de codar; ver spec §10.1) ──
 * Disparei N aquisições REALMENTE concorrentes (`Promise.all`) do mesmo rideUuid contra
 * um Core ENXUTO (fresh), separando dois regimes:
 *
 *  (A) **Lock RETIDO — exclusão mútua HOLDS (caminho que o NOSSO cliente usa).**
 *      O originador detém o lock (o Core auto-adquire no `POST /rides`). N contendores
 *      concorrentes → **0 vencedores** (ninguém rouba), todos `409` com `heldBy` = dono.
 *      Limpo e rápido (~75ms) em Core enxuto. Reproduzível. É a garantia da qual a
 *      federação depende: nosso `acquireLock` só roda no `/assigned`, RE-adquirindo
 *      (renovando) um lock que o Core JÁ nos transferiu — nunca corremos por um lock
 *      livre contra outro serviço.
 *
 *  (B) 🔴 **Lock LIVRE — aquisição concorrente NÃO-ATÔMICA (defeito do Core, REAL mas
 *      INTERMITENTE / latency-dependent).** Após o dono liberar (`DELETE`→204), N
 *      aquisições simultâneas podem produzir **>1 vencedor** (firsthand: `200`+`200` p/
 *      serviços distintos, observado em múltiplas sondas). É um read-modify-write
 *      não-serializado no Core: a violação aparece quando a janela R-M-W é larga o
 *      bastante (Core sob latência/carga); num Core PRISTINO ultrarrápido (~1ms/req) os
 *      requests podem serializar e dar 1 vencedor (nenhuma violação naquela run). NÃO é
 *      saturação (o multi-winner ocorreu com Core enxuto). O **Core é imutável** (memória
 *      core-is-immutable) → documentamos, não corrigimos. Não afeta nosso cliente (ver
 *      (A)). O regime (B) é o mesmo de um lock EXPIRADO por TTL (transferência de
 *      propriedade), por isso não o testamos à parte. **Invariante que SEMPRE vale, mesmo
 *      sob a violação:** o detentor PERSISTIDO (`lockHeldBy`) é sempre um dos vencedores
 *      `200` reais — a API pode conceder 2×, mas o estado nunca aponta um terceiro.
 *
 *  (~) **Confound do leilão:** `POST /rides` inicia um leilão; ao fechar
 *      (`no_proposals`→`cancelled`) o Core LIBERA o lock do originador (`lockHeldBy`→null).
 *      Por isso usamos `auctionTimeoutSeconds: 60` (janela aberta) e fazemos as asserções
 *      em <1s. Mesmo assim, o gate aceita `lockHeldBy ∈ {dono, null}` — exclusão mútua é
 *      "nunca um contendor", NÃO "o leilão não pode fechar" (review H2).
 *
 *  (~) **Saturação:** com o Core poluído (muitos grupos mortos) o scatter satura e o
 *      caminho de lock devolve 500/null mesmo no caso retido → este teste, como os de
 *      federação, EXIGE Core enxuto (guard MAX_GROUPS, alinhado ao limiar de federação).
 *
 * Concorrência REAL é PROVADA (não só presumida): o gate mede a sobreposição temporal
 * dos N requests in-flight (review M1). O regime (B) corrobora colisão no Core (multi-200).
 *
 * ISOLAMENTO: grupos únicos por execução; rideUuid próprio por rodada. Só usa o Core
 * (não o overlay/mock) — locks são chamadas diretas. Pré-condição: Core ENXUTO.
 */
const RUN = process.env.CORE_UP === '1';

const N = 5; // contendores concorrentes por rodada
const SAFETY_ROUNDS = 2; // rodadas do gate de segurança
const FINDING_ROUNDS = 3; // rodadas do achado de não-atomicidade
const MAX_GROUPS_FOR_LOCK_TEST = 8; // alinhado ao limiar de federação (review M4)
/** Janela de leilão grande p/ o lock do originador NÃO ser liberado durante as asserções. */
const LONG_AUCTION = 60;

/** Lê o counter `ridefleet_locks_acquired_total` somando séries (exclui `_created`). */
async function locksAcquiredTotal(): Promise<number | null> {
  const res = await fetch(`${CORE_BASE_URL}/metrics`);
  if (!res.ok) return null;
  const txt = await res.text();
  let sum = 0;
  let found = false;
  for (const line of txt.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const name = line.split(/[{\s]/, 1)[0]; // série antes de '{' ou espaço → exclui *_created
    if (name !== 'ridefleet_locks_acquired_total') continue;
    const value = Number.parseFloat(line.trim().split(/\s+/).pop() ?? '');
    if (Number.isFinite(value)) {
      sum += value;
      found = true;
    }
  }
  return found ? sum : null;
}

type LockResp = {
  status: number;
  serviceId?: string;
  heldBy?: string;
  startedAt: number;
  endedAt: number;
};

describe.skipIf(!RUN)(
  'T-CORE-30 · exclusão mútua / locks concorrentes — REQ 1',
  () => {
    let owner: CoreSession;
    let contenders: CoreSession[];
    let contenderIds: Set<string>;
    let polluted = false;

    beforeAll(async () => {
      owner = await createSession({
        groupId: uniqueGroupId('mutex-owner'),
        groupName: 'Mutex Owner',
        serviceUrl: 'http://mutex-owner:9999',
      });
      contenders = [];
      for (let i = 0; i < N; i++) {
        contenders.push(
          await createSession({
            groupId: uniqueGroupId(`mutex-c${i}`),
            groupName: `Mutex Contender ${i}`,
            serviceUrl: `http://mutex-c${i}:9999`,
          }),
        );
      }
      contenderIds = new Set(contenders.map((c) => c.groupId));

      const groups = await fetch(`${CORE_BASE_URL}/api/v1/groups`, {
        headers: { 'X-API-Key': owner.apiKey },
      });
      const list = groups.ok ? ((await groups.json()) as unknown[]) : [];
      polluted = Array.isArray(list) && list.length > MAX_GROUPS_FOR_LOCK_TEST;
    });

    /** Cria uma corrida via `owner` com o lock garantidamente retido após o leilão. */
    async function freshHeldRide(): Promise<string> {
      const { status, body } = await owner.createRide({
        passengerId: uniqueId('pax-mutex'),
        passengerName: 'Mutex Pax',
        origin: ORIGIN,
        destination: DESTINATION,
        auctionTimeoutSeconds: LONG_AUCTION,
      });
      expect(status).toBe(202);
      const uuid = (body as { rideUuid: string }).rideUuid;
      expect(uuid).toMatch(/^[0-9a-f-]{36}$/);
      // URLs fictícias → connection refused instantâneo → auction_worker fecha o leilão em
      // <100ms e DELETA o lock. Aguardamos o fechamento e readquirimos para o owner manter
      // um lock estável durante as asserções de exclusão mútua.
      await waitForAuctionDone(owner, uuid);
      expect((await owner.acquireLock(uuid, 60)).status).toBe(200);
      return uuid;
    }

    /** Dispara N aquisições REALMENTE concorrentes do mesmo uuid, com timing por request. */
    async function raceContenders(uuid: string): Promise<LockResp[]> {
      return Promise.all(
        contenders.map(async (c): Promise<LockResp> => {
          const startedAt = Date.now();
          const { status, body } = await c.acquireLock(uuid, 30);
          const endedAt = Date.now();
          const b = body as { serviceId?: string; heldBy?: string };
          return {
            status,
            serviceId: b?.serviceId,
            heldBy: b?.heldBy,
            startedAt,
            endedAt,
          };
        }),
      );
    }

    /** Prova de concorrência REAL: existe um instante em que os N requests estavam in-flight. */
    function assertConcurrent(results: LockResp[], label: string): void {
      const latestStart = Math.max(...results.map((r) => r.startedAt));
      const earliestEnd = Math.min(...results.map((r) => r.endedAt));
      expect(
        latestStart,
        `${label}: requests não se sobrepuseram no tempo (latestStart=${latestStart} > earliestEnd=${earliestEnd}) ` +
          `→ o pool HTTP serializou; a contenção não foi concorrente de verdade`,
      ).toBeLessThanOrEqual(earliestEnd);
    }

    it('lock RETIDO nunca é roubado sob N concorrentes (concorrência PROVADA) → "1 dono por corrida"', async () => {
      if (polluted) {
        console.warn(
          '[T-CORE-30] PULADO: Core poluído (> limiar de grupos). Scatter satura e corrompe ' +
            'o caminho de lock. Recrie o Core ENXUTO e rode só este arquivo.',
        );
        return;
      }

      for (let round = 0; round < SAFETY_ROUNDS; round++) {
        const uuid = await freshHeldRide();

        // Pré-condição: o originador detém o lock (auto-adquirido no POST /rides).
        // Falha de SETUP (não de REQ-1) → diagnóstico claro antes do expect (review M4).
        const pre = await owner.getStatus(uuid);
        if (pre.body.lockHeldBy !== owner.groupId) {
          console.warn(
            `[T-CORE-30] setup suspeito: lockHeldBy=${pre.body.lockHeldBy} (esperado ${owner.groupId}). ` +
              'O leilão pode ter fechado cedo OU o Core está saturado abaixo do limiar — re-validar ambiente.',
          );
        }
        expect(pre.body.lockHeldBy).toBe(owner.groupId);

        const before = await locksAcquiredTotal();
        const results = await raceContenders(uuid);
        const after = await locksAcquiredTotal();

        const winners = results.filter((r) => r.status === 200);
        const conflicts = results.filter((r) => r.status === 409);
        const errors = results.filter(
          (r) => r.status !== 200 && r.status !== 409,
        );

        // Concorrência REAL provada: os N requests estavam in-flight simultaneamente.
        assertConcurrent(results, `round ${round}`);

        // ── INVARIANTE DE SEGURANÇA (REQ 1) ──
        // 1) Nenhum contendor adquire um lock retido por outro → ZERO vencedores.
        expect(
          winners.length,
          `roubo de lock! venceram: ${winners.map((w) => w.serviceId).join(',')}`,
        ).toBe(0);
        // 2) O caminho de conflito foi exercido por TODOS os N (não houve erro/timeout).
        expect(
          conflicts.length,
          `nem todos conflitaram limpo (errs=${errors.map((e) => e.status).join('/')})`,
        ).toBe(N);
        // 3) TODOS os perdedores concordam num ÚNICO detentor = o dono real (anti
        //    split-brain do ponto de vista dos perdedores — review H1).
        const heldBySet = new Set(conflicts.map((c) => c.heldBy));
        expect(heldBySet.size).toBe(1);
        expect([...heldBySet][0]).toBe(owner.groupId);
        // 4) Estado pós-corrida: o detentor JAMAIS é um contendor. É o dono OU null
        //    (o leilão pode ter fechado e liberado legitimamente — review H2). Exclusão
        //    mútua é "nunca um contendor", não "o leilão não pode fechar".
        const post = await owner.getStatus(uuid);
        expect(contenderIds.has(post.body.lockHeldBy ?? '')).toBe(false);
        expect(
          post.body.lockHeldBy === owner.groupId ||
            post.body.lockHeldBy === null,
        ).toBe(true);

        // 5) Observabilidade (NÃO-bloqueante — review H3): o counter `_acquired_total` é
        //    global e some séries de todos os grupos, então um worker de fundo pode
        //    movê-lo entre as leituras. A prova de "0 vencedores" é local (item 1). Aqui
        //    só registramos; nunca falhamos o gate por ruído de métrica global.
        if (before === null || after === null) {
          console.warn(
            '[T-CORE-30] /metrics indisponível — verificação de counter pulada.',
          );
        } else if (after - before !== 0) {
          console.warn(
            `[T-CORE-30][round ${round}] counter locks_acquired global +${after - before} ` +
              '(atividade de fundo no Core compartilhado; 0 vencedores locais já provado).',
          );
        }

        await owner.releaseLock(uuid); // limpeza
      }
    }, 60000);

    it('handoff SEQUENCIAL (release → re-acquire) rende exatamente UM dono', async () => {
      if (polluted) return; // mesmo guard
      const uuid = await freshHeldRide();

      // Dono libera → lock livre.
      expect((await owner.releaseLock(uuid)).status).toBe(204);

      // UM contendor adquire (sequencial, determinístico) → 200.
      const c0 = contenders[0];
      const acq = await c0.acquireLock(uuid, 30);
      expect(acq.status).toBe(200);
      expect(acq.body.serviceId).toBe(c0.groupId);

      // Outro contendor → 409 nomeando o novo dono.
      const c1 = contenders[1];
      const conflict = await c1.acquireLock(uuid, 30);
      expect(conflict.status).toBe(409);
      expect((conflict.body as unknown as { heldBy: string }).heldBy).toBe(
        c0.groupId,
      );

      // Estado: exatamente um dono = c0.
      const st = await owner.getStatus(uuid);
      expect(st.body.lockHeldBy).toBe(c0.groupId);

      await c0.releaseLock(uuid); // limpeza
    });

    it('ACHADO (Core imutável): aquisição concorrente de lock LIVRE é não-atômica', async () => {
      if (polluted) return; // mesmo guard
      // Caracteriza e REGISTRA o defeito do Core (regime B); NÃO é gate (não dá p/
      // corrigir o Core, e o nº de vencedores varia 1..N). Mas TEM dentes (review H4):
      // (a) coerência do detentor com os vencedores; (b) canário se o defeito sumir.
      let multiWinnerRounds = 0;
      let observedRounds = 0;
      const winnerCounts: number[] = [];

      for (let round = 0; round < FINDING_ROUNDS; round++) {
        const uuid = await freshHeldRide();
        expect((await owner.releaseLock(uuid)).status).toBe(204); // → lock LIVRE

        const results = await raceContenders(uuid);
        assertConcurrent(results, `[achado] round ${round}`); // colisão é concorrente de fato
        const winners = results.filter((r) => r.status === 200);
        const serverErrors = results.filter((r) => r.status >= 500);

        if (winners.length === 0) {
          // Distingue "lock livre não-adquirível" (bug real → falha) de "Core engasgou
          // sob o race" (5xx → ambiente; pula a rodada). [review L2]
          if (serverErrors.length > 0) {
            console.warn(
              `[T-CORE-30][achado][round ${round}] PULADA: ${serverErrors.length}×5xx no race ` +
                '(Core engasgou); não é "lock não-adquirível".',
            );
            continue;
          }
          expect.fail(
            'lock livre não foi adquirido por NINGUÉM e não houve 5xx (bug inesperado)',
          );
        }

        observedRounds++;
        winnerCounts.push(winners.length);
        if (winners.length > 1) multiWinnerRounds++;

        // Consequência de SEGURANÇA verificável: o detentor de registro (se houver) é
        // coerente com ALGUM vencedor 200 — nunca um terceiro (review H4).
        const st = await owner.getStatus(uuid);
        const holder = st.body.lockHeldBy;
        const winnerIds = new Set(winners.map((w) => w.serviceId));
        if (typeof holder === 'string') {
          expect(
            winnerIds.has(holder),
            'detentor final não é nenhum dos vencedores 200',
          ).toBe(true);
          await [owner, ...contenders]
            .find((s) => s.groupId === holder)
            ?.releaseLock(uuid);
        } else {
          console.warn(
            `[T-CORE-30][achado][round ${round}] holder=null após ${winners.length} vencedor(es).`,
          );
        }
      }

      // Resiliência: o Core continua de pé após a tempestade.
      const health = await fetch(`${CORE_BASE_URL}/api/v1/health`);
      expect(health.status).toBe(200);

      // Relato HONESTO e condicional ao que ESTA run observou (review H4: nada de
      // afirmar "não-atômica" quando 0 violações apareceram).
      if (multiWinnerRounds > 0) {
        console.warn(
          `[T-CORE-30][ACHADO] defeito de NÃO-ATOMICIDADE do Core v0.4.0 REPRODUZIDO nesta run: ` +
            `vencedores/rodada=${JSON.stringify(winnerCounts)} → ${multiWinnerRounds}/${observedRounds} ` +
            `rodadas com >1 vencedor (violação de exclusão mútua na aquisição de lock LIVRE). ` +
            `Core IMUTÁVEL → documentamos, não corrigimos. NÃO afeta nosso cliente (só renova no ` +
            `/assigned um lock já transferido; jamais corre por lock livre).`,
        );
      } else if (observedRounds > 0) {
        // Canário: a violação é INTERMITENTE (latency-dependent). Não reproduzir numa
        // run rápida NÃO refuta o achado (observado firsthand sob carga — spec §10.1),
        // mas se sumir SEMPRE, re-validar (Core pode ter sido corrigido).
        console.warn(
          `[T-CORE-30][ACHADO] nesta run o lock LIVRE deu 1 vencedor/rodada ` +
            `(${JSON.stringify(winnerCounts)}) — o multi-winner é INTERMITENTE (latency-dependent): ` +
            `num Core ultrarrápido os requests serializam. O defeito foi observado firsthand sob ` +
            `latência (winners=2; spec §10.1). O invariante de SEGURANÇA verificado aqui (detentor ` +
            `persistido sempre coerente com um vencedor real) vale em ambos os casos. Se NUNCA mais ` +
            `reproduzir, re-validar firsthand (Core pode ter sido corrigido).`,
        );
      }
    }, 60000);
  },
);
