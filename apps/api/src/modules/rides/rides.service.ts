import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type $Enums, type Prisma } from '@prisma/client';
import { parseEnv } from '@ridefleet/config';
import {
  RideStatus,
  type CreateRideDto,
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
import { DEFAULT_ETA_MINUTES, estimateEtaMinutes } from './eta';
import { sortRideEventsByLamport } from './ride-event-sort';

/**
 * Estados do Core (saga) em que o leilão de uma corrida de SAÍDA já teve um
 * desfecho do ponto de vista da origem — paramos o polling do GAP-2. `complete`
 * = entregue pelo parceiro; `cancelled`/`compensating` = o Core reverteu (sem
 * propostas / lock expirado / falha) → compensação local. Tratamos
 * `compensating` como terminal-para-nós (o Core transita sozinho p/ `cancelled`)
 * para não agir duas vezes.
 */
const CORE_OUTBOUND_TERMINAL_STATES = new Set([
  'complete',
  'cancelled',
  'compensating',
]);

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
        origin: data.origin as Prisma.InputJsonValue,
        destination: data.destination as Prisma.InputJsonValue,
        status: RideStatus.REQUESTED as unknown as $Enums.RideStatus,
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
    const passengerId = data.passengerId;
    if (typeof rideId !== 'string' || rideId.trim().length === 0) {
      throw new BadRequestException(
        'Delegated ride payload is missing rideUuid',
      );
    }
    if (typeof passengerId !== 'string' || passengerId.trim().length === 0) {
      throw new BadRequestException(
        'Delegated ride payload is missing passengerId',
      );
    }

    // Idempotência (decisions.md): `receiveDelegatedRide` é um `upsert` por
    // `rideUuid`, então re-entregas da MESMA delegação não criam linhas novas.
    // O counter de domínio deve contar só na criação genuína — checamos a
    // existência prévia para não somar `delegated_in` 2× em re-entrega.
    const existing = await this.prisma.ride.findUnique({
      where: { id: rideId },
      select: { id: true },
    });

    await this.ensureDelegatedPassenger(passengerId);
    const origin = this.toLocalGeoPoint(data.origin);
    const destination = this.toLocalGeoPoint(data.destination);
    const etaMinutes = estimateEtaMinutes(origin, destination);

    const ride = await this.prisma.ride.upsert({
      where: { id: rideId },
      create: {
        id: rideId,
        passengerId,
        origin: origin as Prisma.InputJsonValue,
        destination: destination as Prisma.InputJsonValue,
        status: RideStatus.REQUESTED as unknown as $Enums.RideStatus,
        delegatedFromService: data.delegatedFromService,
        etaMinutes,
      },
      update: {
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

    return this.normalizeRide(ride);
  }

  private ensureDelegatedPassenger(passengerId: string) {
    return this.prisma.passenger.upsert({
      where: { id: passengerId },
      create: {
        id: passengerId,
        name: `Passageiro delegado ${passengerId.slice(0, 8)}`,
      },
      update: {},
    });
  }

  private toLocalGeoPoint(point: any): GeoPoint {
    const lat = Number(point?.lat);
    const lng = Number(point?.lng);
    const label =
      this.buildLocationLabel(point) ||
      (Number.isFinite(lat) && Number.isFinite(lng)
        ? `${lat.toFixed(5)}, ${lng.toFixed(5)}`
        : 'Local informado pelo Core');

    return {
      label,
      ...(Number.isFinite(lat) ? { lat } : {}),
      ...(Number.isFinite(lng) ? { lng } : {}),
    };
  }

  private buildLocationLabel(point: any) {
    if (typeof point?.label === 'string' && point.label.trim().length > 0) {
      return point.label.trim();
    }

    const street =
      typeof point?.street === 'string' && point.street.trim().length > 0
        ? point.street.trim()
        : null;
    const number =
      typeof point?.number === 'string' && point.number.trim().length > 0
        ? point.number.trim()
        : null;
    const city =
      typeof point?.city === 'string' && point.city.trim().length > 0
        ? point.city.trim()
        : null;
    const state =
      typeof point?.state === 'string' && point.state.trim().length > 0
        ? point.state.trim()
        : null;

    return [street, number, city, state].filter(Boolean).join(', ');
  }

  private normalizeRide<T extends Record<string, any>>(ride: T) {
    return {
      ...ride,
      origin: this.toLocalGeoPoint(ride.origin),
      destination: this.toLocalGeoPoint(ride.destination),
    };
  }

  async findAll() {
    const rides = await this.prisma.ride.findMany({
      orderBy: { createdAt: 'desc' },
      include: { assignedDriver: true, passenger: true },
    });

    return rides.map((ride) => this.normalizeRide(ride));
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

    return this.normalizeRide(ride);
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

    return sortRideEventsByLamport(events);
  }

  async confirmRide(id: string) {
    const ride = await this.transitionRide(
      id,
      RideStatus.CONFIRMED,
      'ride_confirmed',
    );

    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'confirm');
    }

    return ride;
  }

  async startRide(id: string) {
    const ride = await this.transitionRide(
      id,
      RideStatus.IN_TRANSIT,
      'ride_started',
    );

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
      {},
      undefined,
      { broadcast: false },
    );
    if (ride.assignedDriverId) {
      await this.drivers.markAvailable(ride.assignedDriverId);
    }
    await this.broadcastRideUpdate(id);

    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'complete');
      await this.coreClient.releaseLock(id);
    }

    return ride;
  }

  /**
   * Cancels a non-terminal, locally-owned ride (`*→CANCELLED`). Routes through
   * `transitionRide`, so it inherits the persisted `RideEvent`. The WS broadcast
   * happens after freeing the assigned driver, mirroring `completeRide`.
   * `reason` is only logged (`motivo`), never persisted: `RideEvent` has no reason column (no migration).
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
      { broadcast: false },
    );
    if (ride.assignedDriverId) {
      await this.drivers.markAvailable(ride.assignedDriverId);
    }
    await this.broadcastRideUpdate(id);

    if (ride.delegatedFromService) {
      await this.coreClient.notifyStatus(id, 'cancelled');
      await this.coreClient.releaseLock(id);
    }

    return ride;
  }

  /**
   * Compensação de uma delegação que esgotou as tentativas da fila outbound
   * (OBS-04 / QA-003). Decisão A: a corrida vai a `FAILED` (terminal) — falha
   * honesta para o passageiro, sem re-enfileirar; devolver a `REQUESTED` faria
   * overflow→delegação de novo, um laço infinito enquanto o Core estiver fora.
   *
   * Não criamos um 2º `DelegationAttempt`: `processOutboundRide` já marcou a
   * tentativa `PENDING → FAILED` (com `targetService`/`failureReason`) antes de
   * lançar, então há exatamente UM registro FAILED por corrida (consolidado).
   * Preservamos `delegatedToService` — a corrida realmente foi enviada para fora
   * e isso deve continuar refletido em `getRideFlowStats().delegatedOut`.
   */
  async compensateDelegationFailure(id: string, reason: string) {
    const ride = await this.findById(id);

    assertRideTransition(ride.status as RideStatus, RideStatus.FAILED);
    const updated = await this.prisma.ride.update({
      where: { id },
      data: {
        status: RideStatus.FAILED as unknown as $Enums.RideStatus,
      },
    });
    await this.recordRideEvent(
      id,
      'delegation_failed',
      ride.status as RideStatus,
      RideStatus.FAILED,
      undefined,
      reason,
    );
    await this.broadcastRideUpdate(id);

    return this.normalizeRide(updated);
  }

  countPendingRides() {
    return this.prisma.ride.count({
      where: {
        status: RideStatus.REQUESTED as unknown as $Enums.RideStatus,
      },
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

    // GAP-1: o contrato do Core exige `passengerName` não-vazio. `findById`
    // já inclui a relação `passenger`, então passamos o nome explicitamente
    // (o tipo `CoreRideInput` o espera no nível raiz, não aninhado).
    const delegation = await this.coreClient.requestAuction(id, {
      ...ride,
      passengerName: ride.passenger?.name,
    });

    // OBS-04 (QA-003): o leilão pode falhar silenciosamente — com o Core fora do
    // ar, `requestAuction` degrada via circuit breaker e RETORNA vazio (não
    // lança). Antes, o método retornava normalmente, o job da fila NÃO falhava e
    // `compensateDelegationFailure` nunca disparava → corrida presa em
    // DELEGATED_OUT para sempre. Agora marcamos a tentativa como FAILED e
    // LANÇAMOS, para o job esgotar `attempts` e acionar `worker.on('failed')` →
    // compensação (DELEGATED_OUT → FAILED, decisão A).
    if (!delegation) {
      // Idempotente nas re-tentativas: só há linha PENDING na 1ª passada; nas
      // seguintes o `updateMany` afeta 0 linhas (já está FAILED).
      await this.prisma.delegationAttempt.updateMany({
        where: { rideId: id, status: 'PENDING' },
        data: {
          status: 'FAILED',
          failureReason: reason,
          targetService: this.env.CORE_BASE_URL,
        },
      });
      throw new Error(
        `Auction request to Core failed for ride ${id} (motivo: ${reason})`,
      );
    }

    await this.prisma.delegationAttempt.updateMany({
      where: { rideId: id, status: 'PENDING' },
      data: {
        status: 'SUBMITTED',
        targetService: this.env.CORE_BASE_URL,
      },
    });

    // Só registramos o dispatch no caminho de sucesso — no de falha lançamos
    // antes, então re-tentativas não duplicam este evento na timeline.
    await this.recordRideEvent(
      id,
      'ride_outbound_dispatched',
      RideStatus.DELEGATED_OUT,
      RideStatus.DELEGATED_OUT,
    );

    // GAP-2 + C-BE-05: persistir o UUID do Core para que o scheduler de
    // desfechos tardios possa retomar o rastreio caso o polling imediato não
    // alcance o estado terminal a tempo.
    if (delegation.rideUuid) {
      await this.prisma.ride.update({
        where: { id },
        data: { coreRideUuid: delegation.rideUuid },
      });
      await this.trackOutboundOutcome(id, delegation.rideUuid);
    }

    return {
      ride,
      delegation,
    };
  }

  /**
   * C-BE-05: verificação única do desfecho de uma corrida de SAÍDA — chamada
   * pelo scheduler a cada 30s como backstop para corridas cujo polling imediato
   * (`trackOutboundOutcome`) não alcançou o estado terminal a tempo. Registra o
   * vencedor (se ainda não registrado) e aplica o estado terminal quando atingido.
   * Best-effort: nunca lança — falha de leitura encerra silenciosamente.
   */
  async processOutboundOutcome(
    rideId: string,
    coreRideUuid: string,
  ): Promise<void> {
    const snapshot = await this.coreClient
      .getRideStatus(coreRideUuid)
      .catch(() => null);
    if (!snapshot) return;

    if (snapshot.assignedServiceId) {
      const current = await this.prisma.ride.findUnique({
        where: { id: rideId },
        select: { delegatedToService: true },
      });
      if (current?.delegatedToService === 'core-pending') {
        await this.recordOutboundWinner(rideId, snapshot.assignedServiceId);
      }
    }
    if (CORE_OUTBOUND_TERMINAL_STATES.has(snapshot.state)) {
      await this.applyOutboundTerminal(rideId, snapshot.state);
    }
  }

  /**
   * GAP-2: polling leve de `GET /rides/{uuid}/status` após delegar uma corrida
   * de SAÍDA. Para no PRIMEIRO de: estado terminal do Core ou orçamento de
   * tentativas esgotado. Grava o vencedor (`assignedServiceId`) assim que ele
   * aparece (1×) e sincroniza o desfecho terminal. Não lança — falha de leitura
   * (Core fora / breaker aberto) apenas encerra o rastreio; a corrida segue
   * `DELEGATED_OUT` (melhor que `core-pending` se o vencedor já foi capturado).
   *
   * Limite conhecido (follow-up): conclusões muito além da janela
   * (ATTEMPTS×INTERVAL) não são capturadas aqui — o canal definitivo seria o
   * evento RabbitMQ `ride_status_changed` (observabilidade, §3 GAP-2).
   */
  private async trackOutboundOutcome(rideId: string, coreRideUuid: string) {
    const attempts = this.env.CORE_STATUS_POLL_ATTEMPTS;
    const intervalMs = this.env.CORE_STATUS_POLL_INTERVAL_MS;
    let winnerRecorded = false;

    for (let attempt = 0; attempt < attempts; attempt++) {
      const snapshot = await this.coreClient.getRideStatus(coreRideUuid);

      if (snapshot) {
        if (!winnerRecorded && snapshot.assignedServiceId) {
          await this.recordOutboundWinner(rideId, snapshot.assignedServiceId);
          winnerRecorded = true;
        }
        if (CORE_OUTBOUND_TERMINAL_STATES.has(snapshot.state)) {
          await this.applyOutboundTerminal(rideId, snapshot.state);
          return;
        }
      }

      if (attempt < attempts - 1) {
        await this.delay(intervalMs);
      }
    }
  }

  /**
   * Substitui o placeholder `delegatedToService:'core-pending'` pelo grupo
   * vencedor real — assim a UI mostra "de qual frota veio". É uma atualização
   * de coluna (não uma transição de estado): a corrida permanece `DELEGATED_OUT`
   * (custódia do parceiro).
   */
  private async recordOutboundWinner(rideId: string, serviceId: string) {
    const updated = await this.prisma.ride.update({
      where: { id: rideId },
      data: { delegatedToService: serviceId },
    });
    await this.recordRideEvent(
      rideId,
      'ride_outbound_assigned',
      RideStatus.DELEGATED_OUT,
      RideStatus.DELEGATED_OUT,
      undefined,
      serviceId,
    );
    await this.broadcastRideUpdate(rideId);
    return this.normalizeRide(updated);
  }

  /**
   * Reflete localmente o estado terminal do Core para uma corrida de SAÍDA:
   *  - `complete`  → entregue pelo parceiro; registramos o evento de conclusão
   *    e mantemos `DELEGATED_OUT` (promover a `COMPLETED` exigiria mudar a
   *    máquina de estados — `ride-state.ts` proíbe `DELEGATED_OUT→COMPLETED` por
   *    a corrida estar em custódia do Core; fora do escopo deste fix).
   *  - `cancelled`/`compensating` → o Core reverteu; usamos a compensação
   *    existente (`DELEGATED_OUT→FAILED`), que já é transição legal.
   */
  private async applyOutboundTerminal(rideId: string, coreState: string) {
    if (coreState === 'complete') {
      // Limpa coreRideUuid para que o scheduler não reprocesse esta corrida.
      await this.prisma.ride.update({
        where: { id: rideId },
        data: { coreRideUuid: null },
      });
      await this.recordRideEvent(
        rideId,
        'ride_outbound_completed',
        RideStatus.DELEGATED_OUT,
        RideStatus.DELEGATED_OUT,
        undefined,
        coreState,
      );
      await this.broadcastRideUpdate(rideId);
      return;
    }
    await this.compensateDelegationFailure(rideId, `core-${coreState}`);
  }

  /** Espera não-bloqueante entre tentativas de polling (0 = resolve já — testes). */
  private delay(ms: number) {
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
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
      undefined,
      { broadcast: false },
    );
    await this.drivers.markBusy(driver.id);

    // M4/T-BE5: corrida atendida pela frota local.
    this.safeMetric(() => this.metrics.incrementLocalRide());
    await this.broadcastRideUpdate(id);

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
        status: RideStatus.DELEGATED_OUT as unknown as $Enums.RideStatus,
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

    return this.normalizeRide(updated);
  }

  private async transitionRide(
    id: string,
    nextStatus: RideStatus,
    event: string,
    extraData: Record<string, unknown> = {},
    reason?: string,
    options: { broadcast?: boolean } = {},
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
        status: nextStatus as unknown as $Enums.RideStatus,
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
    if (options.broadcast ?? true) {
      await this.broadcastRideUpdate(id);
    }

    return this.normalizeRide(updated);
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
        previousStatus: previousStatus as unknown as
          | $Enums.RideStatus
          | undefined,
        nextStatus: nextStatus as unknown as $Enums.RideStatus | undefined,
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
