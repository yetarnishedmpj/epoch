# ADR-0013: Atomic accepted resolution persistence

- Date: 2026-12-09
- Status: Accepted
- Context: Persisting a receipt, aggregate update, snapshot, and generated events with separate commits could leave the authoritative world partially resolved after a failure.
- Decision: Provide `WorldRepository.persistAcceptedResolution`, which opens one PostgreSQL transaction, records the accepted command receipt first, then writes current state, a matching snapshot, and chronicle events.
- Alternatives: Independent repository commits; receipt after state mutation; compensating deletes after failure; distributed transactions.
- Consequences: Duplicate receipt failure aborts before state changes, and any later failure rolls back the entire resolution. The application layer must use this narrow atomic method rather than independently calling lower-level persistence methods for accepted commands.
