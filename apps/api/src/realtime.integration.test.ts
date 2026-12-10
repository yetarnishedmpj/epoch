import type { AddressInfo } from "node:net";
import { io as createSocketClient } from "socket.io-client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PersistedWorldService } from "@epoch/application";
import { createPersistence, type PersistenceContext } from "@epoch/persistence";
import {
  InMemoryTransientCoordination,
  RedisTransientCoordination,
} from "./coordination.js";
import { createApiServer } from "./server.js";

const connectionString = process.env.EPOCH_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
let persistence: PersistenceContext;

integration("Socket.IO realtime world sync against PostgreSQL", () => {
  beforeAll(() => {
    persistence = createPersistence(connectionString!);
  });

  beforeEach(async () => {
    await persistence.pool.query("DELETE FROM world_memberships");
    await persistence.pool.query("DELETE FROM world_command_receipts");
    await persistence.pool.query("DELETE FROM world_events");
    await persistence.pool.query("DELETE FROM world_snapshots");
    await persistence.pool.query("DELETE FROM world_states");
    await persistence.pool.query("DELETE FROM worlds");
  });

  afterAll(async () => persistence.close());

  it("delivers filtered initial snapshot on subscribe and broadcasts world updates on advance", async () => {
    const worldService = new PersistedWorldService(persistence.worlds);
    const coordination = process.env.EPOCH_REDIS_URL
      ? new RedisTransientCoordination(process.env.EPOCH_REDIS_URL)
      : new InMemoryTransientCoordination();
    const app = createApiServer({ worldService, coordination });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const world = await worldService.createWorld({
      name: "Realtime Realm",
      seed: 42042,
    });
    await worldService.joinWorld({
      worldId: world.id,
      playerId: "player-cinder",
      mode: "ruler",
      civilizationId: "cinder-crown",
    });

    const socket = createSocketClient(baseUrl, {
      transports: ["websocket"],
    });
    try {
      const snapshot = await new Promise<{
        view: {
          worldId: string;
          settlements: Array<{ civilizationId: string; redacted: boolean }>;
        };
      }>((resolve, reject) => {
        socket.once("world:snapshot", resolve);
        socket.once("world:error", reject);
        socket.emit("world:subscribe", {
          worldId: world.id,
          playerId: "player-cinder",
        });
      });
      expect(snapshot.view.worldId).toBe(world.id);
      expect(
        snapshot.view.settlements.some(
          (s) => s.civilizationId === "river-compact" && s.redacted,
        ),
      ).toBe(true);

      const presenceResp = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${world.id}/presence`,
      });
      expect(presenceResp.statusCode).toBe(200);
      expect(presenceResp.json()).toEqual({
        presentPlayerIds: ["player-cinder"],
      });

      const updatePromise = new Promise<{
        worldId: string;
        tick: number;
        revision: number;
        events: unknown[];
      }>((resolve) => {
        socket.once("world:updated", resolve);
      });

      const response = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${world.id}/advance`,
        payload: { expectedRevision: 1 },
      });
      expect(response.statusCode).toBe(200);

      const updated = await updatePromise;
      expect(updated.worldId).toBe(world.id);
      expect(updated.tick).toBe(1);
      expect(updated.revision).toBe(2);
      expect(updated.events).toHaveLength(4);
    } finally {
      socket.disconnect();
      await app.close();
    }
  });
});
