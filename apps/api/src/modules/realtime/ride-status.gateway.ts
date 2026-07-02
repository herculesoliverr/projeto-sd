import { randomUUID } from 'node:crypto';
import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { parseEnv } from '@ridefleet/config';
import IORedis, { type Redis } from 'ioredis';

/**
 * Structural type of the socket.io client we rely on. We intentionally avoid
 * importing from 'socket.io' directly: it is only a transitive dependency (via
 * @nestjs/platform-socket.io) and is not declared in apps/api/package.json, so
 * under pnpm's strict node_modules it would not resolve. NestJS injects the
 * real socket.io Socket at runtime, which structurally satisfies this type.
 */
interface RoomSocket {
  join(room: string): void | Promise<void>;
  leave(room: string): void | Promise<void>;
}

/** Payload of `ride.subscribe` / `ride.unsubscribe`: `{ rideId }` or a bare id. */
type RideRoomMessage = { rideId?: string } | string;

/**
 * Sala global que TODO cliente entra ao conectar. As telas de lista
 * (Histórico/Federação) recebem `ride.updated` de QUALQUER corrida por aqui —
 * não só da corrida ativa (a sala `ride:${id}` continua para o Acompanhar).
 */
const GLOBAL_ROOM = 'rides:all';

/**
 * Canal de pub/sub do fan-out entre instâncias. Atrás do LB (api-1/api-2) um
 * `ride.updated` processado numa instância NÃO alcança sockets conectados na
 * outra: cada `socket.io` só emite para seus próprios sockets. Publicamos o
 * evento no Redis (já usado por BullMQ) e cada instância re-emite localmente.
 */
const FANOUT_CHANNEL = 'ridefleet:ride.updated';

type FanoutMessage = { originId: string; rideId: string; payload: unknown };

@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RideStatusGateway
  implements OnGatewayConnection, OnModuleInit, OnModuleDestroy
{
  @WebSocketServer()
  private server?: {
    to(room: string | string[]): {
      emit(event: string, payload: unknown): void;
    };
  };

  /** Conexões dedicadas ao pub/sub (uma NÃO pode fazer as duas coisas no Redis). */
  private pub?: Redis;
  private sub?: Redis;
  /** Identidade desta instância — evita re-emitir o próprio evento (loopback). */
  private readonly instanceId = randomUUID();

  /**
   * Liga o bridge de fan-out via Redis. Roda só sob o ciclo do Nest (produção);
   * os testes unitários instanciam com `new RideStatusGateway()` e nunca chamam
   * `onModuleInit`, então não tocam no Redis. Falha de Redis é best-effort: o
   * `emitRideUpdated` continua emitindo LOCALMENTE (degrada para 1 instância).
   */
  onModuleInit() {
    const env = parseEnv();
    this.pub = new IORedis({
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      maxRetriesPerRequest: null,
    });
    this.sub = this.pub.duplicate();
    // Sem listener de 'error' o ioredis lança "Unhandled error event" e derruba o
    // processo; aqui o pub/sub é acessório (BullMQ já monitora a saúde do Redis).
    this.pub.on('error', () => {});
    this.sub.on('error', () => {});
    this.sub.on('message', (_channel: string, raw: string) => {
      try {
        const msg = JSON.parse(raw) as FanoutMessage;
        // A instância de origem já emitiu localmente — só as OUTRAS re-emitem.
        if (msg.originId === this.instanceId) return;
        this.emitLocal(msg.rideId, msg.payload);
      } catch {
        /* mensagem malformada: ignora (não derruba o canal). */
      }
    });
    void this.sub.subscribe(FANOUT_CHANNEL).catch(() => {});
  }

  onModuleDestroy() {
    void this.pub?.quit().catch(() => {});
    void this.sub?.quit().catch(() => {});
  }

  /** Todo cliente entra na sala global ao (re)conectar — feed de todas as corridas. */
  handleConnection(client: RoomSocket) {
    void client.join(GLOBAL_ROOM);
  }

  /**
   * Client joins the room of an active ride to receive `ride.updated`.
   *
   * The returned object is delivered as the socket.io **acknowledgement** to a
   * client that emits with a callback. We deliberately DO NOT include an `event`
   * key: the NestJS socket.io adapter (`bindMessageHandlers`) treats a handler
   * result that has an `event` property as a `WsResponse` to re-emit as a new
   * message — `client.emit(response.event, response.data)` — and then SKIPS the
   * ack callback. Without `event`, it calls `ack(response)` instead (BUG-02,
   * Checkpoint QA-004). The front (`socket.ts`) emits fire-and-forget, so the
   * room join + `ride.updated` push work regardless; this only fixes the ACK.
   */
  @SubscribeMessage('ride.subscribe')
  async handleSubscribe(
    @ConnectedSocket() client: RoomSocket,
    @MessageBody() data: RideRoomMessage,
  ) {
    const rideId = this.extractRideId(data);
    if (!rideId) {
      return { ok: false, error: 'rideId required' };
    }
    await client.join(`ride:${rideId}`);
    return { ok: true, rideId };
  }

  /** Optional: client leaves the room (e.g. when the ride becomes terminal). */
  @SubscribeMessage('ride.unsubscribe')
  async handleUnsubscribe(
    @ConnectedSocket() client: RoomSocket,
    @MessageBody() data: RideRoomMessage,
  ) {
    const rideId = this.extractRideId(data);
    if (rideId) {
      await client.leave(`ride:${rideId}`);
    }
    return { ok: true, rideId };
  }

  /**
   * Emite localmente E publica no Redis para as outras instâncias re-emitirem.
   * A emissão local cobre o caso de instância única (e Redis fora do ar).
   */
  emitRideUpdated(rideId: string, payload: unknown) {
    this.emitLocal(rideId, payload);
    const message: FanoutMessage = {
      originId: this.instanceId,
      rideId,
      payload,
    };
    void this.pub
      ?.publish(FANOUT_CHANNEL, JSON.stringify(message))
      .catch(() => {});
  }

  /**
   * Entrega `ride.updated` aos sockets DESTA instância. Emitimos ao par de salas
   * numa única chamada (`to([...])`): o socket.io deduplica a união, então um
   * cliente que esteja em `ride:${id}` E na sala global recebe o evento UMA vez.
   */
  private emitLocal(rideId: string, payload: unknown) {
    this.server
      ?.to([`ride:${rideId}`, GLOBAL_ROOM])
      .emit('ride.updated', payload);
  }

  private extractRideId(data: RideRoomMessage): string | undefined {
    if (typeof data === 'string') {
      return data.trim() || undefined;
    }
    return data?.rideId;
  }
}
