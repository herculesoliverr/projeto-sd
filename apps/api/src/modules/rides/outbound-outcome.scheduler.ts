import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { RideStatus } from '@ridefleet/shared';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RidesService } from './rides.service';

const POLL_INTERVAL_MS = 30_000;

/**
 * C-BE-05: backstop para desfechos tardios de corridas de SAÍDA. A cada 30s
 * busca corridas em `DELEGATED_OUT` que tenham `coreRideUuid` preenchido
 * (ou seja, o leilão foi enviado ao Core mas o polling imediato do GAP-2 não
 * alcançou o estado terminal a tempo) e chama `processOutboundOutcome` para
 * cada uma. Não usa `@nestjs/schedule` — o ciclo é gerenciado por `setInterval`
 * para evitar dependência extra.
 */
@Injectable()
export class OutboundOutcomeScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly rides: RidesService,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLogger,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.run(), POLL_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async run(): Promise<void> {
    const pending = await this.prisma.ride.findMany({
      where: {
        status: RideStatus.DELEGATED_OUT as any,
        coreRideUuid: { not: null },
      },
      select: { id: true, coreRideUuid: true },
    });

    if (pending.length === 0) return;

    this.logger.log('outbound-outcome scheduler tick', {
      evento: 'scheduler_outbound_outcome',
      motivo: `${pending.length} rides pending`,
    });

    for (const ride of pending) {
      await this.rides
        .processOutboundOutcome(ride.id, ride.coreRideUuid!)
        .catch((err: Error) => {
          this.logger.error(
            'outbound-outcome scheduler: erro ao processar corrida',
            err.stack,
            { evento: 'scheduler_outbound_outcome_error', corrida_id: ride.id },
          );
        });
    }
  }
}
