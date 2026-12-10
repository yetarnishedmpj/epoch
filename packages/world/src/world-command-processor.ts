import {
  canonicalPair,
  transitionDiplomacy,
  type DiplomaticAction,
} from "@epoch/chronos";
import type { WorldCommand } from "@epoch/contracts";
import {
  CommandProcessor,
  type CommandOutcome,
  type CommandProcessorState,
} from "@epoch/core";
import { resolveBattle, type BattleTerrain } from "@epoch/wartable";
import {
  advanceInitialWorldMonth,
  type InitialWorld,
  type WorldMonthUpdate,
} from "./initial-world.js";

export const ADVANCE_MONTH_COMMAND = "world:advance-month";
export const DIPLOMACY_ACTION_COMMAND = "world:diplomacy-action";
export const RESOLVE_BATTLE_COMMAND = "world:resolve-battle";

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
