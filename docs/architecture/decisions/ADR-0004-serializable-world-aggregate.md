# ADR-0004: Serializable world aggregate

- Date: 2026-12-08
- Status: Accepted
- Context: The first vertical slice needs a reproducible initial world, deterministic monthly advancement, and eventual persistence/replay without coupling the domain model to PostgreSQL or rendering.
- Decision: Represent the initial authoritative world as an immutable, JSON-serializable aggregate in `@epoch/world`. Its monthly transition delegates settlement arithmetic to Chronos and emits typed `WorldEvent` values.
- Alternatives: Allow persistence models to become the simulation model; mutate settlement arrays in place; let UI code calculate or emit simulation results.
- Consequences: The aggregate is easy to snapshot and compare in determinism tests. Persistence must store a versioned representation and cannot add domain rules.
