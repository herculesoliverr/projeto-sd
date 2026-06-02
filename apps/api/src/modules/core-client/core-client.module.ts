import { Module } from '@nestjs/common';
import { CoreClientService } from './core-client.service';
import { LamportClockService } from './lamport-clock.service';

@Module({
  providers: [CoreClientService, LamportClockService],
  exports: [CoreClientService, LamportClockService],
})
export class CoreClientModule {}
