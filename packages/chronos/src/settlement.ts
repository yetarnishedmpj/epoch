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

export interface SettlementEvent {
  readonly type: "settlement:produced" | "settlement:food-shortfall";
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
): SettlementUpdate {
  const errors = validateSettlement(settlement);
  if (errors.length > 0)
    throw new Error(`invalid settlement: ${errors.join(", ")}`);
  const foodConsumed =
    Math.ceil(settlement.population / 10) * FOOD_PER_TEN_POPULATION;
  const availableFood =
    settlement.stock.food + settlement.monthlyProduction.food;
  const foodShortfall = Math.max(0, foodConsumed - availableFood);
  const next: Settlement = {
    ...settlement,
    stock: {
      food: Math.max(0, availableFood - foodConsumed),
      wood: settlement.stock.wood + settlement.monthlyProduction.wood,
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
  return { settlement: next, foodConsumed, foodShortfall, events };
}

export function createSettlement(input: Settlement): Settlement {
  const errors = validateSettlement(input);
  if (errors.length > 0)
    throw new Error(`invalid settlement: ${errors.join(", ")}`);
  return input;
}
