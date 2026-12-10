# ADR-0003: Serializable deterministic RNG streams

- Date: 2026-12-07
- Status: Accepted
- Context: Replays and tests require reproducible outcomes.
- Decision: Use named serializable PRNG streams derived from a world seed; prohibit ambient randomness in simulation.
- Alternatives: `Math.random()` or one global stream.
- Consequences: stream state is part of snapshot state; systems must request a named stream.
