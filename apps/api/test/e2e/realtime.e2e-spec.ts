import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import {
  assertApiUp,
  BASE_URL,
  DESTINATION,
  ORIGIN,
  post,
  uniq,
} from './helpers';

type Ride = { id: string; status: string };

async function setupMatchedRide() {
  const { body: passenger } = await post<{ id: string }>('/api/passengers', {
    name: uniq('Pass'),
  });
  await post('/api/drivers', {
    name: uniq('Drv'),
    vehiclePlate: uniq('PL').slice(0, 8).toUpperCase(),
  });
  const { body: ride } = await post<Ride>('/api/rides', {
    passengerId: passenger.id,
    origin: ORIGIN,
    destination: DESTINATION,
  });
  return ride;
}

function connect(): Promise<Socket> {
  // Direto na instância (:3000), fora do LB — Nginx sem upgrade de WS (§8).
  const socket = io(BASE_URL, {
    transports: ['websocket'],
    reconnection: false,
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('timeout ao conectar no WS')),
      8000,
    );
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

/**
 * Emite um evento COM callback de acknowledgement (ACK) e resolve com o objeto
 * que o servidor devolve, ou rejeita por timeout. Prova o ACK do gateway
 * (BUG-02 / QA-004): antes do fix o callback nunca disparava (o retorno com a
 * chave `event` era re-emitido como mensagem, não entregue como ACK).
 */
function emitWithAck<T>(
  socket: Socket,
  event: string,
  payload: unknown,
  ms = 5000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`ACK-TIMEOUT em '${event}' após ${ms}ms`)),
      ms,
    );
    socket.emit(event, payload, (ack: T) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

/** Aguarda o próximo `ride.updated` que satisfaça o predicado, com timeout. */
function nextUpdate(
  socket: Socket,
  predicate: (r: Ride) => boolean,
  ms = 8000,
): Promise<Ride> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('não recebeu ride.updated')),
      ms,
    );
    const handler = (payload: Ride) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off('ride.updated', handler);
        resolve(payload);
      }
    };
    socket.on('ride.updated', handler);
  });
}

describe('E2E WebSocket push (T-QA9 / T-BE1)', () => {
  let socket: Socket | undefined;

  beforeAll(assertApiUp);
  afterEach(() => {
    socket?.disconnect();
    socket = undefined;
  });

  it('recebe ride.updated (Ride completo) a cada transição após ride.subscribe', async () => {
    const ride = await setupMatchedRide();
    socket = await connect();

    // Fire-and-forget, igual ao front (`socket.ts`): o join basta para entrar na
    // sala — o front não depende do ACK. (O ACK em si é coberto pelo teste
    // dedicado abaixo; BUG-02 corrigido no Checkpoint QA-004.)
    socket.emit('ride.subscribe', { rideId: ride.id });
    // pequena folga para o join completar antes de disparar a transição
    await new Promise((r) => setTimeout(r, 300));

    const confirmed = nextUpdate(socket, (r) => r.status === 'CONFIRMED');
    await post(`/api/rides/${ride.id}/confirm`);
    const pushed = await confirmed;
    expect(pushed.id).toBe(ride.id);
    expect(pushed.status).toBe('CONFIRMED');

    // a sala continua empurrando a próxima transição
    const inTransit = nextUpdate(socket, (r) => r.status === 'IN_TRANSIT');
    await post(`/api/rides/${ride.id}/start`);
    expect((await inTransit).status).toBe('IN_TRANSIT');
  });

  it('entrega o push de QUALQUER corrida via sala global, sem subscribe (telas de lista)', async () => {
    const ride = await setupMatchedRide();
    socket = await connect();
    // NÃO faz subscribe nesta corrida: cada cliente entra na sala global
    // `rides:all` ao conectar, então Frota/Histórico/Federação recebem
    // `ride.updated` de qualquer corrida sem assinar cada uma (gateway §GLOBAL_ROOM).

    const updated = nextUpdate(socket, (r) => r.id === ride.id);
    await post(`/api/rides/${ride.id}/confirm`);
    const pushed = await updated;
    expect(pushed.id).toBe(ride.id);
    expect(pushed.status).toBe('CONFIRMED');
  });

  it('entrega o ACK de ride.subscribe/unsubscribe ao cliente com callback (BUG-02)', async () => {
    socket = await connect();

    // subscribe COM callback → ACK { ok: true, rideId } (sem a chave `event`).
    const subAck = await emitWithAck<{ ok: boolean; rideId?: string }>(
      socket,
      'ride.subscribe',
      { rideId: 'ack-probe' },
    );
    expect(subAck).toEqual({ ok: true, rideId: 'ack-probe' });

    // unsubscribe COM callback → ACK { ok: true, rideId }.
    const unsubAck = await emitWithAck<{ ok: boolean; rideId?: string }>(
      socket,
      'ride.unsubscribe',
      { rideId: 'ack-probe' },
    );
    expect(unsubAck).toEqual({ ok: true, rideId: 'ack-probe' });

    // subscribe sem rideId → ACK de erro (ok:false), também entregue ao callback.
    const errAck = await emitWithAck<{ ok: boolean; error?: string }>(
      socket,
      'ride.subscribe',
      {},
    );
    expect(errAck.ok).toBe(false);
    expect(errAck.error).toBeTruthy();
  });
});
