import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { DriversModule } from '../drivers/drivers.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { InboundRideProcessor } from './inbound-ride.processor';
import { OutboundOutcomeScheduler } from './outbound-outcome.scheduler';
import { OutboundRideProcessor } from './outbound-ride.processor';
import { RidesController } from './rides.controller';
import { RidesService } from './rides.service';

@Module({
  imports: [CoreClientModule, DriversModule, RealtimeModule],
  controllers: [RidesController],
  providers: [
    RidesService,
    InboundRideProcessor,
    OutboundRideProcessor,
    OutboundOutcomeScheduler,
  ],
  exports: [RidesService],
})
export class RidesModule {}
