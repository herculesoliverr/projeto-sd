import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { parseEnv } from '@ridefleet/config';
import {
  RideStatus,
  type CreateRideDto,
  type DelegatedRideDto,
  type GeoPoint,
  type RideFlowStats,
} from '@ridefleet/shared';
import { DomainError } from '../../common/errors/domain-error';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CoreClientService } from '../core-client/core-client.service';
import { LamportClockService } from '../core-client/lamport-clock.service';
import { DriversService } from '../drivers/drivers.service';
import { MetricsService } from '../observability/metrics.service';
import { RideQueueService } from '../queues/ride-queue.service';
import { RideStatusGateway } from '../realtime/ride-status.gateway';
import { assertRideTransition } from './ride-state';
import { shouldOverflow } from './overflow-policy';

/**
 * Heurística de ETA (M9 / T-BE3). Sem um serviço de roteamento, estimamos o
 * tempo de chegada pela distância em linha reta (haversine) entre origem e
 * destino dividida por uma velocidade média urbana. Endereços da demo podem vir
 * só com `label` (sem `lat`/`lng`), então caímos em um default quando não há
 * coordenadas utilizáveis. Decisão registrada em `docs/decisions.md`.
 */
const AVERAGE_URBAN_SPEED_KMH = 30; // trânsito urbano típico (~30 km/h)
const DEFAULT_ETA_MINUTES = 8; // espelha o fallback do front (Track.tsx) sem coords
const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Distância em km entre dois `GeoPoint` pela fórmula de haversine. Retorna
 * `null` quando qualquer coordenada está ausente/inválida — `lat`/`lng` são
 * opcionais e as colunas Json são tipadas frouxamente (`as any`), então
 * validamos contra `undefined`/`NaN` antes de calcular.
 */
