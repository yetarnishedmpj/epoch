import { describe, expect, it } from "vitest";
import { createArmy, moveArmy, resolveBattle, restArmy } from "./index.js";

const attacker = createArmy({
  id: "army-1",
  name: "Cinder Vanguard",
  civilizationId: "cinder-crown",
  location: { q: 0, r: 0 },
  fatigue: 10,
  units: [
    {
      id: "u-1",
      type: "infantry",
      count: 60,
      attack: 6,
      defense: 5,
      morale: 85,
    },
    {
      id: "u-2",
      type: "cavalry",
      count: 25,
      attack: 8,
      defense: 4,
      morale: 80,
    },
  ],
});

const defender = createArmy({
  id: "army-2",
  name: "Reedhaven Garrison",
  civilizationId: "river-compact",
  location: { q: 1, r: 0 },
  fatigue: 5,
  units: [
    {
      id: "u-3",
      type: "infantry",
      count: 55,
      attack: 5,
      defense: 6,
      morale: 85,
    },
    {
      id: "u-4",
      type: "archers",
      count: 25,
      attack: 7,
      defense: 3,
      morale: 80,
    },
  ],
});

describe("wartable military simulation", () => {
  it("validates army invariants", () => {
    expect(() => createArmy({ ...attacker, fatigue: 120 })).toThrow("fatigue");
  });

  it("resolves battles deterministically for a fixed seed without mutating inputs", () => {
    const first = resolveBattle({
      battleId: "battle-01",
      attacker,
      defender,
      terrain: "plains",
      seed: 42042,
    });
    const second = resolveBattle({
      battleId: "battle-01",
      attacker,
      defender,
      terrain: "plains",
      seed: 42042,
    });
    expect(first).toEqual(second);
    expect(first.rounds).toBeGreaterThan(0);
    expect(first.events).toHaveLength(1);
    expect(attacker.fatigue).toBe(10);
    expect(defender.fatigue).toBe(5);
  });

  it("applies mountain terrain advantage to defenders", () => {
    const plains = resolveBattle({
      battleId: "battle-plains",
      attacker,
      defender,
      terrain: "plains",
      seed: 42042,
    });
    const mountains = resolveBattle({
      battleId: "battle-mountains",
      attacker,
      defender,
      terrain: "mountains",
      seed: 42042,
    });
    const plainsDefRemaining = mountains.events[0]!.defenderRemaining;
    const flatDefRemaining = plains.events[0]!.defenderRemaining;
    expect(plainsDefRemaining).toBeGreaterThanOrEqual(flatDefRemaining);
  });

  it("moves and rests armies deterministically without mutating input", () => {
    const marched = moveArmy(attacker, { q: 2, r: -1 }, 3);
    expect(marched.location).toEqual({ q: 2, r: -1 });
    expect(marched.fatigue).toBe(22);
    expect(attacker.fatigue).toBe(10);

    const rested = restArmy(marched);
    expect(rested.fatigue).toBe(7);
    expect(rested.units[0]!.morale).toBe(90);
  });
});
