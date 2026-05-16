export enum RideStatus {
  REQUESTED = 'REQUESTED',
  MATCHED = 'MATCHED',
  CONFIRMED = 'CONFIRMED',
  IN_TRANSIT = 'IN_TRANSIT',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  DELEGATED_OUT = 'DELEGATED_OUT',
  FAILED = 'FAILED',
}

export enum DriverAvailability {
  AVAILABLE = 'AVAILABLE',
  BUSY = 'BUSY',
  OFFLINE = 'OFFLINE',
}

export enum ServiceHealthStatus {
  UP = 'UP',
  DEGRADED = 'DEGRADED',
  DOWN = 'DOWN',
}

export type GeoPoint = {
  label: string;
  lat?: number;
  lng?: number;
};

export type Passenger = {
  id: string;
  name: string;
  phone?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Driver = {
  id: string;
  name: string;
  vehiclePlate: string;
  availability: DriverAvailability;
  createdAt: string;
  updatedAt: string;
};

export type Ride = {
  id: string;
  passengerId: string;
  origin: GeoPoint;
  destination: GeoPoint;
  status: RideStatus;
  assignedDriverId?: string | null;
  delegatedToService?: string | null;
  delegatedFromService?: string | null;
  etaMinutes?: number | null;
  priceCents?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type RideEvent = {
  id: string;
  rideId: string;
  event: string;
  previousStatus?: RideStatus | null;
  nextStatus?: RideStatus | null;
  serviceOrigin: string;
  logicalTimestamp?: string | null;
  createdAt: string;
};

export type CreatePassengerDto = {
  name: string;
  phone?: string;
};

export type CreateDriverDto = {
  name: string;
  vehiclePlate: string;
};

export type UpdateDriverDto = Partial<CreateDriverDto> & {
  availability?: DriverAvailability;
};

export type CreateRideDto = {
  passengerId: string;
  origin: GeoPoint;
  destination: GeoPoint;
};

export type DelegatedRideDto = CreateRideDto & {
  externalRideId: string;
  delegatedFromService: string;
  logicalTimestamp?: string;
};

export type CoreDelegationProposal = {
  rideId: string;
  etaMinutes: number;
  priceCents: number;
  serviceId: string;
};

export type HealthResponse = {
  status: ServiceHealthStatus;
  availableDrivers: number;
  inboundQueueSize: number;
  outboundQueueSize: number;
  pendingRideQueueSize: number;
  recentAverageLatencyMs: number;
};
