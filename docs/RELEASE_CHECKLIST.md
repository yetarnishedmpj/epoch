# EPOCH Release Checklist

## Pre-Release Verification

- [x] `npm test` — all unit tests passing (44/44)
- [x] `npm run test:integration` — all PostgreSQL integration & load tests passing
- [x] `npm run typecheck` — strict TypeScript project references clean
- [x] `npm run build` — `@epoch/api` and `@epoch/web` production bundles build cleanly
- [x] `npm run lint` — ESLint clean
- [x] `npm run format:check` — Prettier clean
- [x] SQL migrations `0001_worlds.sql` through `0007_world_invitations.sql` verified

## Remaining Pre-Production Gates

- [x] Review and remediate `npm audit` production advisories (`ws` overridden to `^8.23.2`; `npm audit --omit=dev` reports **0 vulnerabilities**; remaining 15 advisories are dev-only)
- [x] Run Playwright E2E suite against live `@epoch/api` + `@epoch/web` + PostgreSQL (`npm run test:e2e`)
- [x] Wire Redis transient coordination client for multi-instance Socket.IO rooms (`apps/api/src/coordination.ts`)
- [x] Run native `npm run tauri:build --workspace=@epoch/desktop` (`EPOCH_0.1.0_x64_en-US.msi` and `EPOCH_0.1.0_x64-setup.exe` built cleanly)
- [ ] Configure production secrets (`EPOCH_DATABASE_URL`, `EPOCH_REDIS_URL`, `authSecret`) via secret manager
