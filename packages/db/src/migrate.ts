import path from "node:path";
import { fileURLToPath } from "node:url";

import { sql } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate as drizzleMigrate } from "drizzle-orm/libsql/migrator";

import * as schema from "./schema";

const migrationsFolder = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../migrations"
);

/**
 * Programmatic migration entry for Node/Docker only.
 * Worker/CF must never import this module (wrangler d1 migrations apply instead).
 */
export async function migrate(
  db: LibSQLDatabase<typeof schema>
): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys = ON`);
  await drizzleMigrate(db, { migrationsFolder });
}
