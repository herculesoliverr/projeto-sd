import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { parseEnv } from '@ridefleet/config';
import {
  type CircuitBreakerSnapshot,
  type CircuitBreakerState,
  type CoreDelegationProposal,
} from '@ridefleet/shared';
import { MetricsService } from '../observability/metrics.service';
import { CircuitBreaker } from './circuit-breaker';
import { LamportClockService } from './lamport-clock.service';

@Injectable()
export class CoreClientService implements OnModuleInit {
  private readonly logger = new Logger(CoreClientService.name);
  private readonly env = parseEnv();
  private apiKey: string | null = null;

  /**
   * Client-side circuit breaker (§7.5 / REQ 4 / T-BE6) guarding every outbound
   * call to the Core mediator — the only remote dependency this node talks to.
   * One breaker per dependency: per-partner breakers belong to the Core. Its
   * readable state is exposed via `getBreakerState()` (→ `GET /api/federation/breakers`).
   */
  private readonly breaker = new CircuitBreaker({
    serviceId: 'core',
    serviceName: 'Core Mediator',
    onTransition: (to) => this.onBreakerTransition(to),
  });

  constructor(
    private readonly lamport: LamportClockService,
    private readonly metrics: MetricsService,
  ) {}

  async onModuleInit() {
    await this.registerGroup();
  }

  /** Current state of the Core breaker (one entry — the Core dependency). */
  getBreakerState(): CircuitBreakerSnapshot[] {
    return [this.breaker.snapshot()];
  }

  /**
   * Defensive metrics side-effect on breaker transitions. Mirrors the
   * `safeMetric`/`broadcastRideUpdate` posture: a metric failure must never
   * affect the breaker or the ride flow.
   */
  private onBreakerTransition(to: CircuitBreakerState) {
    try {
      this.metrics.setCoreBreakerState(to);
      this.metrics.incrementCoreBreakerTransition(to);
    } catch (error) {
      this.logger.warn('Failed to record Core breaker metric', error as Error);
    }
  }

  private async registerGroup() {
    try {
      const data = await this.breaker.execute(async () => {
        const response = await fetch(
          `${this.env.CORE_BASE_URL}/api/v1/groups/register`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              groupId: this.env.SERVICE_ID,
              groupName: `Group ${this.env.SERVICE_ID} - SIN 142`,
              serviceUrl: `http://ridefleet-client-lb:8080`,
              contactEmail: 'admin@ridefleet.com',
            }),
          },
        );

        if (!response.ok) {
          throw new Error(`Registration failed: ${response.statusText}`);
        }

        return response.json();
      });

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
      return await this.breaker.execute(async () => {
        const response = await fetch(`${this.env.CORE_BASE_URL}/api/v1/rides`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.apiKey as string,
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(`Auction request failed: ${JSON.stringify(errorData)}`);
        }

        const data = await response.json();
        this.lamport.update(data.logicalTimestamp);
        return data;
      });
    } catch (error) {
      this.logger.error('Failed to call Core API for auction', error);
    }
  }

  async acquireLock(rideUuid: string) {
    if (!this.apiKey) return;

    try {
      return await this.breaker.execute(async () => {
        const response = await fetch(
          `${this.env.CORE_BASE_URL}/api/v1/locks/${rideUuid}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': this.apiKey as string,
            },
            body: JSON.stringify({
              serviceId: this.env.SERVICE_ID,
              ttlSeconds: 60,
            }),
          },
        );

        if (!response.ok) {
          throw new Error(`Failed to acquire lock for ride ${rideUuid}`);
        }

        return response.json();
      });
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
      return await this.breaker.execute(async () => {
        const response = await fetch(
          `${this.env.CORE_BASE_URL}/api/v1/rides/${rideUuid}/status`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': this.apiKey as string,
            },
            body: JSON.stringify(payload),
          },
        );

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Status transition to ${newState} failed: ${JSON.stringify(errorData)}`,
          );
        }

        const data = await response.json();
        this.lamport.update(data.logicalTimestamp);
        return data;
      });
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
