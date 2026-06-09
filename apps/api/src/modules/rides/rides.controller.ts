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
  CancelRideRequest,
  CreateRideRequest,
  RideEventResponse,
  RideFlowStatsResponse,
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

  // Declared before `@Get(':id')` so the literal `stats` segment is not captured
  // as a ride id (Express matches routes in declaration order).
  @Get('stats')
  @ApiOperation({
    summary: 'Domain flow counters: local vs delegated (in/out)',
    description:
      'Aggregated ride counts by domain origin — matched by the local fleet, delegated out to partners, and received from partners. DB-derived (robust to restart, deduplicated). Feeds the Federation KPIs (§7.1 / M4).',
  })
  @ApiOkResponse({ type: RideFlowStatsResponse })
  getStats() {
    return this.rides.getRideFlowStats();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a ride by id' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RideWithRelationsResponse })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  findById(@Param('id') id: string) {
    return this.rides.findById(id);
  }

  @Get(':id/events')
  @ApiOperation({
    summary: 'Get the causal event log of a ride (Lamport audit)',
    description:
      "Returns the ride's persisted RideEvents ordered by Lamport logical clock (logicalTimestamp), with a createdAt fallback for legacy events without a clock. Feeds the Lamport timeline (§7.2).",
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: [RideEventResponse] })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  getRideEvents(@Param('id') id: string) {
    return this.rides.getRideEvents(id);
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

  @Post(':id/cancel')
  @ApiOperation({
    summary: 'Cancel a ride',
    description:
      'Cancels a non-terminal, locally-owned ride (REQUESTED/MATCHED/CONFIRMED/IN_TRANSIT) and frees the assigned driver. DELEGATED_OUT and terminal states are rejected.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: CancelRideRequest, required: false })
  @ApiCreatedResponse({ type: RideResponse })
  @ApiBadRequestResponse({ description: 'Invalid ride state transition' })
  @ApiNotFoundResponse({ description: 'Ride not found' })
  cancelRide(@Param('id') id: string, @Body() body?: CancelRideRequest) {
    return this.rides.cancelRide(id, body?.reason);
  }
}
