import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

const packageDirectory = fileURLToPath(new URL("..", import.meta.url));
const repositoryDirectory = join(packageDirectory, "..", "..");
const migrationsDirectory = join(repositoryDirectory, "database", "migrations");
const connectionString =
  process.env.EPOCH_DATABASE_URL ??
  "postgresql://epoch:epoch_local_only@localhost:54329/epoch";

async function migrate(): Promise<void> {
  const pool = new Pool({ connectionString });
  try {
    await pool.query(
      "CREATE TABLE IF NOT EXISTS epoch_schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const applied = new Set(
      (
        await pool.query<{ name: string }>(
          "SELECT name FROM epoch_schema_migrations",
        )
      ).rows.map((row) => row.name),
    );
    const files = (await readdir(migrationsDirectory))
      .filter((file) => file.endsWith(".sql"))
      .sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(join(migrationsDirectory, file), "utf8");
      await pool.query("BEGIN");
      try {
        await pool.query(sql);
        await pool.query(
          "INSERT INTO epoch_schema_migrations (name) VALUES ($1)",
          [file],
        );
        await pool.query("COMMIT");
      } catch (error) {
        await pool.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await pool.end();
  }
}

migrate().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
