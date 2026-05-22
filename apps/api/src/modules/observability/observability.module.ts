import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { HttpLatencyInterceptor } from './http-latency.interceptor';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Global()
@Module({
  controllers: [MetricsController],
  providers: [
    StructuredLogger,
    MetricsService,
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpLatencyInterceptor,
    },
  ],
  exports: [StructuredLogger, MetricsService],
})
export class ObservabilityModule {}
