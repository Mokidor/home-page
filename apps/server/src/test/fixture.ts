/**
 * Integration-test fixture: libsql memory DB + migrate + seed + createApp.
 * Reused by route-level API tests (design §9.2).
 *
 * Node-only modules (libsql, migrate) are allowed here — not in app.ts/routes.
 */

import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import type { Hono } from "hono";

import * as schema from "@beacon/db";
import type { DrizzleDB } from "@beacon/db";
import { migrate } from "@beacon/db/migrate";
import { seed } from "@beacon/db/seed";

import { createApp, type AppDeps, type AppEnv } from "../app";

export const DEFAULT_TEST_PEPPER = "test-auth-pepper-not-for-production";

export type TestAppContext = {
  app: Hono<AppEnv>;
  db: DrizzleDB;
  client: Client;
  authPepper: string;
  now: () => number;
  /** Close the underlying libsql client. */
  close: () => void;
};

export type CreateTestAppOptions = {
  authPepper?: string;
  now?: () => number;
  /** Skip seed (empty schema after migrate only). Default false. */
  skipSeed?: boolean;
};

/**
 * Build a fully wired app against an in-memory SQLite database.
 */
export async function createTestApp(
  opts: CreateTestAppOptions = {}
): Promise<TestAppContext> {
  const client = createClient({ url: "file::memory:" });
  const db = drizzle(client, { schema });

  await migrate(db);
  if (!opts.skipSeed) {
    await seed(db);
  }

  const authPepper = opts.authPepper ?? DEFAULT_TEST_PEPPER;
  const now = opts.now ?? (() => Date.now());
  const deps: AppDeps = { db, authPepper, now };
  const app = createApp(deps);

  return {
    app,
    db,
    client,
    authPepper,
    now,
    close: () => client.close(),
  };
}
