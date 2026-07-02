import { io, type Socket } from 'socket.io-client';

/**
 * Host do WebSocket (T-FE8 / §8). Em dev conecta direto à API (default `:3000`);
 * no `docker compose` cheio aponta para o LB via `VITE_WS_URL` (`:8081`) — que
 * agora faz **upgrade de WebSocket** e tem **sticky session por IP**
 * (`infra/docker/nginx/nginx.conf`), e o fan-out entre `api-1/api-2` é feito por
 * **Redis pub/sub** no gateway. `transports: ['websocket','polling']` prefere WS
 * mas cai para **long-polling** se o upgrade falhar; se nem isso conectar, o
 * `RideContext` faz **polling REST** (§8) — a UX nunca congela.
 */
const WS_URL = import.meta.env.VITE_WS_URL ?? 'http://localhost:3000';

let socket: Socket | null = null;

/** Socket singleton — criado sob demanda e reusado entre re-renders/efeitos. */
export function getSocket(): Socket {
  if (!socket) {
    socket = io(WS_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
  }
  return socket;
}

/** Entra na sala `ride:${rideId}` para receber `ride.updated` (gateway T-BE1). */
export function subscribeToRide(rideId: string): void {
  getSocket().emit('ride.subscribe', { rideId });
}

/** Sai da sala da corrida (troca de corrida ativa / estado terminal). */
export function unsubscribeFromRide(rideId: string): void {
  getSocket().emit('ride.unsubscribe', { rideId });
}
