import { canonicalPair, type DiplomaticRelation } from "./diplomacy.js";
import type { Resources, Settlement } from "./settlement.js";

export type TradeResource = keyof Resources;

export interface MarketPrices {
  readonly food: number;
  readonly wood: number;
}

export interface TradeRoute {
  readonly id: string;
  readonly fromSettlementId: string;
  readonly toSettlementId: string;
  readonly resource: TradeResource;
  readonly amount: number;
}

export interface TradeEvent {
  readonly type: "trade:completed" | "trade:blocked";
  readonly routeId: string;
  readonly resource: TradeResource;
  readonly amount: number;
}

export function computeMarketPrices(settlement: Settlement): MarketPrices {
  const foodNeed = Math.max(1, Math.ceil(settlement.population / 10));
  const foodRatio = settlement.stock.food / foodNeed;
  const foodPrice =
    foodRatio < 1
      ? 18
      : foodRatio < 3
        ? 12
        : Math.max(6, 12 - Math.floor(foodRatio));
  const woodPrice =
    settlement.stock.wood < 5 ? 15 : settlement.stock.wood < 12 ? 10 : 7;
  return { food: foodPrice, wood: woodPrice };
}

function areAtWar(
  civ1: string,
  civ2: string,
  relations: readonly DiplomaticRelation[],
): boolean {
  if (civ1 === civ2) return false;
  const [civA, civB] = canonicalPair(civ1, civ2);
  const match = relations.find((r) => r.civA === civA && r.civB === civB);
  return match?.stance === "at_war";
}

export function executeTradeRoutes(
  settlements: readonly Settlement[],
  routes: readonly TradeRoute[],
  relations: readonly DiplomaticRelation[] = [],
): {
  readonly settlements: readonly Settlement[];
  readonly events: readonly TradeEvent[];
} {
  const stateById = new Map(settlements.map((s) => [s.id, s]));
  const events: TradeEvent[] = [];
  const orderedRoutes = [...routes].sort((a, b) => a.id.localeCompare(b.id));

  for (const route of orderedRoutes) {
    if (!Number.isInteger(route.amount) || route.amount <= 0)
      throw new Error(
        `trade route ${route.id} amount must be a positive integer`,
      );
    if (route.fromSettlementId === route.toSettlementId)
      throw new Error(`trade route ${route.id} cannot target itself`);
    const from = stateById.get(route.fromSettlementId);
    const to = stateById.get(route.toSettlementId);
    if (!from || !to) continue;

    if (areAtWar(from.civilizationId, to.civilizationId, relations)) {
      events.push({
        type: "trade:blocked",
        routeId: route.id,
        resource: route.resource,
        amount: 0,
      });
      continue;
    }

    const transferred = Math.min(route.amount, from.stock[route.resource]);
    if (transferred === 0) continue;

    stateById.set(from.id, {
      ...from,
      stock: {
        ...from.stock,
        [route.resource]: from.stock[route.resource] - transferred,
      },
    });
    stateById.set(to.id, {
      ...to,
      stock: {
        ...to.stock,
        [route.resource]: to.stock[route.resource] + transferred,
      },
    });
    events.push({
      type: "trade:completed",
      routeId: route.id,
      resource: route.resource,
      amount: transferred,
    });
  }

  return {
    settlements: settlements.map((s) => stateById.get(s.id)!),
    events,
  };
}
