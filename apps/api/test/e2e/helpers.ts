import { expect } from 'vitest';

/** Base da API no ar (ver §18.1). Override por env em CI/local. */
export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';

export type HttpResult<T> = { status: number; body: T };

/** GET/POST/PATCH/DELETE JSON com status + corpo parseado (tolera corpo vazio). */
export async function http<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<HttpResult<T>> {
  const res = await fetch(`${BASE_URL}${path}`, {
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

export const get = <T = unknown>(p: string) => http<T>('GET', p);
export const post = <T = unknown>(p: string, b?: unknown) =>
  http<T>('POST', p, b);
export const patch = <T = unknown>(p: string, b?: unknown) =>
  http<T>('PATCH', p, b);
export const del = <T = unknown>(p: string) => http<T>('DELETE', p);

/**
 * Garante que a API está no ar antes da suíte. Falha com mensagem acionável
 * apontando para o runbook da §18.1 quando o servidor não responde.
 */
export async function assertApiUp(): Promise<void> {
  try {
    const { status } = await get('/health');
    expect(
      status,
      `GET ${BASE_URL}/health respondeu ${status} (esperado 200)`,
    ).toBe(200);
  } catch (err) {
    throw new Error(
      `API E2E indisponível em ${BASE_URL}. Suba a stack (§18.1):\n` +
        `  docker compose -f infra/compose/docker-compose.yml up -d postgres redis\n` +
        `  pnpm --filter @ridefleet/api db:deploy  (DATABASE_URL local)\n` +
        `  (cd apps/api && node dist/main.js)\n` +
        `Erro original: ${(err as Error).message}`,
    );
  }
}

/**
 * Faz polling de `GET /api/rides/:id` até o status bater em `expected` ou
 * estourar `timeoutMs`. Usado em fluxos assíncronos da fila (BullMQ/Redis), onde
 * a transição só ocorre após o worker rodar + backoff (ex.: OBS-04, a
 * compensação só dispara depois de attempts:3 + backoff exponencial ~3-4s).
 * Devolve o último status observado (== `expected` em sucesso).
 */
export async function pollRideStatus(
  id: string,
  expected: string,
  timeoutMs = 20_000,
  intervalMs = 500,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    const { body } = await get<{ status: string }>(`/api/rides/${id}`);
    last = body?.status;
    if (last === expected) {
      return last;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return last;
}

/** Origem/destino reais (Patos de Minas/MG) para exercitar o ETA por haversine. */
export const ORIGIN = {
  label: 'Praça do Coreto',
  lat: -18.5789,
  lng: -46.5181,
};
export const DESTINATION = {
  label: 'Rodoviária',
  lat: -18.5912,
  lng: -46.5076,
};

let seq = 0;
/** Sufixo único por teste para não colidir na base compartilhada. */
export const uniq = (p: string) => `${p}-${Date.now()}-${seq++}`;
