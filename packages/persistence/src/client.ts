import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";
import { WorldRepository } from "./world-repository.js";

export interface PersistenceContext {
  readonly pool: Pool;
  readonly worlds: WorldRepository;
  close(): Promise<void>;
}

export function createPersistence(
  connectionString: string,
): PersistenceContext {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });
  return { pool, worlds: new WorldRepository(db), close: () => pool.end() };
}
