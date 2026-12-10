# ADR-0010: World command boundary

- Date: 2026-12-09
- Status: Accepted
- Context: A command processor primitive alone does not prove that a simulation mutation occurs only after validation and idempotency acceptance.
- Decision: Place initial-world command orchestration in `@epoch/world`. It validates a narrow command contract, delegates duplicate detection to core `CommandProcessor`, and applies the monthly world transition only on acceptance.
- Alternatives: Let clients advance the world directly; put world rules into core; accept generic arbitrary command payloads.
- Consequences: The first authoritative command path is testable and preserves core/domain dependency direction. New command types must be explicitly added and durable idempotency still needs serialized/persisted command state.
