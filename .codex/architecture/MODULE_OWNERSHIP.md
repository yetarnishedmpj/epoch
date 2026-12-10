# Module Ownership

- `contracts`: engine, command, event, and world date contracts.
- `core`: deterministic kernel primitives.
- `generation`: seeded map construction and geographical validation.
- `chronos`: deterministic civilization and settlement rules.
- `world`: authoritative serializable world aggregate and state transitions.
- `persistence`: Drizzle mappings, migrations, and repositories; it does not own simulation rules.
- `application`: composition of persisted state loading, domain command execution, and atomic persistence; it owns neither domain rules nor SQL mappings.
- `web`: browser presentation only.
