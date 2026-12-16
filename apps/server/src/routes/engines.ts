/**
 * Engines routes — POST/PATCH/DELETE (design §4.2, R14).
 * All multi-statement writes use db.batch; never db.transaction.
 */

import { asc, eq, ne } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import { engines, nextPosition } from "@beacon/db";
import {
  ErrorCode,
  createEngineSchema,
  updateEngineSchema,
} from "@beacon/shared";
import type { z } from "zod";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

type EngineRow = typeof engines.$inferSelect;
type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

function toEngineResponse(row: EngineRow) {
  return {
    id: row.id,
    name: row.name,
    urlTemplate: row.urlTemplate,
    bang: row.bang,
    suggestKind: row.suggestKind as
      | "google"
      | "bing"
      | "baidu"
      | "none"
      | null,
    icon: row.icon,
    position: row.position,
    isDefault: row.isDefault === 1,
  };
}

function zodIssues(err: z.ZodError) {
  return err.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
}

function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function asBatch(stmts: BatchItem<"sqlite">[]): SqliteBatch {
  if (stmts.length === 0) {
    throw new Error("batch requires at least one statement");
  }
  return stmts as SqliteBatch;
}

export function enginesRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;

  /** POST /api/engines — create engine (201); bang conflict -> 409. */
  app.post("/", requireAdmin, async (c) => {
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

    const parsed = createEngineSchema.safeParse(body);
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

    const input = parsed.data;
    const bang = input.bang === undefined ? null : input.bang;

    if (bang !== null) {
      const conflict = await db
        .select({ id: engines.id })
        .from(engines)
        .where(eq(engines.bang, bang))
        .limit(1);
      if (conflict.length > 0) {
        return c.json(
          {
            error: `bang 冲突: ${bang}`,
            code: ErrorCode.BANG_CONFLICT,
          },
          409
        );
      }
    }

    const existing = await db
      .select({ position: engines.position })
      .from(engines);
    const position = nextPosition(existing.map((e) => e.position));
    const wantDefault = input.isDefault === true;

    const insertValues = {
      name: input.name,
      urlTemplate: input.urlTemplate,
      bang,
      suggestKind: input.suggestKind ?? null,
      icon: input.icon ?? null,
      position,
      isDefault: wantDefault ? 1 : 0,
    };

    const stmts: BatchItem<"sqlite">[] = [];
    if (wantDefault) {
      stmts.push(db.update(engines).set({ isDefault: 0 }));
    }
    stmts.push(db.insert(engines).values(insertValues).returning());

    const batchResult = await db.batch(asBatch(stmts));
    const insertedRows = (
      wantDefault ? batchResult[1] : batchResult[0]
    ) as EngineRow[];
    const row = insertedRows[0];
    if (!row) {
      return c.json(
        { error: "服务器内部错误", code: ErrorCode.INTERNAL_ERROR },
        500
      );
    }

    return c.json(toEngineResponse(row), 201);
  });

  /** PATCH /api/engines/:id — update; isDefault true clears others in one batch. */
  app.patch("/:id", requireAdmin, async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json(
        { error: "资源不存在", code: ErrorCode.NOT_FOUND },
        404
      );
    }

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

    const parsed = updateEngineSchema.safeParse(body);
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

    const existing = await db
      .select()
      .from(engines)
      .where(eq(engines.id, id))
      .limit(1);
    const current = existing[0];
    if (!current) {
      return c.json(
        { error: "资源不存在", code: ErrorCode.NOT_FOUND },
        404
      );
    }

    const input = parsed.data;

    if (input.bang !== undefined && input.bang !== null) {
      const conflict = await db
        .select({ id: engines.id })
        .from(engines)
        .where(eq(engines.bang, input.bang))
        .limit(1);
      if (conflict.length > 0 && conflict[0]!.id !== id) {
        return c.json(
          {
            error: `bang 冲突: ${input.bang}`,
            code: ErrorCode.BANG_CONFLICT,
          },
          409
        );
      }
    }

    const patch: Partial<EngineRow> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.urlTemplate !== undefined) patch.urlTemplate = input.urlTemplate;
    if (input.bang !== undefined) patch.bang = input.bang;
    if (input.suggestKind !== undefined) patch.suggestKind = input.suggestKind;
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.isDefault !== undefined) {
      patch.isDefault = input.isDefault ? 1 : 0;
    }

    const setDefaultTrue = input.isDefault === true;

    if (setDefaultTrue) {
      await db.batch(
        asBatch([
          db
            .update(engines)
            .set({ isDefault: 0 })
            .where(ne(engines.id, id)),
          db.update(engines).set(patch).where(eq(engines.id, id)),
        ])
      );
    } else {
      await db.batch(
        asBatch([db.update(engines).set(patch).where(eq(engines.id, id))])
      );
    }

    const [updated] = await db
      .select()
      .from(engines)
      .where(eq(engines.id, id))
      .limit(1);

    if (!updated) {
      return c.json(
        { error: "资源不存在", code: ErrorCode.NOT_FOUND },
        404
      );
    }

    return c.json(toEngineResponse(updated), 200);
  });

  /**
   * DELETE /api/engines/:id — 204.
   * Last engine -> 409 MIN_COUNT_VIOLATION.
   * Deleting default with others remaining -> promote min-position in same batch.
   */
  app.delete("/:id", requireAdmin, async (c) => {
    const id = parseId(c.req.param("id"));
    if (id === null) {
      return c.json(
        { error: "资源不存在", code: ErrorCode.NOT_FOUND },
        404
      );
    }

    const all = await db
      .select()
      .from(engines)
      .orderBy(asc(engines.position), asc(engines.id));
    const target = all.find((e) => e.id === id);
    if (!target) {
      return c.json(
        { error: "资源不存在", code: ErrorCode.NOT_FOUND },
        404
      );
    }

    if (all.length <= 1) {
      return c.json(
        {
          error: "至少保留一个搜索引擎",
          code: ErrorCode.MIN_COUNT_VIOLATION,
        },
        409
      );
    }

    const remaining = all.filter((e) => e.id !== id);
    const stmts: BatchItem<"sqlite">[] = [
      db.delete(engines).where(eq(engines.id, id)),
    ];

    if (target.isDefault === 1) {
      // Promote smallest position among remaining (already ordered by position,id).
      const promote = remaining[0]!;
      stmts.push(
        db
          .update(engines)
          .set({ isDefault: 1 })
          .where(eq(engines.id, promote.id))
      );
    }

    await db.batch(asBatch(stmts));
    return c.body(null, 204);
  });

  return app;
}
