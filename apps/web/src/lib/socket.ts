import { io, type Socket } from 'socket.io-client';

/**
 * Host do WebSocket (T-FE8 / §8). Conecta **direto a uma instância** da API
 * (`:3000`), NÃO ao LB Nginx: o LB é round-robin **sem sticky session** e **sem
 * upgrade de WebSocket** (`infra/docker/nginx/nginx.conf`) — um socket pelo LB
 * cairia ou ricochetearia entre instâncias. Configurável por `VITE_WS_URL`.
 *
 * No `docker compose` cheio (api-1/api-2 atrás do LB) a instância não publica
 * `:3000` no host, então o socket simplesmente não conecta e o front cai para o
 * **polling** — o fallback honesto previsto na §8 (a UX não quebra).
 */
const WS_URL = import.meta.env.VITE_WS_URL ?? 'http://localhost:3000';

let socket: Socket | null = null;

/** Socket singleton — criado sob demanda e reusado entre re-renders/efeitos. */
export function getSocket(): Socket {
  if (!socket) {
    socket = io(WS_URL, {
      transports: ['websocket'],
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
