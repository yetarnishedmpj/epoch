import { describe, expect, it } from "vitest";
import {
  advanceInitialWorldMonth,
  ADVANCE_MONTH_COMMAND,
  branchTimelineFromSnapshot,
  createInitialWorld,
  DIPLOMACY_ACTION_COMMAND,
  GOD_POWER_COMMAND,
  InitialWorldCommandProcessor,
  replayInitialWorld,
  RESOLVE_BATTLE_COMMAND,
} from "./index.js";

const options = { id: "world-amber", name: "The Amber Marches", seed: 42042 };

describe("initial world assembly", () => {
  it("constructs two civilizations and four settled locations from a fixed seed", () => {
    const world = createInitialWorld(options);
    expect(world.civilizations).toHaveLength(2);
    expect(world.settlements).toHaveLength(4);
    expect(world.characters).toHaveLength(4);
    expect(
      new Set(world.settlements.map((settlement) => settlement.civilizationId)),
    ).toEqual(
      new Set(world.civilizations.map((civilization) => civilization.id)),
    );
    for (const civilization of world.civilizations) {
      expect(
        world.settlements.filter(
          (settlement) => settlement.civilizationId === civilization.id,
        ),
      ).toHaveLength(2);
      expect(
        world.characters.filter(
          (character) => character.civilizationId === civilization.id,
        ),
      ).toHaveLength(2);
    }
    expect(world.settlements.every((settlement) => settlement.location)).toBe(
      true,
    );
  });

  it("is fully serializable and reproducible for identical inputs", () => {
    const initial = createInitialWorld(options);
    expect(createInitialWorld(options)).toEqual(initial);
    expect(JSON.parse(JSON.stringify(initial))).toEqual(initial);
  });

  it("advances every settlement one month and emits authoritative structured events", () => {
    const initial = createInitialWorld(options);
    const result = advanceInitialWorldMonth(initial);
    expect(result.world).toMatchObject({
      tick: 1,
      revision: 2,
      date: { year: 1, month: 2 },
    });
    expect(result.world.settlements).toHaveLength(4);
    expect(result.world.characters.map((c) => c.ageMonths)).toEqual(
      initial.characters.map((c) => c.ageMonths + 1),
    );
    expect(result.events).toHaveLength(4);
    expect(result.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          worldId: initial.id,
          tick: 1,
          type: "settlement:produced",
          payload: expect.objectContaining({
            settlementId: initial.settlements[0]!.id,
          }),
        }),
      ]),
    );
    expect(advanceInitialWorldMonth(createInitialWorld(options))).toEqual(
      result,
    );
  });
  it("advances through an idempotent authoritative command exactly once", () => {
    const initial = createInitialWorld(options);
    const processor = new InitialWorldCommandProcessor(initial);
    const command = {
      id: "advance-1",
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: {},
    };
    const first = processor.execute(command);
    expect(first.outcome).toEqual({ accepted: true });
    expect(first.world).toMatchObject({
      tick: 1,
      revision: 2,
      date: { year: 1, month: 2 },
    });
    expect(first.events).toHaveLength(4);
    const duplicate = processor.execute(command);
    expect(duplicate.outcome).toEqual({
      accepted: false,
      reason: "duplicate command",
    });
    expect(duplicate.world).toEqual(first.world);
    expect(duplicate.events).toEqual([]);
    expect(initial.tick).toBe(0);
  });
  it("rejects invalid commands without changing authoritative world state", () => {
    const initial = createInitialWorld(options);
    const processor = new InitialWorldCommandProcessor(initial);
    const invalidType = processor.execute({
      id: "invalid-type",
      worldId: initial.id,
      type: "world:invent-gold",
      payload: {},
    });
    expect(invalidType.outcome).toEqual({
      accepted: false,
      reason: "unsupported command type: world:invent-gold",
    });
    const invalidPayload = processor.execute({
      id: "invalid-payload",
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: { months: 2 },
    });
    expect(invalidPayload.outcome).toEqual({
      accepted: false,
      reason: "advance-month command payload must be an empty object",
    });
    expect(processor.currentWorld).toEqual(initial);
  });
  it("restores command idempotency state without advancing a second time", () => {
    const initial = createInitialWorld(options);
    const command = {
      id: "restart-advance",
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: {},
    };
    const firstProcessor = new InitialWorldCommandProcessor(initial);
    const advanced = firstProcessor.execute(command);
    const restored = new InitialWorldCommandProcessor(
      advanced.world,
      firstProcessor.serialize(),
    );
    const duplicate = restored.execute(command);
    expect(duplicate.outcome).toEqual({
      accepted: false,
      reason: "duplicate command",
    });
    expect(duplicate.world).toEqual(advanced.world);
    expect(duplicate.events).toEqual([]);
  });
  it("replays command logs from initial state and from an intermediate snapshot identically", () => {
    const initial = createInitialWorld(options);
    const commands = [
      {
        id: "m1",
        worldId: initial.id,
        type: ADVANCE_MONTH_COMMAND,
        payload: {},
      },
      {
        id: "m1",
        worldId: initial.id,
        type: ADVANCE_MONTH_COMMAND,
        payload: {},
      },
      {
        id: "m2",
        worldId: initial.id,
        type: ADVANCE_MONTH_COMMAND,
        payload: {},
      },
    ];
    const fullReplay = replayInitialWorld(initial, commands);
    expect(fullReplay.acceptedCommandIds).toEqual(["m1", "m2"]);
    expect(fullReplay.rejectedCommands).toEqual([
      { commandId: "m1", reason: "duplicate command" },
    ]);
    expect(fullReplay.finalState).toMatchObject({
      tick: 2,
      revision: 3,
      date: { year: 1, month: 3 },
    });
    expect(fullReplay.events).toHaveLength(9);
    expect(fullReplay.events).toContainEqual(
      expect.objectContaining({
        tick: 2,
        type: "character:milestone",
        payload: expect.objectContaining({
          name: "Lyra of Willowmere",
          ageYears: 25,
        }),
      }),
    );

    const month1 = advanceInitialWorldMonth(initial);
    const fromSnapshot = replayInitialWorld(month1.world, [commands[2]!]);
    expect(fromSnapshot.finalState).toEqual(fullReplay.finalState);
    expect(fromSnapshot.events).toEqual(fullReplay.events.slice(4));
  });
  it("executes deterministic diplomacy and battle commands across engines", () => {
    const initial = createInitialWorld(options);
    expect(initial.continent.rivers.length).toBeGreaterThan(0);
    expect(initial.relations).toHaveLength(1);
    expect(initial.armies).toHaveLength(2);

    const processor = new InitialWorldCommandProcessor(initial);
    const diplomacy = processor.execute({
      id: "dip-1",
      worldId: initial.id,
      type: DIPLOMACY_ACTION_COMMAND,
      payload: {
        civA: "cinder-crown",
        civB: "river-compact",
        action: "declare_war",
      },
    });
    expect(diplomacy.outcome).toEqual({ accepted: true });
    expect(diplomacy.world.relations[0]?.stance).toBe("at_war");
    expect(diplomacy.events).toHaveLength(1);
    expect(diplomacy.events[0]?.type).toBe("diplomacy:stance-changed");

    const battle = processor.execute({
      id: "bat-1",
      worldId: initial.id,
      type: RESOLVE_BATTLE_COMMAND,
      payload: {
        attackerArmyId: initial.armies[0]!.id,
        defenderArmyId: initial.armies[1]!.id,
      },
    });
    expect(battle.outcome).toEqual({ accepted: true });
    expect(battle.world.revision).toBe(3);
    expect(battle.events).toHaveLength(1);
    expect(battle.events[0]?.type).toBe("battle:resolved");
  });

  it("maintains determinism over a 120-month simulation and supports branching timelines", () => {
    const initial = createInitialWorld(options);
    const commands = Array.from({ length: 120 }, (_, i) => ({
      id: `tick-${i + 1}`,
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: {},
    }));
    const runA = replayInitialWorld(initial, commands);
    const runB = replayInitialWorld(initial, commands);
    expect(runA).toEqual(runB);
    expect(runA.finalState).toMatchObject({
      tick: 120,
      revision: 121,
      date: { year: 11, month: 1 },
    });
    expect(
      runA.finalState.settlements.every(
        (s) => s.stock.food >= 0 && s.stock.wood >= 0,
      ),
    ).toBe(true);
    expect(runA.finalState.characters[0]?.ageMonths).toBe(
      initial.characters[0]!.ageMonths + 120,
    );

    const month1 = advanceInitialWorldMonth(initial).world;
    const warBranch = branchTimelineFromSnapshot(month1, [
      {
        id: "branch-war",
        worldId: initial.id,
        type: DIPLOMACY_ACTION_COMMAND,
        payload: {
          civA: "cinder-crown",
          civB: "river-compact",
          action: "declare_war",
        },
      },
    ]);
    const peaceBranch = branchTimelineFromSnapshot(month1, [
      {
        id: "branch-pact",
        worldId: initial.id,
        type: DIPLOMACY_ACTION_COMMAND,
        payload: {
          civA: "cinder-crown",
          civB: "river-compact",
          action: "propose_pact",
        },
      },
    ]);
    expect(warBranch.finalState.relations[0]?.stance).toBe("at_war");
    expect(peaceBranch.finalState.relations[0]?.stance).toBe("trade_pact");
    expect(month1.relations[0]?.stance).toBe("neutral");
  });

  it("drives seasonal production, population growth, and autonomous AI decisions over multiple months", () => {
    let world = createInitialWorld(options);
    const seenEventTypes = new Set<string>();
    for (let m = 0; m < 6; m += 1) {
      const update = advanceInitialWorldMonth(world);
      world = update.world;
      for (const event of update.events) seenEventTypes.add(event.type);
    }
    expect(world.tick).toBe(6);
    expect(world.date).toEqual({ year: 1, month: 7 });
    expect(seenEventTypes.has("diplomacy:stance-changed")).toBe(true);
    expect(seenEventTypes.has("trade:route-created")).toBe(true);
    expect(world.tradeRoutes.length).toBeGreaterThan(0);
    // Deterministic replay produces identical state
    let replayWorld = createInitialWorld(options);
    for (let m = 0; m < 6; m += 1) {
      replayWorld = advanceInitialWorldMonth(replayWorld).world;
    }
    expect(replayWorld).toEqual(world);
  });

  it("executes WorldBox-inspired God Powers deterministically", () => {
    const initial = createInitialWorld(options);
    const processor = new InitialWorldCommandProcessor(initial);
    const landTile = initial.continent.tiles.find(
      (t) =>
        t.terrain !== "ocean" &&
        !initial.settlements.some(
          (s) => s.location.q === t.q && s.location.r === t.r,
        ),
    )!;

    const sculpted = processor.execute({
      id: "god-sculpt",
      worldId: initial.id,
      type: GOD_POWER_COMMAND,
      payload: {
        power: "sculpt_terrain",
        q: landTile.q,
        r: landTile.r,
        terrain: "mountains",
      },
    });
    expect(sculpted.outcome.accepted).toBe(true);
    expect(
      sculpted.world.continent.tiles.find(
        (t) => t.q === landTile.q && t.r === landTile.r,
      )?.terrain,
    ).toBe("mountains");

    const founded = processor.execute({
      id: "god-found",
      worldId: initial.id,
      type: GOD_POWER_COMMAND,
      payload: {
        power: "found_settlement",
        q: landTile.q,
        r: landTile.r,
        name: "Skyhold",
      },
    });
    expect(founded.outcome.accepted).toBe(true);
    expect(founded.world.settlements.some((s) => s.name === "Skyhold")).toBe(
      true,
    );

    const meteor = processor.execute({
      id: "god-meteor",
      worldId: initial.id,
      type: GOD_POWER_COMMAND,
      payload: {
        power: "meteor",
        q: landTile.q,
        r: landTile.r,
      },
    });
    expect(meteor.outcome.accepted).toBe(true);
    expect(meteor.events[0]?.type).toBe("god:meteor-struck");
  });
});