function haversineKm(a: GeoPoint, b: GeoPoint): number | null {
  const { lat: lat1, lng: lng1 } = a;
  const { lat: lat2, lng: lng2 } = b;
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const dLat = toRadians((lat2 as number) - (lat1 as number));
  const dLng = toRadians((lng2 as number) - (lng1 as number));
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1 as number)) *
      Math.cos(toRadians(lat2 as number)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/**
 * Estima o ETA (minutos inteiros) de origem→destino. Cai no default quando não
 * há coordenadas ou quando a distância degenera (0/NaN), garantindo um valor
 * não-nulo e positivo conforme o aceite da T-BE3.
 */
function estimateEtaMinutes(origin: GeoPoint, destination: GeoPoint): number {
  const distanceKm = haversineKm(origin, destination);
  if (distanceKm == null || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return DEFAULT_ETA_MINUTES;
  }
  const minutes = Math.round((distanceKm / AVERAGE_URBAN_SPEED_KMH) * 60);
  return minutes > 0 ? minutes : DEFAULT_ETA_MINUTES;
}

@Injectable()
export class RidesService {
  private readonly env = parseEnv();

  constructor(
    private readonly prisma: PrismaService,
    private readonly drivers: DriversService,
    private readonly queues: RideQueueService,
    private readonly logger: StructuredLogger,
    private readonly coreClient: CoreClientService,
    private readonly metrics: MetricsService,
    private readonly lamport: LamportClockService,
    private readonly gateway: RideStatusGateway,
  ) {}

  async requestRide(data: CreateRideDto) {
    const availableDrivers = await this.drivers.countAvailableDrivers();
    const pendingRideQueueSize = await this.countPendingRides();
    const congested = shouldOverflow({
      availableDrivers,
      pendingRideQueueSize,
      recentAverageLatencyMs: this.metrics.getRecentAverageLatencyMs(),
    });

    const ride = await this.prisma.ride.create({
      data: {
        passengerId: data.passengerId,
        origin: data.origin as any,
        destination: data.destination as any,
        status: RideStatus.REQUESTED as any,
      },
    });

    await this.recordRideEvent(
      ride.id,
      'ride_requested',
      null,
      RideStatus.REQUESTED,
    );

    if (congested) {
      return this.markForDelegation(ride.id, 'overflow');
    }

    return this.tryMatchRide(ride.id);
  }

  async receiveDelegatedRide(data: any) {
    const rideId = data.rideId || data.rideUuid;

    // Idempotência (decisions.md): `receiveDelegatedRide` é um `upsert` por
    // `rideUuid`, então re-entregas da MESMA delegação não criam linhas novas.
    // O counter de domínio deve contar só na criação genuína — checamos a
    // existência prévia para não somar `delegated_in` 2× em re-entrega.
    const existing = await this.prisma.ride.findUnique({
      where: { id: rideId },
      select: { id: true },
    });

    const ride = await this.prisma.ride.upsert({
      where: { id: rideId },
      create: {
        id: rideId,
        passengerId: data.passengerId,
        origin: data.origin as any,
        destination: data.destination as any,
        status: RideStatus.REQUESTED as any,
        delegatedFromService: data.delegatedFromService,
      },
      update: {
        // Se já existe, apenas atualizamos o status se necessário ou mantemos
        delegatedFromService: data.delegatedFromService,
      },
    });

    if (!existing) {
      this.safeMetric(() => this.metrics.incrementDelegatedInRide());
    }

    await this.recordRideEvent(
      ride.id,
      'ride_delegated_in',
      null,
      RideStatus.REQUESTED,
      data.logicalTimestamp?.toString(),
    );
    await this.queues.enqueueInboundRide(ride.id);
    await this.broadcastRideUpdate(ride.id);

    return ride;
  }

  findAll() {
    return this.prisma.ride.findMany({
      orderBy: { createdAt: 'desc' },
      include: { assignedDriver: true, passenger: true },
    });
  }

  async findById(id: string) {
    const ride = await this.prisma.ride.findUnique({
      where: { id },
      include: {
        assignedDriver: true,
        passenger: true,
        events: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!ride) {
      throw new NotFoundException(`Ride ${id} not found`);
    }

    return ride;
  }

  /**
   * Returns every persisted `RideEvent` for a ride, ordered by the Lamport
   * logical clock (`logicalTimestamp`) with a `createdAt` fallback for legacy
   * events that predate the clock (`logicalTimestamp = null`). Feeds the
   * `LamportTimeline` (T-FE7) — read-only: no state transition, no WS broadcast.
   *
   * `logicalTimestamp` is a `String` column but numeric in spirit, so a
   * lexicographic sort would be wrong ("10" < "2"). We parse to `Number` and
   * compare numerically; events that carry a clock sort before clock-less ones,
   * which then fall back to `createdAt`. This is a dedicated query/sort — the
   * `findById` include only orders by `createdAt`. It mirrors `sortByLamport` in
   * `apps/web/src/lib/sim-data.ts` so the front swaps its `[SIM]` source for this
   * endpoint with no surprises.
   */
  async getRideEvents(id: string) {
    const ride = await this.prisma.ride.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!ride) {
      throw new NotFoundException(`Ride ${id} not found`);
    }

    const events = await this.prisma.rideEvent.findMany({
      where: { rideId: id },
    });

    return events.sort((a, b) => {
      const na = a.logicalTimestamp != null ? Number(a.logicalTimestamp) : NaN;
      const nb = b.logicalTimestamp != null ? Number(b.logicalTimestamp) : NaN;
      const aHas = !Number.isNaN(na);
      const bHas = !Number.isNaN(nb);
      if (aHas && bHas && na !== nb) return na - nb;
      if (aHas !== bHas) return aHas ? -1 : 1; // com relógio vem antes do sem relógio
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  }

  async confirmRide(id: string) {
    const ride = await this.transitionRide(id, RideStatus.CONFIRMED, 'ride_confirmed');
    
    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'confirm');
    }
    
    return ride;
  }

  async startRide(id: string) {
    const ride = await this.transitionRide(id, RideStatus.IN_TRANSIT, 'ride_started');
    
    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'in_transit');
    }
    
    return ride;
  }

  async completeRide(id: string) {
    const ride = await this.transitionRide(
      id,
      RideStatus.COMPLETED,
      'ride_completed',
    );
    if (ride.assignedDriverId) {
      await this.drivers.markAvailable(ride.assignedDriverId);
    }

    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'complete');
    }

    return ride;
  }

  /**
   * Cancels a non-terminal, locally-owned ride (`*→CANCELLED`). Routes through
   * `transitionRide`, so it inherits the persisted `RideEvent` and the
   * `ride.updated` WS broadcast for free (T-BE1) — no separate broadcast here.
   * Frees the assigned driver, mirroring `completeRide`. `reason` is only logged
   * (`motivo`), never persisted: `RideEvent` has no reason column (no migration).
   * `DELEGATED_OUT` rides are rejected by the state machine on purpose (cancelling
   * them needs Core-coordinated compensation — see `ride-state.ts`).
   */
  async cancelRide(id: string, reason?: string) {
    const ride = await this.transitionRide(
      id,
      RideStatus.CANCELLED,
      'ride_cancelled',
      {},
      reason,
    );
    if (ride.assignedDriverId) {
      await this.drivers.markAvailable(ride.assignedDriverId);
    }

    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'cancel');
    }

    return ride;
  }

  async compensateDelegationFailure(id: string, reason: string) {
    const ride = await this.findById(id);
    await this.prisma.delegationAttempt.create({
      data: {
        rideId: id,
        status: 'FAILED',
        failureReason: reason,
      },
    });

    assertRideTransition(ride.status as RideStatus, RideStatus.REQUESTED);
    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: RideStatus.REQUESTED as any,
        delegatedToService: null,
      },
    });
    await this.recordRideEvent(
      id,
      'delegation_compensated',
      ride.status as RideStatus,
      RideStatus.REQUESTED,
    );
    await this.broadcastRideUpdate(id);

    return updated;
  }

  countPendingRides() {
    return this.prisma.ride.count({
      where: { status: RideStatus.REQUESTED as any },
    });
  }

  /**
   * Domain flow breakdown for the Federation KPIs (§7.1 / M4 / T-BE5): local
   * fleet vs delegated in/out. DB-derived (robust to restart, naturally
   * deduplicated — re-deliveries of the same delegation are one row), unlike the
   * cumulative `/metrics` counters which answer "how many flowed since start".
   * Buckets are mutually exclusive by construction (priority: in → out → local):
   *   - `delegatedIn`  = received from a partner (`delegatedFromService` set);
   *   - `delegatedOut` = sent to a partner (`delegatedToService` set, not in);
   *   - `local`        = matched to a local driver, no delegation either way.
   * Pure REQUESTED rides not yet matched/delegated fall in no bucket on purpose.
   */
  async getRideFlowStats(): Promise<RideFlowStats> {
    const [delegatedIn, delegatedOut, local] = await Promise.all([
      this.prisma.ride.count({
        where: { delegatedFromService: { not: null } },
      }),
      this.prisma.ride.count({
        where: {
          delegatedFromService: null,
          delegatedToService: { not: null },
        },
      }),
      this.prisma.ride.count({
        where: {
          delegatedFromService: null,
          delegatedToService: null,
          assignedDriverId: { not: null },
        },
      }),
    ]);

    return { local, delegatedOut, delegatedIn };
  }

  async processInboundRide(id: string) {
    const ride = await this.findById(id);
    if (ride.status !== RideStatus.REQUESTED) {
      return ride;
    }

    return this.tryMatchRide(id);
  }

  async processOutboundRide(id: string, reason = 'overflow') {
    const ride = await this.findById(id);
    if (ride.status !== RideStatus.DELEGATED_OUT) {
      return ride;
    }

    const delegation = await this.coreClient.requestAuction(id, ride);
    
    await this.prisma.delegationAttempt.updateMany({
      where: { rideId: id, status: 'PENDING' },
      data: {
        status: delegation ? 'SUBMITTED' : 'FAILED',
        failureReason: reason,
        targetService: this.env.CORE_BASE_URL,
      },
    });

    await this.recordRideEvent(
      id,
      'ride_outbound_dispatched',
      RideStatus.DELEGATED_OUT,
      RideStatus.DELEGATED_OUT,
    );

    return {
      ride,
      delegation,
    };
  }

  private async tryMatchRide(id: string) {
    const driver = await this.drivers.findAvailableDriver();

    if (!driver) {
      return this.markForDelegation(id, 'no-available-driver');
    }

    // M9/T-BE3: ETA é populado só no match local (heurística server-side). É um
    // campo a mais na transição existente — sem broadcast/state machine novos.
    const etaMinutes = await this.estimateRideEta(id);

    const ride = await this.transitionRide(
      id,
      RideStatus.MATCHED,
      'ride_matched',
      {
        assignedDriverId: driver.id,
        etaMinutes,
      },
    );
    await this.drivers.markBusy(driver.id);

    // M4/T-BE5: corrida atendida pela frota local.
    this.safeMetric(() => this.metrics.incrementLocalRide());

    return ride;
  }

  /**
   * Lê origem/destino (colunas Json frouxas) e devolve o ETA estimado. Consulta
   * enxuta (só as duas colunas) e tolerante: ride ausente ou coords faltando
   * caem no default — nunca lança, para não atrapalhar o match.
   */
  private async estimateRideEta(id: string): Promise<number> {
    const ride = await this.prisma.ride.findUnique({
      where: { id },
      select: { origin: true, destination: true },
    });
    if (!ride) {
      return DEFAULT_ETA_MINUTES;
    }
    return estimateEtaMinutes(
      ride.origin as unknown as GeoPoint,
      ride.destination as unknown as GeoPoint,
    );
  }

  private async markForDelegation(id: string, reason: string) {
    const ride = await this.findById(id);
    const from = ride.status as RideStatus;

    try {
      assertRideTransition(from, RideStatus.DELEGATED_OUT);
    } catch (error) {
      if (error instanceof DomainError) {
        this.logger.warn(
          'invalid transition while marking ride for delegation',
          {
            evento: 'invalid_transition',
            corrida_id: id,
            servico_origem: this.env.SERVICE_ID,
            estado_anterior: from,
            estado_novo: RideStatus.DELEGATED_OUT,
          },
        );
      }
      throw new BadRequestException((error as Error).message);
    }

    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: RideStatus.DELEGATED_OUT as any,
        delegatedToService: 'core-pending',
      },
    });
    await this.prisma.delegationAttempt.create({
      data: { rideId: id, status: 'PENDING', failureReason: reason },
    });
    await this.queues.enqueueOutboundRide(id, reason);
    await this.recordRideEvent(
      id,
      'ride_delegated_out',
      from,
      RideStatus.DELEGATED_OUT,
    );
    await this.broadcastRideUpdate(id);

    // M4/T-BE5: corrida delegada para parceiro (overflow OU sem motorista).
    this.safeMetric(() => this.metrics.incrementDelegatedOutRide());

    return updated;
  }

  private async transitionRide(
    id: string,
    nextStatus: RideStatus,
    event: string,
    extraData: Record<string, unknown> = {},
    reason?: string,
  ) {
    const ride = await this.findById(id);
    const previousStatus = ride.status as RideStatus;

    try {
      assertRideTransition(previousStatus, nextStatus);
    } catch (error) {
      if (error instanceof DomainError) {
        this.logger.warn('invalid ride state transition', {
          evento: 'invalid_transition',
          corrida_id: id,
          servico_origem: this.env.SERVICE_ID,
          estado_anterior: previousStatus,
          estado_novo: nextStatus,
        });
      }
      throw new BadRequestException((error as Error).message);
    }

    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: nextStatus as any,
        ...extraData,
      },
    });
    await this.recordRideEvent(
      id,
      event,
      previousStatus,
      nextStatus,
      undefined,
      reason,
    );
    await this.broadcastRideUpdate(id);

    return updated;
  }

  private async recordRideEvent(
    rideId: string,
    event: string,
    previousStatus: RideStatus | null,
    nextStatus: RideStatus | null,
    logicalTimestamp?: string,
    reason?: string,
  ) {
    const timestamp = logicalTimestamp || this.lamport.tick().toString();

    // `reason` (e.g. cancellation motive) is logged via `motivo` only; it is not
    // persisted on `RideEvent`, which has no reason column (no migration).
    this.logger.log(event, {
      evento: event,
      corrida_id: rideId,
      servico_origem: this.env.SERVICE_ID,
      estado_anterior: previousStatus,
      estado_novo: nextStatus,
      ...(reason ? { motivo: reason } : {}),
    });

    return this.prisma.rideEvent.create({
      data: {
        rideId,
        event,
        previousStatus: previousStatus as any,
        nextStatus: nextStatus as any,
        serviceOrigin: this.env.SERVICE_ID,
        logicalTimestamp: timestamp,
      },
    });
  }

  /**
   * Records a domain counter increment in isolation: a metrics failure must
   * never break the ride flow that triggered it (the counter is a side-effect
   * of instrumentation, not part of the transition). Mirrors the defensive
   * stance of `broadcastRideUpdate`.
   */
  private safeMetric(increment: () => void) {
    try {
      increment();
    } catch (error) {
      this.logger.warn('failed to record domain metric', {
        evento: 'metric_failed',
        servico_origem: this.env.SERVICE_ID,
        motivo: (error as Error).message,
      });
    }
  }

  /**
   * Broadcasts the full ride snapshot (same shape as `GET /api/rides/:id`) to
   * subscribers of room `ride:${id}` via the realtime gateway. A failed
   * broadcast must never break the HTTP transition that triggered it.
   */
  private async broadcastRideUpdate(id: string) {
    try {
      const ride = await this.findById(id);
      this.gateway.emitRideUpdated(id, ride);
    } catch (error) {
      this.logger.warn('failed to broadcast ride.updated', {
        evento: 'ride_broadcast_failed',
        corrida_id: id,
        servico_origem: this.env.SERVICE_ID,
        motivo: (error as Error).message,
      });
    }
  }
}
