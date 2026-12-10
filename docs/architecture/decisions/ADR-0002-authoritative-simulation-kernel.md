# ADR-0002: Authoritative simulation kernel

- Date: 2026-12-07
- Status: Accepted
- Context: Multiplayer and cross-engine consistency require a single authority.
- Decision: Engines propose commands/events; the kernel validates and commits state.
- Alternatives: independent engine writes or trusted-client resolution.
- Consequences: predictable replay/auditability; stronger shared contracts required.
