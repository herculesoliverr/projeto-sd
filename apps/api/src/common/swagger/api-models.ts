import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DriverAvailability,
  RideStatus,
  ServiceHealthStatus,
} from '@ridefleet/shared';

export class GeoPointModel {
  @ApiProperty({ example: 'Av. Paulista, 1000' })
  declare label: string;

  @ApiPropertyOptional({ example: -23.561684 })
  declare lat?: number;

  @ApiPropertyOptional({ example: -46.655981 })
  declare lng?: number;
}

export class CreatePassengerRequest {
  @ApiProperty({ example: 'Maria Silva' })
  declare name: string;

  @ApiPropertyOptional({ example: '+5511999999999' })
  declare phone?: string;
}

export class PassengerResponse {
  @ApiProperty({ format: 'uuid' })
  declare id: string;

  @ApiProperty({ example: 'Maria Silva' })
  declare name: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '+5511999999999',
  })
  declare phone?: string | null;

  @ApiProperty({ format: 'date-time' })
  declare createdAt: string;

  @ApiProperty({ format: 'date-time' })
  declare updatedAt: string;
}

export class CreateDriverRequest {
  @ApiProperty({ example: 'Joao Motorista' })
  declare name: string;

  @ApiProperty({ example: 'ABC1D23' })
  declare vehiclePlate: string;
}

export class UpdateDriverRequest {
  @ApiPropertyOptional({ example: 'Joao Motorista' })
  declare name?: string;

  @ApiPropertyOptional({ example: 'ABC1D23' })
  declare vehiclePlate?: string;

  @ApiPropertyOptional({ enum: DriverAvailability })
  declare availability?: DriverAvailability;
}

export class UpdateDriverAvailabilityRequest {
  @ApiProperty({ enum: DriverAvailability })
  declare availability: DriverAvailability;
}

export class DriverResponse {
  @ApiProperty({ format: 'uuid' })
  declare id: string;

  @ApiProperty({ example: 'Joao Motorista' })
  declare name: string;

  @ApiProperty({ example: 'ABC1D23' })
  declare vehiclePlate: string;

  @ApiProperty({ enum: DriverAvailability })
  declare availability: DriverAvailability;

  @ApiProperty({ format: 'date-time' })
  declare createdAt: string;

  @ApiProperty({ format: 'date-time' })
  declare updatedAt: string;
}

export class RemovedResourceResponse {
  @ApiProperty({ format: 'uuid' })
  declare id: string;
}

export class CreateRideRequest {
  @ApiProperty({ format: 'uuid' })
  declare passengerId: string;

  @ApiProperty({ type: GeoPointModel })
  declare origin: GeoPointModel;

  @ApiProperty({ type: GeoPointModel })
  declare destination: GeoPointModel;
}

export class DelegatedRideRequest extends CreateRideRequest {
  @ApiProperty({ example: 'external-ride-123' })
  declare externalRideId: string;

  @ApiProperty({ example: 'partner-service' })
  declare delegatedFromService: string;

  @ApiPropertyOptional({ format: 'date-time' })
  declare logicalTimestamp?: string;
}

export class RideEventResponse {
  @ApiProperty({ format: 'uuid' })
  declare id: string;

  @ApiProperty({ format: 'uuid' })
  declare rideId: string;

  @ApiProperty({ example: 'ride_requested' })
  declare event: string;

  @ApiPropertyOptional({ enum: RideStatus, nullable: true })
  declare previousStatus?: RideStatus | null;

  @ApiPropertyOptional({ enum: RideStatus, nullable: true })
  declare nextStatus?: RideStatus | null;

  @ApiProperty({ example: 'ridefleet-client' })
  declare serviceOrigin: string;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  declare logicalTimestamp?: string | null;

  @ApiProperty({ format: 'date-time' })
  declare createdAt: string;
}

export class RideResponse {
  @ApiProperty({ format: 'uuid' })
  declare id: string;

  @ApiProperty({ format: 'uuid' })
  declare passengerId: string;

  @ApiProperty({ type: GeoPointModel })
  declare origin: GeoPointModel;

  @ApiProperty({ type: GeoPointModel })
  declare destination: GeoPointModel;

  @ApiProperty({ enum: RideStatus })
  declare status: RideStatus;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  declare assignedDriverId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'core-pending',
  })
  declare delegatedToService?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'partner-service',
  })
  declare delegatedFromService?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 7 })
  declare etaMinutes?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 2499 })
  declare priceCents?: number | null;

  @ApiProperty({ format: 'date-time' })
  declare createdAt: string;

  @ApiProperty({ format: 'date-time' })
  declare updatedAt: string;
}

export class RideWithRelationsResponse extends RideResponse {
  @ApiPropertyOptional({ type: DriverResponse, nullable: true })
  declare assignedDriver?: DriverResponse | null;

  @ApiPropertyOptional({ type: PassengerResponse })
  declare passenger?: PassengerResponse;

  @ApiPropertyOptional({ type: [RideEventResponse] })
  declare events?: RideEventResponse[];
}

export class CoreDelegationProposalRequest {
  @ApiProperty({ format: 'uuid' })
  declare rideId: string;

  @ApiProperty({ example: 8 })
  declare etaMinutes: number;

  @ApiProperty({ example: 2290 })
  declare priceCents: number;

  @ApiProperty({ example: 'partner-service' })
  declare serviceId: string;
}

export class AcceptDelegationRequest {
  @ApiProperty({ format: 'uuid' })
  declare rideId: string;
}

export class RideStatusNotificationRequest {
  @ApiProperty({ enum: RideStatus })
  declare status: RideStatus;
}

export class CorePendingResponse {
  @ApiProperty({ example: 'http://localhost:8080' })
  declare coreBaseUrl: string;

  @ApiPropertyOptional({ format: 'uuid' })
  declare rideId?: string;

  @ApiPropertyOptional({ type: CoreDelegationProposalRequest })
  declare proposal?: CoreDelegationProposalRequest;

  @ApiProperty({ example: 'PENDING_CONTRACT' })
  declare status: string;
}

export class HealthResponseModel {
  @ApiProperty({ enum: ServiceHealthStatus })
  declare status: ServiceHealthStatus;

  @ApiProperty({ example: 3 })
  declare availableDrivers: number;

  @ApiProperty({ example: 0 })
  declare inboundQueueSize: number;

  @ApiProperty({ example: 0 })
  declare outboundQueueSize: number;

  @ApiProperty({ example: 2 })
  declare pendingRideQueueSize: number;

  @ApiProperty({ example: 125 })
  declare recentAverageLatencyMs: number;
}
