# Database Foundation

The authoritative store is PostgreSQL. `0001_worlds.sql` creates world identity and the migration ledger; `0002_world_states.sql` adds the versioned JSONB current-state row; `0003_world_snapshots.sql` adds append-only historical state by world/revision; `0004_world_events.sql` adds append-only chronicle events ordered by world, tick, and event ID; and `0005_world_command_receipts.sql` adds append-only durable command idempotency receipts. The repository uses optimistic revision checks so stale writers cannot overwrite a newer authoritative aggregate. `WorldRepository.persistAcceptedResolution` commits a receipt, current state, snapshot, and events atomically. Apply migrations with `npm run db:migrate`; the runner records each SQL filename inside the same database after its SQL succeeds.

Local credentials in `docker-compose.yml` are development-only. Production credentials must be supplied through deployment secrets and never committed.
