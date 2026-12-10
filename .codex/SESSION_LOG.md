# Session Log

## 2026-12-07 — Foundation initialization

- Objective: inspect workspace and establish EPOCH’s first working foundation.
- Found: `C:\Users\mahar\Downloads` was not a git repository and had no EPOCH project.
- Created: clean `epoch` monorepo; persistent project memory; contracts/core/web foundations; initial ADRs and ticket backlog.
- Pending: dependency installation and quality validation; results must be recorded before calling foundation tickets complete.
- Installed: npm workspace dependencies using Node 24.15.0/npm 11.14.0; generated `package-lock.json`.
- Validation: `npm test` passed (5/5), `npm run typecheck` passed, `npm run build` passed, `npm run lint` passed, and `npm run format:check` passed.
- Finding: `npm audit` reported 11 transitive findings (8 moderate, 1 high, 2 critical); no automatic remediation applied.
- Next: compose PostgreSQL locally and introduce Drizzle plus the minimal world-identity migration.

## 2026-12-07 — Persistence foundation

- Objective: implement minimal PostgreSQL/Drizzle world identity persistence.
- Created: `docker-compose.yml`, Drizzle configuration, `database/migrations/0001_worlds.sql`, `@epoch/persistence`, migration runner, and an integration test that saves/restores a world identity.
- Dependency decision: verified/pinned Drizzle ORM 0.45.4, Drizzle Kit 0.31.11, pg/@types/pg 8.23.1, and tsx 4.20.5.
- Validation: `npm test` passed (5/5); `npm run typecheck`, `npm run build`, `npm run lint`, `npm run format:check`, and `git diff --check` passed. PostgreSQL integration test was not run.
- Blocker: `docker compose up` could not connect to Docker Desktop’s daemon (`dockerDesktopLinuxEngine` pipe absent).
- Next: start Docker Desktop, execute the migration and integration test, then record results before marking EPOCH-008/009/010 tested.

## 2026-12-07 — Persistence validation and early world systems

- Resumed from the documented Docker blocker, started Docker Desktop, and started the isolated PostgreSQL 17.5 container.
- Applied `0001_worlds.sql`; `npm run test:integration` passed (1/1) against real PostgreSQL. Container is healthy on port 54329.
- Created `@epoch/generation`: axial coordinate operations, seeded 61-tile continent construction, connected-land validation, and reproducibility tests.
- Created `@epoch/chronos`: settlement state, monthly production/consumption accounting, non-negative food stock, and food-shortfall events.
- A boundary test exposed duplicate object-key masking in settlement validation; fixed the implementation and retained the test.
- Validation: `npm test` passed (11/11), typecheck/build/lint/format checks passed. PostgreSQL integration test passed (1/1).
- Next: assemble a serializable initial world containing two civilizations and four settlements, then route its monthly update through the kernel.

## 2026-12-08 — Initial world assembly

- Startup reconciliation: repository contents matched the prior handoff; the repository is still uncommitted on the initial `master` branch.
- Implemented `@epoch/world` with a deterministic, JSON-serializable initial-world aggregate: generated continent, two named civilizations, and exactly two settlements per civilization.
- Implemented deterministic one-month aggregate advancement. It delegates resource arithmetic to Chronos and produces authoritative `WorldEvent` records for returned settlement events.
- Added three focused tests for population structure, serialization/reproducibility, and monthly transition/event determinism. Tightened the test to assert exactly two settlements for each civilization.
- Decision: aggregate state stays persistence-agnostic and serializable; recorded in ADR-0004.
- Validation: `npm test` passed (14/14); `npm run typecheck`, `npm run build`, `npm run lint`, `npm run format:check`, and `git diff --check` passed.
- Next: add a versioned aggregate-state migration and repository save/load methods with a real PostgreSQL restart-style integration test.

## 2026-12-08 — Aggregate persistence

- Startup reconciliation: the repository matched the prior handoff. EPOCH-011/EPOCH-012/EPOCH-013 was the exact unfinished task.
- Created `0002_world_states.sql` and added a versioned JSONB `world_states` mapping to `@epoch/persistence`.
- Extended `WorldRepository` with generic save/load aggregate methods. Writes use PostgreSQL upsert guarded by expected revision and raise `WorldStateConflictError` on stale writes.
- Extended the real PostgreSQL test: it creates an initial aggregate, reloads it through a fresh persistence context, deep-compares it, saves a month-advanced revision, and verifies stale write rejection.
- Docker Desktop had stopped between sessions; it was restarted and PostgreSQL restored. `0002_world_states.sql` applied successfully.
- Decision: current aggregate state is generic versioned JSONB; persistence remains independent of world simulation types. Recorded in ADR-0005.
- Validation: unit tests 14/14; integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Next: implement append-only snapshots for revisions so historical state can be restored after the mutable current state advances.

## 2026-12-08 — Snapshot foundation

- Startup reconciliation: EPOCH-014 was the exact unfinished task; current aggregate persistence was intact.
- Created `0003_world_snapshots.sql` and mapped an append-only snapshot table keyed by world ID and revision.
- Added `WorldRepository.createSnapshot` and `findSnapshotByRevision`. Snapshot creation translates database uniqueness violations into `WorldSnapshotAlreadyExistsError` rather than leaking Drizzle/PostgreSQL error shapes.
- Extended the PostgreSQL integration test to save revisions 1 and 2, restore both after current-state advancement, and reject duplicate revision insertion.
- A test initially exposed a Drizzle-wrapped database error; fixed the repository boundary and retained the explicit duplicate-snapshot assertion.
- Decision: historical aggregate states are immutable records, documented in ADR-0006.
- Validation: unit tests 14/14; integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Next: persist authoritative monthly `WorldEvent` values in append-only chronicle order.

## 2026-12-08 — Chronicle event persistence

- Startup reconciliation: the working tree contained an in-progress EPOCH-019 implementation after an interrupted validation. It was inspected and completed without replacement.
- Created `0004_world_events.sql` and added an append-only event mapping with global event IDs, world/tick/type/schema version metadata, and JSONB payload.
- Added repository append/list methods. Listing orders chronicle entries by tick then event ID; duplicate IDs translate to `WorldEventAlreadyExistsError` instead of leaking Drizzle/PostgreSQL errors.
- The integration test appends one month’s events in reverse order, reloads them through the fresh persistence context in deterministic order, and rejects a duplicate event ID.
- Validation: unit tests 14/14; PostgreSQL integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Decision: chronicle events are append-only, schema-versioned authoritative records; documented in ADR-0007.
- Next: implement the serializable deterministic simulation scheduler with bounded due-task draining.

