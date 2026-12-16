/**
 * Groups CRUD — POST/PATCH/DELETE /api/groups (tasks 6.9–6.11, design §4.2).
 * Writes: requireAdmin -> read -> zod -> single db.batch (no db.transaction).
 */

import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { BatchItem } from "drizzle-orm/batch";
import {
  groups,
  links,
  nextPosition,
  pages,
  type DrizzleDB,
} from "@beacon/db";
import {
  createGroupSchema,
  ErrorCode,
  groupResponseSchema,
  updateGroupSchema,
  type Group,
} from "@beacon/shared";
import type { ZodIssue } from "zod";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

function issuesFromZod(zodIssues: ZodIssue[]) {
  return zodIssues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
}

function parseIdParam(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) return null;
  return id;
}

function rowToGroup(row: typeof groups.$inferSelect): Group {
  return groupResponseSchema.parse({
    id: row.id,
    pageId: row.pageId,
    name: row.name,
    icon: row.icon,
    position: row.position,
    collapsed: row.collapsed === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

async function findGroupById(db: DrizzleDB, id: number) {
  const rows = await db.select().from(groups).where(eq(groups.id, id)).limit(1);
  return rows[0] ?? null;
}

async function pageExists(db: DrizzleDB, pageId: number): Promise<boolean> {
  const rows = await db
    .select({ id: pages.id })
    .from(pages)
    .where(eq(pages.id, pageId))
    .limit(1);
  return rows.length > 0;
}

export function groupsRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const now = () => deps.now?.() ?? Date.now();

  // POST /api/groups
  app.post("/", requireAdmin, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Invalid JSON body" }],
        },
        400
      );
    }

    const parsed = createGroupSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: issuesFromZod(parsed.error.issues),
        },
        400
      );
    }

    const input = parsed.data;
    if (!(await pageExists(deps.db, input.pageId))) {
      return c.json(
        { error: "父页面不存在", code: ErrorCode.PARENT_NOT_FOUND },
        400
      );
    }

    const positionRows = await deps.db
      .select({ position: groups.position })
      .from(groups)
      .where(eq(groups.pageId, input.pageId));
    const position = nextPosition(positionRows.map((r) => r.position));
    const ts = now();
    const collapsed = input.collapsed === true ? 1 : 0;

    await deps.db.batch([
      deps.db.insert(groups).values({
        pageId: input.pageId,
        name: input.name,
        icon: input.icon === undefined ? null : input.icon,
        position,
        collapsed,
        createdAt: ts,
        updatedAt: ts,
      }),
    ]);

    // Re-select by pageId + name + position (stable after insert)
    const createdRows = await deps.db
      .select()
      .from(groups)
      .where(eq(groups.pageId, input.pageId));
    const created =
      createdRows
        .filter((r) => r.position === position && r.name === input.name)
        .sort((a, b) => b.id - a.id)[0] ?? null;

    if (!created) {
      return c.json(
        { error: "服务器内部错误", code: ErrorCode.INTERNAL_ERROR },
        500
      );
    }
    return c.json(rowToGroup(created), 201);
  });

  // PATCH /api/groups/:id
  app.patch("/:id", requireAdmin, async (c) => {
    const id = parseIdParam(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const existing = await findGroupById(deps.db, id);
    if (!existing) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Invalid JSON body" }],
        },
        400
      );
    }

    const parsed = updateGroupSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: issuesFromZod(parsed.error.issues),
        },
        400
      );
    }

    const input = parsed.data;
    if (input.pageId !== undefined && !(await pageExists(deps.db, input.pageId))) {
      return c.json(
        { error: "父页面不存在", code: ErrorCode.PARENT_NOT_FOUND },
        400
      );
    }

    const patch: Partial<typeof groups.$inferInsert> = {
      updatedAt: now(),
    };
    if (input.pageId !== undefined) patch.pageId = input.pageId;
    if (input.name !== undefined) patch.name = input.name;
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.collapsed !== undefined) patch.collapsed = input.collapsed ? 1 : 0;

    await deps.db.batch([
      deps.db.update(groups).set(patch).where(eq(groups.id, id)),
    ]);

    const updated = await findGroupById(deps.db, id);
    if (!updated) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }
    return c.json(rowToGroup(updated), 200);
  });

  // DELETE /api/groups/:id — cascade links in one batch
  app.delete("/:id", requireAdmin, async (c) => {
    const id = parseIdParam(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const existing = await findGroupById(deps.db, id);
    if (!existing) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const stmts: BatchItem<"sqlite">[] = [
      deps.db.delete(links).where(eq(links.groupId, id)),
      deps.db.delete(groups).where(eq(groups.id, id)),
    ];

    await deps.db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);

    return c.body(null, 204);
  });

  return app;
}
