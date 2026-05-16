import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';

@WebSocketGateway({ cors: { origin: true, credentials: true } })
export class RideStatusGateway {
  @WebSocketServer()
  private server?: {
    to(room: string): { emit(event: string, payload: unknown): void };
  };

  emitRideUpdated(rideId: string, payload: unknown) {
    this.server?.to(`ride:${rideId}`).emit('ride.updated', payload);
  }
}
