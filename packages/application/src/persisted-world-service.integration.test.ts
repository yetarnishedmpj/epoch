import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createPersistence,
  WorldStateConflictError,
  type PersistenceContext,
} from "@epoch/persistence";
import {
  ADVANCE_MONTH_COMMAND,
  createInitialWorld,
  type InitialWorld,
} from "@epoch/world";
import { PersistedWorldNotFoundError, PersistedWorldService } from "./index.js";

const connectionString = process.env.EPOCH_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
let persistence: PersistenceContext;

async function seedPersistedWorld(seed = 42042): Promise<InitialWorld> {
  const identity = {
    id: randomUUID(),
    name: "The Amber Marches",
    seed,
  };
  const initial = createInitialWorld(identity);
  await persistence.worlds.create(identity);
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
  return initial;
}

integration("PersistedWorldService against PostgreSQL", () => {
  beforeAll(() => {
    persistence = createPersistence(connectionString!);
  });

  beforeEach(async () => {
    await persistence.pool.query("DELETE FROM world_command_receipts");
    await persistence.pool.query("DELETE FROM world_events");
    await persistence.pool.query("DELETE FROM world_snapshots");
    await persistence.pool.query("DELETE FROM world_states");
    await persistence.pool.query("DELETE FROM worlds");
  });

  afterAll(async () => persistence.close());

  it("advances a persisted world once, rejects a fresh-service retry, and restores consistently", async () => {
    const initial = await seedPersistedWorld();
    const command = {
      id: "application-advance-001",
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: {},
    };
    const first = await new PersistedWorldService(persistence.worlds).execute(
      command,
      { expectedRevision: 1 },
    );
    expect(first.outcome).toEqual({ accepted: true });
    expect(first.world).toMatchObject({
      tick: 1,
      revision: 2,
      date: { year: 1, month: 2 },
    });
    expect(first.events).toHaveLength(4);
    expect(
      await persistence.worlds.hasCommandReceipt(initial.id, command.id),
    ).toBe(true);

    const restarted = createPersistence(connectionString!);
    try {
      const retry = await new PersistedWorldService(restarted.worlds).execute(
        command,
      );
      expect(retry.outcome).toEqual({
        accepted: false,
        reason: "duplicate command",
      });
      expect(retry.world).toEqual(first.world);
      expect(retry.events).toEqual([]);
      expect(
        await restarted.worlds.findStateByWorldId<typeof first.world>(
          initial.id,
        ),
      ).toMatchObject({ revision: 2, state: first.world });
      expect(
        await restarted.worlds.findSnapshotByRevision(initial.id, 2),
      ).toMatchObject({ revision: 2, state: first.world });
      expect(await restarted.worlds.listEvents(initial.id)).toHaveLength(4);
    } finally {
      await restarted.close();
    }
  });

  it("rejects missing worlds and invalid commands without committing state", async () => {
    const missingId = randomUUID();
    const service = new PersistedWorldService(persistence.worlds);
    await expect(
      service.execute({
        id: "missing-world-cmd",
        worldId: missingId,
        type: ADVANCE_MONTH_COMMAND,
        payload: {},
      }),
    ).rejects.toBeInstanceOf(PersistedWorldNotFoundError);

    const initial = await seedPersistedWorld();
    const invalid = await service.execute({
      id: "invalid-payload-cmd",
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: { unexpected: true },
    });
    expect(invalid.outcome.accepted).toBe(false);
    expect(invalid.events).toEqual([]);
    expect(
      await persistence.worlds.hasCommandReceipt(
        initial.id,
        "invalid-payload-cmd",
      ),
    ).toBe(false);
    expect(
      await persistence.worlds.findStateByWorldId(initial.id),
    ).toMatchObject({ revision: 1, state: initial });
    expect(
      await persistence.worlds.findSnapshotByRevision(initial.id, 2),
    ).toBeUndefined();
    expect(await persistence.worlds.listEvents(initial.id)).toEqual([]);
  });

  it("rejects stale expected revisions without creating new state or snapshots", async () => {
    const initial = await seedPersistedWorld();
    const service = new PersistedWorldService(persistence.worlds);
    await service.execute({
      id: "advance-rev-1",
      worldId: initial.id,
      type: ADVANCE_MONTH_COMMAND,
      payload: {},
    });

    await expect(
      service.execute(
        {
          id: "stale-advance-cmd",
          worldId: initial.id,
          type: ADVANCE_MONTH_COMMAND,
          payload: {},
        },
        { expectedRevision: 1 },
      ),
    ).rejects.toBeInstanceOf(WorldStateConflictError);

    expect(
      await persistence.worlds.hasCommandReceipt(
        initial.id,
        "stale-advance-cmd",
      ),
    ).toBe(false);
    expect(
      await persistence.worlds.findStateByWorldId(initial.id),
    ).toMatchObject({ revision: 2 });
    expect(
      await persistence.worlds.findSnapshotByRevision(initial.id, 3),
    ).toBeUndefined();
    expect(await persistence.worlds.listEvents(initial.id)).toHaveLength(4);
  });

  it("rolls back all persistence writes when resolution persistence fails", async () => {
    const initial = await seedPersistedWorld();
    const failingRepo = Object.create(
      persistence.worlds,
    ) as typeof persistence.worlds;
    failingRepo.persistAcceptedResolution = async () => {
      throw new Error("simulated persistence failure");
    };

    const service = new PersistedWorldService(failingRepo);
    await expect(
      service.execute({
        id: "failing-persist-cmd",
        worldId: initial.id,
        type: ADVANCE_MONTH_COMMAND,
        payload: {},
      }),
    ).rejects.toThrow("simulated persistence failure");

    expect(
      await persistence.worlds.hasCommandReceipt(
        initial.id,
        "failing-persist-cmd",
      ),
    ).toBe(false);
    expect(
      await persistence.worlds.findStateByWorldId(initial.id),
    ).toMatchObject({ revision: 1, state: initial });
    expect(
      await persistence.worlds.findSnapshotByRevision(initial.id, 2),
    ).toBeUndefined();
    expect(await persistence.worlds.listEvents(initial.id)).toEqual([]);
  });

  it("allows only one concurrent month-advance against the same expected revision", async () => {
    const initial = await seedPersistedWorld();
    const firstContext = createPersistence(connectionString!);
    const secondContext = createPersistence(connectionString!);
    try {
      const results = await Promise.allSettled([
        new PersistedWorldService(firstContext.worlds).execute(
          {
            id: "concurrent-cmd-a",
            worldId: initial.id,
            type: ADVANCE_MONTH_COMMAND,
            payload: {},
          },
          { expectedRevision: 1 },
        ),
        new PersistedWorldService(secondContext.worlds).execute(
          {
            id: "concurrent-cmd-b",
            worldId: initial.id,
            type: ADVANCE_MONTH_COMMAND,
            payload: {},
          },
          { expectedRevision: 1 },
        ),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(fulfilled[0]!.value.outcome).toEqual({ accepted: true });
      expect(fulfilled[0]!.value.world).toMatchObject({ tick: 1, revision: 2 });
      expect(rejected[0]!.reason).toBeInstanceOf(WorldStateConflictError);

      expect(
        await persistence.worlds.findStateByWorldId(initial.id),
      ).toMatchObject({ revision: 2 });
      expect(
        await persistence.worlds.findSnapshotByRevision(initial.id, 2),
      ).toBeDefined();
      expect(await persistence.worlds.listEvents(initial.id)).toHaveLength(4);
      const receipts = await persistence.pool.query<{ command_id: string }>(
        "SELECT command_id FROM world_command_receipts WHERE world_id = $1",
        [initial.id],
      );
      expect(receipts.rows).toHaveLength(1);
    } finally {
      await firstContext.close();
      await secondContext.close();
    }
  });
});
