/**
 * Theme routes — custom-CSS revision history (admin only).
 *
 *   GET    /api/theme/css-revisions            list recent revisions
 *   POST   /api/theme/css-revisions            snapshot the current custom_css
 *   POST   /api/theme/css-revisions/:id/restore  roll settings back to one
 *
 * The `css_revisions` table shipped in M1 with no interface (design §4: the
 * table exists "仅为下一轮 CodeMirror 编辑器预留"). A live CSS editor needs it:
 * `#hp-user` is the highest-priority style node, so one bad rule can hide the
 * settings panel itself. `?safecss` is the emergency exit; these endpoints are
 * how the operator actually recovers a known-good stylesheet.
 *
 * All multi-statement writes go through `db.batch` (project iron rule — D1 has
 * no interactive transactions).
 */

import { asc, desc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import { cssRevisions, settings } from "@beacon/db";
import {
  CSS_REVISION_LIMIT,
  ErrorCode,
  cssPreview,
  revisionIdsToPrune,
} from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

const CUSTOM_CSS_KEY = "custom_css";
/** Mirrors settingsValueSchemas.custom_css. */
const MAX_CSS_BYTES = 65536;

type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

function asBatch(stmts: BatchItem<"sqlite">[]): SqliteBatch {
  if (stmts.length === 0) {
    throw new Error("batch requires at least one statement");
  }
  return stmts as SqliteBatch;
}

function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Current custom_css value (JSON-decoded), or "" when unset. */
async function readCustomCss(db: AppDeps["db"]): Promise<string> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.key, CUSTOM_CSS_KEY))
    .limit(1);
  const raw = rows[0]?.value;
  if (raw === undefined) return "";
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "string" ? parsed : "";
  } catch {
    return "";
  }
}

export function themeRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  const now = () => deps.now?.() ?? Date.now();

  /** GET /api/theme/css-revisions — newest first, previews only (no full CSS). */
  app.get("/css-revisions", requireAdmin, async (c) => {
    const rows = await db
      .select()
      .from(cssRevisions)
      .orderBy(desc(cssRevisions.createdAt), desc(cssRevisions.id))
      .limit(CSS_REVISION_LIMIT);

    return c.json(
      {
        revisions: rows.map((row) => ({
          id: row.id,
          createdAt: row.createdAt,
          preview: cssPreview(row.css),
          length: row.css.length,
        })),
      },
      200,
    );
  });

  /**
   * POST /api/theme/css-revisions — snapshot the CURRENT stored custom_css.
   *
   * Called by the editor immediately before it saves new CSS, so the history
   * always holds the last-known-good stylesheet. Snapshotting here (rather than
   * inside PUT /api/settings) keeps the settings route generic and means a
   * revision is only cut when the operator is actually editing CSS.
   */
  app.post("/css-revisions", requireAdmin, async (c) => {
    const css = await readCustomCss(db);

    // Nothing to preserve, and an empty history entry would be noise.
    if (css.length === 0) {
      return c.json({ ok: true, skipped: "empty" as const }, 200);
    }

    const existing = await db
      .select({ id: cssRevisions.id, createdAt: cssRevisions.createdAt })
      .from(cssRevisions)
      .orderBy(asc(cssRevisions.createdAt));

    // Skip when the newest revision already holds this exact CSS: repeated
    // saves of an unchanged stylesheet should not flood the history.
    const newest = await db
      .select({ css: cssRevisions.css })
      .from(cssRevisions)
      .orderBy(desc(cssRevisions.createdAt), desc(cssRevisions.id))
      .limit(1);
    if (newest[0]?.css === css) {
      return c.json({ ok: true, skipped: "unchanged" as const }, 200);
    }

    const stmts: BatchItem<"sqlite">[] = [
      db.insert(cssRevisions).values({ css, createdAt: now() }),
    ];

    // Prune oldest beyond the cap. `existing` excludes the row being inserted,
    // so keep one fewer to leave room for it.
    const prune = revisionIdsToPrune(existing, CSS_REVISION_LIMIT - 1);
    if (prune.length > 0) {
      stmts.push(db.delete(cssRevisions).where(inArray(cssRevisions.id, prune)));
    }

    await db.batch(asBatch(stmts));
    return c.json({ ok: true }, 201);
  });

  /**
   * POST /api/theme/css-revisions/:id/restore — write that revision back into
   * settings.custom_css. The CSS being replaced is snapshotted first, in the
   * same batch, so a restore is itself undoable.
   */
  app.post("/css-revisions/:id/restore", requireAdmin, async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const rows = await db
      .select()
      .from(cssRevisions)
      .where(eq(cssRevisions.id, id))
      .limit(1);
    const target = rows[0];
    if (!target) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    if (target.css.length > MAX_CSS_BYTES) {
      return c.json(
        { error: "CSS 过大", code: ErrorCode.VALIDATION_FAILED },
        400,
      );
    }

    const current = await readCustomCss(db);
    const stmts: BatchItem<"sqlite">[] = [];

    // Preserve what we are about to overwrite (unless it is already identical).
    if (current.length > 0 && current !== target.css) {
      stmts.push(
        db.insert(cssRevisions).values({ css: current, createdAt: now() }),
      );
    }

    stmts.push(
      db
        .insert(settings)
        .values({
          key: CUSTOM_CSS_KEY,
          value: JSON.stringify(target.css),
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: JSON.stringify(target.css) },
        }),
    );

    await db.batch(asBatch(stmts));
    return c.json({ ok: true, css: target.css }, 200);
  });

  return app;
}
