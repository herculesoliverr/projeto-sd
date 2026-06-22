import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { HealthResponseModel } from '../../common/swagger/api-models';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Get service health and queue pressure' })
  @ApiOkResponse({ type: HealthResponseModel })
  @ApiServiceUnavailableResponse({
    description: 'Service DOWN (DB/Redis unavailable)',
  })
  async getHealth(@Res() res: Response) {
    const { response, statusCode } = await this.health.getHealth();
    return res.status(statusCode).json(response);
  }
}
