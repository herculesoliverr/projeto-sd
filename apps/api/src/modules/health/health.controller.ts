import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthResponseModel } from '../../common/swagger/api-models';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Get service health and queue pressure' })
  @ApiOkResponse({ type: HealthResponseModel })
  getHealth() {
    return this.health.getHealth();
  }
}
