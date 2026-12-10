import { describe, expect, it } from "vitest";
import {
  advanceCohortMonth,
  computeMarketPrices,
  createDiplomaticRelation,
  createPopulationCohort,
  createSettlement,
  executeTradeRoutes,
  selectSuccessionHeir,
  transitionDiplomacy,
} from "./index.js";

const s1 = createSettlement({
  id: "s-1",
  civilizationId: "cinder-crown",
  name: "Emberwatch",
  population: 30,
  stock: { food: 2, wood: 14 },
  monthlyProduction: { food: 6, wood: 3 },
});

const s2 = createSettlement({
  id: "s-2",
  civilizationId: "river-compact",
  name: "Reedhaven",
  population: 20,
  stock: { food: 12, wood: 3 },
  monthlyProduction: { food: 8, wood: 2 },
});

describe("chronos markets, trade, and diplomacy", () => {
  it("computes scarcity-aware deterministic market prices", () => {
    expect(computeMarketPrices(s1)).toEqual({ food: 18, wood: 7 });
    expect(computeMarketPrices(s2)).toEqual({ food: 6, wood: 15 });
  });

  it("executes deterministic trade routes and blocks trade during war", () => {
    const peaceful = executeTradeRoutes(
      [s1, s2],
      [
        {
          id: "route-b",
          fromSettlementId: "s-1",
          toSettlementId: "s-2",
          resource: "wood",
          amount: 4,
        },
        {
          id: "route-a",
          fromSettlementId: "s-2",
          toSettlementId: "s-1",
          resource: "food",
          amount: 5,
        },
      ],
    );
    expect(peaceful.settlements[0]!.stock).toEqual({ food: 7, wood: 10 });
    expect(peaceful.settlements[1]!.stock).toEqual({ food: 7, wood: 7 });
    expect(peaceful.events.map((e) => e.routeId)).toEqual([
      "route-a",
      "route-b",
    ]);

    const war = createDiplomaticRelation(
      "cinder-crown",
      "river-compact",
      "at_war",
      10,
    );
    const blocked = executeTradeRoutes(
      [s1, s2],
      [
        {
          id: "route-a",
          fromSettlementId: "s-2",
          toSettlementId: "s-1",
          resource: "food",
          amount: 5,
        },
      ],
      [war],
    );
    expect(blocked.settlements).toEqual([s1, s2]);
    expect(blocked.events).toEqual([
      {
        type: "trade:blocked",
        routeId: "route-a",
        resource: "food",
        amount: 0,
      },
    ]);
  });

  it("transitions diplomatic stances deterministically with trust thresholds", () => {
    const initial = createDiplomaticRelation("river-compact", "cinder-crown");
    expect(initial.id).toBe("cinder-crown::river-compact");

    const pact = transitionDiplomacy(initial, "propose_pact");
    expect(pact.relation.stance).toBe("trade_pact");
    expect(pact.relation.trust).toBe(60);
    expect(pact.event?.newStance).toBe("trade_pact");

    const allied = transitionDiplomacy(pact.relation, "form_alliance");
    expect(allied.relation.stance).toBe("allied");

    const war = transitionDiplomacy(allied.relation, "declare_war");
    expect(war.relation.stance).toBe("at_war");
    expect(war.relation.trust).toBe(35);

    const peace = transitionDiplomacy(war.relation, "make_peace");
    expect(peace.relation.stance).toBe("neutral");
  });

  it("updates population cohorts and selects deterministic succession heirs", () => {
    const cohort = createPopulationCohort({
      id: "coh-1",
      settlementId: "s-1",
      stratum: "peasantry",
      count: 20,
      contentment: 84,
    });
    const thriving = advanceCohortMonth(cohort, false);
    expect(thriving).toMatchObject({ count: 21, contentment: 86 });

    const candidates = [
      { characterId: "heir-b", ageMonths: 240, prestige: 80, alive: true },
      { characterId: "heir-a", ageMonths: 300, prestige: 50, alive: true },
      { characterId: "heir-dead", ageMonths: 400, prestige: 99, alive: false },
    ];
    expect(selectSuccessionHeir("primogeniture", candidates)?.characterId).toBe(
      "heir-b",
    );
    expect(selectSuccessionHeir("seniority", candidates)?.characterId).toBe(
      "heir-a",
    );
    expect(selectSuccessionHeir("elective", candidates)?.characterId).toBe(
      "heir-b",
    );
  });
});
