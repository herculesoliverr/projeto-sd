import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { type CreatePassengerDto } from '@ridefleet/shared';
import {
  CreatePassengerRequest,
  PassengerResponse,
} from '../../common/swagger/api-models';
import { PassengersService } from './passengers.service';

@ApiTags('Passengers')
@Controller('api/passengers')
export class PassengersController {
  constructor(private readonly passengers: PassengersService) {}

  @Post()
  @ApiOperation({ summary: 'Create a passenger' })
  @ApiBody({ type: CreatePassengerRequest })
  @ApiCreatedResponse({ type: PassengerResponse })
  create(@Body() body: CreatePassengerDto) {
    return this.passengers.create(body);
  }

  @Get()
  @ApiOperation({ summary: 'List passengers' })
  @ApiOkResponse({ type: [PassengerResponse] })
  findAll() {
    return this.passengers.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a passenger by id' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: PassengerResponse })
  @ApiNotFoundResponse({ description: 'Passenger not found' })
  findById(@Param('id') id: string) {
    return this.passengers.findById(id);
  }
}
