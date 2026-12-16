/**
 * Reorder routes — PATCH /api/reorder (design §4.1, R15).
 * Uses chunkByParamLimit (100 params) + db.batch per chunk; never db.transaction.
 */

import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import {
  chunkByParamLimit,
  engines,
  groups,
  links,
  pages,
} from "@beacon/db";
import {
  ErrorCode,
  reorderRequestSchema,
  type ReorderItem,
  type ReorderKind,
} from "@beacon/shared";
import type { z } from "zod";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

/** Bound params per item: position + optional parent FK + id (design §4.1 uses 3). */
const PARAMS_PER_ITEM = 3;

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

/**
 * Build a single UPDATE for one reorder item.
 * When parentId is a positive number and differs from current, also set the FK.
 */
function buildUpdate(
  db: AppDeps["db"],
  kind: ReorderKind,
  item: ReorderItem,
  currentParentId: number | null
) {
  const { id, position, parentId } = item;
  const shouldMoveParent =
    parentId !== undefined &&
    parentId !== null &&
    parentId !== currentParentId;

  switch (kind) {
    case "pages":
      return db
        .update(pages)
        .set({ position })
        .where(eq(pages.id, id));
    case "engines":
      return db
        .update(engines)
        .set({ position })
        .where(eq(engines.id, id));
    case "groups":
      if (shouldMoveParent) {
        return db
          .update(groups)
          .set({ position, pageId: parentId! })
          .where(eq(groups.id, id));
      }
      return db
        .update(groups)
        .set({ position })
        .where(eq(groups.id, id));
    case "links":
      if (shouldMoveParent) {
        return db
          .update(links)
          .set({ position, groupId: parentId! })
          .where(eq(links.id, id));
      }
      return db
        .update(links)
        .set({ position })
        .where(eq(links.id, id));
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

async function loadCurrentParents(
  db: AppDeps["db"],
  kind: ReorderKind,
  ids: number[]
): Promise<Map<number, number | null>> {
  const map = new Map<number, number | null>();
  if (ids.length === 0) return map;

  if (kind === "pages" || kind === "engines") {
    for (const id of ids) map.set(id, null);
    return map;
  }

  if (kind === "groups") {
    const rows = await db.select({ id: groups.id, pageId: groups.pageId }).from(groups);
    for (const r of rows) {
      if (ids.includes(r.id)) map.set(r.id, r.pageId);
    }
    return map;
  }

  // links
  const rows = await db
    .select({ id: links.id, groupId: links.groupId })
    .from(links);
  for (const r of rows) {
    if (ids.includes(r.id)) map.set(r.id, r.groupId);
  }
  return map;
}

export function reorderRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;

  app.patch("/", requireAdmin, async (c) => {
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

    const parsed = reorderRequestSchema.safeParse(body);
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

    const { kind, items } = parsed.data;
    const parents = await loadCurrentParents(
      db,
      kind,
      items.map((i) => i.id)
    );

    const chunks = chunkByParamLimit(items, PARAMS_PER_ITEM, 100);
    for (const chunk of chunks) {
      const stmts = chunk.map((item) =>
        buildUpdate(db, kind, item, parents.get(item.id) ?? null)
      );
      await db.batch(asBatch(stmts));
    }

    return c.json({ updated: items.length }, 200);
  });

  return app;
}
