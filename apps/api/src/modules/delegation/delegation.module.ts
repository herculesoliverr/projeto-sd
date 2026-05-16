import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { RidesModule } from '../rides/rides.module';
import { DelegationController } from './delegation.controller';

@Module({
  imports: [CoreClientModule, RidesModule],
  controllers: [DelegationController],
})
export class DelegationModule {}
