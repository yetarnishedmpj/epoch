import { randomUUID } from "node:crypto";
import { advanceInitialWorldMonth, createInitialWorld } from "@epoch/world";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPersistence, type PersistenceContext } from "./index.js";

const connectionString = process.env.EPOCH_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
let persistence: PersistenceContext;

integration("WorldRepository against PostgreSQL", () => {
  beforeAll(async () => {
    persistence = createPersistence(connectionString!);
    await persistence.pool.query("DELETE FROM world_command_receipts");
    await persistence.pool.query("DELETE FROM world_events");
    await persistence.pool.query("DELETE FROM world_snapshots");
    await persistence.pool.query("DELETE FROM world_states");
    await persistence.pool.query("DELETE FROM worlds");
  });
  afterAll(async () => persistence.close());
  it("persists and restores a world identity", async () => {
    const input = { id: randomUUID(), name: "The Amber Marches", seed: 42042 };
    const created = await persistence.worlds.create(input);
    const restored = await persistence.worlds.findById(input.id);
    expect(created).toMatchObject({ ...input, stateVersion: 1 });
    expect(restored).toMatchObject({ ...input, stateVersion: 1 });
  });

  it("persists command receipts across repository restart", async () => {
    const identity = {
      id: randomUUID(),
      name: "The Amber Marches",
      seed: 42042,
    };
    await persistence.worlds.create(identity);
    const receipt = await persistence.worlds.recordCommandReceipt(
      identity.id,
      "advance-001",
      "world:advance-month",
    );
    expect(receipt).toMatchObject({
      worldId: identity.id,
      commandId: "advance-001",
      commandType: "world:advance-month",
    });
    expect(
      await persistence.worlds.hasCommandReceipt(identity.id, "rejected-001"),
    ).toBe(false);

    const restarted = createPersistence(connectionString!);
    try {
      expect(
        await restarted.worlds.hasCommandReceipt(identity.id, "advance-001"),
      ).toBe(true);
      await expect(
        restarted.worlds.recordCommandReceipt(
          identity.id,
          "advance-001",
          "world:advance-month",
        ),
      ).rejects.toMatchObject({ name: "WorldCommandAlreadyReceivedError" });
    } finally {
      await restarted.close();
    }
  });

  it("atomically persists accepted resolution receipt, state, snapshot, and events", async () => {
    const identity = {
      id: randomUUID(),
      name: "The Amber Marches",
      seed: 42042,
    };
    await persistence.worlds.create(identity);
    const initial = createInitialWorld(identity);
    await persistence.worlds.saveState({
      worldId: identity.id,
      expectedRevision: 0,
      schemaVersion: 1,
      state: initial,
    });
    await persistence.worlds.createSnapshot({
      worldId: identity.id,
      revision: 1,
      schemaVersion: 1,
      state: initial,
    });
    const advanced = advanceInitialWorldMonth(initial);
    const persisted = await persistence.worlds.persistAcceptedResolution({
      worldId: identity.id,
      commandId: "advance-atomic-001",
      commandType: "world:advance-month",
      expectedRevision: 1,
      schemaVersion: 1,
      state: advanced.world,
      events: advanced.events,
    });
    expect(persisted).toMatchObject({ revision: 2, state: advanced.world });

    const restarted = createPersistence(connectionString!);
    try {
      expect(
        await restarted.worlds.hasCommandReceipt(
          identity.id,
          "advance-atomic-001",
        ),
      ).toBe(true);
      expect(
        await restarted.worlds.findStateByWorldId<typeof advanced.world>(
          identity.id,
        ),
      ).toMatchObject({ revision: 2, state: advanced.world });
      expect(
        await restarted.worlds.findSnapshotByRevision<typeof advanced.world>(
          identity.id,
          2,
        ),
      ).toMatchObject({ revision: 2, state: advanced.world });
      expect(await restarted.worlds.listEvents(identity.id)).toHaveLength(
        advanced.events.length,
      );

      const twoMonths = advanceInitialWorldMonth(advanced.world);
      await expect(
        restarted.worlds.persistAcceptedResolution({
          worldId: identity.id,
          commandId: "advance-atomic-001",
          commandType: "world:advance-month",
          expectedRevision: 2,
          schemaVersion: 1,
          state: twoMonths.world,
          events: twoMonths.events,
        }),
      ).rejects.toMatchObject({ name: "WorldCommandAlreadyReceivedError" });
      expect(
        await restarted.worlds.findStateByWorldId<typeof advanced.world>(
          identity.id,
        ),
      ).toMatchObject({ revision: 2, state: advanced.world });
      expect(
        await restarted.worlds.findSnapshotByRevision(identity.id, 3),
      ).toBeUndefined();
      expect(await restarted.worlds.listEvents(identity.id)).toHaveLength(
        advanced.events.length,
      );
    } finally {
      await restarted.close();
    }
  });

  it("restores versioned aggregate state from a fresh repository context", async () => {
    const identity = {
      id: randomUUID(),
      name: "The Amber Marches",
      seed: 42042,
    };
    await persistence.worlds.create(identity);
    const initial = createInitialWorld(identity);
    const created = await persistence.worlds.saveState({
      worldId: identity.id,
      expectedRevision: 0,
      schemaVersion: 1,
      state: initial,
    });
    expect(created).toMatchObject({
      revision: 1,
      schemaVersion: 1,
      state: initial,
    });
    await persistence.worlds.createSnapshot({
      worldId: identity.id,
      revision: 1,
      schemaVersion: 1,
      state: initial,
    });

    const restarted = createPersistence(connectionString!);
    try {
      const restored = await restarted.worlds.findStateByWorldId<
        typeof initial
      >(identity.id);
      expect(restored?.state).toEqual(initial);
      const advanced = advanceInitialWorldMonth(restored!.state);
      const updated = await restarted.worlds.saveState({
        worldId: identity.id,
        expectedRevision: restored!.revision,
        schemaVersion: 1,
        state: advanced.world,
      });
      expect(updated).toMatchObject({
        revision: 2,
        schemaVersion: 1,
        state: advanced.world,
      });
      await restarted.worlds.createSnapshot({
        worldId: identity.id,
        revision: 2,
        schemaVersion: 1,
        state: advanced.world,
      });
      await restarted.worlds.appendEvents([...advanced.events].reverse(), 1);
      const chronicle = await restarted.worlds.listEvents(identity.id);
      const expectedChronicle = [...advanced.events]
        .sort((left, right) => left.id.localeCompare(right.id))
        .map((event) => ({ ...event, schemaVersion: 1 }));
      expect(
        chronicle.map((event) => ({
          id: event.id,
          worldId: event.worldId,
          tick: event.tick,
          type: event.type,
          payload: event.payload,
          schemaVersion: event.schemaVersion,
        })),
      ).toEqual(expectedChronicle);
      expect(
        await restarted.worlds.findSnapshotByRevision<typeof initial>(
          identity.id,
          1,
        ),
      ).toMatchObject({ revision: 1, schemaVersion: 1, state: initial });
      expect(
        await restarted.worlds.findSnapshotByRevision<typeof advanced.world>(
          identity.id,
          2,
        ),
      ).toMatchObject({
        revision: 2,
        schemaVersion: 1,
        state: advanced.world,
      });
      await expect(
        restarted.worlds.createSnapshot({
          worldId: identity.id,
          revision: 1,
          schemaVersion: 1,
          state: advanced.world,
        }),
      ).rejects.toMatchObject({ name: "WorldSnapshotAlreadyExistsError" });
      await expect(
        restarted.worlds.appendEvents([advanced.events[0]!], 1),
      ).rejects.toMatchObject({ name: "WorldEventAlreadyExistsError" });
      await expect(
        restarted.worlds.saveState({
          worldId: identity.id,
          expectedRevision: 1,
          schemaVersion: 1,
          state: initial,
        }),
      ).rejects.toMatchObject({ name: "WorldStateConflictError" });
    } finally {
      await restarted.close();
    }
  });
});
