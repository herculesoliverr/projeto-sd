import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { parseEnv } from '@ridefleet/config';
import { type CoreDelegationProposal } from '@ridefleet/shared';
import { LamportClockService } from './lamport-clock.service';

@Injectable()
export class CoreClientService implements OnModuleInit {
  private readonly logger = new Logger(CoreClientService.name);
  private readonly env = parseEnv();
  private apiKey: string | null = null;

  constructor(private readonly lamport: LamportClockService) {}

  async onModuleInit() {
    await this.registerGroup();
  }

  private async registerGroup() {
    try {
      const response = await fetch(`${this.env.CORE_BASE_URL}/api/v1/groups/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          groupId: this.env.SERVICE_ID,
          groupName: `Group ${this.env.SERVICE_ID} - SIN 142`,
          serviceUrl: `http://ridefleet-client-lb:8080`,
          contactEmail: 'admin@ridefleet.com',
        }),
      });

      if (!response.ok) {
        throw new Error(`Registration failed: ${response.statusText}`);
      }

      const data = await response.json();
      this.apiKey = data.apiKey;
      this.logger.log(`Successfully registered with Core. Group ID: ${this.env.SERVICE_ID}`);
    } catch (error) {
      this.logger.error('Failed to register with Core API', error);
    }
  }

  async requestAuction(rideId: string, rideData: any) {
    if (!this.apiKey) {
      this.logger.warn('Cannot request auction: Not registered with Core');
      return;
    }

    const payload = {
      originServiceId: this.env.SERVICE_ID,
      passengerId: rideData.passengerId,
      origin: rideData.origin,
      destination: rideData.destination,
      logicalTimestamp: this.lamport.tick(),
      auctionTimeoutSeconds: 30,
    };

    try {
      const response = await fetch(`${this.env.CORE_BASE_URL}/api/v1/rides`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.apiKey,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        this.logger.error('Auction request failed', JSON.stringify(errorData));
        return;
      }

      const data = await response.json();
      this.lamport.update(data.logicalTimestamp);
      return data;
    } catch (error) {
      this.logger.error('Failed to call Core API for auction', error);
    }
  }

  async acquireLock(rideUuid: string) {
    if (!this.apiKey) return;

    try {
      const response = await fetch(`${this.env.CORE_BASE_URL}/api/v1/locks/${rideUuid}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.apiKey,
        },
        body: JSON.stringify({
          serviceId: this.env.SERVICE_ID,
          ttlSeconds: 60,
        }),
      });

      if (!response.ok) {
        this.logger.error(`Failed to acquire lock for ride ${rideUuid}`);
        return null;
      }

      const data = await response.json();
      return data;
    } catch (error) {
      this.logger.error(`Error acquiring lock for ride ${rideUuid}`, error);
      return null;
    }
  }

  async notifyStatus(rideUuid: string, newState: string) {
    if (!this.apiKey) return;

    const payload = {
      newState,
      serviceId: this.env.SERVICE_ID,
      logicalTimestamp: this.lamport.tick(),
    };

    try {
      const response = await fetch(`${this.env.CORE_BASE_URL}/api/v1/rides/${rideUuid}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.apiKey,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        this.logger.error(`Status transition to ${newState} failed`, JSON.stringify(errorData));
        return;
      }

      const data = await response.json();
      this.lamport.update(data.logicalTimestamp);
      return data;
    } catch (error) {
      this.logger.error(`Error notifying status ${newState} for ride ${rideUuid}`, error);
    }
  }

  // Métodos antigos mantidos por compatibilidade temporária se necessário, mas refatorados
  requestDelegation(rideId: string) {
    return {
      coreBaseUrl: this.env.CORE_BASE_URL,
      rideId,
      status: 'PENDING',
    };
  }

  registerProposal(proposal: CoreDelegationProposal) {
    return {
      coreBaseUrl: this.env.CORE_BASE_URL,
      proposal,
      status: 'SUBMITTED',
    };
  }

  notifyRideStatus(rideId: string, status: string) {
    return this.notifyStatus(rideId, status);
  }
}
