import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./packages/persistence/src/schema.ts",
  out: "./database/migrations",
  dbCredentials: {
    url:
      process.env.EPOCH_DATABASE_URL ??
      "postgresql://epoch:epoch_local_only@localhost:54329/epoch",
  },
  strict: true,
  verbose: true,
});
