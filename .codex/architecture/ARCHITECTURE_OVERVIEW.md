# Architecture Overview

EPOCH begins as a modular monolith. The kernel advances one authoritative world using deterministic inputs and persists state/events through repositories. Chronos, WarTable, and Director are engines behind shared contracts. Clients receive filtered read models and submit commands; they never mutate state.
