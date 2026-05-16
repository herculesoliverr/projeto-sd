# RideFleet Architecture

RideFleet is the client-group transport service for SIN 142. The service owns rides, drivers, passengers, local queues, health, logs, metrics and the frontend. Distributed mechanisms such as locks, saga orchestration, circuit breaker, consensus and logical clocks are consumed through the Core instead of being reimplemented here.

## Runtime Topology

- `api-lb`: Nginx round-robin load balancer visible to the Core.
- `api-1` and `api-2`: NestJS service instances behind the load balancer.
- `postgres`: domain data, ride events and delegation attempts.
- `redis`: BullMQ queues for inbound and outbound rides.
- `web`: React/Vite client during local development or static build.

## Backend Modules

- `rides`: ride state machine, matching, completion, overflow and compensation.
- `drivers`: CRUD, availability and assignment support.
- `passengers`: passenger creation and lookup.
- `queues`: inbound and outbound ride queues backed by Redis/BullMQ.
- `delegation`: provisional Core-facing endpoints.
- `core-client`: adapter boundary for the final Core protocol.
- `observability`: JSON logging and Prometheus metrics.
- `health`: service health snapshot for Docker and integration checks.
- `realtime`: WebSocket gateway for later live ride updates.

## Domain Flow

The mandatory local happy path is `REQUESTED -> MATCHED -> CONFIRMED -> IN_TRANSIT -> COMPLETED`. Invalid transitions fail as domain errors and are logged as warnings.

Incoming delegated rides are stored as `REQUESTED` and queued in `ride-inbound`. The local inbound processor consumes that queue and reuses the normal matching flow, so delegated-in rides compete for available local drivers through the same assignment rules as locally requested rides.

Overflow is decided before local matching. The service delegates when there are no available drivers, when the pending ride count reaches `maxPendingRides`, or when recent average latency reaches `degradedAverageLatencyMs`. Overflowed rides are marked `DELEGATED_OUT`, written to `delegation_attempts`, and queued once in `ride-outbound` as the handoff pool for Core delegation.
