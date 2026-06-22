import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoreAuditEvent } from '@ridefleet/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CoreClientService } from '../core-client/core-client.service';
import { FederationService } from './federation.service';

/**
 * GAP-4: the Federation panel now CONSUMES the Core's `/audit` cross-service causal log
 * (`FederationService.getRideAudit`) and MERGES it with our locally-owned `RideEvent`
 * timeline. These unit tests pin the merge contract: relay the Core log, degrade gracefully
 * when the Core is unavailable, and correlate the local slice only when the uuid is a local
 * ride (delegated-IN; `id === rideUuid`).
 */
describe('FederationService.getRideAudit (GAP-4 — consume Core /audit)', () => {
  let prisma: { ride: { findUnique: ReturnType<typeof vi.fn> } };
  let core: { getRideAudit: ReturnType<typeof vi.fn> };
  let service: FederationService;

  beforeEach(() => {
    prisma = { ride: { findUnique: vi.fn() } };
    core = { getRideAudit: vi.fn() };
    service = new FederationService(
      prisma as unknown as PrismaService,
      core as unknown as CoreClientService,
    );
  });

  const coreLog: CoreAuditEvent[] = [
    { eventType: 'ride_created', serviceId: 'group-17', logicalTimestamp: 2 },
    { eventType: 'auction_closed', serviceId: 'core', logicalTimestamp: 7 },
    {
      eventType: 'state_transition',
      serviceId: 'group-17b',
      logicalTimestamp: 13,
      payload: { clientLogicalTimestamp: 12, toState: 'confirm' },
    },
  ];

  it('merges the Core causal log with the correlated local timeline (delegated-in ride)', async () => {
    core.getRideAudit.mockResolvedValue(coreLog);
    prisma.ride.findUnique.mockResolvedValue({
      id: 'ride-uuid-1',
      status: 'COMPLETED',
      events: [
        {
          id: 'ev1',
          rideId: 'ride-uuid-1',
          event: 'ride_received',
          previousStatus: null,
          nextStatus: 'MATCHED',
          serviceOrigin: 'group-17b',
          logicalTimestamp: '8',
          payload: null,
          createdAt: new Date('2026-06-19T22:00:00Z'),
        },
      ],
    });

    const view = await service.getRideAudit('ride-uuid-1');

    expect(core.getRideAudit).toHaveBeenCalledWith('ride-uuid-1');
    // Correlation by primary key (delegated-in rides persist with id === rideUuid).
    expect(prisma.ride.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'ride-uuid-1' } }),
    );
    expect(view.rideUuid).toBe('ride-uuid-1');
    expect(view.coreAvailable).toBe(true);
    expect(view.coreEvents).toEqual(coreLog);
    expect(view.localStatus).toBe('COMPLETED');
    expect(view.localEvents).toHaveLength(1);
    expect(view.localEvents[0]).toMatchObject({
      id: 'ev1',
      event: 'ride_received',
      previousStatus: null,
      nextStatus: 'MATCHED',
      serviceOrigin: 'group-17b',
      logicalTimestamp: '8',
    });
    // createdAt is serialized to ISO (panel-friendly); prisma `payload` is dropped.
    expect(view.localEvents[0].createdAt).toBe('2026-06-19T22:00:00.000Z');
    expect(
      (view.localEvents[0] as Record<string, unknown>).payload,
    ).toBeUndefined();
  });

  it('degrades to coreAvailable=false when the Core /audit is unavailable (breaker open), keeping the local view', async () => {
    core.getRideAudit.mockResolvedValue(undefined);
    prisma.ride.findUnique.mockResolvedValue({
      id: 'ride-uuid-2',
      status: 'IN_TRANSIT',
      events: [],
    });

    const view = await service.getRideAudit('ride-uuid-2');

    expect(view.coreAvailable).toBe(false);
    expect(view.coreEvents).toEqual([]);
    expect(view.localStatus).toBe('IN_TRANSIT');
    expect(view.localEvents).toEqual([]);
  });

  it('returns the Core log with an empty local slice when the uuid is not a local ride (delegated-out)', async () => {
    core.getRideAudit.mockResolvedValue(coreLog);
    prisma.ride.findUnique.mockResolvedValue(null);

    const view = await service.getRideAudit('core-only-uuid');

    expect(view.coreAvailable).toBe(true);
    expect(view.coreEvents).toEqual(coreLog);
    expect(view.localEvents).toEqual([]);
    expect(view.localStatus).toBeNull();
  });
});
