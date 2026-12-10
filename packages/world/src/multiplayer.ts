import type { WorldCommand } from "@epoch/contracts";
import type { InitialWorld } from "./initial-world.js";
import {
  ADVANCE_MONTH_COMMAND,
  CREATE_TRADE_ROUTE_COMMAND,
  DIPLOMACY_ACTION_COMMAND,
  MOVE_ARMY_COMMAND,
  RESOLVE_BATTLE_COMMAND,
  REST_ARMY_COMMAND,
} from "./world-command-processor.js";

export type PlayerMode = "observer" | "ruler" | "character" | "god";

export interface WorldMember {
  readonly id: string;
  readonly worldId: string;
  readonly playerId: string;
  readonly mode: PlayerMode;
  readonly civilizationId?: string;
  readonly characterId?: string;
}

export interface CommandAuthorization {
  readonly allowed: boolean;
  readonly reason?: string;
}

export function authorizeWorldCommand(
  member: WorldMember,
  command: WorldCommand,
  world: InitialWorld,
): CommandAuthorization {
  if (member.worldId !== world.id || command.worldId !== world.id) {
    return { allowed: false, reason: "world membership mismatch" };
  }
  if (member.mode === "god") {
    return { allowed: true };
  }
  if (member.mode === "observer") {
    return { allowed: false, reason: "observers cannot issue world commands" };
  }
  if (member.mode === "character") {
    return {
      allowed: false,
      reason: "character mode cannot issue ruler or world-advance commands",
    };
  }
  if (!member.civilizationId) {
    return {
      allowed: false,
      reason: "ruler membership requires a civilizationId",
    };
  }
  if (command.type === ADVANCE_MONTH_COMMAND) {
    return { allowed: true };
  }
  if (command.type === DIPLOMACY_ACTION_COMMAND) {
    const payload = command.payload as { civA?: string } | undefined;
    if (payload?.civA !== member.civilizationId) {
      return {
        allowed: false,
        reason: "ruler can only initiate diplomacy for their own civilization",
      };
    }
    return { allowed: true };
  }
  if (command.type === RESOLVE_BATTLE_COMMAND) {
    const payload = command.payload as { attackerArmyId?: string } | undefined;
    const attacker = world.armies.find((a) => a.id === payload?.attackerArmyId);
    if (!attacker || attacker.civilizationId !== member.civilizationId) {
      return {
        allowed: false,
        reason: "ruler can only command armies of their own civilization",
      };
    }
    return { allowed: true };
  }
  if (
    command.type === MOVE_ARMY_COMMAND ||
    command.type === REST_ARMY_COMMAND
  ) {
    const payload = command.payload as { armyId?: string } | undefined;
    const army = world.armies.find((a) => a.id === payload?.armyId);
    if (!army || army.civilizationId !== member.civilizationId) {
      return {
        allowed: false,
        reason: "ruler can only command armies of their own civilization",
      };
    }
    return { allowed: true };
  }
  if (command.type === CREATE_TRADE_ROUTE_COMMAND) {
    const payload = command.payload as
      | { fromSettlementId?: string }
      | undefined;
    const from = world.settlements.find(
      (s) => s.id === payload?.fromSettlementId,
    );
    if (!from || from.civilizationId !== member.civilizationId) {
      return {
        allowed: false,
        reason: "ruler can only originate trade routes from own settlements",
      };
    }
    return { allowed: true };
  }
  return { allowed: false, reason: "unsupported command for ruler" };
}

export interface FilteredSettlementView {
  readonly id: string;
  readonly civilizationId: string;
  readonly name: string;
  readonly location: { readonly q: number; readonly r: number };
  readonly population?: number;
  readonly stock?: { readonly food: number; readonly wood: number };
  readonly monthlyProduction?: { readonly food: number; readonly wood: number };
  readonly redacted: boolean;
}

export interface FilteredArmyView {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly location: { readonly q: number; readonly r: number };
  readonly unitCount?: number;
  readonly fatigue?: number;
  readonly redacted: boolean;
}

export interface FilteredWorldView {
  readonly worldId: string;
  readonly name: string;
  readonly tick: number;
  readonly revision: number;
  readonly date: InitialWorld["date"];
  readonly viewerMode: PlayerMode;
  readonly settlements: readonly FilteredSettlementView[];
  readonly armies: readonly FilteredArmyView[];
}

export function projectWorldForMember(
  world: InitialWorld,
  member: WorldMember,
): FilteredWorldView {
  const fullVisibility = member.mode === "god" || member.mode === "observer";

  const settlements: FilteredSettlementView[] = world.settlements.map((s) => {
    const visible =
      fullVisibility || s.civilizationId === member.civilizationId;
    if (!visible) {
      return {
        id: s.id,
        civilizationId: s.civilizationId,
        name: s.name,
        location: s.location,
        redacted: true,
      };
    }
    return {
      id: s.id,
      civilizationId: s.civilizationId,
      name: s.name,
      location: s.location,
      population: s.population,
      stock: s.stock,
      monthlyProduction: s.monthlyProduction,
      redacted: false,
    };
  });

  const armies: FilteredArmyView[] = world.armies.map((a) => {
    const visible =
      fullVisibility || a.civilizationId === member.civilizationId;
    if (!visible) {
      return {
        id: a.id,
        name: a.name,
        civilizationId: a.civilizationId,
        location: a.location,
        redacted: true,
      };
    }
    return {
      id: a.id,
      name: a.name,
      civilizationId: a.civilizationId,
      location: a.location,
      unitCount: a.units.reduce((sum, u) => sum + u.count, 0),
      fatigue: a.fatigue,
      redacted: false,
    };
  });

  return {
    worldId: world.id,
    name: world.name,
    tick: world.tick,
    revision: world.revision,
    date: world.date,
    viewerMode: member.mode,
    settlements,
    armies,
  };
}