## 2026-12-08 — Deterministic scheduler

- Startup reconciliation: EPOCH-017 was the exact unfinished task; no partial scheduler implementation existed.
- Created `SimulationScheduler` in `@epoch/core` with serializable queue state, unique task IDs, rescheduling, cancellation, deterministic `(dueTick, task ID)` draining, and explicit errors for missing/duplicate tasks and due-work overflow.
- Bounded draining preflights all due tasks before mutation, ensuring an overflow does not drop queued work.
- Added three focused tests for no-early execution/stable ordering, reschedule plus serialization restore, and overflow preservation.
- Decision: scheduler owns deterministic release order only; the simulation kernel remains responsible for task execution. Recorded in ADR-0008.
- Validation: unit tests 17/17; PostgreSQL integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Next: implement a generic deterministic state-validation pipeline without coupling core to world/domain packages.

## 2026-12-09 — Deterministic state validation

- Startup reconciliation: EPOCH-021 was the exact unfinished task; no partial validation pipeline existed.
- Created generic `StateValidationPipeline<TState>` in `@epoch/core` plus validator registration and duplicate-ID protection.
- Pipeline validators execute in registration order and aggregate all errors. A validator that returns invalid with no diagnostics produces a stable contract-violation error rather than being silently accepted.
- Added three focused tests for stable multi-validator aggregation, valid-state output, and silent-invalid normalization.
- Decision: core composes validators without importing world/domain types, documented in ADR-0009.
- Validation: unit tests 20/20; PostgreSQL integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Next: route an idempotent `world:advance-month` command to the initial-world transition at the world-package boundary.

## 2026-12-09 — Authoritative command orchestration

- Startup reconciliation: EPOCH-020 was the exact unfinished task; no partial world command adapter existed.
- Created `InitialWorldCommandProcessor` in `@epoch/world`. It accepts only `world:advance-month` commands for its own world with empty object payloads and delegates duplicate handling to core `CommandProcessor`.
- Accepted commands advance one month and return authoritative events. Rejected or duplicate commands return the unchanged aggregate and no events.
- Added focused tests for one-time advancement/event emission and invalid type/payload rejection without mutation.
- Decision: world-level command orchestration owns domain command shape; core remains domain-independent. Recorded in ADR-0010.
- Validation: unit tests 22/22; PostgreSQL integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Next: serialize and restore processed command IDs so idempotency survives an in-memory restart as a deterministic replay prerequisite.

## 2026-12-09 — Serializable command idempotency

- Startup reconciliation: EPOCH-022 was the exact unfinished task; no partial implementation existed.
- Extended core `CommandProcessor` with sorted accepted-command serialization and state restoration.
- Extended `InitialWorldCommandProcessor` with a serializable command processor boundary. Reconstructing it from an advanced world plus state rejects the prior accepted command without advancing again.
- Added tests proving accepted IDs restore as duplicates, serialized order is deterministic, and rejected IDs remain absent/retryable.
- Decision: in-memory idempotency state is explicit and serializable, but durable command receipts remain a separate persistence concern. Recorded in ADR-0011.
- Validation: unit tests 24/24; PostgreSQL integration tests 2/2; typecheck, build, lint, format, and whitespace checks passed.
- Next: add durable append-only command receipts for database-backed duplicate protection.

## 2026-12-09 — Durable command receipts

- Startup reconciliation: EPOCH-018 was the exact unfinished task; no partial receipt implementation existed.
- Created `0005_world_command_receipts.sql` and added append-only receipt mapping keyed by world and command ID.
- Added repository methods to record and check receipts; duplicate writes translate to `WorldCommandAlreadyReceivedError`.
- Extended PostgreSQL integration coverage to persist an accepted receipt, recognize it through a fresh repository context, reject a duplicate, and verify an unrecorded rejected-command ID is absent.
- Decision: durable receipt ledger is separate from in-memory command state and is documented in ADR-0012.
- Validation: unit tests 24/24; PostgreSQL integration tests 3/3; typecheck, build, lint, format, and whitespace checks passed.
- Next: atomically commit an accepted month resolution’s receipt, current aggregate state, snapshot, and chronicle events.

## 2026-12-09 — Atomic month-resolution persistence

- Startup reconciliation: EPOCH-012/EPOCH-013 was the exact unfinished task; all prior persistence components were present.
- Added `WorldRepository.persistAcceptedResolution`, a single PostgreSQL transaction that records a receipt, updates current aggregate state, creates a matching snapshot, and appends generated events.
- Added real PostgreSQL integration coverage for the success path and duplicate-receipt rollback path. The rollback assertion confirms no revision 3 state, snapshot, or events appear after the failed duplicate receipt.
- Decision: accepted resolution persistence is an explicit atomic repository operation, documented in ADR-0013.
- Validation: unit tests 24/24; PostgreSQL integration tests 4/4; typecheck, build, lint, format, and whitespace checks passed.
- Next: create an application service to execute a persisted month command and invoke the atomic resolution boundary.

## 2026-12-09 — Persisted month-advance application service (EPOCH-013A completion & verification)

