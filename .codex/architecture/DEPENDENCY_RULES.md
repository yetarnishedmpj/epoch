# Dependency Rules

`contracts` has no application dependencies. `core` may depend on `contracts`. `generation` may use `core` deterministic services. `chronos` owns domain rules and does not depend on apps or rendering. `world` may compose contracts, core, generation, and Chronos, but persistence must not depend on it until a versioned persistence boundary is designed. Apps may depend on packages but packages never depend on apps. Rendering must not be imported by simulation code.
