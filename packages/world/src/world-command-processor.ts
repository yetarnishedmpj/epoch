import {
  canonicalPair,
  transitionDiplomacy,
  type DiplomaticAction,
  type TradeResource,
} from "@epoch/chronos";
import type { WorldCommand } from "@epoch/contracts";
import {
  CommandProcessor,
  type CommandOutcome,
  type CommandProcessorState,
} from "@epoch/core";
import { hexDistance } from "@epoch/generation";
import {
  moveArmy,
  resolveBattle,
  restArmy,
  type BattleTerrain,
} from "@epoch/wartable";
import {
  advanceInitialWorldMonth,
  type InitialWorld,
  type WorldMonthUpdate,
} from "./initial-world.js";

export const ADVANCE_MONTH_COMMAND = "world:advance-month";
export const DIPLOMACY_ACTION_COMMAND = "world:diplomacy-action";
export const RESOLVE_BATTLE_COMMAND = "world:resolve-battle";
export const MOVE_ARMY_COMMAND = "world:move-army";
export const REST_ARMY_COMMAND = "world:rest-army";
export const CREATE_TRADE_ROUTE_COMMAND = "world:create-trade-route";

export interface WorldCommandExecution {
  readonly outcome: CommandOutcome;
  readonly world: InitialWorld;
  readonly events: WorldMonthUpdate["events"];
}

export interface InitialWorldCommandProcessorState {
  readonly commandProcessor: CommandProcessorState;
}

const VALID_DIPLOMACY_ACTIONS = new Set<DiplomaticAction>([
  "propose_pact",
  "form_alliance",
  "declare_war",
  "make_peace",
]);

function isEmptyPayload(payload: unknown): boolean {
  return (
    typeof payload === "object" &&
    payload !== null &&
    !Array.isArray(payload) &&
    Object.keys(payload).length === 0
  );
}

function isRecord(payload: unknown): payload is Record<string, unknown> {
  return (
    typeof payload === "object" && payload !== null && !Array.isArray(payload)
  );
}

function toBattleTerrain(terrain: string): BattleTerrain {
  if (
    terrain === "plains" ||
    terrain === "forest" ||
    terrain === "hills" ||
    terrain === "mountains"
  ) {
    return terrain;
  }
  return "plains";
}

export class InitialWorldCommandProcessor {
  private readonly commands: CommandProcessor;

  public constructor(
    private world: InitialWorld,
    state: InitialWorldCommandProcessorState = {
      commandProcessor: { processedCommandIds: [] },
    },
  ) {
    this.commands = new CommandProcessor(state.commandProcessor);
  }

