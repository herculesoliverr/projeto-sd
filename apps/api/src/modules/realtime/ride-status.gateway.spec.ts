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

  describe('handleConnection', () => {
    it('joins the global room so list screens get every ride update', () => {
      const socket = fakeSocket();
      gateway.handleConnection(socket);
      expect(socket.joined).toContain('rides:all');
    });
  });

  describe('emitRideUpdated', () => {
    it('emits ride.updated to the ride room AND the global room (deduped)', () => {
      const emit = vi.fn();
      const to = vi.fn(() => ({ emit }));
      // injeta um server fake na propriedade privada
      (gateway as unknown as { server: unknown }).server = { to };

      const payload = { id: 'r-4', status: 'CONFIRMED' };
      gateway.emitRideUpdated('r-4', payload);

      // Uma única chamada com o par de salas: o socket.io deduplica a união, então
      // um cliente em ambas recebe o evento uma vez só.
      expect(to).toHaveBeenCalledWith(['ride:r-4', 'rides:all']);
      expect(emit).toHaveBeenCalledWith('ride.updated', payload);
    });

    it('does not throw when the server is not yet bound', () => {
      // server permanece undefined (gateway recém-instanciado)
      expect(() => gateway.emitRideUpdated('r-5', {})).not.toThrow();
    });

    it('does not throw when Redis pub/sub is not wired (unit context)', () => {
      // onModuleInit não roda nos testes: `pub` fica undefined e o publish é no-op.
      const emit = vi.fn();
      (gateway as unknown as { server: unknown }).server = {
        to: vi.fn(() => ({ emit })),
      };
      expect(() => gateway.emitRideUpdated('r-6', { id: 'r-6' })).not.toThrow();
      expect(emit).toHaveBeenCalledWith('ride.updated', { id: 'r-6' });
    });
  });
});
