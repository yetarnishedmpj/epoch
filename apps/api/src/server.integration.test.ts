import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PersistedWorldService } from "@epoch/application";
import { createPersistence, type PersistenceContext } from "@epoch/persistence";
import { createApiServer } from "./server.js";

const connectionString = process.env.EPOCH_DATABASE_URL;
const integration = connectionString ? describe : describe.skip;
let persistence: PersistenceContext;

integration("HTTP API /api/v1 against PostgreSQL", () => {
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

  it("creates a fixed-seed world, retrieves it, advances once, and rejects duplicate command retries", async () => {
    const app = createApiServer({
      worldService: new PersistedWorldService(persistence.worlds),
    });
    try {
      const health = await app.inject({ method: "GET", url: "/health" });
      expect(health.statusCode).toBe(200);
      expect(health.json()).toEqual({ status: "ok" });

      const ready = await app.inject({ method: "GET", url: "/ready" });
      expect(ready.statusCode).toBe(200);

      const metricsBefore = await app.inject({
        method: "GET",
        url: "/api/v1/metrics",
      });
      expect(metricsBefore.statusCode).toBe(200);
      expect(
        metricsBefore.json<{ requestsTotal: number }>().requestsTotal,
      ).toBeGreaterThanOrEqual(3);

      const createResponse = await app.inject({
        method: "POST",
        url: "/api/v1/worlds",
        payload: { name: "The Amber Marches", seed: 42042 },
      });
      expect(createResponse.statusCode).toBe(201);
      const created = createResponse.json<{
        world: { id: string; tick: number; revision: number; seed: number };
      }>();
      expect(created.world).toMatchObject({
        tick: 0,
        revision: 1,
        seed: 42042,
      });

      const getResponse = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${created.world.id}`,
      });
      expect(getResponse.statusCode).toBe(200);
      expect(getResponse.json()).toEqual({ world: created.world });

      const listResponse = await app.inject({
        method: "GET",
        url: "/api/v1/worlds",
      });
      expect(listResponse.statusCode).toBe(200);
      expect(
        listResponse.json<{ worlds: Array<{ id: string }> }>().worlds,
      ).toEqual([expect.objectContaining({ id: created.world.id })]);

      const advanceResponse = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${created.world.id}/advance`,
        payload: { commandId: "api-advance-001", expectedRevision: 1 },
      });
      expect(advanceResponse.statusCode).toBe(200);
      const advanced = advanceResponse.json<{
        commandId: string;
        outcome: { accepted: boolean };
        world: { tick: number; revision: number; date: { month: number } };
        events: unknown[];
      }>();
      expect(advanced.commandId).toBe("api-advance-001");
      expect(advanced.outcome).toEqual({ accepted: true });
      expect(advanced.world).toMatchObject({
        tick: 1,
        revision: 2,
        date: { month: 2 },
      });
      expect(advanced.events).toHaveLength(4);

      const retryResponse = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${created.world.id}/advance`,
        payload: { commandId: "api-advance-001" },
      });
      expect(retryResponse.statusCode).toBe(200);
      expect(retryResponse.json()).toMatchObject({
        commandId: "api-advance-001",
        outcome: { accepted: false, reason: "duplicate command" },
        world: advanced.world,
        events: [],
      });

      const eventsResponse = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${created.world.id}/events`,
      });
      expect(eventsResponse.statusCode).toBe(200);
      expect(eventsResponse.json<{ events: unknown[] }>().events).toHaveLength(
        4,
      );

      const snapshot1 = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${created.world.id}/snapshots/1`,
      });
      expect(snapshot1.statusCode).toBe(200);
      expect(snapshot1.json()).toEqual({ world: created.world });

      const diplomacy = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${created.world.id}/commands`,
        payload: {
          commandId: "api-dip-001",
          expectedRevision: 2,
          type: "world:diplomacy-action",
          payload: {
            civA: "cinder-crown",
            civB: "river-compact",
            action: "declare_war",
          },
        },
      });
      expect(diplomacy.statusCode).toBe(200);
      expect(diplomacy.json()).toMatchObject({
        outcome: { accepted: true },
        world: { revision: 3 },
      });

      const battle = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${created.world.id}/commands`,
        payload: {
          commandId: "api-bat-001",
          expectedRevision: 3,
          type: "world:resolve-battle",
          payload: {
            attackerArmyId: `${created.world.id}:army:1`,
            defenderArmyId: `${created.world.id}:army:2`,
          },
        },
      });
      expect(battle.statusCode).toBe(200);
      expect(battle.json()).toMatchObject({
        outcome: { accepted: true },
        world: { revision: 4 },
      });

      const joinRuler = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${created.world.id}/members`,
        payload: {
          playerId: "player-cinder",
          mode: "ruler",
          civilizationId: "cinder-crown",
        },
      });
      expect(joinRuler.statusCode).toBe(201);

      const rulerView = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${created.world.id}/view?playerId=player-cinder`,
      });
      expect(rulerView.statusCode).toBe(200);
      const viewBody = rulerView.json<{
        view: {
          settlements: Array<{ civilizationId: string; redacted: boolean }>;
        };
      }>();
      expect(
        viewBody.view.settlements.some(
          (s) => s.civilizationId === "river-compact" && s.redacted,
        ),
      ).toBe(true);

      const unauthorizedCommand = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${created.world.id}/commands`,
        payload: {
          playerId: "player-cinder",
          type: "world:diplomacy-action",
          payload: {
            civA: "river-compact",
            civB: "cinder-crown",
            action: "make_peace",
          },
        },
      });
      expect(unauthorizedCommand.statusCode).toBe(403);
      expect(unauthorizedCommand.json()).toMatchObject({ error: "forbidden" });
    } finally {
      await app.close();
    }
  });

  it("maps validation errors, missing worlds, revision conflicts, and internal failures without leaking internals", async () => {
    const app = createApiServer({
      worldService: new PersistedWorldService(persistence.worlds),
    });
    try {
      const badCreate = await app.inject({
        method: "POST",
        url: "/api/v1/worlds",
        payload: { name: "   ", seed: 12.5 },
      });
      expect(badCreate.statusCode).toBe(400);
      expect(badCreate.json()).toMatchObject({ error: "validation_error" });

      const badId = await app.inject({
        method: "GET",
        url: "/api/v1/worlds/not-a-uuid",
      });
      expect(badId.statusCode).toBe(400);
      expect(badId.json()).toMatchObject({ error: "validation_error" });

      const missingWorld = await app.inject({
        method: "GET",
        url: `/api/v1/worlds/${randomUUID()}`,
      });
      expect(missingWorld.statusCode).toBe(404);
      expect(missingWorld.json()).toMatchObject({ error: "world_not_found" });

      const createResponse = await app.inject({
        method: "POST",
        url: "/api/v1/worlds",
        payload: { name: "Iron Vale", seed: 42042 },
      });
      expect(createResponse.statusCode).toBe(201);
      const { world } = createResponse.json<{ world: { id: string } }>();

      const staleAdvance = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${world.id}/advance`,
        payload: { expectedRevision: 99 },
      });
      expect(staleAdvance.statusCode).toBe(409);
      expect(staleAdvance.json()).toMatchObject({ error: "revision_conflict" });
    } finally {
      await app.close();
    }

    const brokenService = {
      getWorld: async () => {
        throw new Error("SELECT * FROM world_states failed: secret_db_detail");
      },
    } as unknown as PersistedWorldService;
    const brokenApp = createApiServer({ worldService: brokenService });
    try {
      const failure = await brokenApp.inject({
        method: "GET",
        url: `/api/v1/worlds/${randomUUID()}`,
      });
      expect(failure.statusCode).toBe(500);
      expect(failure.json()).toEqual({
        error: "internal_error",
        message: "internal server error",
      });
    } finally {
      await brokenApp.close();
    }
  });

  it("creates and accepts single-use invitations and verifies HMAC bearer tokens", async () => {
    const app = createApiServer({
      worldService: new PersistedWorldService(persistence.worlds),
      authSecret: "epoch-test-secret",
    });
    try {
      const tokenResp = await app.inject({
        method: "POST",
        url: "/api/v1/auth/token",
        payload: { playerId: "player-river" },
      });
      expect(tokenResp.statusCode).toBe(200);
      const { token } = tokenResp.json<{ token: string }>();

      const meOk = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(meOk.statusCode).toBe(200);
      expect(meOk.json()).toEqual({ playerId: "player-river" });

      const meBad = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { authorization: "Bearer tampered.sig" },
      });
      expect(meBad.statusCode).toBe(401);

      const createWorldResp = await app.inject({
        method: "POST",
        url: "/api/v1/worlds",
        payload: { name: "Invited Realm", seed: 42042 },
      });
      const { world } = createWorldResp.json<{ world: { id: string } }>();

      const inviteResp = await app.inject({
        method: "POST",
        url: `/api/v1/worlds/${world.id}/invitations`,
        payload: { mode: "ruler", civilizationId: "river-compact" },
      });
      expect(inviteResp.statusCode).toBe(201);
      const { invitation } = inviteResp.json<{
        invitation: { inviteCode: string };
      }>();

      const acceptResp = await app.inject({
        method: "POST",
        url: `/api/v1/invitations/${invitation.inviteCode}/accept`,
        payload: { playerId: "player-river" },
      });
      expect(acceptResp.statusCode).toBe(200);
      expect(acceptResp.json()).toMatchObject({
        member: {
          worldId: world.id,
          playerId: "player-river",
          mode: "ruler",
          civilizationId: "river-compact",
        },
      });

      const replayAccept = await app.inject({
        method: "POST",
        url: `/api/v1/invitations/${invitation.inviteCode}/accept`,
        payload: { playerId: "other-player" },
      });
      expect(replayAccept.statusCode).toBe(409);
      expect(replayAccept.json()).toMatchObject({
        error: "invitation_unavailable",
      });
    } finally {
      await app.close();
    }
  });
});
