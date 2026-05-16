import { Global, Module } from '@nestjs/common';
import { RideQueueService } from './ride-queue.service';

@Global()
@Module({
  providers: [RideQueueService],
  exports: [RideQueueService],
})
export class QueuesModule {}
