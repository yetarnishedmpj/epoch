import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import { z, ZodError } from "zod";
import {
  PersistedWorldNotFoundError,
  WorldCommandUnauthorizedError,
  WorldInvitationUnavailableError,
  WorldMembershipNotFoundError,
  type PersistedWorldService,
} from "@epoch/application";
import { WorldStateConflictError } from "@epoch/persistence";
import {
  ADVANCE_MONTH_COMMAND,
  CREATE_TRADE_ROUTE_COMMAND,
  DIPLOMACY_ACTION_COMMAND,
  GOD_POWER_COMMAND,
  MOVE_ARMY_COMMAND,
  RESOLVE_BATTLE_COMMAND,
  REST_ARMY_COMMAND,
} from "@epoch/world";
import { signPlayerToken, verifyPlayerToken } from "./auth.js";
import {
  InMemoryTransientCoordination,
  type TransientCoordination,
} from "./coordination.js";
import { attachRealtimeServer } from "./realtime.js";

export interface ApiServerDependencies {
  readonly worldService: PersistedWorldService;
  readonly logger?: boolean;
  readonly checkDatabase?: () => Promise<boolean>;
  readonly authSecret?: string;
  readonly coordination?: TransientCoordination;
}

const createWorldBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  seed: z.number().int().finite(),
});

const worldIdParamsSchema = z.object({
  id: z.string().uuid(),
});

const snapshotParamsSchema = z.object({
  id: z.string().uuid(),
  revision: z.coerce.number().int().positive(),
});

const advanceWorldBodySchema = z
  .object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .optional()
  .default({});

const worldCommandBodySchema = z.discriminatedUnion("type", [
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(ADVANCE_MONTH_COMMAND),
    payload: z.object({}).strict().optional().default({}),
  }),
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(DIPLOMACY_ACTION_COMMAND),
    payload: z.object({
      civA: z.string().trim().min(1),
      civB: z.string().trim().min(1),
      action: z.enum([
        "propose_pact",
        "form_alliance",
        "declare_war",
        "make_peace",
      ]),
    }),
  }),
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(RESOLVE_BATTLE_COMMAND),
    payload: z.object({
      attackerArmyId: z.string().trim().min(1),
      defenderArmyId: z.string().trim().min(1),
    }),
  }),
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(MOVE_ARMY_COMMAND),
    payload: z.object({
      armyId: z.string().trim().min(1),
      target: z.object({
        q: z.number().int(),
        r: z.number().int(),
      }),
    }),
  }),
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(REST_ARMY_COMMAND),
    payload: z.object({
      armyId: z.string().trim().min(1),
    }),
  }),
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(CREATE_TRADE_ROUTE_COMMAND),
    payload: z.object({
      fromSettlementId: z.string().trim().min(1),
      toSettlementId: z.string().trim().min(1),
      resource: z.enum(["food", "wood"]),
      amount: z.number().int().positive(),
    }),
  }),
  z.object({
    commandId: z.string().trim().min(1).max(128).optional(),
    expectedRevision: z.number().int().positive().optional(),
    playerId: z.string().trim().min(1).max(128).optional(),
    type: z.literal(GOD_POWER_COMMAND),
    payload: z.discriminatedUnion("power", [
      z.object({
        power: z.literal("sculpt_terrain"),
        q: z.number().int(),
        r: z.number().int(),
        terrain: z.enum(["ocean", "plains", "forest", "hills", "mountains"]),
      }),
      z.object({
        power: z.literal("blessing"),
        q: z.number().int(),
        r: z.number().int(),
      }),
      z.object({
        power: z.literal("meteor"),
        q: z.number().int(),
        r: z.number().int(),
      }),
      z.object({
        power: z.literal("plague"),
        q: z.number().int(),
        r: z.number().int(),
      }),
      z.object({
        power: z.literal("found_settlement"),
        q: z.number().int(),
        r: z.number().int(),
        civilizationId: z.string().trim().min(1).optional(),
        name: z.string().trim().min(1).max(64).optional(),
      }),
      z.object({
        power: z.literal("spawn_army"),
        q: z.number().int(),
        r: z.number().int(),
        civilizationId: z.string().trim().min(1).optional(),
      }),
    ]),
  }),
]);

