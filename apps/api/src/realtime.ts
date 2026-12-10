import type { FastifyInstance } from "fastify";
import { Server as SocketIOServer } from "socket.io";
import { z } from "zod";
import type { PersistedWorldService } from "@epoch/application";
import type { InitialWorld, InitialWorldEvent } from "@epoch/world";
import type { WorldEvent } from "@epoch/contracts";
import type { TransientCoordination } from "./coordination.js";

const subscribeSchema = z.object({
  worldId: z.string().uuid(),
  playerId: z.string().trim().min(1).max(128),
});

export interface RealtimeNotifier {
  emitWorldUpdated(
    world: InitialWorld,
    events: readonly WorldEvent<InitialWorldEvent>[],
  ): void;
  close(): Promise<void>;
}

export function attachRealtimeServer(
  app: FastifyInstance,
  worldService: PersistedWorldService,
  coordination?: TransientCoordination,
): RealtimeNotifier {
  const io = new SocketIOServer(app.server, {
    cors: { origin: false },
  });

  io.on("connection", (socket) => {
    let subscribedWorldId: string | undefined;
    let subscribedPlayerId: string | undefined;

    socket.on("world:subscribe", async (rawPayload: unknown) => {
      try {
        const { worldId, playerId } = subscribeSchema.parse(rawPayload);
        const view = await worldService.getMemberWorldView(worldId, playerId);
        await socket.join(`world:${worldId}`);
        subscribedWorldId = worldId;
        subscribedPlayerId = playerId;
        if (coordination) {
          const presentPlayerIds = await coordination.markPresent(
            worldId,
            playerId,
          );
          io.to(`world:${worldId}`).emit("world:presence", {
            worldId,
            presentPlayerIds,
          });
        }
        socket.emit("world:snapshot", { view });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "subscription rejected";
        socket.emit("world:error", { message });
      }
    });

    socket.on("disconnect", async () => {
      if (coordination && subscribedWorldId && subscribedPlayerId) {
        try {
          const presentPlayerIds = await coordination.removePresent(
            subscribedWorldId,
            subscribedPlayerId,
          );
          io.to(`world:${subscribedWorldId}`).emit("world:presence", {
            worldId: subscribedWorldId,
            presentPlayerIds,
          });
        } catch {
          // Ignore transient coordination errors during server shutdown.
        }
      }
    });
  });

  return {
    emitWorldUpdated(world, events) {
      io.to(`world:${world.id}`).emit("world:updated", {
        worldId: world.id,
        tick: world.tick,
        revision: world.revision,
        date: world.date,
        events,
      });
    },
    async close() {
      await io.close();
    },
  };
}
