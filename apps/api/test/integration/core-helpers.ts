/**
 * Harness de integração cliente ↔ **Core** (ver `docs/specs/CORE_INTEGRATION_TEST_SPEC.md`).
 * Diferente de `test/e2e/helpers.ts` (que bate na NOSSA API em `:3000`), este módulo
 * fala direto com o **Core** (FastAPI) em `CORE_BASE_URL` (default `http://localhost:8080`).
 *
 * Subir o Core: `cd ../ridefleet-core && make up` (ou `docker compose -f infra/docker-compose.core.yml up -d --build`).
 */
export const CORE_BASE_URL =
  process.env.CORE_BASE_URL ?? 'http://localhost:8080';

export type HttpResult<T> = { status: number; body: T };

/** Requisição JSON ao Core com status + corpo parseado (tolera corpo vazio: 204 etc.). */
export async function coreHttp<T = unknown>(
  method: string,
  path: string,
  opts: { body?: unknown; apiKey?: string } = {},
): Promise<HttpResult<T>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (opts.apiKey) headers['X-API-Key'] = opts.apiKey;

  const res = await fetch(`${CORE_BASE_URL}${path}`, {
    method,
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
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

/** `true` se o Core responde `GET /api/v1/health` com 200. Não lança. */
export async function coreUp(): Promise<boolean> {
  try {
    const { status } = await coreHttp('GET', '/api/v1/health');
    return status === 200;
  } catch {
    return false;
  }
}

/**
 * Garante o Core no ar com mensagem acionável; usar em `beforeAll` de suítes que
 * exigem live. Lança `Error` puro (sem `vitest`) para poder ser importado também
 * pelo `global-setup`, onde importar `vitest` é proibido.
 */
export async function assertCoreUp(): Promise<void> {
  const up = await coreUp();
  if (!up) {
    throw new Error(
      `Core indisponível em ${CORE_BASE_URL}. Suba-o:\n` +
        `  cd ../ridefleet-core && docker compose -f infra/docker-compose.core.yml up -d --build\n` +
        `  curl ${CORE_BASE_URL}/api/v1/health`,
    );
  }
}

/**
 * Relógio de Lamport local do "grupo" sob teste (REQ 5). Espelha o
 * `LamportClockService` do nosso cliente: `tick()` em evento local,
 * `update(recebido)` ao receber timestamp do Core (`max(local, recebido)+1`).
 */
export class LamportClock {
  private _value: number;
  constructor(initial = 0) {
    this._value = initial;
  }
  tick(): number {
    this._value += 1;
    return this._value;
  }
  update(received: number | string): number {
    const r = Number(received);
    this._value = Math.max(this._value, Number.isFinite(r) ? r : 0) + 1;
    return this._value;
  }
  get value(): number {
    return this._value;
  }
}

// ── Contrato (espelha CORE_INTEGRATION_TEST_SPEC.md §2) ───────────────────────

export type GeoPoint = {
  lat: number;
  lng: number;
  street?: string;
  number?: string;
  city?: string;
  state?: string;
};

export type GroupRegistration = {
  groupId: string;
  groupName: string;
  serviceUrl: string;
  contactEmail?: string;
};

export type RegisterResult = {
  status: number;
  groupId?: string;
  apiKey?: string;
};

/** `POST /api/v1/groups/register` (público, idempotente). Devolve apiKey. */
export async function registerGroup(
  reg: GroupRegistration,
): Promise<RegisterResult> {
  const { status, body } = await coreHttp<{ groupId: string; apiKey: string }>(
    'POST',
    '/api/v1/groups/register',
    { body: reg },
  );
  return { status, groupId: body?.groupId, apiKey: body?.apiKey };
}

export type CreateRideInput = {
  passengerId: string;
  passengerName: string;
  origin: GeoPoint;
  destination: GeoPoint;
  auctionTimeoutSeconds?: number;
};

/**
 * Sessão autenticada de um grupo no Core: carrega `apiKey` + relógio de Lamport
 * próprio e expõe wrappers tipados de todos os endpoints autenticados do §2.
 * `logicalTimestamp` é gerado/atualizado automaticamente pelo relógio interno.
 */
export class CoreSession {
  readonly lamport = new LamportClock();
  constructor(
    readonly groupId: string,
    readonly apiKey: string,
  ) {}

  /** `POST /api/v1/rides` (202). Inclui `passengerName` (exigido pelo Core v0.4.1 — ver GAP-1). */
  createRide(input: CreateRideInput) {
    return coreHttp<{ rideUuid: string; logicalTimestamp: number }>(
      'POST',
      '/api/v1/rides',
      {
        apiKey: this.apiKey,
        body: {
          originServiceId: this.groupId,
          passengerId: input.passengerId,
          passengerName: input.passengerName,
          origin: input.origin,
          destination: input.destination,
          logicalTimestamp: this.lamport.tick(),
          auctionTimeoutSeconds: input.auctionTimeoutSeconds ?? 10,
        },
      },
    );
  }

  listRides(query = '') {
    return coreHttp('GET', `/api/v1/rides${query ? `?${query}` : ''}`, {
      apiKey: this.apiKey,
    });
  }

  getStatus(rideUuid: string) {
    return coreHttp<{
      state: string;
      assignedServiceId: string | null;
      lockHeldBy: string | null;
      lockExpiresAt: string | null;
      logicalTimestamp: number;
    }>('GET', `/api/v1/rides/${rideUuid}/status`, { apiKey: this.apiKey });
  }

  /** `PATCH /api/v1/rides/{uuid}/status`. `newState ∈ {confirm,in_transit,complete,compensating,cancelled}`. */
  patchStatus(rideUuid: string, newState: string) {
    return coreHttp('PATCH', `/api/v1/rides/${rideUuid}/status`, {
      apiKey: this.apiKey,
      body: {
        newState,
        serviceId: this.groupId,
        logicalTimestamp: this.lamport.tick(),
      },
    });
  }

  getProposals(rideUuid: string) {
    return coreHttp<{
      status: string;
      winner: string | null;
      proposals: unknown[];
    }>('GET', `/api/v1/rides/${rideUuid}/proposals`, { apiKey: this.apiKey });
  }

  getAudit(rideUuid: string) {
    return coreHttp<{
      events: Array<{
        eventType: string;
        serviceId: string;
        logicalTimestamp: number;
        /** ISO wall-clock (informativo; ordenação causal usa `logicalTimestamp`). */
        wallClockTime?: string;
        /**
         * Payload do evento. Para `state_transition` inclui `clientLogicalTimestamp`
         * (o relógio LOCAL que o serviço emissor enviou) — base da reconstrução de
         * Lamport max+1 entre serviços em T-CORE-34.
         */
        payload?: Record<string, unknown> | null;
      }>;
    }>('GET', `/api/v1/rides/${rideUuid}/audit`, { apiKey: this.apiKey });
  }

  acquireLock(rideUuid: string, ttlSeconds = 60) {
    return coreHttp<{ rideUuid: string; serviceId: string; expiresAt: string }>(
      'POST',
      `/api/v1/locks/${rideUuid}`,
      { apiKey: this.apiKey, body: { serviceId: this.groupId, ttlSeconds } },
    );
  }

  releaseLock(rideUuid: string) {
    return coreHttp('DELETE', `/api/v1/locks/${rideUuid}`, {
      apiKey: this.apiKey,
      body: { serviceId: this.groupId },
    });
  }
}

/** Registra um grupo e devolve uma `CoreSession` pronta. Lança se o registro falhar. */
export async function createSession(
  reg: GroupRegistration,
): Promise<CoreSession> {
  const { status, groupId, apiKey } = await registerGroup(reg);
  if ((status !== 200 && status !== 201) || !apiKey || !groupId) {
    throw new Error(`registerGroup(${reg.groupId}) falhou: HTTP ${status}`);
  }
  return new CoreSession(groupId, apiKey);
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

/** Origem/destino reais (Patos de Minas/MG), coerentes com os fixtures e2e. */
export const ORIGIN: GeoPoint = {
  lat: -18.5789,
  lng: -46.5181,
  city: 'Patos de Minas',
  state: 'MG',
};
export const DESTINATION: GeoPoint = {
  lat: -18.5912,
  lng: -46.5076,
  city: 'Patos de Minas',
  state: 'MG',
};

let seq = 0;
/** `groupId` único e conforme `^[a-z0-9-]+$` (exigência do Core). */
export const uniqueGroupId = (p = 'it') =>
  `${p}-${Date.now().toString(36)}-${seq++}`
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-');
export const uniqueId = (p = 'pax') => `${p}-${Date.now()}-${seq++}`;

/**
 * Aguarda o `auction_worker` fechar o leilão (state sai de `'request'`).
 *
 * Necessário nos testes de contrato que usam URLs fictícias: connection refused é
 * instantâneo → o leilão fecha em <100ms e o `auction_worker` DELETA o lock
 * (`lock_repo.deletar` quando não há propostas). Chamar antes de `acquireLock` garante
 * que o lock readquirido pelo teste não será deletado pela corrida do worker.
 */
export async function waitForAuctionDone(
  session: CoreSession,
  rideUuid: string,
  maxWaitMs = 15000,
): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const { body } = await session.getStatus(rideUuid);
    if (body.state !== 'request') return;
    await new Promise<void>((r) => setTimeout(r, 300));
  }
}