const joinWorldBodySchema = z.object({
  playerId: z.string().trim().min(1).max(128),
  mode: z.enum(["observer", "ruler", "character", "god"]),
  civilizationId: z.string().trim().min(1).optional(),
  characterId: z.string().trim().min(1).optional(),
});

const playerViewQuerySchema = z.object({
  playerId: z.string().trim().min(1).max(128),
});

const createInvitationBodySchema = z.object({
  mode: z.enum(["observer", "ruler", "character", "god"]),
  civilizationId: z.string().trim().min(1).optional(),
});

const acceptInvitationBodySchema = z.object({
  playerId: z.string().trim().min(1).max(128),
});

const issueTokenBodySchema = z.object({
  playerId: z.string().trim().min(1).max(128),
});

function isBadRequestError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    error.statusCode === 400
  );
}

export function createApiServer(
  dependencies: ApiServerDependencies,
): FastifyInstance {
  const app = Fastify({ logger: dependencies.logger ?? false });
  const coordination =
    dependencies.coordination ?? new InMemoryTransientCoordination();
  const realtime = attachRealtimeServer(
    app,
    dependencies.worldService,
    coordination,
  );
  const startedAt = Date.now();
  let requestsTotal = 0;
  let commandsAccepted = 0;
  let commandsRejected = 0;

  app.addHook("onRequest", async () => {
    requestsTotal += 1;
  });
  app.addHook("onClose", async () => {
    await realtime.close();
    await coordination.close();
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: "validation_error",
        message: "invalid request input",
        issues: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    if (error instanceof PersistedWorldNotFoundError) {
      return reply.status(404).send({
        error: "world_not_found",
        message: error.message,
      });
    }
    if (
      error instanceof WorldMembershipNotFoundError ||
      error instanceof WorldCommandUnauthorizedError
    ) {
      return reply.status(403).send({
        error: "forbidden",
        message: error.message,
      });
    }
    if (error instanceof WorldStateConflictError) {
      return reply.status(409).send({
        error: "revision_conflict",
        message: error.message,
      });
    }
    if (error instanceof WorldInvitationUnavailableError) {
      return reply.status(409).send({
        error: "invitation_unavailable",
        message: error.message,
      });
    }
    if (isBadRequestError(error)) {
      return reply.status(400).send({
        error: "bad_request",
        message: "malformed request",
      });
    }
    return reply.status(500).send({
      error: "internal_error",
      message: "internal server error",
    });
  });

  app.get("/health", async () => ({ status: "ok" }));

  app.get("/ready", async (_request, reply) => {
    if (!dependencies.checkDatabase) {
      return { status: "ready", database: "unchecked" };
    }
    const ok = await dependencies.checkDatabase();
    if (!ok) {
      return reply
        .status(503)
        .send({ status: "degraded", database: "unavailable" });
    }
    return { status: "ready", database: "ok" };
  });

  app.get("/api/v1/metrics", async () => ({
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    requestsTotal,
    commandsAccepted,
    commandsRejected,
  }));

  app.get("/api/v1/worlds", async () => {
    const worlds = await dependencies.worldService.listWorlds();
    return { worlds };
  });

  app.post("/api/v1/worlds", async (request, reply) => {
    const body = createWorldBodySchema.parse(request.body);
    const world = await dependencies.worldService.createWorld(body);
    return reply.status(201).send({ world });
  });

  app.get("/api/v1/worlds/:id", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const world = await dependencies.worldService.getWorld(id);
    return { world };
  });

  app.get("/api/v1/worlds/:id/snapshots/:revision", async (request) => {
    const { id, revision } = snapshotParamsSchema.parse(request.params);
    const world = await dependencies.worldService.getSnapshot(id, revision);
    return { world };
  });

  app.get("/api/v1/worlds/:id/events", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const events = await dependencies.worldService.listEvents(id);
    return { events };
  });

  app.post("/api/v1/worlds/:id/advance", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const body = advanceWorldBodySchema.parse(request.body);
    const commandId = body.commandId ?? randomUUID();
    const execution = await dependencies.worldService.execute(
      {
        id: commandId,
        worldId: id,
        type: ADVANCE_MONTH_COMMAND,
        payload: {},
      },
      body.expectedRevision !== undefined
        ? { expectedRevision: body.expectedRevision }
        : undefined,
    );
    if (execution.outcome.accepted) {
      commandsAccepted += 1;
      realtime.emitWorldUpdated(execution.world, execution.events);
    } else {
      commandsRejected += 1;
    }
    return {
      commandId,
      outcome: execution.outcome,
      world: execution.world,
      events: execution.events,
    };
  });

  app.post("/api/v1/worlds/:id/commands", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const body = worldCommandBodySchema.parse(request.body);
    const commandId = body.commandId ?? randomUUID();
    const command = {
      id: commandId,
      worldId: id,
      type: body.type,
      payload: body.payload,
    };
    const options =
      body.expectedRevision !== undefined
        ? { expectedRevision: body.expectedRevision }
        : undefined;
    const execution =
      body.playerId !== undefined
        ? await dependencies.worldService.executeAsMember(
            command,
            body.playerId,
            options,
          )
        : await dependencies.worldService.execute(command, options);
    if (execution.outcome.accepted) {
      commandsAccepted += 1;
      realtime.emitWorldUpdated(execution.world, execution.events);
    } else {
      commandsRejected += 1;
    }
    return {
      commandId,
      outcome: execution.outcome,
      world: execution.world,
      events: execution.events,
    };
  });

  app.post("/api/v1/worlds/:id/members", async (request, reply) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const body = joinWorldBodySchema.parse(request.body);
    const member = await dependencies.worldService.joinWorld({
      worldId: id,
      playerId: body.playerId,
      mode: body.mode,
      ...(body.civilizationId !== undefined
        ? { civilizationId: body.civilizationId }
        : {}),
      ...(body.characterId !== undefined
        ? { characterId: body.characterId }
        : {}),
    });
    return reply.status(201).send({ member });
  });

  app.get("/api/v1/worlds/:id/members", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const members = await dependencies.worldService.listMemberships(id);
    return { members };
  });

  app.get("/api/v1/worlds/:id/presence", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const presentPlayerIds = await coordination.listPresent(id);
    return { presentPlayerIds };
  });

  app.get("/api/v1/worlds/:id/view", async (request) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const { playerId } = playerViewQuerySchema.parse(request.query);
    const view = await dependencies.worldService.getMemberWorldView(
      id,
      playerId,
    );
    return { view };
  });

  app.post("/api/v1/worlds/:id/invitations", async (request, reply) => {
    const { id } = worldIdParamsSchema.parse(request.params);
    const body = createInvitationBodySchema.parse(request.body);
    const invitation = await dependencies.worldService.createInvitation({
      worldId: id,
      mode: body.mode,
      ...(body.civilizationId !== undefined
        ? { civilizationId: body.civilizationId }
        : {}),
    });
    return reply.status(201).send({ invitation });
  });

  app.post("/api/v1/invitations/:code/accept", async (request, reply) => {
    const { code } = z
      .object({ code: z.string().trim().min(1) })
      .parse(request.params);
    const { playerId } = acceptInvitationBodySchema.parse(request.body);
    const member = await dependencies.worldService.acceptInvitation(
      code,
      playerId,
    );
    return reply.status(200).send({ member });
  });

  app.post("/api/v1/auth/token", async (request, reply) => {
    if (!dependencies.authSecret) {
      return reply
        .status(501)
        .send({ error: "auth_disabled", message: "authSecret not configured" });
    }
    const { playerId } = issueTokenBodySchema.parse(request.body);
    const token = signPlayerToken(playerId, dependencies.authSecret);
    return { token, playerId };
  });

  app.get("/api/v1/auth/me", async (request, reply) => {
    if (!dependencies.authSecret) {
      return reply
        .status(501)
        .send({ error: "auth_disabled", message: "authSecret not configured" });
    }
    const authHeader = request.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const playerId = verifyPlayerToken(token, dependencies.authSecret);
    if (!playerId) {
      return reply
        .status(401)
        .send({ error: "unauthorized", message: "invalid bearer token" });
    }
    return { playerId };
  });

  return app;
}
