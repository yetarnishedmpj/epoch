import { describe, expect, it } from "vitest";
import {
  ADVANCE_MONTH_COMMAND,
  allPlayersReady,
  authorizeWorldCommand,
  createInitialWorld,
  createPlanningPhase,
  DIPLOMACY_ACTION_COMMAND,
  drainPlanningOrders,
  projectWorldForMember,
  RESOLVE_BATTLE_COMMAND,
  submitPlanningOrder,
  type WorldMember,
} from "./index.js";

const world = createInitialWorld({
  id: "world-mp",
  name: "The Amber Marches",
  seed: 42042,
});

const observer: WorldMember = {
  id: "m-obs",
  worldId: world.id,
  playerId: "p-1",
  mode: "observer",
};

const cinderRuler: WorldMember = {
  id: "m-cinder",
  worldId: world.id,
  playerId: "p-2",
  mode: "ruler",
  civilizationId: "cinder-crown",
};

const god: WorldMember = {
  id: "m-god",
  worldId: world.id,
  playerId: "p-3",
  mode: "god",
};

describe("multiplayer authorization and hidden-information projection", () => {
  it("enforces role-based command authorization for observer, ruler, and god modes", () => {
    const advance = {
      id: "cmd-1",
      worldId: world.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: {},
    };
    expect(authorizeWorldCommand(observer, advance, world).allowed).toBe(false);
    expect(authorizeWorldCommand(cinderRuler, advance, world).allowed).toBe(
      true,
    );

    const ownDiplomacy = {
      id: "cmd-2",
      worldId: world.id,
      type: DIPLOMACY_ACTION_COMMAND,
      payload: {
        civA: "cinder-crown",
        civB: "river-compact",
        action: "declare_war",
      },
    };
    const rivalDiplomacy = {
      id: "cmd-3",
      worldId: world.id,
      type: DIPLOMACY_ACTION_COMMAND,
      payload: {
        civA: "river-compact",
        civB: "cinder-crown",
        action: "declare_war",
      },
    };
    expect(
      authorizeWorldCommand(cinderRuler, ownDiplomacy, world).allowed,
    ).toBe(true);
    expect(
      authorizeWorldCommand(cinderRuler, rivalDiplomacy, world).allowed,
    ).toBe(false);

    const rivalBattle = {
      id: "cmd-4",
      worldId: world.id,
      type: RESOLVE_BATTLE_COMMAND,
      payload: {
        attackerArmyId: world.armies[1]!.id,
        defenderArmyId: world.armies[0]!.id,
      },
    };
    expect(authorizeWorldCommand(cinderRuler, rivalBattle, world).allowed).toBe(
      false,
    );
    expect(authorizeWorldCommand(god, rivalBattle, world).allowed).toBe(true);
  });

  it("redacts rival settlement stocks and army counts for ruler views", () => {
    const rulerView = projectWorldForMember(world, cinderRuler);
    const ownSettlement = rulerView.settlements.find(
      (s) => s.civilizationId === "cinder-crown",
    )!;
    const rivalSettlement = rulerView.settlements.find(
      (s) => s.civilizationId === "river-compact",
    )!;
    expect(ownSettlement.redacted).toBe(false);
    expect(ownSettlement.stock).toBeDefined();
    expect(rivalSettlement.redacted).toBe(true);
    expect(rivalSettlement.stock).toBeUndefined();

    const godView = projectWorldForMember(world, god);
    expect(godView.settlements.every((s) => !s.redacted)).toBe(true);
    expect(godView.armies.every((a) => !a.redacted)).toBe(true);
  });

  it("collects simultaneous planning orders and drains them in deterministic order", () => {
    let phase = createPlanningPhase(world.id, 1);
    phase = submitPlanningOrder(phase, {
      playerId: "p-river",
      civilizationId: "river-compact",
      command: {
        id: "cmd-r",
        worldId: world.id,
        type: DIPLOMACY_ACTION_COMMAND,
        payload: {
          civA: "river-compact",
          civB: "cinder-crown",
          action: "propose_pact",
        },
      },
    });
    expect(allPlayersReady(phase, ["p-cinder", "p-river"])).toBe(false);

    phase = submitPlanningOrder(phase, {
      playerId: "p-cinder",
      civilizationId: "cinder-crown",
      command: {
        id: "cmd-c",
        worldId: world.id,
        type: DIPLOMACY_ACTION_COMMAND,
        payload: {
          civA: "cinder-crown",
          civB: "river-compact",
          action: "declare_war",
        },
      },
    });
    expect(allPlayersReady(phase, ["p-cinder", "p-river"])).toBe(true);
    expect(drainPlanningOrders(phase).map((c) => c.id)).toEqual([
      "cmd-c",
      "cmd-r",
    ]);
  });
});
