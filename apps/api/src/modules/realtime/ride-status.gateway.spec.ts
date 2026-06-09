import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RideStatusGateway } from './ride-status.gateway';

/** Socket falso que registra as salas em que entrou/saiu. */
function fakeSocket() {
  return {
    joined: [] as string[],
    left: [] as string[],
    join(room: string) {
      this.joined.push(room);
    },
    leave(room: string) {
      this.left.push(room);
    },
  };
}

describe('RideStatusGateway (T-BE1)', () => {
  let gateway: RideStatusGateway;

  beforeEach(() => {
    gateway = new RideStatusGateway();
  });

  describe('handleSubscribe', () => {
    it('joins the ride room and ACKs ok for a { rideId } payload', async () => {
      const socket = fakeSocket();
      const ack = await gateway.handleSubscribe(socket, { rideId: 'r-1' });
      expect(socket.joined).toContain('ride:r-1');
      // Sem a chave `event`: o adaptador socket.io do NestJS só entrega o retorno
      // como ACK do callback quando NÃO há `event` no objeto (BUG-02 / QA-004).
      expect(ack).toEqual({ ok: true, rideId: 'r-1' });
    });

    it('accepts a bare string id', async () => {
      const socket = fakeSocket();
      const ack = await gateway.handleSubscribe(socket, ' r-2 ');
      expect(socket.joined).toContain('ride:r-2'); // trim aplicado
      expect(ack).toMatchObject({ ok: true, rideId: 'r-2' });
    });

    it('rejects an empty/missing rideId without joining', async () => {
      const socket = fakeSocket();
      const ack1 = await gateway.handleSubscribe(socket, { rideId: undefined });
      const ack2 = await gateway.handleSubscribe(socket, '   ');
      expect(socket.joined).toHaveLength(0);
      expect(ack1).toMatchObject({ ok: false });
      expect(ack2).toMatchObject({ ok: false });
    });
  });

  describe('handleUnsubscribe', () => {
    it('leaves the ride room', async () => {
      const socket = fakeSocket();
      const ack = await gateway.handleUnsubscribe(socket, { rideId: 'r-3' });
      expect(socket.left).toContain('ride:r-3');
      expect(ack).toMatchObject({ ok: true, rideId: 'r-3' });
    });

    it('is a no-op (still ACKs) for an empty id', async () => {
      const socket = fakeSocket();
      const ack = await gateway.handleUnsubscribe(socket, '');
      expect(socket.left).toHaveLength(0);
      expect(ack).toMatchObject({ ok: true });
    });
  });

  describe('emitRideUpdated', () => {
    it('emits ride.updated to the ride room', () => {
      const emit = vi.fn();
      const to = vi.fn(() => ({ emit }));
      // injeta um server fake na propriedade privada
      (gateway as unknown as { server: unknown }).server = { to };

      const payload = { id: 'r-4', status: 'CONFIRMED' };
      gateway.emitRideUpdated('r-4', payload);

      expect(to).toHaveBeenCalledWith('ride:r-4');
      expect(emit).toHaveBeenCalledWith('ride.updated', payload);
    });

    it('does not throw when the server is not yet bound', () => {
      // server permanece undefined (gateway recém-instanciado)
      expect(() => gateway.emitRideUpdated('r-5', {})).not.toThrow();
    });
  });
});
