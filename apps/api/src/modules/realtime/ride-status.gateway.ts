import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';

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

@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RideStatusGateway {
  @WebSocketServer()
  private server?: {
    to(room: string): { emit(event: string, payload: unknown): void };
  };

  /** Client joins the room of an active ride to receive `ride.updated`. */
  @SubscribeMessage('ride.subscribe')
  async handleSubscribe(
    @ConnectedSocket() client: RoomSocket,
    @MessageBody() data: RideRoomMessage,
  ) {
    const rideId = this.extractRideId(data);
    if (!rideId) {
      return { event: 'ride.subscribe', ok: false, error: 'rideId required' };
    }
    await client.join(`ride:${rideId}`);
    return { event: 'ride.subscribe', ok: true, rideId };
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
    return { event: 'ride.unsubscribe', ok: true, rideId };
  }

  emitRideUpdated(rideId: string, payload: unknown) {
    this.server?.to(`ride:${rideId}`).emit('ride.updated', payload);
  }

  private extractRideId(data: RideRoomMessage): string | undefined {
    if (typeof data === 'string') {
      return data.trim() || undefined;
    }
    return data?.rideId;
  }
}
