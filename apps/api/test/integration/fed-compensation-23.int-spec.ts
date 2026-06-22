import { beforeAll, describe, expect, it } from 'vitest';
import { CoreSession, createSession } from './core-helpers';

/**
 * T-CORE-23 — Sem propostas → cancelamento no Core + compensação local. **REQ 2, T4.**
 *
 * Cenário (provado firsthand por curl antes de codar — ver spec §10.1):
 *   1. api-a (`group-17`, SEM frota) recebe um pedido → overflow → `DELEGATED_OUT`
 *      (`delegatedToService:'core-pending'`) → fila `ride-outbound` → `requestAuction`
 *      → `POST /api/v1/rides` no Core (`auctionTimeoutSeconds:10`).
 *   2. O Core faz *scatter*. TODOS passam: mock-partner em **MODE=pass** (204);
 *      api-b (`group-17b`) **SEM motorista disponível** → passa (204); o originador é
 *      excluído do próprio leilão. → **0 propostas** → o Core fecha `no_proposals` e
 *      transita a corrida para **`cancelled`** (sem re-leilão).
 *   3. **A compensação NOSSA dispara (GAP-2):** o `trackOutboundOutcome` da api-a faz
 *      polling de `GET /rides/{uuid}/status` (janela ~60s) e vê o estado terminal
 *      `cancelled` → `applyOutboundTerminal` → `compensateDelegationFailure` → a
 *      corrida local vai **`DELEGATED_OUT → FAILED`** (transição legal; decisão A),
 *      registra o evento `delegation_failed` e **preserva `delegatedToService`**
 *      (que segue `core-pending`, pois nenhum vencedor foi capturado).
 *   4. Asserções: (Core) corrida `cancelled`, `/proposals` fechado com `winner:null` e
 *      0 aceitas; (api-a) corrida local `FAILED`, `delegatedToService` ainda
 *      `core-pending`, evento `delegation_failed` presente e SEM
 *      `ride_outbound_assigned`/`ride_outbound_completed`; e **registro ÚNICO** em
 *      `DelegationAttempt` (1 linha, `rideStatus:FAILED`) — sem duplicar por re-tentativa.
 *
 * CORRELAÇÃO de SAÍDA (firsthand, idêntica ao T-CORE-20): o id LOCAL da api-a NÃO é
 *   o `rideUuid` do Core. Correlacionamos por **diff de snapshot** do conjunto de
 *   `rideUuid` (originServiceId=group-17) antes/depois de originar. As asserções de
 *   compensação são LOCAIS (id local), não precisam do uuid.
 *
 * Guards (pula limpo, NÃO falha) — só precondições de AMBIENTE: Core fora
 *   (`CORE_UP!=1`); mock fora de `pass` (em accept haveria proposta → não cancela);
 *   Core poluído (> limiar de scatter, ENV-3).
 *
 * Pré-requisito de ambiente: Core ENXUTO + api-a/api-b (imagem combinada com os
 * fixes) + mock em **MODE=pass**. O teste GARANTE que a api-b não tem motorista
 * disponível (remove os AVAILABLE), senão ela proporia e não haveria cancelamento.
 */
const RUN = process.env.CORE_UP === '1';

const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://localhost:8080';
/** api-a = ORIGINADOR sem frota (SERVICE_ID=group-17). */
const API_A_URL = process.env.API_A_BASE_URL ?? 'http://localhost:3200';
/** api-b = parceiro que DEVE passar (sem motorista) p/ o leilão ficar sem propostas. */
const API_B_URL = process.env.API_B_BASE_URL ?? 'http://localhost:3100';
/** Mock-partner: precisa estar em MODE=pass (declina) p/ não haver propostas. */
const MOCK_URL = process.env.MOCK_PARTNER_BASE_URL ?? 'http://localhost:8090';

