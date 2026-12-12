import {
  transitionDiplomacy,
  type DiplomaticRelation,
  type TradeRoute,
} from "@epoch/chronos";
import type { WorldEvent } from "@epoch/contracts";
import { hexDistance, type HexCoordinate } from "@epoch/generation";
import {
  moveArmy,
  resolveBattle,
  restArmy,
  type Army,
  type BattleTerrain,
} from "@epoch/wartable";
import type { InitialWorld, InitialWorldEvent } from "./initial-world.js";

const AXIAL_DIRS: readonly HexCoordinate[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

function stepToward(
  from: HexCoordinate,
  target: HexCoordinate,
  passableCoords: ReadonlySet<string>,
): HexCoordinate {
  let best = from;
  let bestDist = hexDistance(from, target);
  for (const dir of AXIAL_DIRS) {
    const candidate = { q: from.q + dir.q, r: from.r + dir.r };
    if (!passableCoords.has(`${candidate.q},${candidate.r}`)) continue;
    const dist = hexDistance(candidate, target);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

export interface AiTurnResult {
  readonly relations: readonly DiplomaticRelation[];
  readonly tradeRoutes: readonly TradeRoute[];
  readonly armies: readonly Army[];
  readonly events: readonly WorldEvent<InitialWorldEvent>[];
}

/**
 * Deterministic autonomous faction planner for living-world simulation.
 * Evaluates character traits, resource needs, diplomacy, and military readiness.
 */
export function runAutonomousFactionAi(
  world: InitialWorld,
  tick: number,
): AiTurnResult {
  if (tick < 3) {
    return {
      relations: world.relations,
      tradeRoutes: world.tradeRoutes,
      armies: world.armies,
      events: [],
    };
  }

  let relations = [...world.relations];
  const tradeRoutes = [...world.tradeRoutes];
  const armies = [...world.armies];
  const events: WorldEvent<InitialWorldEvent>[] = [];
  const passable = new Set(
    world.continent.tiles
      .filter((t) => t.terrain !== "ocean")
      .map((t) => `${t.q},${t.r}`),
  );
  const tileTerrain = new Map(
    world.continent.tiles.map((t) => [`${t.q},${t.r}`, t.terrain]),
  );

  // 1. Economic & Diplomatic AI per civilization
  for (const civ of world.civilizations) {
    const civSettlements = world.settlements.filter(
      (s) => s.civilizationId === civ.id,
    );
    const civChars = world.characters.filter(
      (c) => c.civilizationId === civ.id,
    );
    const maxPrudence = Math.max(0, ...civChars.map((c) => c.traits.prudence));
    const maxAmbition = Math.max(0, ...civChars.map((c) => c.traits.ambition));

    // Internal relief trade route if one settlement is low on food and sibling has surplus
    const needy = civSettlements.find((s) => s.stock.food < 10);
    const surplus = civSettlements.find(
      (s) => s.id !== needy?.id && s.stock.food > 16,
    );
    if (needy && surplus) {
      const exists = tradeRoutes.some(
        (r) =>
          r.fromSettlementId === surplus.id &&
          r.toSettlementId === needy.id &&
          r.resource === "food",
      );
      if (!exists) {
        const route: TradeRoute = {
          id: `${world.id}:ai-route:${tick}:${civ.id}:food`,
          fromSettlementId: surplus.id,
          toSettlementId: needy.id,
          resource: "food",
          amount: 2,
        };
        tradeRoutes.push(route);
        events.push({
          id: `${world.id}:event:${tick}:ai-trade:${civ.id}`,
          worldId: world.id,
          tick,
          type: "trade:route-created",
          payload: {
            type: "trade:route-created",
            routeId: route.id,
            fromSettlementId: route.fromSettlementId,
            toSettlementId: route.toSettlementId,
            resource: route.resource,
            amount: route.amount,
          },
        });
      }
    }

    // Inter-civilization diplomacy & trade
    const otherCiv = world.civilizations.find((c) => c.id !== civ.id);
    if (!otherCiv) continue;
    const rel = relations.find(
      (r) =>
        (r.civA === civ.id && r.civB === otherCiv.id) ||
        (r.civA === otherCiv.id && r.civB === civ.id),
    );
    if (!rel) continue;

    // Prudent rulers seek trade pacts when neutral and stable
    if (rel.stance === "neutral" && maxPrudence >= 6 && tick % 2 === 0) {
      const dip = transitionDiplomacy(rel, "propose_pact");
      if (dip.event) {
        relations = relations.map((r) => (r === rel ? dip.relation : r));
        events.push({
          id: `${world.id}:event:${tick}:ai-dip:${civ.id}`,
          worldId: world.id,
          tick,
          type: dip.event.type,
          payload: dip.event,
        });
      }

      const fromS = civSettlements[0];
      const toS = world.settlements.find(
        (s) => s.civilizationId === otherCiv.id,
      );
      if (fromS && toS && tradeRoutes.length < 4) {
        const resource = fromS.stock.wood > toS.stock.wood ? "wood" : "food";
        const route: TradeRoute = {
          id: `${world.id}:ai-pact-route:${tick}:${civ.id}`,
          fromSettlementId: fromS.id,
          toSettlementId: toS.id,
          resource,
          amount: 2,
        };
        tradeRoutes.push(route);
        events.push({
          id: `${world.id}:event:${tick}:ai-pact-route:${civ.id}`,
          worldId: world.id,
          tick,
          type: "trade:route-created",
          payload: {
            type: "trade:route-created",
            routeId: route.id,
            fromSettlementId: route.fromSettlementId,
            toSettlementId: route.toSettlementId,
            resource: route.resource,
            amount: route.amount,
          },
        });
      }
    } else if (
      (rel.stance === "neutral" || rel.stance === "trade_pact") &&
      maxAmbition >= 7 &&
      needy !== undefined &&
      tick % 3 === 0
    ) {
      // Ambitious rulers under scarcity pressure escalate to war
      const dip = transitionDiplomacy(rel, "declare_war");
      if (dip.event) {
        relations = relations.map((r) => (r === rel ? dip.relation : r));
        events.push({
          id: `${world.id}:event:${tick}:ai-war:${civ.id}`,
          worldId: world.id,
          tick,
          type: dip.event.type,
          payload: dip.event,
        });
      }
    }
  }

  // 2. Military AI: rest fatigued armies, patrol or campaign when at war
  for (let i = 0; i < armies.length; i += 1) {
    const army = armies[i]!;
    if (army.fatigue >= 30) {
      armies[i] = restArmy(army);
      events.push({
        id: `${world.id}:event:${tick}:ai-rest:${army.id}`,
        worldId: world.id,
        tick,
        type: "army:rested",
        payload: { type: "army:rested", armyId: army.id },
      });
      continue;
    }

    const activeWar = relations.find(
      (r) =>
        (r.civA === army.civilizationId || r.civB === army.civilizationId) &&
        r.stance === "at_war",
    );
    if (!activeWar) continue;

    const enemyCivId =
      activeWar.civA === army.civilizationId ? activeWar.civB : activeWar.civA;
    const enemyArmyIdx = armies.findIndex(
      (a) => a.civilizationId === enemyCivId,
    );
    const enemyArmy = enemyArmyIdx >= 0 ? armies[enemyArmyIdx] : undefined;
    const enemySettlement = world.settlements.find(
      (s) => s.civilizationId === enemyCivId,
    );
    const target = enemyArmy?.location ?? enemySettlement?.location;
    if (!target) continue;

    const dist = hexDistance(army.location, target);
    if (dist > 0) {
      const nextCoord = stepToward(army.location, target, passable);
      if (nextCoord.q !== army.location.q || nextCoord.r !== army.location.r) {
        armies[i] = moveArmy(army, nextCoord, 1);
        events.push({
          id: `${world.id}:event:${tick}:ai-move:${army.id}`,
          worldId: world.id,
          tick,
          type: "army:moved",
          payload: {
            type: "army:moved",
            armyId: army.id,
            to: nextCoord,
          },
        });
      }
    } else if (enemyArmy && enemyArmyIdx >= 0 && army.fatigue < 40) {
      const rawTerrain =
        tileTerrain.get(`${army.location.q},${army.location.r}`) ?? "plains";
      const terrain: BattleTerrain =
        rawTerrain === "ocean" ? "plains" : rawTerrain;
      const battle = resolveBattle({
        battleId: `${world.id}:ai-battle:${tick}:${army.id}`,
        attacker: army,
        defender: enemyArmy,
        terrain,
        seed: world.seed + tick * 31 + i,
      });
      armies[i] = battle.attacker;
      armies[enemyArmyIdx] = battle.defender;
      for (const [bIdx, bEvt] of battle.events.entries()) {
        events.push({
          id: `${world.id}:event:${tick}:ai-battle:${army.id}:${bIdx + 1}`,
          worldId: world.id,
          tick,
          type: bEvt.type,
          payload: bEvt,
        });
      }
    }
  }

  return { relations, tradeRoutes, armies, events };
}
