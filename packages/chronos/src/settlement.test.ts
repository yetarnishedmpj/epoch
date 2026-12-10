import { describe, expect, it } from "vitest";
import { advanceSettlementMonth, createSettlement } from "./index.js";

const settlement = createSettlement({
  id: "settlement-1",
  civilizationId: "civ-1",
  name: "Amberford",
  population: 25,
  stock: { food: 4, wood: 3 },
  monthlyProduction: { food: 5, wood: 2 },
});

describe("settlement resource accounting", () => {
  it("applies production then population consumption", () => {
    const result = advanceSettlementMonth(settlement);
    expect(result.foodConsumed).toBe(3);
    expect(result.foodShortfall).toBe(0);
    expect(result.settlement.stock).toEqual({ food: 6, wood: 5 });
  });
  it("preserves non-negative stock and emits a shortfall event", () => {
    const result = advanceSettlementMonth({
      ...settlement,
      stock: { food: 0, wood: 0 },
      monthlyProduction: { food: 1, wood: 0 },
    });
    expect(result.settlement.stock.food).toBe(0);
    expect(result.foodShortfall).toBe(2);
    expect(result.events).toContainEqual({
      type: "settlement:food-shortfall",
      settlementId: "settlement-1",
      amount: 2,
    });
  });
  it("rejects invalid resource state at the boundary", () => {
    expect(() =>
      createSettlement({ ...settlement, stock: { food: -1, wood: 0 } }),
    ).toThrow("non-negative");
  });
});
