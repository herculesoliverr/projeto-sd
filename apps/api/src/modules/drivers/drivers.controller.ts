import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  DriverAvailability,
  type CreateDriverDto,
  type UpdateDriverDto,
} from '@ridefleet/shared';
import {
  CreateDriverRequest,
  DriverResponse,
  RemovedResourceResponse,
  UpdateDriverAvailabilityRequest,
  UpdateDriverRequest,
} from '../../common/swagger/api-models';
import { DriversService } from './drivers.service';

@ApiTags('Drivers')
@Controller('api/drivers')
export class DriversController {
  constructor(private readonly drivers: DriversService) {}

  @Post()
  @ApiOperation({ summary: 'Create a driver' })
  @ApiBody({ type: CreateDriverRequest })
  @ApiCreatedResponse({ type: DriverResponse })
  create(@Body() body: CreateDriverDto) {
    return this.drivers.create(body);
  }

  @Get()
  @ApiOperation({ summary: 'List drivers' })
  @ApiOkResponse({ type: [DriverResponse] })
  findAll() {
    return this.drivers.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a driver by id' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: DriverResponse })
  @ApiNotFoundResponse({ description: 'Driver not found' })
  findById(@Param('id') id: string) {
    return this.drivers.findById(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a driver' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: UpdateDriverRequest })
  @ApiOkResponse({ type: DriverResponse })
  @ApiNotFoundResponse({ description: 'Driver not found' })
  update(@Param('id') id: string, @Body() body: UpdateDriverDto) {
    return this.drivers.update(id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a driver' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RemovedResourceResponse })
  @ApiNotFoundResponse({ description: 'Driver not found' })
  remove(@Param('id') id: string) {
    return this.drivers.remove(id);
  }

  @Patch(':id/availability')
  @ApiOperation({ summary: 'Update driver availability' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: UpdateDriverAvailabilityRequest })
  @ApiOkResponse({ type: DriverResponse })
  @ApiNotFoundResponse({ description: 'Driver not found' })
  updateAvailability(
    @Param('id') id: string,
    @Body() body: { availability: DriverAvailability },
  ) {
    return this.drivers.updateAvailability(id, body.availability);
  }
}
