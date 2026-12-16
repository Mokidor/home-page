/**
 * workerd setup: apply D1 migrations from TEST_MIGRATIONS binding.
 * Migrations are read in Node by vitest.workerd.config.ts via readD1Migrations.
 */

import { applyD1Migrations, env } from "cloudflare:test";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