const ORIGINATOR_GROUP_ID = 'group-17';
const OBS_GROUP_ID = 'fed-obs-23';
const MAX_GROUPS_FOR_FEDERATION = 8;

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
};
type LocalEvent = {
  event: string;
  serviceOrigin?: string;
  logicalTimestamp: string | null;
};
type Driver = { id: string; availability?: string };
type DelegationAttempt = {
  id: string;
  rideId: string;
  status: string;
  targetService: string | null;
  failureReason: string | null;
  rideStatus: string | null;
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

/** Remove os motoristas AVAILABLE da api-b. Retorna quantos removeu, ou -1 se a leitura falhar. */
async function ensureNoAvailableDriverB(): Promise<number> {
  const { status, body } = await apiB<Driver[]>('GET', '/api/drivers');
  if (status !== 200 || !Array.isArray(body)) return -1;
  const available = body.filter(
    (d) => (d.availability ?? '').toUpperCase() === 'AVAILABLE',
  );
  for (const d of available) await apiB('DELETE', `/api/drivers/${d.id}`);
  return available.length;
}

/** Conta motoristas AVAILABLE na api-b. POSTCONDIÇÃO do cenário = 0 (senão propõe). -1 se a leitura falhar. */
async function countAvailableDriversB(): Promise<number> {
  const { status, body } = await apiB<Driver[]>('GET', '/api/drivers');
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
  base: string,
  rideId: string,
  predicate: (r: LocalRide) => boolean,
  maxTries = 60,
  intervalMs = 1000,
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

/** Tentativas de delegação da api-a para uma corrida (endpoint real /api/federation/delegations). */
async function delegationsForRide(
  rideId: string,
): Promise<DelegationAttempt[]> {
  const { status, body } = await apiA<DelegationAttempt[]>(
    'GET',
    '/api/federation/delegations',
  );
  if (status !== 200 || !Array.isArray(body)) return [];
  return body.filter((d) => d.rideId === rideId);
}

describe.skipIf(!RUN)(
  'T-CORE-23 · sem propostas → cancelamento + compensação local — REQ 2/T4',
  () => {
    let mode: string | null = null;
    beforeAll(async () => {
      mode = await mockMode();
    });

    it('api-a delega → 0 propostas → Core cancela → compensação local (DELEGATED_OUT→FAILED), 1 DelegationAttempt', async () => {
      if (mode !== 'pass') {
        console.warn(
          `[T-CORE-23] PULADO: mock-partner mode='${mode}' (esperado 'pass' p/ NÃO haver ` +
            `propostas — em accept o mock proporia e o leilão não cancelaria). Suba o overlay ` +
            `com MOCK_MODE=pass. Precondição de ambiente.`,
        );
        return;
      }

      const obs = await createSession({
        groupId: OBS_GROUP_ID,
        groupName: 'Fed Observer 23',
        serviceUrl: `http://${OBS_GROUP_ID}:9999`,
        contactEmail: `${OBS_GROUP_ID}@ufv.br`,
      });

      const groupCount = await coreGroupCount(obs);
      if (groupCount > MAX_GROUPS_FOR_FEDERATION) {
        console.warn(
          `[T-CORE-23] PULADO: Core com ${groupCount} grupos (> ${MAX_GROUPS_FOR_FEDERATION}). ` +
            `Scatter satura (ENV-3). Recrie o Core ENXUTO e rode SÓ este arquivo. Precondição de ambiente.`,
        );
        return;
      }

      // GARANTIA do cenário: a api-b NÃO pode ter motorista AVAILABLE (senão propõe e
      // o leilão não cancela). Removemos os AVAILABLE e RE-VERIFICAMOS a postcondição —
      // se a leitura da api-b falhar, é FALHA dura (não dá p/ garantir o cenário). [review H2]
      const removed = await ensureNoAvailableDriverB();
      expect(
        removed,
        'GET /api/drivers da api-b falhou — impossível garantir 0 motoristas AVAILABLE',
      ).toBeGreaterThanOrEqual(0);
      const stillAvailableB = await countAvailableDriversB();
      expect(
        stillAvailableB,
        'api-b ainda tem motorista AVAILABLE → ela proporia e o leilão NÃO cancelaria',
      ).toBe(0);
      console.warn(
        `[T-CORE-23] api-b AVAILABLE removidos=${removed}, restantes=${stillAvailableB}`,
      );

      // Snapshot dos uuids de saída ANTES de originar (correlação por diff).
      const before = await coreOutboundRideUuids(obs);

      // 1) Origina na api-a → sem frota → overflow → DELEGATED_OUT (core-pending).
      const pax = await apiA<{ id: string }>('POST', '/api/passengers', {
        name: 'Pax Compensation 23',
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
      expect(created.body.status).toBe('DELEGATED_OUT');
      expect(created.body.delegatedToService).toBe('core-pending');

      // 2) O processor de saída chama requestAuction → o Core cunha o rideUuid.
      const rideUuid = await pollNewOutboundRideUuid(obs, before);
      expect(rideUuid).toBeTruthy();

      // 3) Leilão fecha SEM propostas → o Core transita p/ `cancelled` (no_proposals).
      const terminal = await pollCoreState(
        obs,
        rideUuid!,
        (s) => s === 'cancelled' || s === 'compensating' || s === 'match',
        50,
      );
      // Não pode ter casado (match): isso significaria que alguém propôs (cenário inválido).
      expect(terminal.state).not.toBe('match');
      // Estado terminal de reversão do Core. Em geral `cancelled`; aceitamos a janela
      // transitória `compensating` (o Core caminha sozinho p/ cancelled) e confirmamos.
      const cancelled = await pollCoreState(
        obs,
        rideUuid!,
        (s) => s === 'cancelled',
        20,
        500,
      );
      expect(cancelled.state).toBe('cancelled');
      expect(cancelled.assignedServiceId).toBeNull();

      // 3b) /proposals: SEM propostas o Core reporta status `no_proposals` (NÃO
      //     `closed` — verificado firsthand contra o Core v0.4.0), `winner:null`,
      //     0 aceitas.
      const { body: proposals } = await obs.getProposals(rideUuid!);
      const plist = (proposals.proposals ?? []) as Array<{
        groupId: string;
        status: string;
      }>;
      console.warn(
        `[T-CORE-23] /proposals status=${proposals.status} winner=${proposals.winner} | ` +
          plist.map((p) => `${p.groupId}:${p.status}`).join(', '),
      );
      expect(proposals.status).toBe('no_proposals');
      expect(proposals.winner).toBeNull();
      const accepted = plist.filter((p) => p.status === 'accepted');
      expect(accepted.length).toBe(0);
      // Distinção crucial: foi no_proposals GENUÍNO — mock e api-b foram ALCANÇADOS
      // e DECLINARAM (status 'passed'), não 'error' (que indicaria scatter saturado /
      // parceiro inalcançável → cancelamento pelo motivo ERRADO). Prova o caminho REQ 2.
      const byGroup = new Map(plist.map((p) => [p.groupId, p.status]));
      expect(byGroup.get('mock-partner')).toBe('passed');
      expect(byGroup.get('group-17b')).toBe('passed');

      // 4) **Compensação local (GAP-2):** o polling de /status vê `cancelled` →
      //    compensateDelegationFailure → a corrida local vai a FAILED.
      const aFinal = await pollLocalRide(
        API_A_URL,
        localId,
        (r) => r.status === 'FAILED',
      );
      expect(aFinal).not.toBeNull();
      expect(aFinal!.status).toBe('FAILED');
      // delegatedToService preservado e AINDA `core-pending`: nenhum vencedor capturado
      // (sem propostas → recordOutboundWinner nunca chamado).
      expect(aFinal!.delegatedToService).toBe('core-pending');

      // 5) Eventos locais: `delegation_failed` presente; SEM vencedor/conclusão.
      const { status: evStatus, body: evBody } = await apiA<LocalEvent[]>(
        'GET',
        `/api/rides/${localId}/events`,
      );
      expect(evStatus).toBe(200);
      const evList = Array.isArray(evBody) ? evBody : [];
      const events = new Set(evList.map((e) => e.event));
      console.warn(`[T-CORE-23] eventos api-a: ${[...events].join(', ')}`);
      // Compensação disparou EXATAMENTE 1×: `delegation_failed` único (insensível a um
      // eventual retry storm da fila — `FAILED→FAILED` é bloqueado em ride-state.ts). [review H3]
      const failedCount = evList.filter(
        (e) => e.event === 'delegation_failed',
      ).length;
      expect(failedCount).toBe(1);
      expect(events.has('ride_outbound_assigned')).toBe(false);
      expect(events.has('ride_outbound_completed')).toBe(false);

      // 6) **Registro ÚNICO em DelegationAttempt** (sem duplicar por re-tentativa).
      const attempts = await delegationsForRide(localId);
      console.warn(
        `[T-CORE-23] DelegationAttempt(${localId}): ` +
          attempts
            .map(
              (a) => `${a.status}/ride=${a.rideStatus}/svc=${a.targetService}`,
            )
            .join(' | '),
      );
      expect(attempts.length).toBe(1);
      const attempt = attempts[0];
      expect(attempt.rideStatus).toBe('FAILED');
      // A tentativa DEVE estar `SUBMITTED`: o Core cunhou o rideUuid (provado pelo
      // snapshot-diff acima) → `requestAuction` teve sucesso → PENDING→SUBMITTED. Um
      // `FAILED` aqui significaria que o leilão NUNCA foi submetido (Core fora/breaker)
      // — cancelamento pelo motivo ERRADO, que o teste deve PEGAR, não tolerar. [review M1]
      expect(attempt.status).toBe('SUBMITTED');

      console.warn(
        '[T-CORE-23] RAN — todas as asserções de cancelamento+compensação passaram',
      );
    }, // create + auction (10s) + janela de polling da api-a (~60s, CORE_STATUS_POLL_ATTEMPTS=40
    // no overlay; o default do config é só 15s → este teste DEPENDE do override do overlay). [review M3]
    180000);
  },
);
