# Architecture Decisions

## Monorepo

Use `Turborepo + pnpm` to keep the academic project understandable while still supporting independent API, web and package builds.

## Queue

Use Redis with BullMQ. Jobs only carry `rideId` and metadata; durable ride data remains in PostgreSQL.

## Persistence

Use Prisma with PostgreSQL so domain tables and audit events are explicit and easy to inspect during demos.

## Core Integration

Keep Core calls behind `CoreClientService`. The provisional `/core/*` routes can change when the official Core contract lands without spreading protocol details through the domain layer.

## Frontend Map

Use a progress and ETA indicator in v1 instead of a real map to avoid external map tokens during integration week.

## Logical Clocks (Lamport)

Implemented a `LamportClockService` to ensure causal ordering of events across the distributed federation. Every significant event (state transition, delegation) is stamped with a logical timestamp that is synchronized with the Core and other services via the `update(receivedTimestamp)` mechanism.

## Core Auto-Registration

The service automatically registers with the Core API during the `onModuleInit` lifecycle hook. This ensures the group is always known to the Core, retrieves the necessary `X-API-Key` for authenticated requests, and updates its callback URL dynamically.

## Distributed Mechanisms via Core

Following the interpretation of the client schedule, we decided to explicitly consume the Core's distributed lock and auction mechanisms.
- **Locks:** Acquired via the Core's `/locks` API to ensure mutual exclusion during ride assignment.
- **Consensus:** Implemented via the Core's auction system. Our service acts as both a requester (when congested) and a participant (submitting ETA/Price proposals).

## Idempotency and External IDs

To prevent duplicate processing of delegated rides, we use the Core's `rideUuid` as the primary identifier in our database. Incoming requests use an `upsert` strategy to ensure that re-deliveries of the same delegation do not create multiple ride records.
