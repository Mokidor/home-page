/**
 * Task 18.x — workerd pool config (design §9.3).
 * Run: pnpm --filter @beacon/server run test:workerd
 * Isolated from default Node vitest suite (see vitest.config.ts exclude).
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  defineWorkersConfig,
  readD1Migrations,
} from "@cloudflare/vitest-pool-workers/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsPath = path.join(__dirname, "../../packages/db/migrations");

export default defineWorkersConfig(async () => {
  const migrations = await readD1Migrations(migrationsPath);

  return {
    test: {
      include: ["src/**/*.workerd.test.ts"],
      setupFiles: ["./src/test/apply-d1-migrations.ts"],
      // PBKDF2 setup in Workers can be slow; keep smoke timeouts generous.
      testTimeout: 60_000,
      hookTimeout: 60_000,
      poolOptions: {
        workers: {
          wrangler: { configPath: "./wrangler.workerd-test.jsonc" },
          miniflare: {
            bindings: {
              // Secret-style env used by worker.ts createApp.
              AUTH_PEPPER: "workerd-smoke-auth-pepper-not-for-production",
              // Applied in setupFiles via applyD1Migrations.
              TEST_MIGRATIONS: migrations,
            },
          },
        },
      },
    },
  };
});
