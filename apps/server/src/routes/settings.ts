/**
 * Settings routes — GET (public/guest whitelist) + PUT (admin, R16).
 * Values stored as JSON text in settings.value; writes via db.batch.
 */

import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import { settings } from "@beacon/db";
import {
  ErrorCode,
  GUEST_SETTINGS_KEY_SET,
  SERVER_SETTINGS_KEYS,
  SETTINGS_WRITABLE_KEY_SET,
  settingsPutSchema,
} from "@beacon/shared";
import type { z } from "zod";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

const SERVER_KEY_SET: ReadonlySet<string> = new Set(
  Object.values(SERVER_SETTINGS_KEYS)
);

type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

function zodIssues(err: z.ZodError) {
  return err.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
}

function asBatch(stmts: BatchItem<"sqlite">[]): SqliteBatch {
  if (stmts.length === 0) {
    throw new Error("batch requires at least one statement");
  }
  return stmts as SqliteBatch;
}

function parseSettingValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

/**
 * Load settings map (JSON-decoded), excluding server-only auth secrets.
 * When guestFilter is true, keep only the 7 whitelist keys.
 */
async function loadSettingsMap(
  db: AppDeps["db"],
  guestFilter: boolean
): Promise<Record<string, unknown>> {
  const rows = await db.select().from(settings);
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    if (SERVER_KEY_SET.has(row.key)) continue;
    if (guestFilter && !GUEST_SETTINGS_KEY_SET.has(row.key)) continue;
    out[row.key] = parseSettingValue(row.value);
  }
  return out;
}

export function settingsRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;

  /** GET /api/settings — admin full (non-secret); guest 7-key whitelist. */
  app.get("/", async (c) => {
    const session = c.get("session");
    const authenticated = session?.authenticated === true;
    const map = await loadSettingsMap(db, !authenticated);
    return c.json(map, 200);
  });

  /**
   * PUT /api/settings — admin only.
   * Unknown keys -> 400 UNKNOWN_SETTINGS_KEY + current settings (no writes).
   * Valid keys -> single db.batch upsert, return full map after write.
   */
  app.put("/", requireAdmin, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: "请求体无效",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Invalid JSON body" }],
        },
        400
      );
    }

    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return c.json(
        {
          error: "校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Body must be an object" }],
        },
        400
      );
    }

    const record = body as Record<string, unknown>;
    const keys = Object.keys(record);
    // schema_version and any non-writable keys are rejected (R1 read-only version).
    const unknownKeys = keys.filter((k) => !SETTINGS_WRITABLE_KEY_SET.has(k));

    if (unknownKeys.length > 0) {
      const current = await loadSettingsMap(db, false);
      return c.json(
        {
          error: `未知设置键: ${unknownKeys.join(", ")}`,
          code: ErrorCode.UNKNOWN_SETTINGS_KEY,
          unknownKeys,
          settings: current,
        },
        400
      );
    }

    const parsed = settingsPutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: zodIssues(parsed.error),
        },
        400
      );
    }

    const entries = Object.entries(parsed.data) as Array<[string, unknown]>;
    if (entries.length === 0) {
      return c.json(
        {
          error: "校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "At least one settings key is required" }],
        },
        400
      );
    }

    const stmts = entries.map(([key, value]) =>
      db
        .insert(settings)
        .values({ key, value: JSON.stringify(value) })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: JSON.stringify(value) },
        })
    );

    await db.batch(asBatch(stmts));

    const after = await loadSettingsMap(db, false);
    return c.json(after, 200);
  });

  return app;
}
