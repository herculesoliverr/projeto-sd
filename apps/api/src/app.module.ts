import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { CorrelationIdMiddleware } from './common/logging/correlation-id.middleware';
import { CoreClientModule } from './modules/core-client/core-client.module';
import { DelegationModule } from './modules/delegation/delegation.module';
import { DriversModule } from './modules/drivers/drivers.module';
import { FederationModule } from './modules/federation/federation.module';
import { HealthModule } from './modules/health/health.module';
import { ObservabilityModule } from './modules/observability/observability.module';
import { PassengersModule } from './modules/passengers/passengers.module';
import { QueuesModule } from './modules/queues/queues.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { RidesModule } from './modules/rides/rides.module';
import { PrismaModule } from './common/prisma/prisma.module';

@Module({
  imports: [
    PrismaModule,
    DriversModule,
    PassengersModule,
    QueuesModule,
    RidesModule,
    CoreClientModule,
    DelegationModule,
    FederationModule,
    HealthModule,
    ObservabilityModule,
    RealtimeModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
