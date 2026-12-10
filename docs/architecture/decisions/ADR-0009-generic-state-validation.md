# ADR-0009: Generic deterministic state validation

- Date: 2026-12-09
- Status: Accepted
- Context: The kernel needs to validate evolving domain state without importing every domain model into core or stopping at the first detected inconsistency.
- Decision: Provide a generic core `StateValidationPipeline<TState>` that executes explicitly registered validators in order and aggregates all diagnostics. An invalid result with no diagnostic is converted into a stable pipeline error.
- Alternatives: Domain-specific checks inside core; stop after first failing validator; ignore invalid results that omit messages.
- Consequences: Domain packages retain ownership of their validation rules while the kernel gets deterministic diagnostics. Validator registration must be controlled by the authoritative composition root.
