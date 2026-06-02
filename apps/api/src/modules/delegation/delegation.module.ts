import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { RidesModule } from '../rides/rides.module';
import { DriversModule } from '../drivers/drivers.module';
import { DelegationController } from './delegation.controller';

@Module({
  imports: [CoreClientModule, RidesModule, DriversModule],
  controllers: [DelegationController],
})
export class DelegationModule {}
