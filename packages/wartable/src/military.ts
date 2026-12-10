import { RandomStreams } from "@epoch/core";

export type UnitType = "infantry" | "archers" | "cavalry";

export type BattleTerrain = "plains" | "forest" | "hills" | "mountains";

export interface Unit {
  readonly id: string;
  readonly type: UnitType;
  readonly count: number;
  readonly attack: number;
  readonly defense: number;
  readonly morale: number;
}

export interface Army {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly commanderId?: string;
  readonly location: { readonly q: number; readonly r: number };
  readonly units: readonly Unit[];
  readonly fatigue: number;
}

export interface BattleInput {
  readonly battleId: string;
  readonly attacker: Army;
  readonly defender: Army;
  readonly terrain: BattleTerrain;
  readonly seed: number;
}

export interface BattleEvent {
  readonly type: "battle:resolved";
  readonly battleId: string;
  readonly winner: "attacker" | "defender" | "draw";
  readonly rounds: number;
  readonly attackerRemaining: number;
  readonly defenderRemaining: number;
}

export interface BattleOutcome {
  readonly battleId: string;
  readonly winner: "attacker" | "defender" | "draw";
  readonly attacker: Army;
  readonly defender: Army;
  readonly rounds: number;
  readonly events: readonly BattleEvent[];
}

const TERRAIN_DEFENSE_MODIFIER: Record<BattleTerrain, number> = {
  plains: 1,
  forest: 1.15,
  hills: 1.25,
  mountains: 1.4,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createArmy(input: Army): Army {
  if (!input.id.trim()) throw new Error("army id is required");
  if (!input.name.trim()) throw new Error("army name is required");
  if (!input.civilizationId.trim())
    throw new Error("army civilizationId is required");
  if (
    !Number.isInteger(input.fatigue) ||
    input.fatigue < 0 ||
    input.fatigue > 100
  )
    throw new Error("army fatigue must be an integer between 0 and 100");
  for (const unit of input.units) {
    if (!unit.id.trim()) throw new Error("unit id is required");
    if (!Number.isInteger(unit.count) || unit.count < 0)
      throw new Error("unit count must be a non-negative integer");
    if (!Number.isInteger(unit.morale) || unit.morale < 0 || unit.morale > 100)
      throw new Error("unit morale must be an integer between 0 and 100");
  }
  return input;
}

export function moveArmy(
  army: Army,
  target: { readonly q: number; readonly r: number },
  hexDistance: number,
): Army {
  if (!Number.isInteger(hexDistance) || hexDistance < 0)
    throw new Error("hexDistance must be a non-negative integer");
  return {
    ...army,
    location: { q: target.q, r: target.r },
    fatigue: clamp(army.fatigue + hexDistance * 4, 0, 100),
  };
}

export function restArmy(army: Army): Army {
  return {
    ...army,
    fatigue: clamp(army.fatigue - 15, 0, 100),
    units: army.units.map((unit) => ({
      ...unit,
      morale: clamp(unit.morale + 5, 0, 100),
    })),
  };
}

function totalUnits(army: Army): number {
  return army.units.reduce((sum, unit) => sum + unit.count, 0);
}

function averageMorale(army: Army): number {
  const active = army.units.filter((u) => u.count > 0);
  if (active.length === 0) return 0;
  return active.reduce((sum, u) => sum + u.morale, 0) / active.length;
}

function combatPower(
  army: Army,
  mode: "attack" | "defense",
  terrainModifier: number,
  roll: number,
): number {
  const fatigueFactor = 1 - army.fatigue / 200;
  let power = 0;
  for (const unit of army.units) {
    if (unit.count <= 0) continue;
    const base =
      mode === "attack" ? unit.attack : unit.defense * terrainModifier;
    const moraleFactor = 0.5 + unit.morale / 200;
    power += unit.count * base * moraleFactor;
  }
  return power * fatigueFactor * (0.9 + roll * 0.2);
}

function applyRoundLosses(
  army: Army,
  enemyPower: number,
  ownPower: number,
): Army {
  const ratio = enemyPower / Math.max(1, ownPower + enemyPower);
  const casualtyRate = clamp(ratio * 0.25, 0.03, 0.25);
  const moraleLoss = Math.round(ratio * 18);
  return {
    ...army,
    fatigue: clamp(army.fatigue + 8, 0, 100),
    units: army.units.map((unit) => {
      if (unit.count <= 0) return unit;
      const losses = Math.min(
        unit.count,
        Math.max(1, Math.floor(unit.count * casualtyRate)),
      );
      return {
        ...unit,
        count: unit.count - losses,
        morale: clamp(unit.morale - moraleLoss, 0, 100),
      };
    }),
  };
}

export function resolveBattle(input: BattleInput): BattleOutcome {
  if (!input.battleId.trim()) throw new Error("battleId is required");
  if (!Number.isInteger(input.seed))
    throw new Error("battle seed must be an integer");
  const rng = new RandomStreams(input.seed).stream("wartable");
  const terrainMod = TERRAIN_DEFENSE_MODIFIER[input.terrain];

  let attacker = createArmy(input.attacker);
  let defender = createArmy(input.defender);
  let rounds = 0;

  for (let round = 1; round <= 5; round += 1) {
    if (
      totalUnits(attacker) === 0 ||
      totalUnits(defender) === 0 ||
      averageMorale(attacker) < 15 ||
      averageMorale(defender) < 15
    ) {
      break;
    }
    rounds = round;
    const atkPower = combatPower(attacker, "attack", 1, rng.nextFloat());
    const defPower = combatPower(
      defender,
      "defense",
      terrainMod,
      rng.nextFloat(),
    );
    attacker = applyRoundLosses(attacker, defPower, atkPower);
    defender = applyRoundLosses(defender, atkPower, defPower);
  }

  const atkRemaining = totalUnits(attacker);
  const defRemaining = totalUnits(defender);
  const atkScore = atkRemaining * (averageMorale(attacker) + 1);
  const defScore = defRemaining * (averageMorale(defender) + 1);
  const winner: BattleOutcome["winner"] =
    atkScore > defScore
      ? "attacker"
      : defScore > atkScore
        ? "defender"
        : "draw";

  return {
    battleId: input.battleId,
    winner,
    attacker,
    defender,
    rounds,
    events: [
      {
        type: "battle:resolved",
        battleId: input.battleId,
        winner,
        rounds,
        attackerRemaining: atkRemaining,
        defenderRemaining: defRemaining,
      },
    ],
  };
}