- Startup reconciliation: `packages/application` (`PersistedWorldService`) and 1 integration test already existed from the prior session, while `SESSION_LOG.md` still ended at EPOCH-012/EPOCH-013. Auditing against EPOCH-013A acceptance criteria found `expectedRevision` support missing from `PersistedWorldService.execute` and 4 acceptance scenarios untested (stale revision, missing world/invalid command, persistence failure rollback, concurrent race).
- Updated `packages/application/src/persisted-world-service.ts` to accept optional `ExecuteWorldCommandOptions` (`expectedRevision`), verify `stored.revision === expectedRevision` before execution (throwing `WorldStateConflictError` on mismatch), and pass `expectedRevision` into `WorldRepository.persistAcceptedResolution`.
- Expanded `packages/application/src/persisted-world-service.integration.test.ts` from 1 to 5 PostgreSQL integration tests covering: advancement + fresh-service retry + restart restoration; missing world (`PersistedWorldNotFoundError`) and invalid command payload rejection; stale `expectedRevision` rejection (`WorldStateConflictError`); simulated persistence failure rollback; and concurrent dual-command race against the same `expectedRevision`.
- Validation: `npm run test:integration` passed (9/9: 4 repository, 5 application service); `npm test` passed (24/24); `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: begin `EPOCH-API-001` — Authoritative HTTP API foundation (`apps/api` with Fastify/Zod `/api/v1` boundary).

## 2026-12-09 — Authoritative HTTP API foundation (EPOCH-API-001)

- Created `apps/api` (`@epoch/api`) workspace with `fastify` 5.12.8 and `zod` 4.6.7, wired into `tsconfig.json`, `vitest.config.ts`, and `vitest.integration.config.ts`.
- Added `WorldRepository.createWithInitialState` for atomic world identity + initial state + revision-1 snapshot creation, and exposed `createWorld`, `getWorld`, and `listEvents` on `PersistedWorldService`.
- Implemented `createApiServer` in `apps/api/src/server.ts` with Zod-validated `/health`, `POST /api/v1/worlds`, `GET /api/v1/worlds/:id`, `GET /api/v1/worlds/:id/events`, and `POST /api/v1/worlds/:id/advance`, plus structured error mapping (`400` validation, `404` not found, `409` revision conflict, sanitized `500` internal error).
- Added PostgreSQL integration tests in `apps/api/src/server.integration.test.ts` covering world creation, retrieval, single-month advance, duplicate command retry, event listing, validation errors, missing worlds, stale revision conflicts, and sanitized internal errors.
- Validation: `npm run test:integration` passed (11/11), `npm test` passed (24/24), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: audit and complete EPIC 02 Simulation Kernel (snapshots & deterministic replay foundations).

## 2026-12-09 — EPIC 02 Replay foundations & snapshot API

- Implemented `replayCommands` in `packages/core/src/replay.ts` and `replayInitialWorld` in `packages/world/src/replay.ts` for deterministic, non-mutating command-log replay with optional final-state validation.
- Added `PersistedWorldService.getSnapshot` and `GET /api/v1/worlds/:id/snapshots/:revision` in `apps/api/src/server.ts`.
- Added unit tests in `packages/core/src/core.test.ts` and `packages/world/src/initial-world.test.ts` proving full-log and intermediate-snapshot replay equivalence, plus snapshot retrieval coverage in `apps/api/src/server.integration.test.ts`.
- Validation: `npm test` passed (26/26), `npm run test:integration` passed (11/11), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: implement `@epoch/director` named character foundation and integrate named characters into `InitialWorld` for the First Playable World Milestone.

## 2026-12-09 — Named characters & First Playable World UI

- Created `packages/director` (`@epoch/director`) with `createCharacter` and `advanceCharacterMonth` (traits, needs, deterministic aging, food-shortfall sustenance impact, yearly `character:milestone` events) and 2 unit tests.
- Integrated 4 named characters into `@epoch/world` (`InitialWorld` and `advanceInitialWorldMonth`) and updated unit tests (28/28 unit tests passing).
- Added `WorldRepository.listWorlds`, `PersistedWorldService.listWorlds`, and `GET /api/v1/worlds` in `apps/api/src/server.ts` with integration test coverage (11/11 integration tests passing).
- Built the First Playable World UI in `apps/web` (`api.ts`, `hex-map.tsx`, `main.tsx`, `styles.css`, Vite `/api` proxy): world creation/selection/restoration, 2D strategic hex map, settlement inspector, named character inspector, chronicle panel, and one-month advance button.
- Validation: `npm test` (28/28), `npm run test:integration` (11/11), `npm run typecheck`, `npm run build` (`@epoch/api` + `@epoch/web`), `npm run lint`, and `npm run format:check` all passed.
- Next: verify end-to-end browser launch against the running API server (Playwright or manual dev launch), then continue EPIC 03/04 (world generation presets/resources and Chronos economy/diplomacy) or upgrade the strategic map to PixiJS.

## 2026-12-09 — EPIC 03 World Generation expansion (biomes, rivers, resources, presets)

- Implemented `packages/generation/src/features.ts` (`enrichContinentFeatures`) adding deterministic biomes, downhill river tracing to ocean tiles, and terrain-validated tile resources (`grain`, `timber`, `iron`, `stone`, `fish`).
- Implemented `packages/generation/src/presets.ts` with `validateWorldMap` (checking continent connectivity, contiguous non-cyclic river paths, and resource-terrain rules) and handcrafted presets (`amber-marches`, `twin-straits`).
- Added unit tests in `packages/generation/src/generation.test.ts` (30/30 unit tests passing; 11/11 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: integrate `WorldMap` (rivers/resources/presets) into `@epoch/world` and `apps/web` or continue EPIC 04 (Chronos markets, trade, diplomacy, succession).

## 2026-12-09 — EPIC 04 Chronos markets, trade, and diplomacy

- Implemented `packages/chronos/src/trade.ts` (`computeMarketPrices`, `executeTradeRoutes`) with deterministic route ordering, non-negative stock transfers, and war-embargo enforcement.
- Implemented `packages/chronos/src/diplomacy.ts` (`createDiplomaticRelation`, `transitionDiplomacy`) with canonical civilization pairs and trust-gated diplomatic stance transitions (`neutral`, `trade_pact`, `allied`, `at_war`).
- Added unit tests in `packages/chronos/src/chronos.test.ts` (33/33 unit tests passing; 11/11 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: implement **EPIC 06 — WarTable** military foundation (`@epoch/wartable`: armies, units, commanders, deterministic battle resolution) or integrate trade/diplomacy into `@epoch/world`.

## 2026-12-09 — EPIC 06 WarTable military foundation

- Created `packages/wartable` (`@epoch/wartable`) with `createArmy` and deterministic `resolveBattle` using seeded `RandomStreams`, terrain defense modifiers (`plains`, `forest`, `hills`, `mountains`), morale, fatigue, and `battle:resolved` events.
- Added 3 unit tests in `packages/wartable/src/military.test.ts` (36/36 unit tests passing; 11/11 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: wire `WorldMap` (rivers/resources), Chronos trade/diplomacy, and WarTable armies/battles into `@epoch/world` and `apps/web`, then begin EPIC 07 (Multiplayer) or EPIC 08 (PixiJS/Three.js).

## 2026-12-09 — Cross-engine integration in `@epoch/world`

- Integrated `WorldMap` (`enrichContinentFeatures` + `validateWorldMap`), Chronos trade routes (`executeTradeRoutes`) and diplomacy (`relations`), and WarTable `armies` into `packages/world/src/initial-world.ts`.
- Extended `InitialWorldCommandProcessor` in `packages/world/src/world-command-processor.ts` with `world:diplomacy-action` and `world:resolve-battle` commands alongside `world:advance-month`.
- Added cross-engine tests in `packages/world/src/initial-world.test.ts` (37/37 unit tests passing; 11/11 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: expose `world:diplomacy-action` and `world:resolve-battle` endpoints in `apps/api` and display rivers, armies, and diplomacy controls in `apps/web`, or begin **EPIC 07 — Multiplayer** (Socket.IO real-time sync & player roles).

## 2026-12-09 — API command endpoint & interactive rivers/diplomacy/armies UI

- Added Zod-validated `POST /api/v1/worlds/:id/commands` in `apps/api/src/server.ts` supporting `world:advance-month`, `world:diplomacy-action`, and `world:resolve-battle`, with integration tests in `apps/api/src/server.integration.test.ts`.
- Updated `apps/web` (`api.ts`, `hex-map.tsx`, `main.tsx`) to render river polylines on the strategic hex map and provide interactive Diplomacy & Armies controls plus Chronicle formatting for diplomacy and battle events.
- Validation: `npm test` (37/37), `npm run test:integration` (11/11), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: begin **EPIC 07 — Multiplayer** (player roles, world membership, Socket.IO real-time sync) or **EPIC 08** PixiJS strategic map & Three.js tactical battle view.

## 2026-12-09 — EPIC 07 Multiplayer authorization & hidden-information projection

- Implemented `packages/world/src/multiplayer.ts` (`authorizeWorldCommand`, `projectWorldForMember`) for `observer`, `ruler`, `character`, and `god` player modes, enforcing civilization-scoped command authority and redacting rival settlement stocks and army counts.
- Added unit tests in `packages/world/src/multiplayer.test.ts` (39/39 unit tests passing; 11/11 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: wire world memberships + Socket.IO real-time sync into `apps/api`, or upgrade `apps/web` strategic/tactical renderers to PixiJS/Three.js.

## 2026-12-09 — Persisted world memberships & filtered view API (EPIC 07)

- Added `database/migrations/0006_world_memberships.sql` (applied to PostgreSQL), Drizzle `worldMemberships` table mapping, and `WorldRepository.upsertMembership` / `findMembership` / `listMemberships`.
- Added `joinWorld`, `listMemberships`, `getMemberWorldView`, and `executeAsMember` (`403` `WorldMembershipNotFoundError` / `WorldCommandUnauthorizedError`) in `packages/application/src/persisted-world-service.ts`.
- Exposed `POST/GET /api/v1/worlds/:id/members`, `GET /api/v1/worlds/:id/view`, and optional `playerId` enforcement on `POST /api/v1/worlds/:id/commands` in `apps/api/src/server.ts`, with PostgreSQL integration tests in `apps/api/src/server.integration.test.ts`.
- Validation: `npm test` (39/39), `npm run test:integration` (11/11), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: add Socket.IO real-time room broadcasting in `apps/api` (EPIC 07) or upgrade `apps/web` strategic/tactical renderers to PixiJS/Three.js (EPIC 08).

## 2026-12-09 — Socket.IO real-time world sync (EPIC 07)

- Added `socket.io` (`4.8.4`) and `socket.io-client` (`4.8.4`) to `apps/api` and implemented `attachRealtimeServer` in `apps/api/src/realtime.ts`.
- Verified `world:subscribe` delivers a membership-filtered `world:snapshot` and accepted HTTP commands broadcast `world:updated` to room subscribers (`apps/api/src/realtime.integration.test.ts`).
- Validation: `npm test` (39/39), `npm run test:integration` (12/12), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: connect `apps/web` to Socket.IO live updates + role switcher, or upgrade strategic/tactical rendering to PixiJS / Three.js (EPIC 08).

## 2026-12-09 — PixiJS strategic map & Socket.IO client sync (EPIC 08)

- Installed `pixi.js` (`8.23.0`) and `socket.io-client` (`4.8.4`) in `apps/web`, added `/socket.io` WebSocket proxy in `apps/web/vite.config.ts`.
- Implemented `PixiHexMap` in `apps/web/src/pixi-map.tsx` rendering axial hex terrain, rivers, interactive settlement markers, and labels using PixiJS v8.
- Wired `PixiHexMap` and `socket.io-client` (`world:updated` auto-refresh) into `apps/web/src/main.tsx`.
- Validation: `npm test` (39/39), `npm run test:integration` (12/12), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: add Three.js 3D tactical battle viewer in `apps/web` (EPIC 08) or expand EPIC 04/05 (population cohorts/succession, character relationships/decision AI).

## 2026-12-09 — Three.js 3D tactical battle view (EPIC 08)

- Installed `three` (`0.187.0`) and `@types/three` (`0.187.0`) in `apps/web`.
- Implemented `TacticalView` in `apps/web/src/tactical-view.tsx` rendering a Three.js 3D battlefield with opposing unit formations scaled by remaining unit count and clean WebGL disposal.
- Wired `TacticalView` toggle into `apps/web/src/main.tsx` under Diplomacy & Armies.
- Validation: `npm test` (39/39), `npm run test:integration` (12/12), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: add Playwright E2E tests for `apps/web` + `apps/api` (EPIC 08), or expand Chronos/Director depth (cohorts/succession/relationships) or Tauri 2 desktop wrapper (EPIC 09).

## 2026-12-09 — Chronos cohorts/succession & Director relationships/decision AI (EPIC 04 & EPIC 05)

- Implemented `packages/chronos/src/governance.ts` (`createPopulationCohort`, `advanceCohortMonth`, `selectSuccessionHeir` for `primogeniture`, `elective`, and `seniority`).
- Implemented `packages/director/src/relationships.ts` (`createRelationship`, `proposeCharacterDecision` deterministic AI without external LLM dependency).
- Added unit tests in `packages/chronos/src/chronos.test.ts` and `packages/director/src/character.test.ts` (41/41 unit tests passing; 12/12 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: add Playwright E2E tests for `apps/web` + `apps/api` (EPIC 08) or Tauri 2 desktop wrapper (EPIC 09).

## 2026-12-09 — WarTable movement/rest & EPIC 10 120-month simulation + branching timelines

- Added `moveArmy` and `restArmy` to `packages/wartable/src/military.ts` with unit tests in `packages/wartable/src/military.test.ts`.
- Added `branchTimelineFromSnapshot` to `packages/world/src/replay.ts` and verified 120-month (10-year) deterministic replay stability and independent branching timelines from a snapshot in `packages/world/src/initial-world.test.ts`.
- Validation: `npm test` (43/43), `npm run test:integration` (12/12), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: add Playwright E2E tests (EPIC 08), Tauri 2 desktop wrapper (EPIC 09), or Redis/auth multiplayer completion (EPIC 07).

## 2026-12-09 — Simultaneous multiplayer planning phase (EPIC 07)

- Implemented `packages/world/src/planning.ts` (`createPlanningPhase`, `submitPlanningOrder`, `allPlayersReady`, `drainPlanningOrders`) with deterministic `(civilizationId, playerId, command.id)` order draining.
- Added unit tests in `packages/world/src/multiplayer.test.ts` (44/44 unit tests passing; 12/12 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: add Playwright E2E tests (EPIC 08), Tauri 2 desktop wrapper (EPIC 09), or auth/Redis multiplayer coordination (EPIC 07).

## 2026-12-09 — Redis Compose, Tauri 2 desktop scaffold & production Dockerfile (EPIC 07, EPIC 09, EPIC 11)

- Added Redis 7.4 (`63790:6379`) with healthcheck to `docker-compose.yml`.
- Scaffolded Tauri 2 desktop wrapper in `apps/desktop` (`package.json`, `src-tauri/tauri.conf.json`, `Cargo.toml`, `build.rs`, `src/main.rs`) sharing `apps/web/dist`.
- Added production `Dockerfile` for `@epoch/api`.
- Validation: `npm test` (44/44), `npm run test:integration` (13/13), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: install/configure Playwright E2E tests (`apps/web` + `apps/api` + PostgreSQL) and run native `tauri build` on a Rust-enabled host.

## 2026-12-09 — Load/burst integration test & release checklist (EPIC 10 & EPIC 11)

- Added `apps/api/src/load.integration.test.ts` verifying 12 sequential month advances followed by a 10-way concurrent `POST /api/v1/worlds/:id/advance` burst (1 winner, 9 `409 revision_conflict`, zero corrupted state).
- Added `docs/RELEASE_CHECKLIST.md` documenting verified gates and remaining pre-production gates.
- Validation: `npm test` (44/44), `npm run test:integration` (14/14), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: Playwright E2E browser suite, Redis client wiring, native `tauri build`, and `npm audit` remediation.

## 2026-12-10 — Playwright E2E browser verification (EPIC 08)

- Installed `@playwright/test` (`1.65.2`) and Chromium (`v1255`), added `test:e2e` script in `package.json`, and configured `playwright.config.ts` to launch `@epoch/api` + `@epoch/web` against PostgreSQL.
- Added `e2e/world-lifecycle.spec.ts` verifying browser world creation, PixiJS strategic map, one-month advance, reload restoration from PostgreSQL, and Three.js 3D tactical view (`1/1` passing).
- Validation: `npm run test:e2e` (1/1), `npm test` (44/44), `npm run test:integration` (14/14), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: wire Redis transient coordination client (`apps/api`), run native `tauri build` on a Rust-enabled host, and review `npm audit` advisories before release.

## 2026-12-10 — Redis transient coordination wiring (EPIC 07)

- Installed `redis` (`6.4.0`) in `apps/api` and started `epoch-redis-1` (`localhost:63790`).
- Implemented `InMemoryTransientCoordination` and `RedisTransientCoordination` in `apps/api/src/coordination.ts` with safe shutdown handling, wired into `apps/api/src/server.ts`, `realtime.ts`, and `main.ts` (`GET /api/v1/worlds/:id/presence` + Socket.IO `world:presence` events).
- Verified `npm run test:integration` (14/14) against both PostgreSQL (`54329`) and Redis (`63790`), plus `npm test` (44/44), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check`.
- Next: review `npm audit` transitive advisories and run native `tauri build` on a Rust-enabled host.

