import { Module } from '@nestjs/common';
import { DriversModule } from '../drivers/drivers.module';
import { RidesModule } from '../rides/rides.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [DriversModule, RidesModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
