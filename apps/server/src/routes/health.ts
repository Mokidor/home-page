/**
 * GET /api/health — public liveness + schema version (R2.7).
 * Response: { status, schemaVersion }
 */

import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { settings } from "@beacon/db";

import type { AppDeps, AppEnv } from "../app";

const SCHEMA_VERSION_KEY = "schema_version";

/**
 * Read schema_version from settings KV (seeded as JSON number).
 * Falls back to 0 when missing/unparseable so health always returns 200 when DB is up.
 */
async function readSchemaVersion(db: AppDeps["db"]): Promise<number | string> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.key, SCHEMA_VERSION_KEY))
    .limit(1);
  const raw = rows[0]?.value;
  if (raw === undefined) return 0;
  try {
    return JSON.parse(raw) as number | string;
  } catch {
    return raw;
  }
}

export function healthRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const schemaVersion = await readSchemaVersion(deps.db);
    return c.json({ status: "ok", schemaVersion });
  });

  return app;
}
