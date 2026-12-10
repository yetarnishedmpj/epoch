# EPOCH — The Living World Simulator

EPOCH is a server-authoritative historical-fantasy living-world simulator combining **Chronos** (civilizations, economy, diplomacy), **WarTable** (armies, tactical battles), and **The Director** (named characters, traits, narrative proposals) on one deterministic simulation kernel.

## Local Development

Requires Node.js 24 LTS, npm 11, and Docker Desktop.

```powershell
npm install
npm run db:up
npm run db:migrate
```

Start the API and browser client in separate terminals:

```powershell
$env:EPOCH_DATABASE_URL = "postgresql://epoch:epoch_local_only@localhost:54329/epoch"
$env:EPOCH_REDIS_URL = "redis://localhost:63790"
npm run dev --workspace=@epoch/api
```

```powershell
npm run dev
```

## Verification Suites

```powershell
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test

$env:EPOCH_DATABASE_URL = "postgresql://epoch:epoch_local_only@localhost:54329/epoch"
$env:EPOCH_REDIS_URL = "redis://localhost:63790"
npm run test:integration
npm run test:e2e
```

## Production Deployment

Set `POSTGRES_PASSWORD` and `EPOCH_AUTH_SECRET`, then launch the full stack (PostgreSQL, Redis, auto-migration, API, and Nginx web frontend on port `8080`):

```powershell
$env:POSTGRES_PASSWORD = "replace-with-strong-password"
$env:EPOCH_AUTH_SECRET = "replace-with-strong-secret"
docker compose -f docker-compose.prod.yml up -d --build
```

## Desktop (Tauri 2)

On a host with Rust and Cargo installed:

```powershell
npm run tauri:build --workspace=@epoch/desktop
```
