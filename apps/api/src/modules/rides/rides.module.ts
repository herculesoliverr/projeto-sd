import { Module } from '@nestjs/common';
import { DriversModule } from '../drivers/drivers.module';
import { InboundRideProcessor } from './inbound-ride.processor';
import { RidesController } from './rides.controller';
import { RidesService } from './rides.service';

@Module({
  imports: [DriversModule],
  controllers: [RidesController],
  providers: [RidesService, InboundRideProcessor],
  exports: [RidesService],
})
export class RidesModule {}
