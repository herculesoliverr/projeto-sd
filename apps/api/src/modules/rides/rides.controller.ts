import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { type CreateRideDto } from '@ridefleet/shared';
import {
  CreateRideRequest,
  RideResponse,
  RideWithRelationsResponse,
} from '../../common/swagger/api-models';
import { RidesService } from './rides.service';

@ApiTags('Rides')
@Controller('api/rides')
export class RidesController {
  constructor(private readonly rides: RidesService) {}

  @Post()
  @ApiOperation({
    summary: 'Request a ride',
    description:
      'Creates a ride, tries to match an available driver, or marks it for delegation when capacity is constrained.',
  })
  @ApiBody({ type: CreateRideRequest })
  @ApiCreatedResponse({ type: RideResponse })
  @ApiBadRequestResponse({ description: 'Invalid ride state transition' })
  requestRide(@Body() body: CreateRideDto) {
    return this.rides.requestRide(body);
  }

  @Get()
  @ApiOperation({ summary: 'List rides' })
  @ApiOkResponse({ type: [RideWithRelationsResponse] })
  findAll() {
    return this.rides.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a ride by id' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RideWithRelationsResponse })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  findById(@Param('id') id: string) {
    return this.rides.findById(id);
  }

  @Post(':id/confirm')
  @ApiOperation({ summary: 'Confirm a matched ride' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiCreatedResponse({ type: RideResponse })
  @ApiBadRequestResponse({ description: 'Invalid ride state transition' })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  confirmRide(@Param('id') id: string) {
    return this.rides.confirmRide(id);
  }

  @Post(':id/start')
  @ApiOperation({ summary: 'Start a confirmed ride' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiCreatedResponse({ type: RideResponse })
  @ApiBadRequestResponse({ description: 'Invalid ride state transition' })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  startRide(@Param('id') id: string) {
    return this.rides.startRide(id);
  }

  @Post(':id/complete')
  @ApiOperation({ summary: 'Complete an in-transit ride' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiCreatedResponse({ type: RideResponse })
  @ApiBadRequestResponse({ description: 'Invalid ride state transition' })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  completeRide(@Param('id') id: string) {
    return this.rides.completeRide(id);
  }
}
