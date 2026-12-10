# EPOCH Project Memory

## Product and phase

EPOCH is a persistent historical-fantasy simulator combining Chronos (civilizations), WarTable (military), and The Director (characters). The current phase is **EPIC 01 — Persistence and World Identity**, with the deterministic kernel foundation begun.

## Confirmed architecture

- npm workspaces, Node.js 24 LTS, strict TypeScript modular monolith.
- Browser client: React/Vite; desktop later: Tauri 2 sharing the frontend.
- Authoritative backend will be Fastify, Socket.IO, Zod, PostgreSQL/Drizzle, Redis only for transient work.
- PixiJS strategic rendering and Three.js tactical rendering must remain separate from simulation logic.
- The simulation kernel is the sole writer of world state; engines submit commands/events.
- RNG streams are independently serializable and deterministic. LLM material is optional, validated, and persisted as explicit input before it influences simulation.

## Lasting constraints

Never trust clients; plan for server-authoritative competitive multiplayer. Persist append-only events and versioned snapshots. No unseeded randomness in simulation. Do not create large unused schemas. Use UUIDs and transactional/idempotent persistence once EPIC 01 begins.

## Repository map

`packages/contracts` owns cross-boundary types. `packages/core` owns kernel primitives. `packages/persistence` owns Drizzle mappings, migrations, and repositories. `packages/generation` owns seeded map construction and validation. `packages/chronos` owns civilization simulation rules such as settlement accounting. `packages/world` owns the serializable authoritative world aggregate and its deterministic monthly transition. `apps/web` is the non-authoritative browser shell. Architecture details are in `.codex/architecture`; decisions live in `docs/architecture/decisions`.

## Kernel scheduling boundary

`SimulationScheduler` is a persistence-agnostic, serializable core primitive. It stores only queued task metadata and drains due work in `(dueTick, task ID)` order. Bounded drains preflight the whole due set and leave the queue unchanged on overflow; task execution remains the authoritative kernel's responsibility.

## Kernel validation boundary

`StateValidationPipeline<TState>` is a generic core composition primitive. Validators run in explicit registration order and all reported diagnostics are retained; the core does not import world/domain state types. Invalid validator results without a diagnostic become a deterministic pipeline diagnostic rather than silently passing.

## Command orchestration boundary

`InitialWorldCommandProcessor` lives in `@epoch/world`, owns the current aggregate at the domain-composition boundary, and uses core `CommandProcessor` for idempotency. Only the narrow `world:advance-month` command with a matching world ID and empty payload is accepted; rejected/duplicate commands return unchanged state and no events. Core idempotency state is serializable with sorted accepted command IDs and can survive an in-memory restart. Append-only `world_command_receipts` provide durable accepted-command recognition. `WorldRepository.persistAcceptedResolution` atomically couples one accepted receipt with current aggregate revision, snapshot, and events; an application service to invoke this after command execution is still pending.

## Application execution boundary

`PersistedWorldService` is the composition layer between persistence and `@epoch/world`. It loads the current aggregate, checks durable receipts before domain execution, and calls the atomic accepted-resolution repository operation only for accepted commands. It does not own domain transition rules or SQL mappings. The current JSONB hydrate boundary asserts world identity; broader persisted-state schema validation is a later hardening task.

## Current aggregate boundary

The initial-world aggregate is deliberately an immutable, JSON-serializable state value. It contains map, date/tick/revision, two civilizations, and four settlements. A monthly transition delegates settlement rules to Chronos and converts their results into `WorldEvent` records. The current aggregate is persisted in `world_states` as versioned JSONB with optimistic revision checking; the `worlds` table remains identity-only. Append-only `world_snapshots` retain historical aggregate states by world/revision, and append-only `world_events` retain chronicle events in `(tick, event ID)` order.
