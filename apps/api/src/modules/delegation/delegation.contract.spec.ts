import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { CoreClientService } from '../core-client/core-client.service';
import { LamportClockService } from '../core-client/lamport-clock.service';
import { DriversService } from '../drivers/drivers.service';
import { RidesService } from '../rides/rides.service';
import { DelegationController } from './delegation.controller';

describe('DelegationController provider contract', () => {
  let controller: DelegationController;
  let rides: { receiveDelegatedRide: ReturnType<typeof vi.fn> };
  let core: {
    acquireLock: ReturnType<typeof vi.fn>;
    releaseLock: ReturnType<typeof vi.fn>;
    registerProposal: ReturnType<typeof vi.fn>;
    notifyStatus: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    rides = { receiveDelegatedRide: vi.fn() };
    core = {
      acquireLock: vi.fn(),
      releaseLock: vi.fn(),
      registerProposal: vi.fn(),
      notifyStatus: vi.fn(),
    };

    controller = new DelegationController(
      rides as unknown as RidesService,
      core as unknown as CoreClientService,
      new LamportClockService(),
      { countAvailableDrivers: vi.fn() } as unknown as DriversService,
      {
        log: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      } as unknown as StructuredLogger,
    );
  });

  it('rejects an assignment and does not persist it when the lock is denied', async () => {
    core.acquireLock.mockResolvedValue(false);

    await expect(
      controller.receiveAssignment('ride-1', {
        passengerId: 'passenger-1',
        originServiceId: 'group-9',
        logicalTimestamp: 4,
        origin: { lat: -18.57, lng: -46.51 },
        destination: { lat: -18.59, lng: -46.5 },
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(rides.receiveDelegatedRide).not.toHaveBeenCalled();
  });

  it('persists and accepts the assignment only after acquiring the lock', async () => {
    core.acquireLock.mockResolvedValue(true);
    rides.receiveDelegatedRide.mockResolvedValue({ id: 'ride-1' });

    await expect(
      controller.receiveAssignment('ride-1', {
        passengerId: 'passenger-1',
        originServiceId: 'group-9',
        logicalTimestamp: 4,
        origin: { lat: -18.57, lng: -46.51 },
        destination: { lat: -18.59, lng: -46.5 },
      }),
    ).resolves.toEqual({ status: 'accepted' });

    expect(core.acquireLock).toHaveBeenCalledWith('ride-1', 60);
    expect(rides.receiveDelegatedRide).toHaveBeenCalledWith(
      expect.objectContaining({
        rideId: 'ride-1',
        delegatedFromService: 'group-9',
      }),
    );
  });

  it('releases the lock when local persistence fails', async () => {
    core.acquireLock.mockResolvedValue(true);
    rides.receiveDelegatedRide.mockRejectedValue(
      new Error('database unavailable'),
    );
    core.releaseLock.mockResolvedValue(true);

    await expect(
      controller.receiveAssignment('ride-1', {
        passengerId: 'passenger-1',
        serviceId: 'group-9',
        origin: { lat: -18.57, lng: -46.51 },
        destination: { lat: -18.59, lng: -46.5 },
      }),
    ).rejects.toThrow('database unavailable');

    expect(core.releaseLock).toHaveBeenCalledWith('ride-1');
  });

  it('rejects malformed assignments before acquiring a lock', async () => {
    await expect(
      controller.receiveAssignment('ride-1', {
        originServiceId: 'group-9',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(core.acquireLock).not.toHaveBeenCalled();
  });

  it('rejects malformed incoming auctions before proposing a bid', async () => {
    const response = {
      status: vi.fn().mockReturnThis(),
      send: vi.fn(),
      json: vi.fn(),
    };

    await expect(
      controller.receiveIncomingDelegation(
        { originServiceId: 'group-9' },
        response as never,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
