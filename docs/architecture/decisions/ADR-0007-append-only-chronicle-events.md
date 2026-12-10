# ADR-0007: Append-only chronicle events

- Date: 2026-12-08
- Status: Accepted
- Context: EPOCH needs durable, inspectable history for simulation outcomes. The initial world already produces authoritative `WorldEvent` values, but they were previously transient.
- Decision: Store authoritative events in append-only `world_events`, keyed by global event ID. Preserve world ID, tick, event type, schema version, and JSONB payload. Read chronicle entries in `(tick, event ID)` order.
- Alternatives: Reconstruct history only from snapshots; overwrite events at the same tick; rely on insertion order; store event payloads outside the authoritative database.
- Consequences: Chronicle display, replay, and auditing have stable ordering. Event IDs must be deterministic and unique; payload/schema evolution remains explicit. Later permission filtering must occur when distributing events to clients.
