import { Module } from '@nestjs/common';
import { CoreClientModule } from '../core-client/core-client.module';
import { FederationController } from './federation.controller';
import { FederationService } from './federation.service';

/**
 * Read-only Federation surface (§7.3–7.5 / T-BE6). `PrismaService` is global, so
 * only `CoreClientModule` (for the breaker state) needs importing — mirroring the
 * dependency style of `RidesModule`.
 */
@Module({
  imports: [CoreClientModule],
  controllers: [FederationController],
  providers: [FederationService],
})
export class FederationModule {}
