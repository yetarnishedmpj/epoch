# Completed Features

## Foundation primitives — TESTED

- npm workspaces and strict TypeScript project references.
- Shared simulation contracts.
- Deterministic serializable named RNG streams, calendar advance, bounded event bus, idempotent command processor.
- React/Vite browser shell.
- Validation on 2026-12-07: 5 Vitest tests, typecheck, production build, ESLint, and Prettier all passed.

## Persistence and early simulation — TESTED

- PostgreSQL world identity migration and Drizzle repository, verified with a real save/restore integration test.
- Seeded axial map coordinates and validated small continent generation.
- Settlement resource production/consumption, non-negative inventory guarantee, and food-shortfall event generation.
- Serializable initial world aggregate with two civilizations, four settlements, and deterministic monthly transition/events.
- Versioned JSONB aggregate persistence with optimistic revision conflict protection and real PostgreSQL restart-style save/load coverage.
- Append-only aggregate snapshots with real PostgreSQL revision-history restoration coverage.
- Append-only chronicle events with real PostgreSQL deterministic ordering and duplicate-ID protection coverage.
- Serializable deterministic scheduler with stable ordering, rescheduling, and bounded-drain protection.
- Generic deterministic state-validation composition with stable diagnostic aggregation.
- Authoritative idempotent command adapter for initial-world monthly advancement.
- Serializable accepted-command state for deterministic idempotency restoration.
- Append-only durable command receipts with PostgreSQL restart recognition and duplicate protection.
- Atomic accepted-resolution persistence across receipt, current state, snapshot, and chronicle events.
- Persisted world application service with fresh-context duplicate command protection, `expectedRevision` optimistic concurrency, atomic world creation, and read helpers.
- Authoritative Fastify/Zod HTTP API (`apps/api`) with `/health`, `POST /api/v1/worlds`, `GET /api/v1/worlds/:id`, `GET /api/v1/worlds/:id/snapshots/:revision`, `GET /api/v1/worlds/:id/events`, and `POST /api/v1/worlds/:id/advance`.
- Deterministic command replay primitive (`replayCommands` in `@epoch/core`) and `replayInitialWorld` in `@epoch/world` with snapshot-equivalence verification.
- Named character simulation (`@epoch/director`) integrated into `@epoch/world` with deterministic monthly aging, food-shortfall sustenance effects, and yearly milestone events.
- First Playable World interactive web UI (`apps/web`) with world creation/selection/restoration, strategic hex map, settlement inspector, character inspector, chronicle viewer, and `GET /api/v1/worlds` listing endpoint.
- EPIC 03 world generation expansion (`@epoch/generation`) with biomes, downhill rivers, terrain-validated tile resources, handcrafted presets (`amber-marches`, `twin-straits`), and `validateWorldMap`.
- EPIC 04 Chronos expansion (`@epoch/chronos`) with scarcity-based market pricing, deterministic trade route execution (with war-embargo enforcement), and diplomatic stance/trust transitions.
- EPIC 06 WarTable foundation (`@epoch/wartable`) with army/unit validation and deterministic seeded battle resolution (`resolveBattle`) with terrain modifiers, morale, and fatigue.
- Cross-engine `@epoch/world` integration: `InitialWorld` now owns enriched `WorldMap`, diplomatic `relations`, `tradeRoutes`, and `armies`, with `InitialWorldCommandProcessor` supporting `world:advance-month`, `world:diplomacy-action`, and `world:resolve-battle`.
- Authoritative `POST /api/v1/worlds/:id/commands` endpoint in `apps/api` and interactive rivers, armies, and diplomacy/battle controls in `apps/web`.
- EPIC 07 multiplayer foundation (`@epoch/world`): `authorizeWorldCommand` and `projectWorldForMember` supporting `observer`, `ruler`, `character`, and `god` player modes with hidden-information redaction.
- Persisted world memberships (`0006_world_memberships.sql`), `PersistedWorldService` member-scoped command authorization, and `POST/GET /api/v1/worlds/:id/members` + `GET /api/v1/worlds/:id/view` endpoints.
- Socket.IO real-time world sync (`apps/api/src/realtime.ts`) with membership-verified `world:subscribe` filtered snapshots and `world:updated` broadcasts on accepted commands.
- PixiJS v8 2D strategic hex map (`apps/web/src/pixi-map.tsx`) with terrain, rivers, interactive settlement selection, and `socket.io-client` live updates in `apps/web`.
- Three.js 3D tactical battle view (`apps/web/src/tactical-view.tsx`) rendering opposing army formations scaled by remaining unit count.
- Chronos population cohorts & succession (`packages/chronos/src/governance.ts`) and Director relationships & deterministic decision AI (`packages/director/src/relationships.ts`).
- WarTable army movement/rest (`moveArmy`, `restArmy`), branching timeline replay (`branchTimelineFromSnapshot`), and 120-month (10-year) deterministic simulation verification.
- Observability (`GET /ready`, `GET /api/v1/metrics` in `apps/api`), Vite `manualChunks` splitting (`pixi`, `three`), and player-mode switcher (`God Mode`, `Ruler`, `Character`, `Observer`) in `apps/web`.
- Simultaneous multiplayer planning phase (`packages/world/src/planning.ts`) with ready tracking and deterministic canonical order draining.
- Single-use world invitations (`0007_world_invitations.sql`, `POST /api/v1/worlds/:id/invitations`, `POST /api/v1/invitations/:code/accept`) and HMAC-SHA256 bearer token auth (`apps/api/src/auth.ts`).
- Redis Compose service (`docker-compose.yml`), Tauri 2 desktop wrapper scaffold (`apps/desktop`), and production API `Dockerfile`.
- PostgreSQL load & 10-way concurrent burst integration test (`apps/api/src/load.integration.test.ts`) and `docs/RELEASE_CHECKLIST.md`.
- Playwright E2E browser verification (`playwright.config.ts`, `e2e/world-lifecycle.spec.ts`) verifying live world creation, PixiJS strategic map, one-month advance, PostgreSQL reload restoration, and Three.js 3D tactical view.
- Redis transient presence coordination (`apps/api/src/coordination.ts`) wired into Socket.IO room presence and `GET /api/v1/worlds/:id/presence`, verified against live Redis (`localhost:63790`).
- Non-authoritative LLM narrative proposal boundary (`packages/director/src/narrative.ts`), GitHub Actions CI workflow (`.github/workflows/ci.yml`), and verified multi-stage Docker API image (`Dockerfile` + `.dockerignore`).
- Production web Nginx image (`apps/web/Dockerfile`, `apps/web/nginx.conf`) and full-stack `docker-compose.prod.yml` (`postgres`, `redis`, `api`, `web`) validated via `docker build` and `docker compose config`.
- Native Tauri 2 desktop build (`apps/desktop`) producing `epoch-desktop.exe`, `EPOCH_0.1.0_x64_en-US.msi`, and `EPOCH_0.1.0_x64-setup.exe`.
