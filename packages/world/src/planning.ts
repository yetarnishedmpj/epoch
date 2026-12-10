import type { WorldCommand } from "@epoch/contracts";

export interface PlanningOrder {
  readonly playerId: string;
  readonly civilizationId: string;
  readonly command: WorldCommand;
}

export interface PlanningPhase {
  readonly worldId: string;
  readonly targetTick: number;
  readonly readyPlayerIds: readonly string[];
  readonly orders: readonly PlanningOrder[];
}

export function createPlanningPhase(
  worldId: string,
  targetTick: number,
): PlanningPhase {
  if (!worldId.trim()) throw new Error("worldId is required");
  if (!Number.isInteger(targetTick) || targetTick < 0)
    throw new Error("targetTick must be a non-negative integer");
  return {
    worldId,
    targetTick,
    readyPlayerIds: [],
    orders: [],
  };
}

export function submitPlanningOrder(
  phase: PlanningPhase,
  order: PlanningOrder,
): PlanningPhase {
  if (order.command.worldId !== phase.worldId) {
    throw new Error("planning order worldId mismatch");
  }
  const filteredOrders = phase.orders.filter(
    (existing) => existing.command.id !== order.command.id,
  );
  const readySet = new Set(phase.readyPlayerIds);
  readySet.add(order.playerId);
  return {
    ...phase,
    readyPlayerIds: [...readySet].sort(),
    orders: [...filteredOrders, order],
  };
}

export function allPlayersReady(
  phase: PlanningPhase,
  requiredPlayerIds: readonly string[],
): boolean {
  const ready = new Set(phase.readyPlayerIds);
  return requiredPlayerIds.every((id) => ready.has(id));
}

export function drainPlanningOrders(
  phase: PlanningPhase,
): readonly WorldCommand[] {
  return [...phase.orders]
    .sort((a, b) => {
      const civ = a.civilizationId.localeCompare(b.civilizationId);
      if (civ !== 0) return civ;
      const player = a.playerId.localeCompare(b.playerId);
      if (player !== 0) return player;
      return a.command.id.localeCompare(b.command.id);
    })
    .map((order) => order.command);
}
