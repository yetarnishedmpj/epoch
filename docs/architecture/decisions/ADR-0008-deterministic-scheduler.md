# ADR-0008: Deterministic scheduler

- Date: 2026-12-08
- Status: Accepted
- Context: The simulation must support periodic and event-triggered work without using ambient timers or depending on insertion order. It also needs a guard against runaway due-task processing.
- Decision: Use a serializable core scheduler that orders tasks by due tick and task ID. It returns due tasks only after a bounded preflight succeeds; task execution occurs outside the scheduler.
- Alternatives: Execute JavaScript timers directly; use map insertion order; drain up to a limit while silently leaving an arbitrary remainder.
- Consequences: Replays and restored queues are deterministic, and overflow is explicit without state loss. Consumers must decide how to handle a `ScheduledTaskLimitError` and persist scheduler state with the authoritative world later.
