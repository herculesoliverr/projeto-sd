import { Global, Module } from '@nestjs/common';
import { StructuredLogger } from '../../common/logging/structured-logger.service';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';

@Global()
@Module({
  controllers: [MetricsController],
  providers: [StructuredLogger, MetricsService],
  exports: [StructuredLogger, MetricsService],
})
export class ObservabilityModule {}
