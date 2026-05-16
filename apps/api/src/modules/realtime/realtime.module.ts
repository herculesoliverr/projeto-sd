import { Module } from '@nestjs/common';
import { RideStatusGateway } from './ride-status.gateway';

@Module({
  providers: [RideStatusGateway],
  exports: [RideStatusGateway],
})
export class RealtimeModule {}