## 2026-12-10 — Security audit baseline & host capability check (EPIC 09 / EPIC 11)

- Ran `npm audit --omit=dev`: confirmed 15 of 18 advisories are dev-only (`vitest`, `drizzle-kit`, `typescript-eslint`, `vite`), and only `ws` (via `socket.io-client` in `@epoch/web`) appears in production dependencies.
- Checked `cargo --version`: Rust/Cargo is not installed on this host, confirming native `npm run tauri:build --workspace=@epoch/desktop` must run on a Rust-enabled build host.
- Updated `docs/RELEASE_CHECKLIST.md` with exact audit and host-toolchain status.

## 2026-12-10 — Production env wiring & full-stack re-verification

- Updated `.env.example` and `apps/api/src/main.ts` to support `EPOCH_REDIS_URL` and `EPOCH_AUTH_SECRET`.
- Re-verified the entire stack: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (44/44), `npm run test:integration` (14/14 against PostgreSQL + Redis), and `npm run test:e2e` (1/1 Playwright Chromium) all passed.
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and resolve production `ws` advisory / secret provisioning before release.

## 2026-12-10 — Production dependency remediation (EPIC 11)

- Added `"overrides": { "ws": "^8.23.2" }` in `package.json` and ran `npm update ws`; `npm audit --omit=dev` now reports **0 vulnerabilities** (down from 18 total to 15 dev-only).
- Re-ran the full validation suite: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (44/44), `npm run test:integration` (14/14 against PostgreSQL + Redis), and `npm run test:e2e` (1/1 Playwright Chromium) all passed.
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and provision production secrets (`EPOCH_DATABASE_URL`, `EPOCH_REDIS_URL`, `EPOCH_AUTH_SECRET`).

