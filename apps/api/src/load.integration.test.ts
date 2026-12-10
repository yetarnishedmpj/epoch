import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PersistedWorldService } from "@epoch/application";
import { createPersistence, type PersistenceContext } from "@epoch/persistence";
import { createApiServer } from "./server.js";

const connectionString = process.env.EPOCH_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
let persistence: PersistenceContext;

integration("HTTP API load and burst-concurrency against PostgreSQL", () => {
  beforeAll(() => {
    persistence = createPersistence(connectionString!);
  });

  beforeEach(async () => {
    await persistence.pool.query("DELETE FROM world_invitations");
    await persistence.pool.query("DELETE FROM world_memberships");
    await persistence.pool.query("DELETE FROM world_command_receipts");
    await persistence.pool.query("DELETE FROM world_events");
    await persistence.pool.query("DELETE FROM world_snapshots");
    await persistence.pool.query("DELETE FROM world_states");
    await persistence.pool.query("DELETE FROM worlds");
  });

  afterAll(async () => persistence.close());

  it("advances 12 sequential months and resolves a 10-way concurrent advance burst cleanly", async () => {
    const app = createApiServer({
      worldService: new PersistedWorldService(persistence.worlds),
    });
    try {
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/worlds",
        payload: { name: "Load Test Realm", seed: 42042 },
      });
      expect(created.statusCode).toBe(201);
      const { world } = created.json<{ world: { id: string } }>();

      for (let month = 1; month <= 12; month += 1) {
        const res = await app.inject({
          method: "POST",
          url: `/api/v1/worlds/${world.id}/advance`,
          payload: {
            commandId: `load-m-${month}`,
            expectedRevision: month,
          },
        });
        expect(res.statusCode).toBe(200);
        expect(res.json()).toMatchObject({
          outcome: { accepted: true },
          world: { tick: month, revision: month + 1 },
        });
      }

      const burst = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          app.inject({
            method: "POST",
            url: `/api/v1/worlds/${world.id}/advance`,
            payload: {
              commandId: `burst-${idx}`,
              expectedRevision: 13,
            },
          }),
        ),
      );
      const successes = burst.filter((r) => r.statusCode === 200);
      const conflicts = burst.filter((r) => r.statusCode === 409);
      expect(successes).toHaveLength(1);
      expect(conflicts).toHaveLength(9);

      const finalWorld = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${world.id}`,
      });
      expect(finalWorld.statusCode).toBe(200);
      expect(finalWorld.json()).toMatchObject({
        world: { tick: 13, revision: 14 },
      });
    } finally {
      await app.close();
    }
  });
});
