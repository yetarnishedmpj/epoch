# ADR-0001: Modular monolith

- Date: 2026-12-07
- Status: Accepted
- Context: EPOCH needs coherent shared state before scaling concerns are proven.
- Decision: Use a strict npm-workspaces modular monolith initially.
- Alternatives: Immediate microservices.
- Consequences: clear package boundaries; defer distributed coordination complexity until profiling justifies it.