  public execute(command: WorldCommand): WorldCommandExecution {
    const outcome = this.commands.process(command, (candidate) => {
      if (!candidate.id.trim()) return "command ID is required";
      if (candidate.worldId !== this.world.id)
        return "command world ID mismatch";
      if (candidate.type === ADVANCE_MONTH_COMMAND) {
        if (!isEmptyPayload(candidate.payload))
          return "advance-month command payload must be an empty object";
        return undefined;
      }
      if (candidate.type === DIPLOMACY_ACTION_COMMAND) {
        if (
          !isRecord(candidate.payload) ||
          typeof candidate.payload.civA !== "string" ||
          typeof candidate.payload.civB !== "string" ||
          typeof candidate.payload.action !== "string" ||
          !VALID_DIPLOMACY_ACTIONS.has(
            candidate.payload.action as DiplomaticAction,
          )
        ) {
          return "invalid diplomacy-action command payload";
        }
        if (candidate.payload.civA === candidate.payload.civB)
          return "diplomacy targets must be distinct civilizations";
        const [a, b] = canonicalPair(
          candidate.payload.civA,
          candidate.payload.civB,
        );
        const exists = this.world.relations.some(
          (r) => r.civA === a && r.civB === b,
        );
        return exists ? undefined : "diplomatic relation not found";
      }
      if (candidate.type === RESOLVE_BATTLE_COMMAND) {
        if (!isRecord(candidate.payload)) {
          return "invalid resolve-battle command payload";
        }
        const payload = candidate.payload;
        if (
          typeof payload.attackerArmyId !== "string" ||
          typeof payload.defenderArmyId !== "string" ||
          payload.attackerArmyId === payload.defenderArmyId
        ) {
          return "invalid resolve-battle command payload";
        }
        const attacker = this.world.armies.find(
          (a) => a.id === payload.attackerArmyId,
        );
        const defender = this.world.armies.find(
          (a) => a.id === payload.defenderArmyId,
        );
        if (!attacker || !defender) return "battle army not found";
        if (attacker.civilizationId === defender.civilizationId)
          return "armies of the same civilization cannot battle";
        return undefined;
      }
      if (candidate.type === MOVE_ARMY_COMMAND) {
        if (!isRecord(candidate.payload)) return "invalid move-army payload";
        const payload = candidate.payload;
        if (
          typeof payload.armyId !== "string" ||
          !isRecord(payload.target)
        ) {
          return "invalid move-army payload";
        }
        const target = payload.target;
        if (
          typeof target.q !== "number" ||
          typeof target.r !== "number"
        ) {
          return "invalid move-army payload";
        }
        const army = this.world.armies.find((a) => a.id === payload.armyId);
        if (!army) return "army not found";
        const targetTile = this.world.continent.tiles.find(
          (t) => t.q === target.q && t.r === target.r,
        );
        if (!targetTile || targetTile.terrain === "ocean")
          return "target tile must be passable land";
        return undefined;
      }
      if (candidate.type === REST_ARMY_COMMAND) {
        if (
          !isRecord(candidate.payload) ||
          typeof candidate.payload.armyId !== "string"
        ) {
          return "invalid rest-army payload";
        }
        const army = this.world.armies.find(
          (a) => a.id === (candidate.payload as { armyId: string }).armyId,
        );
        return army ? undefined : "army not found";
      }
      if (candidate.type === CREATE_TRADE_ROUTE_COMMAND) {
        if (!isRecord(candidate.payload))
          return "invalid create-trade-route payload";
        const payload = candidate.payload;
        if (
          typeof payload.fromSettlementId !== "string" ||
          typeof payload.toSettlementId !== "string" ||
          (payload.resource !== "food" && payload.resource !== "wood") ||
          typeof payload.amount !== "number" ||
          !Number.isInteger(payload.amount) ||
          payload.amount <= 0
        ) {
          return "invalid create-trade-route payload";
        }
        if (payload.fromSettlementId === payload.toSettlementId)
          return "trade route must connect distinct settlements";
        const fromOk = this.world.settlements.some(
          (s) => s.id === payload.fromSettlementId,
        );
        const toOk = this.world.settlements.some(
          (s) => s.id === payload.toSettlementId,
        );
        return fromOk && toOk ? undefined : "trade settlement not found";
      }
      return `unsupported command type: ${candidate.type}`;
    });
    if (!outcome.accepted) return { outcome, world: this.world, events: [] };

    if (command.type === ADVANCE_MONTH_COMMAND) {
      const update = advanceInitialWorldMonth(this.world);
      this.world = update.world;
      return { outcome, world: this.world, events: update.events };
    }

    if (command.type === DIPLOMACY_ACTION_COMMAND) {
      const payload = command.payload as {
        civA: string;
        civB: string;
        action: DiplomaticAction;
      };
      const [civA, civB] = canonicalPair(payload.civA, payload.civB);
      const events: WorldMonthUpdate["events"][number][] = [];
      const relations = this.world.relations.map((relation) => {
        if (relation.civA !== civA || relation.civB !== civB) return relation;
        const result = transitionDiplomacy(relation, payload.action);
        if (result.event) {
          events.push({
            id: `${this.world.id}:event:${this.world.tick}:diplomacy:${command.id}`,
            worldId: this.world.id,
            tick: this.world.tick,
            type: result.event.type,
            payload: result.event,
          });
        }
        return result.relation;
      });
      this.world = {
        ...this.world,
        revision: this.world.revision + 1,
        relations,
      };
      return { outcome, world: this.world, events };
    }

    if (command.type === MOVE_ARMY_COMMAND) {
      const payload = command.payload as {
        armyId: string;
        target: { q: number; r: number };
      };
      const armies = this.world.armies.map((army) => {
        if (army.id !== payload.armyId) return army;
        const dist = hexDistance(army.location, payload.target);
        return moveArmy(army, payload.target, dist);
      });
      this.world = { ...this.world, revision: this.world.revision + 1, armies };
      return {
        outcome,
        world: this.world,
        events: [
          {
            id: `${this.world.id}:event:${this.world.tick}:move:${command.id}`,
            worldId: this.world.id,
            tick: this.world.tick,
            type: "army:moved",
            payload: {
              type: "army:moved",
              armyId: payload.armyId,
              to: payload.target,
            },
          },
        ],
      };
    }

    if (command.type === REST_ARMY_COMMAND) {
      const payload = command.payload as { armyId: string };
      const armies = this.world.armies.map((army) =>
        army.id === payload.armyId ? restArmy(army) : army,
      );
      this.world = { ...this.world, revision: this.world.revision + 1, armies };
      return {
        outcome,
        world: this.world,
        events: [
          {
            id: `${this.world.id}:event:${this.world.tick}:rest:${command.id}`,
            worldId: this.world.id,
            tick: this.world.tick,
            type: "army:rested",
            payload: { type: "army:rested", armyId: payload.armyId },
          },
        ],
      };
    }

    if (command.type === CREATE_TRADE_ROUTE_COMMAND) {
      const payload = command.payload as {
        fromSettlementId: string;
        toSettlementId: string;
        resource: TradeResource;
        amount: number;
      };
      const routeId = `route:${command.id}`;
      const tradeRoutes = [
        ...this.world.tradeRoutes,
        {
          id: routeId,
          fromSettlementId: payload.fromSettlementId,
          toSettlementId: payload.toSettlementId,
          resource: payload.resource,
          amount: payload.amount,
        },
      ];
      this.world = {
        ...this.world,
        revision: this.world.revision + 1,
        tradeRoutes,
      };
      return {
        outcome,
        world: this.world,
        events: [
          {
            id: `${this.world.id}:event:${this.world.tick}:route:${command.id}`,
            worldId: this.world.id,
            tick: this.world.tick,
            type: "trade:route-created",
            payload: {
              type: "trade:route-created",
              routeId,
              fromSettlementId: payload.fromSettlementId,
              toSettlementId: payload.toSettlementId,
              resource: payload.resource,
              amount: payload.amount,
            },
          },
        ],
      };
    }

    const battlePayload = command.payload as {
      attackerArmyId: string;
      defenderArmyId: string;
    };
    const attacker = this.world.armies.find(
      (a) => a.id === battlePayload.attackerArmyId,
    )!;
    const defender = this.world.armies.find(
      (a) => a.id === battlePayload.defenderArmyId,
    )!;
    const defenderTile = this.world.continent.tiles.find(
      (t) => t.q === defender.location.q && t.r === defender.location.r,
    );
    const battle = resolveBattle({
      battleId: command.id,
      attacker,
      defender,
      terrain: toBattleTerrain(defenderTile?.terrain ?? "plains"),
      seed: this.world.seed + this.world.revision,
    });
    const armies = this.world.armies.map((army) => {
      if (army.id === battle.attacker.id) return battle.attacker;
      if (army.id === battle.defender.id) return battle.defender;
      return army;
    });
    const events: WorldMonthUpdate["events"] = battle.events.map(
      (event, index) => ({
        id: `${this.world.id}:event:${this.world.tick}:battle:${command.id}:${index + 1}`,
        worldId: this.world.id,
        tick: this.world.tick,
        type: event.type,
        payload: event,
      }),
    );
    this.world = {
      ...this.world,
      revision: this.world.revision + 1,
      armies,
    };
    return { outcome, world: this.world, events };
  }

  public get currentWorld(): InitialWorld {
    return this.world;
  }

  public serialize(): InitialWorldCommandProcessorState {
    return { commandProcessor: this.commands.serialize() };
  }
}
