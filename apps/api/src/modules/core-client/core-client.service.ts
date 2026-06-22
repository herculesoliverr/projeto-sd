import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import {
  correlationStore,
  CORRELATION_ID_HEADER,
} from '../../common/logging/correlation-id.middleware';
import { parseEnv } from '@ridefleet/config';
import {
  type CircuitBreakerSnapshot,
  type CircuitBreakerState,
  type CoreAuditEvent,
  type CoreDelegationProposal,
} from '@ridefleet/shared';
import { MetricsService } from '../observability/metrics.service';
import { CircuitBreaker } from './circuit-breaker';
import { LamportClockService } from './lamport-clock.service';

type CoreLocation = {
  lat: number;
  lng: number;
  street?: string;
  number?: string;
  city?: string;
  state?: string;
};

type CoreRegistrationResponse = {
  apiKey: string;
};

type CoreRideInput = {
  passengerId: string;
  /**
   * GAP-1: nome do passageiro. `RideRequest.required` do contrato do Core
   * inclui `passengerName` (minLength 1 — spec/api/openapi.yaml:786). Vem da
   * relação Prisma `Ride.passenger.name`, fornecida pelo caller.
   */
  passengerName?: string;
  origin: unknown;
  destination: unknown;
};

type CoreAuctionResponse = {
  rideUuid?: string;
  logicalTimestamp: number | string;
};

type CoreStatusResponse = {
  logicalTimestamp: number | string;
};

/**
 * Snapshot lido de `GET /api/v1/rides/{uuid}/status` (espelha o schema
 * `RideStatus` do contrato do Core). `assignedServiceId` é o grupo vencedor
 * após o leilão (null enquanto em `request`); `state` é o estado da saga.
 */