## 2026-12-10 — Non-authoritative narrative boundary, CI workflow & Docker image verification

- Implemented `packages/director/src/narrative.ts` (`validateNarrativeProposal`, `generateDeterministicNarrative`) ensuring LLM-proposed dialogue/intentions pass deterministic validation and never mutate authoritative state directly (45/45 unit tests passing).
- Added `.github/workflows/ci.yml` with PostgreSQL 17.5 and Redis 7.4 service containers.
- Upgraded `Dockerfile` to a multi-stage build with `.dockerignore` (context reduced to 272 kB) and verified `docker build -t epoch-api:local .` + container smoke test (`createApiServer: function`).
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and provision production secrets (`EPOCH_DATABASE_URL`, `EPOCH_REDIS_URL`, `EPOCH_AUTH_SECRET`) for deployment.

## 2026-12-10 — Production web Dockerfile, Nginx proxy & full-stack Compose (EPIC 11)

- Added `apps/web/nginx.conf` (SPA fallback + `/api/`, `/health`, `/ready`, and `/socket.io/` WebSocket proxy), `apps/web/Dockerfile`, and `docker-compose.prod.yml` (`postgres`, `redis`, `api`, `web`).
- Verified `docker compose -f docker-compose.prod.yml config -q`, `docker build -f apps/web/Dockerfile -t epoch-web:local .`, and `npm run format:check` all passed.
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and provision production secrets (`POSTGRES_PASSWORD`, `EPOCH_AUTH_SECRET`) for deployment.

