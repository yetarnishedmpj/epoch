# EPOCH Engineering Guide

Start every session by reading `.codex/PROJECT_MEMORY.md`, `CURRENT_STATE.md`, `NEXT_STEPS.md`, the latest `SESSION_LOG.md` entry, `git status`, and the relevant tests. The repository is authoritative when it conflicts with documentation.

Keep simulation code deterministic: no `Math.random()` in simulation modules; route mutations through the kernel; keep rendering and clients non-authoritative. Use strict TypeScript, Zod at external boundaries, tests beside implementation, and update `.codex` handoff documents before ending a session. Do not overwrite uncommitted user work.
