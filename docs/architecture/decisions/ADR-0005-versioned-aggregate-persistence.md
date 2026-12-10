# ADR-0005: Versioned aggregate persistence

- Date: 2026-12-08
- Status: Accepted
- Context: EPOCH must restore its authoritative world after restart and avoid stale writers replacing newer state, while the domain aggregate remains persistence-agnostic.
- Decision: Store the mutable authoritative aggregate in a `world_states` JSONB row keyed by world ID, with explicit `schema_version` and an integer optimistic revision. Insert/update is one PostgreSQL upsert guarded by the expected revision.
- Alternatives: Store a denormalized table for every initial-world field; allow last-write-wins; let persistence import and interpret world domain types.
- Consequences: Whole-aggregate restoration is exact and schema evolution is explicit. Writes that use stale state fail deterministically. Long-term inspection/replay needs separate append-only snapshots and events.
