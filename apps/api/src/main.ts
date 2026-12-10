import { PersistedWorldService } from "@epoch/application";
import { createPersistence } from "@epoch/persistence";
import {
  InMemoryTransientCoordination,
  RedisTransientCoordination,
} from "./coordination.js";
import { createApiServer } from "./server.js";

const connectionString = process.env.EPOCH_DATABASE_URL;
if (!connectionString)
  throw new Error("EPOCH_DATABASE_URL environment variable is required");

const port = Number(process.env.PORT ?? 3001);
const persistence = createPersistence(connectionString);
const redisUrl = process.env.EPOCH_REDIS_URL;
const authSecret = process.env.EPOCH_AUTH_SECRET;
const coordination = redisUrl
  ? new RedisTransientCoordination(redisUrl)
  : new InMemoryTransientCoordination();

const server = createApiServer({
  worldService: new PersistedWorldService(persistence.worlds),
  coordination,
  ...(authSecret ? { authSecret } : {}),
  checkDatabase: async () => {
    try {
      await persistence.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  },
  logger: true,
});

const shutdown = async () => {
  await server.close();
  await persistence.close();
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

await server.listen({ port, host: "0.0.0.0" });
