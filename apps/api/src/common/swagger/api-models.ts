import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  type CircuitBreakerState,
  DriverAvailability,
  RideStatus,
  ServiceHealthStatus,
} from '@ridefleet/shared';

const CIRCUIT_BREAKER_STATES = ['closed', 'open', 'half-open'] as const;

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

export class CancelRideRequest {
  @ApiPropertyOptional({
    example: 'Passenger gave up',
    description:
      'Optional free-form cancellation reason (logged, not persisted).',
  })
  declare reason?: string;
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

export class RideFlowStatsResponse {
  @ApiProperty({
    example: 42,
    description: 'Rides matched by the local fleet.',
  })
  declare local: number;

  @ApiProperty({
    example: 9,
    description: 'Rides delegated out to partner services.',
  })
  declare delegatedOut: number;

  @ApiProperty({
    example: 5,
    description: 'Rides received from partner services.',
  })
  declare delegatedIn: number;
}

// --- Federation read surface (§7.3–7.5 / T-BE6) ---------------------------

export class CircuitBreakerTransitionModel {
  @ApiProperty({ format: 'date-time' })
  declare at: string;

  @ApiProperty({ enum: CIRCUIT_BREAKER_STATES, example: 'closed' })
  declare from: CircuitBreakerState;

  @ApiProperty({ enum: CIRCUIT_BREAKER_STATES, example: 'open' })
  declare to: CircuitBreakerState;
}

export class CircuitBreakerSnapshotResponse {
  @ApiProperty({
    example: 'core',
    description: 'Stable id of the guarded dependency.',
  })
  declare serviceId: string;

  @ApiProperty({ example: 'Core Mediator' })
  declare serviceName: string;

  @ApiProperty({ enum: CIRCUIT_BREAKER_STATES, example: 'closed' })
  declare state: CircuitBreakerState;

  @ApiProperty({
    example: 0,
    description: 'Consecutive recent failures toward the open threshold.',
  })
  declare failureCount: number;

  @ApiProperty({
    example: 5,
    description: 'Failures that trip the breaker open.',
  })
  declare failureThreshold: number;

  @ApiPropertyOptional({
    example: 18,
    description:
      'Seconds left before the breaker probes again (only while open).',
  })
  declare cooldownSeconds?: number;

  @ApiProperty({ type: [CircuitBreakerTransitionModel] })
  declare history: CircuitBreakerTransitionModel[];
}

export class DelegationAttemptResponse {
  @ApiProperty({ format: 'uuid' })
  declare id: string;

  @ApiProperty({ format: 'uuid' })
  declare rideId: string;

  @ApiProperty({
    enum: ['PENDING', 'SUBMITTED', 'FAILED'],
    example: 'SUBMITTED',
  })
  declare status: string;

  @ApiPropertyOptional({
    nullable: true,
    example: 'http://core:8080',
    description:
      'Target the ride was dispatched to (the Core base URL), if dispatched.',
  })
  declare targetService?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'overflow',
    description:
      'Reason recorded for the attempt (e.g. overflow, no-available-driver).',
  })
  declare failureReason?: string | null;

  @ApiPropertyOptional({
    enum: RideStatus,
    nullable: true,
    description: 'Current status of the underlying ride, for context.',
  })
  declare rideStatus?: RideStatus | null;

  @ApiProperty({ format: 'date-time' })
  declare createdAt: string;

  @ApiProperty({ format: 'date-time' })
  declare updatedAt: string;
}

export class CoreAuditEventModel {
  @ApiProperty({ example: 'state_transition' })
  declare eventType: string;

  @ApiProperty({
    example: 'group-17b',
    description:
      'Originator / winner / `core` mediator that produced the event.',
  })
  declare serviceId: string;

  @ApiProperty({
    example: 13,
    description:
      "The Core's Lamport clock for this event (global, `max(local,received)+1`).",
  })
  declare logicalTimestamp: number;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  declare wallClockTime?: string | null;

  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description:
      'Event payload; for `state_transition` includes `clientLogicalTimestamp`.',
  })
  declare payload?: Record<string, unknown> | null;
}

export class RideCausalAuditResponse {
  @ApiProperty({ format: 'uuid' })
  declare rideUuid: string;

  @ApiProperty({
    type: [CoreAuditEventModel],
    description:
      "The Core's cross-service causal log, Lamport-ordered. `[]` if unavailable.",
  })
  declare coreEvents: CoreAuditEventModel[];

  @ApiProperty({
    example: true,
    description:
      'Whether the Core `/audit` was consumed (breaker closed + ride known).',
  })
  declare coreAvailable: boolean;

  @ApiProperty({
    type: [RideEventResponse],
    description:
      'Our locally-owned ride timeline; `[]` when the uuid is not correlatable.',
  })
  declare localEvents: RideEventResponse[];

  @ApiPropertyOptional({
    enum: RideStatus,
    nullable: true,
    description:
      'Our local ride status for context; `null` when we hold no local ride.',
  })
  declare localStatus?: RideStatus | null;
}

export class LockViewResponse {
  @ApiProperty({ format: 'uuid' })
  declare rideId: string;

  @ApiProperty({ format: 'uuid' })
  declare coreRideUuid: string;

  @ApiProperty({ type: String, nullable: true, example: 'ridefleet-client' })
  declare lockHeldBy: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  declare lockExpiresAt: string | null;

  @ApiProperty({ example: 18 })
  declare remainingSeconds: number;

  @ApiProperty({ enum: ['held', 'expired', 'none'], example: 'held' })
  declare state: 'held' | 'expired' | 'none';
}
