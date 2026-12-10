# ADR-0012: Durable command receipts

- Date: 2026-12-09
- Status: Accepted
- Context: Serialized core state preserves duplicate protection only when the caller retains it. Server restarts require an authoritative durable idempotency ledger.
- Decision: Store accepted command receipts in append-only `world_command_receipts`, keyed by world ID and command ID. The repository exposes record and lookup methods and converts unique-constraint violations into `WorldCommandAlreadyReceivedError`.
- Alternatives: Trust client retries; store receipts only in Redis; use a global command key without world ownership; record rejected commands.
- Consequences: Fresh server contexts can identify prior accepted commands, while rejected commands remain retryable. A subsequent transaction boundary must atomically record receipt, aggregate state, snapshot, and events to prevent partial accepted resolutions.
