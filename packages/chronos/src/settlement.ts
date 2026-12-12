export interface Resources {
  readonly food: number;
  readonly wood: number;
}

export interface Settlement {
  readonly id: string;
  readonly civilizationId: string;
  readonly name: string;
  readonly population: number;
  readonly stock: Resources;
  readonly monthlyProduction: Resources;
}

export interface SettlementUpdate {
  readonly settlement: Settlement;
  readonly foodConsumed: number;
  readonly foodShortfall: number;
  readonly events: readonly SettlementEvent[];
}

export type Season = "spring" | "summer" | "autumn" | "winter";

export const SEASON_MULTIPLIERS: Record<
  Season,
  { readonly food: number; readonly wood: number }
> = {
  spring: { food: 1.0, wood: 1.0 },
  summer: { food: 1.25, wood: 1.0 },
  autumn: { food: 1.15, wood: 1.15 },
  winter: { food: 0.7, wood: 0.85 },
};

export function getSeasonForMonth(month: number): Season {
  const normalized = ((month - 1) % 12) + 1;
  if (normalized <= 3) return "spring";
  if (normalized <= 6) return "summer";
  if (normalized <= 9) return "autumn";
  return "winter";
}

export interface SettlementEvent {
  readonly type:
    | "settlement:produced"
    | "settlement:food-shortfall"
    | "settlement:population-grown";
  readonly settlementId: string;
  readonly amount?: number;
}

const FOOD_PER_TEN_POPULATION = 1;

export function validateSettlement(settlement: Settlement): readonly string[] {
  const errors: string[] = [];
  if (!settlement.id) errors.push("settlement id is required");
  if (!settlement.civilizationId) errors.push("civilization id is required");
  if (!settlement.name.trim()) errors.push("settlement name is required");
  const quantities: readonly [string, number][] = [
    ["population", settlement.population],
    ["stock.food", settlement.stock.food],
    ["stock.wood", settlement.stock.wood],
    ["monthlyProduction.food", settlement.monthlyProduction.food],
    ["monthlyProduction.wood", settlement.monthlyProduction.wood],
  ];
  for (const [label, value] of quantities) {
    if (!Number.isInteger(value) || value < 0)
      errors.push(`${label} must be a non-negative integer`);
  }
  return errors;
}

export function advanceSettlementMonth(
  settlement: Settlement,
  options?: { readonly season?: Season },
): SettlementUpdate {
  const errors = validateSettlement(settlement);
  if (errors.length > 0)
    throw new Error(`invalid settlement: ${errors.join(", ")}`);
  const season = options?.season ?? "spring";
  const mult = SEASON_MULTIPLIERS[season];
  const foodProduced = Math.round(
    settlement.monthlyProduction.food * mult.food,
  );
  const woodProduced = Math.round(
    settlement.monthlyProduction.wood * mult.wood,
  );
  const foodConsumed =
    Math.ceil(settlement.population / 10) * FOOD_PER_TEN_POPULATION;
  const availableFood = settlement.stock.food + foodProduced;
  const foodShortfall = Math.max(0, foodConsumed - availableFood);
  const nextFood = Math.max(0, availableFood - foodConsumed);
  const grew =
    foodShortfall === 0 && season !== "winter" && nextFood >= foodConsumed * 7;
  const next: Settlement = {
    ...settlement,
    population: settlement.population + (grew ? 1 : 0),
    stock: {
      food: nextFood,
      wood: settlement.stock.wood + woodProduced,
    },
  };
  const events: SettlementEvent[] = [
    { type: "settlement:produced", settlementId: settlement.id },
  ];
  if (foodShortfall > 0)
    events.push({
      type: "settlement:food-shortfall",
      settlementId: settlement.id,
      amount: foodShortfall,
    });
  if (grew)
    events.push({
      type: "settlement:population-grown",
      settlementId: settlement.id,
      amount: 1,
    });
  return { settlement: next, foodConsumed, foodShortfall, events };
}

export function createSettlement(input: Settlement): Settlement {
  const errors = validateSettlement(input);
  if (errors.length > 0)
    throw new Error(`invalid settlement: ${errors.join(", ")}`);
  return input;
}
