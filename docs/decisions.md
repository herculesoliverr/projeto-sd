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
