# ADR-0014: Persisted world application service

- Date: 2026-12-09
- Status: Accepted
- Context: Domain command execution and transactional persistence are intentionally separate. The system needs a composition point that can load current world state, execute a command, and persist it atomically without putting SQL in `@epoch/world`.
- Decision: Add `@epoch/application` with `PersistedWorldService`. It loads aggregate JSONB, preflights durable command receipts, invokes the world command processor, and persists accepted resolutions via the atomic repository method.
- Alternatives: Let API routes call repositories and domain code directly; make world depend on persistence; put domain transitions in the repository.
- Consequences: API and workers get one authoritative execution path. The service currently performs a minimal identity assertion when hydrating JSONB state; full schema migration/validation remains future work.
