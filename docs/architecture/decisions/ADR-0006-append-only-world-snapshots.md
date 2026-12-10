# ADR-0006: Append-only world snapshots

- Date: 2026-12-08
- Status: Accepted
- Context: The mutable `world_states` row can restore only the latest aggregate. Replay, branching, inspection, and recovery also require preserved historical world states.
- Decision: Store snapshots in `world_snapshots` as JSONB keyed by `(world_id, revision)`. The repository supports create and lookup only; duplicate revision insertion is rejected as `WorldSnapshotAlreadyExistsError`.
- Alternatives: Mutate a single snapshot row; copy snapshots to external storage without a relational identity; infer history from current state alone.
- Consequences: Revisions can be restored after later state advances and cannot be overwritten. Storage grows over time and retention/compaction policy will be needed after the first vertical slice.