export type CoreRideStatus = {
  state: string;
  assignedServiceId: string | null;
  lockHeldBy: string | null;
  lockExpiresAt: string | null;
  logicalTimestamp: number | string;
};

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
      this.logger.log(`Registering with Core at ${this.env.CORE_BASE_URL}`);
      const data = await this.breaker.execute(async () => {
        const response = await this.fetchCore('/api/v1/groups/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            groupId: this.env.SERVICE_ID,
            groupName: this.env.SERVICE_NAME,
            serviceUrl: this.env.PUBLIC_SERVICE_URL,
            contactEmail: this.env.SERVICE_CONTACT_EMAIL,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Registration failed: ${response.status} ${response.statusText} ${JSON.stringify(errorData)}`,
          );
        }

        const registration =
          (await response.json()) as CoreRegistrationResponse;
        if (
          typeof registration.apiKey !== 'string' ||
          registration.apiKey.trim().length === 0
        ) {
          throw new Error('Registration response is missing apiKey');
        }
        return registration;
      });

      this.apiKey = data.apiKey.trim();
      this.logger.log(
        `Successfully registered with Core. Group ID: ${this.env.SERVICE_ID}`,
      );
    } catch (error) {
      this.logger.error('Failed to register with Core API', error);
    }
  }

  private async ensureRegistered() {
    if (this.apiKey) {
      return true;
    }

    await this.registerGroup();
    return !!this.apiKey;
  }

  async requestAuction(
    rideId: string,
    rideData: CoreRideInput,
  ): Promise<CoreAuctionResponse | undefined> {
    if (!(await this.ensureRegistered())) {
      this.logger.warn('Cannot request auction: Not registered with Core');
      return;
    }

    try {
      const payload = {
        originServiceId: this.env.SERVICE_ID,
        passengerId: rideData.passengerId,
        // GAP-1: contrato exige `passengerName` não-vazio. Usa o nome do
        // passageiro; cai no `passengerId` se ausente, garantindo minLength 1.
        passengerName:
          typeof rideData.passengerName === 'string' &&
          rideData.passengerName.trim().length > 0
            ? rideData.passengerName.trim()
            : rideData.passengerId,
        origin: this.toCoreLocation(rideData.origin),
        destination: this.toCoreLocation(rideData.destination),
        logicalTimestamp: this.lamport.tick(),
        auctionTimeoutSeconds: 10,
      };

      return await this.breaker.execute(async () => {
        this.logger.log(
          `Calling Core auction endpoint for ride ${rideId}: ${this.env.CORE_BASE_URL}/api/v1/rides`,
        );
        const response = await this.fetchCore('/api/v1/rides', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.apiKey as string,
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Auction request failed: ${JSON.stringify(errorData)}`,
          );
        }

        const data = (await response.json()) as CoreAuctionResponse;
        this.logger.log(
          `Core auction accepted for ride ${rideId}. Core rideUuid: ${data.rideUuid ?? 'unknown'}`,
        );
        this.lamport.update(data.logicalTimestamp);
        return data;
      });
    } catch (error) {
      this.logger.error('Failed to call Core API for auction', error);
    }
  }

  async acquireLock(rideUuid: string, ttlSeconds = 30): Promise<boolean> {
    if (!(await this.ensureRegistered())) return false;

    try {
      return await this.breaker.execute(async () => {
        const response = await this.fetchCore(`/api/v1/locks/${rideUuid}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.apiKey as string,
          },
          body: JSON.stringify({
            serviceId: this.env.SERVICE_ID,
            ttlSeconds,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Failed to acquire lock for ride ${rideUuid}: ${response.status} ${JSON.stringify(errorData)}`,
          );
        }

        return true;
      });
    } catch (error) {
      this.logger.error(`Error acquiring lock for ride ${rideUuid}`, error);
      return false;
    }
  }

  async releaseLock(rideUuid: string) {
    if (!(await this.ensureRegistered())) return false;

    try {
      return await this.breaker.execute(async () => {
        const response = await this.fetchCore(`/api/v1/locks/${rideUuid}`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': this.apiKey as string,
          },
          body: JSON.stringify({
            serviceId: this.env.SERVICE_ID,
          }),
        });

        if (response.status === 204) {
          return true;
        }

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Failed to release lock for ride ${rideUuid}: ${response.status} ${JSON.stringify(errorData)}`,
          );
        }

        return true;
      });
    } catch (error) {
      this.logger.error(`Error releasing lock for ride ${rideUuid}`, error);
      return false;
    }
  }

  /**
   * Lê o estado atual de uma corrida no Core (`GET /rides/{uuid}/status`).
   * Leitura idempotente: NÃO faz `tick` (não é evento local), só `update` do
   * relógio de Lamport com o timestamp recebido. Degrada via circuit breaker
   * como os demais callouts — devolve `undefined` em falha/timeout/erro HTTP,
   * para o chamador (polling do GAP-2) tolerar o Core indisponível.
   */
  async getRideStatus(rideUuid: string): Promise<CoreRideStatus | undefined> {
    if (!(await this.ensureRegistered())) return;

    try {
      return await this.breaker.execute(async () => {
        const response = await this.fetchCore(
          `/api/v1/rides/${rideUuid}/status`,
          {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': this.apiKey as string,
            },
          },
        );

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Failed to read status for ride ${rideUuid}: ${response.status} ${JSON.stringify(errorData)}`,
          );
        }

        const data = (await response.json()) as CoreRideStatus;
        this.lamport.update(data.logicalTimestamp);
        return data;
      });
    } catch (error) {
      this.logger.error(`Error reading status for ride ${rideUuid}`, error);
    }
  }

  async notifyStatus(rideUuid: string, newState: string) {
    if (!(await this.ensureRegistered())) return;

    const payload = {
      newState,
      serviceId: this.env.SERVICE_ID,
      logicalTimestamp: this.lamport.tick(),
    };

    try {
      return await this.breaker.execute(async () => {
        const response = await this.fetchCore(
          `/api/v1/rides/${rideUuid}/status`,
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

        const data = (await response.json()) as CoreStatusResponse;
        this.lamport.update(data.logicalTimestamp);
        return data;
      });
    } catch (error) {
      this.logger.error(
        `Error notifying status ${newState} for ride ${rideUuid}`,
        error,
      );
    }
  }

  /**
   * Consume the Core's CROSS-SERVICE causal log for a ride (REQ 5 / GAP-4). Until now the
   * client never read `GET /api/v1/rides/{uuid}/audit`, so the Federation panel could not
   * show the distributed `happened-before` (proposals/winner stayed BLOCKED_BY_CORE). Same
   * posture as the other outbound calls: guarded by the Core breaker, updates our Lamport
   * clock to `max(local, highest observed)+1` (observing the log is a receive event), and
   * degrades to `undefined` on failure (breaker open, 404, network) — never throws into the
   * read path. Returns the events ordered by `logicalTimestamp` as the Core sends them.
   */
  async getRideAudit(rideUuid: string): Promise<CoreAuditEvent[] | undefined> {
    if (!(await this.ensureRegistered())) return undefined;

    try {
      return await this.breaker.execute(async () => {
        const response = await this.fetchCore(
          `/api/v1/rides/${rideUuid}/audit`,
          {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              'X-API-Key': this.apiKey as string,
            },
          },
        );

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          throw new Error(
            `Failed to fetch audit for ride ${rideUuid}: ${response.status} ${JSON.stringify(errorData)}`,
          );
        }

        const data = (await response.json()) as { events?: CoreAuditEvent[] };
        const events = Array.isArray(data.events) ? data.events : [];
        // Observing the Core's causal log advances our clock past the highest timestamp
        // we saw (Lamport receive rule). Guard non-finite/empty so a malformed log can't
        // corrupt the clock (LamportClockService.update already coerces, but stay explicit).
        const maxTs = events.reduce(
          (max, event) => Math.max(max, Number(event.logicalTimestamp) || 0),
          0,
        );
        if (maxTs > 0) this.lamport.update(maxTs);
        return events;
      });
    } catch (error) {
      this.logger.error(`Error fetching audit for ride ${rideUuid}`, error);
      return undefined;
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

  private toCoreLocation(point: unknown): CoreLocation {
    const value = point as Record<string, unknown> | null | undefined;
    const lat = Number(value?.lat);
    const lng = Number(value?.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error('Ride location is missing valid lat/lng coordinates');
    }

    return {
      lat,
      lng,
      ...this.optionalStringField('street', value?.street ?? value?.label),
      ...this.optionalStringField('number', value?.number),
      ...this.optionalStringField('city', value?.city),
      ...this.optionalStringField('state', value?.state),
    };
  }

  private optionalStringField(key: keyof CoreLocation, value: unknown) {
    return typeof value === 'string' && value.trim().length > 0
      ? { [key]: value.trim() }
      : {};
  }

  private fetchCore(path: string, init: RequestInit) {
    const correlationId = correlationStore.getStore();
    const extraHeaders: Record<string, string> = correlationId
      ? { [CORRELATION_ID_HEADER]: correlationId }
      : {};
    return fetch(`${this.env.CORE_BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(this.env.CORE_HTTP_TIMEOUT_MS),
    });
  }
}