## 2026-12-10 — Turnkey auto-migration Compose & README documentation

- Added `migrate` init service to `docker-compose.prod.yml` so `api` starts only after PostgreSQL migrations complete.
- Updated `README.md` with complete local dev, verification (`test`, `test:integration`, `test:e2e`), production Docker Compose, and Tauri 2 desktop build instructions.
- Validated `docker compose -f docker-compose.prod.yml config -q` and `npm run format:check`.

## 2026-12-10 — End-to-end production Compose smoke test (EPIC 11)

- Booted the full `docker-compose.prod.yml` stack (`postgres`, `redis`, `migrate`, `api`, `web` Nginx proxy on port `8080`), verified `GET http://localhost:8080/ready` (`ready / ok`) and `POST http://localhost:8080/api/v1/worlds` (`Prod Smoke Realm`), and tore down the test stack cleanly (`down -v`).
- Restored local dev PostgreSQL + Redis containers (`docker compose up -d postgres redis`) and applied all 7 migrations (`npm run db:migrate`).
- Remaining items outside this host: native `npm run tauri:build --workspace=@epoch/desktop` (requires Rust/Cargo) and provisioning production secrets on the target deployment host.

## 2026-12-10 — 3D interactive world map, distinct player modes & tabbed UI redesign (`apps/web`)

- Created `apps/web/src/world-3d.tsx`: Three.js 3D hex world map with elevation-extruded terrain, 3D forest trees, snow-capped mountains, 3D rivers, settlement keeps, army banners, `OrbitControls` (drag/zoom), and click-to-select raycasting.
- Wired `getMemberWorldView` in `apps/web/src/api.ts` and redesigned `apps/web/src/main.tsx` + `styles.css` with a `3D World` / `2D Strategic` switcher, color-coded mode banners, real Fog-of-War redaction in `Ruler` mode, focused `Character` roleplay view, read-only `Observer` mode, and a 4-tab inspector (`Settlement`, `Characters`, `Diplomacy & War`, `Chronicle`).
- Verified `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (45/45), and `npm run test:e2e` (1/1 Playwright Chromium) all passing.

## 2026-12-10 — Gameplay polish: 3D nameplates, tile inspection, trade routes, army march/rest & invites

- Added `world:move-army`, `world:rest-army`, and `world:create-trade-route` to `packages/world/src/world-command-processor.ts`, `multiplayer.ts`, and `apps/api/src/server.ts`.
- Added floating `THREE.Sprite` settlement nameplates and hex tile click inspection (`terrain`, `resource`, `river`) to `apps/web/src/world-3d.tsx`.
- Added onboarding preset cards, settlement market prices & trade route creation, character council dialogue, army march/rest controls, multiplayer presence count, and invite creation/acceptance in `apps/web/src/main.tsx`.
- Re-verified `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (45/45), `npm run test:integration` (14/14), and `npm run test:e2e` (1/1) all passing.

## 2026-12-10 — Native Tauri 2 desktop build & installers (EPIC 09)

- Generated the Tauri 2 icon set (`apps/desktop/src-tauri/icons/`) and configured `bundle.icon` in `apps/desktop/src-tauri/tauri.conf.json`.
- Ran `npm run tauri:build --workspace=@epoch/desktop` (`exit code 0`), producing `epoch-desktop.exe`, `EPOCH_0.1.0_x64_en-US.msi` (3.12 MiB), and `EPOCH_0.1.0_x64-setup.exe` (2.18 MiB).
- Updated `BACKLOG.md`, `CURRENT_STATE.md`, `COMPLETED_FEATURES.md`, `IN_PROGRESS.md`, and `RELEASE_CHECKLIST.md`.

## 2026-12-09 — World invitations & HMAC bearer token auth (EPIC 07)

- Added `database/migrations/0007_world_invitations.sql` (applied to PostgreSQL), `worldInvitations` schema mapping, and atomic `createInvitation` / `acceptInvitation` in `WorldRepository` and `PersistedWorldService`.
- Added `apps/api/src/auth.ts` (`signPlayerToken`, `verifyPlayerToken` using `node:crypto` HMAC-SHA256) and exposed `/api/v1/worlds/:id/invitations`, `/api/v1/invitations/:code/accept`, `/api/v1/auth/token`, and `/api/v1/auth/me` in `apps/api/src/server.ts`.
- Added PostgreSQL integration test in `apps/api/src/server.integration.test.ts` (44/44 unit tests, 13/13 integration tests, typecheck, build, lint, format:check all passing).
- Next: add Playwright E2E tests (EPIC 08), Tauri 2 desktop wrapper (EPIC 09), or Redis transient coordination & release packaging (EPIC 10/11).

