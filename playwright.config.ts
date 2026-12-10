import { defineConfig } from "@playwright/test";

const databaseUrl =
  process.env.EPOCH_DATABASE_URL ??
  "postgresql://epoch:epoch_local_only@localhost:54329/epoch";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:5173",
    headless: true,
  },
  webServer: [
    {
      command: "npx tsx apps/api/src/main.ts",
      url: "http://localhost:3001/health",
      reuseExistingServer: !process.env.CI,
      env: {
        ...process.env,
        EPOCH_DATABASE_URL: databaseUrl,
        PORT: "3001",
      },
    },
    {
      command: "npm run dev --workspace=@epoch/web -- --port 5173",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env.CI,
    },
  ],
});
