# Data Flow

Client command → future HTTP boundary validation → application service → world command validation/idempotency plus generic state validators → kernel scheduler and world aggregate → atomic persistence of current state, append-only snapshot, chronicle events, and durable command receipt → filtered read model → client. Engines produce proposals; only the kernel commits valid state transitions. The scheduler releases due work by `(dueTick, task ID)` before the authoritative kernel executes it. `PersistedWorldService` now bridges world command execution to atomic persistence.
