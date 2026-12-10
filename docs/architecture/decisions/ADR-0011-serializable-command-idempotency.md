# ADR-0011: Serializable command idempotency

- Date: 2026-12-09
- Status: Accepted
- Context: The command processor could reject duplicates only until an in-memory restart, undermining deterministic replay and restart behavior.
- Decision: Serialize accepted command IDs in lexical order and restore them into core `CommandProcessor`. The world command adapter exposes this state boundary alongside its aggregate reconstruction.
- Alternatives: Preserve insertion order; serialize rejected commands; make the core processor own world state; postpone all restart protection until database persistence.
- Consequences: In-memory restores preserve duplicate protection deterministically and rejected IDs remain retryable. This is not a durable command log; database receipts must be added and later transactionally coupled to world state mutation.