## 2026-12-09 — Observability, Vite chunk splitting & UI player mode switcher (EPIC 08 & EPIC 10)

- Added `GET /ready` (optional `checkDatabase` probe) and `GET /api/v1/metrics` (uptime, request/command counters) in `apps/api/src/server.ts`, verified in `apps/api/src/server.integration.test.ts`.
- Configured Vite `manualChunks` (`pixi`, `three`) in `apps/web/vite.config.ts` and added `/ready` proxy.
- Added `joinWorldAsPlayer` and player-mode selector (`God Mode`, `Ruler`, `Character`, `Observer`) in `apps/web/src/main.tsx`.
- Validation: `npm test` (43/43), `npm run test:integration` (12/12), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: add Playwright E2E tests (EPIC 08), Tauri 2 desktop wrapper (EPIC 09), or Redis/auth multiplayer completion (EPIC 07).

## 2026-12-09 — Simultaneous multiplayer planning phase (EPIC 07)

- Implemented `packages/world/src/planning.ts` (`createPlanningPhase`, `submitPlanningOrder`, `allPlayersReady`, `drainPlanningOrders`) with deterministic `(civilizationId, playerId, command.id)` order draining.
- Added unit tests in `packages/world/src/multiplayer.test.ts` (44/44 unit tests passing; 12/12 integration tests passing; typecheck, build, lint, format:check all passing).
- Next: add Playwright E2E tests (EPIC 08), Tauri 2 desktop wrapper (EPIC 09), or auth/Redis multiplayer coordination (EPIC 07).

## 2026-12-09 — Redis Compose, Tauri 2 desktop scaffold & production Dockerfile (EPIC 07, EPIC 09, EPIC 11)

- Added Redis 7.4 (`63790:6379`) with healthcheck to `docker-compose.yml`.
- Scaffolded Tauri 2 desktop wrapper in `apps/desktop` (`package.json`, `src-tauri/tauri.conf.json`, `Cargo.toml`, `build.rs`, `src/main.rs`) sharing `apps/web/dist`.
- Added production `Dockerfile` for `@epoch/api`.
- Validation: `npm test` (44/44), `npm run test:integration` (13/13), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: install/configure Playwright E2E tests (`apps/web` + `apps/api` + PostgreSQL) and run native `tauri build` on a Rust-enabled host.

## 2026-12-09 — Load/burst integration test & release checklist (EPIC 10 & EPIC 11)

- Added `apps/api/src/load.integration.test.ts` verifying 12 sequential month advances followed by a 10-way concurrent `POST /api/v1/worlds/:id/advance` burst (1 winner, 9 `409 revision_conflict`, zero corrupted state).
- Added `docs/RELEASE_CHECKLIST.md` documenting verified gates and remaining pre-production gates.
- Validation: `npm test` (44/44), `npm run test:integration` (14/14), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: Playwright E2E browser suite, Redis client wiring, native `tauri build`, and `npm audit` remediation.

## 2026-12-10 — Playwright E2E browser verification (EPIC 08)

- Installed `@playwright/test` (`1.65.2`) and Chromium (`v1255`), added `test:e2e` script in `package.json`, and configured `playwright.config.ts` to launch `@epoch/api` + `@epoch/web` against PostgreSQL.
- Added `e2e/world-lifecycle.spec.ts` verifying browser world creation, PixiJS strategic map, one-month advance, reload restoration from PostgreSQL, and Three.js 3D tactical view (`1/1` passing).
- Validation: `npm run test:e2e` (1/1), `npm test` (44/44), `npm run test:integration` (14/14), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check` all passed.
- Next: wire Redis transient coordination client (`apps/api`), run native `tauri build` on a Rust-enabled host, and review `npm audit` advisories before release.

## 2026-12-10 — Redis transient coordination wiring (EPIC 07)

- Installed `redis` (`6.4.0`) in `apps/api` and started `epoch-redis-1` (`localhost:63790`).
- Implemented `InMemoryTransientCoordination` and `RedisTransientCoordination` in `apps/api/src/coordination.ts` with safe shutdown handling, wired into `apps/api/src/server.ts`, `realtime.ts`, and `main.ts` (`GET /api/v1/worlds/:id/presence` + Socket.IO `world:presence` events).
- Verified `npm run test:integration` (14/14) against both PostgreSQL (`54329`) and Redis (`63790`), plus `npm test` (44/44), `npm run typecheck`, `npm run build`, `npm run lint`, and `npm run format:check`.
- Next: review `npm audit` transitive advisories and run native `tauri build` on a Rust-enabled host.

## 2026-12-10 — Security audit baseline & host capability check (EPIC 09 / EPIC 11)

- Ran `npm audit --omit=dev`: confirmed 15 of 18 advisories are dev-only (`vitest`, `drizzle-kit`, `typescript-eslint`, `vite`), and only `ws` (via `socket.io-client` in `@epoch/web`) appears in production dependencies.
- Checked `cargo --version`: Rust/Cargo is not installed on this host, confirming native `npm run tauri:build --workspace=@epoch/desktop` must run on a Rust-enabled build host.
- Updated `docs/RELEASE_CHECKLIST.md` with exact audit and host-toolchain status.

## 2026-12-10 — Production env wiring & full-stack re-verification

- Updated `.env.example` and `apps/api/src/main.ts` to support `EPOCH_REDIS_URL` and `EPOCH_AUTH_SECRET`.
- Re-verified the entire stack: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (44/44), `npm run test:integration` (14/14 against PostgreSQL + Redis), and `npm run test:e2e` (1/1 Playwright Chromium) all passed.
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and resolve production `ws` advisory / secret provisioning before release.

## 2026-12-10 — Production dependency remediation (EPIC 11)

- Added `"overrides": { "ws": "^8.23.2" }` in `package.json` and ran `npm update ws`; `npm audit --omit=dev` now reports **0 vulnerabilities** (down from 18 total to 15 dev-only).
- Re-ran the full validation suite: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (44/44), `npm run test:integration` (14/14 against PostgreSQL + Redis), and `npm run test:e2e` (1/1 Playwright Chromium) all passed.
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and provision production secrets (`EPOCH_DATABASE_URL`, `EPOCH_REDIS_URL`, `EPOCH_AUTH_SECRET`).

## 2026-12-10 — Non-authoritative narrative boundary, CI workflow & Docker image verification

- Implemented `packages/director/src/narrative.ts` (`validateNarrativeProposal`, `generateDeterministicNarrative`) ensuring LLM-proposed dialogue/intentions pass deterministic validation and never mutate authoritative state directly (45/45 unit tests passing).
- Added `.github/workflows/ci.yml` with PostgreSQL 17.5 and Redis 7.4 service containers.
- Upgraded `Dockerfile` to a multi-stage build with `.dockerignore` (context reduced to 272 kB) and verified `docker build -t epoch-api:local .` + container smoke test (`createApiServer: function`).
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and provision production secrets (`EPOCH_DATABASE_URL`, `EPOCH_REDIS_URL`, `EPOCH_AUTH_SECRET`) for deployment.

## 2026-12-10 — Production web Dockerfile, Nginx proxy & full-stack Compose (EPIC 11)

- Added `apps/web/nginx.conf` (SPA fallback + `/api/`, `/health`, `/ready`, and `/socket.io/` WebSocket proxy), `apps/web/Dockerfile`, and `docker-compose.prod.yml` (`postgres`, `redis`, `api`, `web`).
- Verified `docker compose -f docker-compose.prod.yml config -q`, `docker build -f apps/web/Dockerfile -t epoch-web:local .`, and `npm run format:check` all passed.
- Next: run native `npm run tauri:build --workspace=@epoch/desktop` on a Rust-enabled host and provision production secrets (`POSTGRES_PASSWORD`, `EPOCH_AUTH_SECRET`) for deployment.

## 2026-12-10 — Turnkey auto-migration Compose & README documentation

- Added `migrate` init service to `docker-compose.prod.yml` so `api` starts only after PostgreSQL migrations complete.
- Updated `README.md` with complete local dev, verification (`test`, `test:integration`, `test:e2e`), production Docker Compose, and Tauri 2 desktop build instructions.
- Validated `docker compose -f docker-compose.prod.yml config -q` and `npm run format:check`.

## 2026-12-10 — End-to-end production Compose smoke test (EPIC 11)

- Booted the full `docker-compose.prod.yml` stack (`postgres`, `redis`, `migrate`, `api`, `web` Nginx proxy on port `8080`), verified `GET http://localhost:8080/ready` (`ready / ok`) and `POST http://localhost:8080/api/v1/worlds` (`Prod Smoke Realm`), and tore down the test stack cleanly (`down -v`).
- Restored local dev PostgreSQL + Redis containers (`docker compose up -d postgres redis`) and applied all 7 migrations (`npm run db:migrate`).
- Remaining items outside this host: native `npm run tauri:build --workspace=@epoch/desktop` (requires Rust/Cargo) and provisioning production secrets on the target deployment host.

## 2026-12-10 — 3D interactive world map, distinct player modes & tabbed UI redesign (`apps/web`)

- Created `apps/web/src/world-3d.tsx`: Three.js 3D hex world map with elevation-extruded terrain, 3D forest trees, snow-capped mountains, 3D rivers, settlement keeps, army banners, `OrbitControls` (drag/zoom), and click-to-select raycasting.
- Wired `getMemberWorldView` in `apps/web/src/api.ts` and redesigned `apps/web/src/main.tsx` + `styles.css` with a `3D World` / `2D Strategic` switcher, color-coded mode banners, real Fog-of-War redaction in `Ruler` mode, focused `Character` roleplay view, read-only `Observer` mode, and a 4-tab inspector (`Settlement`, `Characters`, `Diplomacy & War`, `Chronicle`).
- Verified `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (45/45), and `npm run test:e2e` (1/1 Playwright Chromium) all passing.

## 2026-12-10 — Gameplay polish: 3D nameplates, tile inspection, trade routes, army march/rest & invites

- Added `world:move-army`, `world:rest-army`, and `world:create-trade-route` to `packages/world/src/world-command-processor.ts`, `multiplayer.ts`, and `apps/api/src/server.ts`.
- Added floating `THREE.Sprite` settlement nameplates and hex tile click inspection (`terrain`, `resource`, `river`) to `apps/web/src/world-3d.tsx`.
- Added onboarding preset cards, settlement market prices & trade route creation, character council dialogue, army march/rest controls, multiplayer presence count, and invite creation/acceptance in `apps/web/src/main.tsx`.
- Re-verified `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test` (45/45), `npm run test:integration` (14/14), and `npm run test:e2e` (1/1) all passing.

## 2026-12-10 — Native Tauri 2 desktop build & installers (EPIC 09)

- Generated the Tauri 2 icon set (`apps/desktop/src-tauri/icons/`) and configured `bundle.icon` in `apps/desktop/src-tauri/tauri.conf.json`.
- Ran `npm run tauri:build --workspace=@epoch/desktop` (`exit code 0`), producing `epoch-desktop.exe`, `EPOCH_0.1.0_x64_en-US.msi` (3.12 MiB), and `EPOCH_0.1.0_x64-setup.exe` (2.18 MiB).
- Updated `BACKLOG.md`, `CURRENT_STATE.md`, `COMPLETED_FEATURES.md`, `IN_PROGRESS.md`, and `RELEASE_CHECKLIST.md`.

## 2026-12-09 — World invitations & HMAC bearer token auth (EPIC 07)

- Added `database/migrations/0007_world_invitations.sql` (applied to PostgreSQL), `worldInvitations` schema mapping, and atomic `createInvitation` / `acceptInvitation` in `WorldRepository` and `PersistedWorldService`.
- Added `apps/api/src/auth.ts` (`signPlayerToken`, `verifyPlayerToken` using `node:crypto` HMAC-SHA256) and exposed `/api/v1/worlds/:id/invitations`, `/api/v1/invitations/:code/accept`, `/api/v1/auth/token`, and `/api/v1/auth/me` in `apps/api/src/server.ts`.
- Added PostgreSQL integration test in `apps/api/src/server.integration.test.ts` (44/44 unit tests, 13/13 integration tests, typecheck, build, lint, format:check all passing).
- Next: add Playwright E2E tests (EPIC 08), Tauri 2 desktop wrapper (EPIC 09), or Redis transient coordination & release packaging (EPIC 10/11).
