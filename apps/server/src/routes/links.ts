/**
 * Links CRUD — POST/PATCH/DELETE /api/links (tasks 6.12–6.13, design §4.2).
 * POST: groupId existence check runs before remaining field schema (Property 36).
 * Writes: requireAdmin -> read -> zod -> single db.batch (no db.transaction).
 */

import { eq } from "drizzle-orm";
import { Hono } from "hono";
import {
  groups,
  links,
  nextPosition,
  type DrizzleDB,
} from "@beacon/db";
import {
  createLinkSchema,
  ErrorCode,
  linkResponseSchema,
  updateLinkSchema,
  type Link,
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

function rowToLink(row: typeof links.$inferSelect): Link {
  return linkResponseSchema.parse({
    id: row.id,
    groupId: row.groupId,
    title: row.title,
    url: row.url,
    description: row.description,
    iconType: row.iconType,
    iconValue: row.iconValue,
    accent: row.accent,
    size: row.size,
    rarity: row.rarity,
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

async function findLinkById(db: DrizzleDB, id: number) {
  const rows = await db.select().from(links).where(eq(links.id, id)).limit(1);
  return rows[0] ?? null;
}

async function groupExists(db: DrizzleDB, groupId: number): Promise<boolean> {
  const rows = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  return rows.length > 0;
}

/**
 * Extract a candidate positive integer groupId from raw body for pre-schema
 * parent check (Property 36). Non-numeric / missing -> null (fall through to zod).
 */
function extractGroupId(body: unknown): number | null {
  if (body === null || typeof body !== "object") return null;
  const raw = (body as Record<string, unknown>).groupId;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) return null;
  return raw;
}

export function linksRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const now = () => deps.now?.() ?? Date.now();

  // POST /api/links — parent groupId check before full schema (Property 36)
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

    // Parent FK check first — before remaining field schema validation
    const candidateGroupId = extractGroupId(body);
    if (candidateGroupId !== null) {
      if (!(await groupExists(deps.db, candidateGroupId))) {
        return c.json(
          { error: "父分组不存在", code: ErrorCode.PARENT_NOT_FOUND },
          400
        );
      }
    }

    const parsed = createLinkSchema.safeParse(body);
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
    // Schema-valid groupId still double-checked (covers non-extractable edge cases)
    if (!(await groupExists(deps.db, input.groupId))) {
      return c.json(
        { error: "父分组不存在", code: ErrorCode.PARENT_NOT_FOUND },
        400
      );
    }

    const positionRows = await deps.db
      .select({ position: links.position })
      .from(links)
      .where(eq(links.groupId, input.groupId));
    const position = nextPosition(positionRows.map((r) => r.position));
    const ts = now();

    await deps.db.batch([
      deps.db.insert(links).values({
        groupId: input.groupId,
        title: input.title,
        url: input.url,
        description:
          input.description === undefined ? null : input.description,
        iconType: input.iconType ?? "favicon",
        iconValue: input.iconValue === undefined ? null : input.iconValue,
        accent: input.accent === undefined ? null : input.accent,
        size: input.size ?? "1x",
        rarity: input.rarity === undefined ? null : input.rarity,
        position,
        createdAt: ts,
        updatedAt: ts,
      }),
    ]);

    const createdRows = await deps.db
      .select()
      .from(links)
      .where(eq(links.groupId, input.groupId));
    const created =
      createdRows
        .filter((r) => r.position === position && r.title === input.title)
        .sort((a, b) => b.id - a.id)[0] ?? null;

    if (!created) {
      return c.json(
        { error: "服务器内部错误", code: ErrorCode.INTERNAL_ERROR },
        500
      );
    }
    return c.json(rowToLink(created), 201);
  });

  // PATCH /api/links/:id
  app.patch("/:id", requireAdmin, async (c) => {
    const id = parseIdParam(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const existing = await findLinkById(deps.db, id);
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

    const parsed = updateLinkSchema.safeParse(body);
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
    if (input.groupId !== undefined && !(await groupExists(deps.db, input.groupId))) {
      return c.json(
        { error: "父分组不存在", code: ErrorCode.PARENT_NOT_FOUND },
        400
      );
    }

    const patch: Partial<typeof links.$inferInsert> = {
      updatedAt: now(),
    };
    if (input.groupId !== undefined) patch.groupId = input.groupId;
    if (input.title !== undefined) patch.title = input.title;
    if (input.url !== undefined) patch.url = input.url;
    if (input.description !== undefined) patch.description = input.description;
    if (input.iconType !== undefined) patch.iconType = input.iconType;
    if (input.iconValue !== undefined) patch.iconValue = input.iconValue;
    if (input.accent !== undefined) patch.accent = input.accent;
    if (input.size !== undefined) patch.size = input.size;
    if (input.rarity !== undefined) patch.rarity = input.rarity;

    await deps.db.batch([
      deps.db.update(links).set(patch).where(eq(links.id, id)),
    ]);

    const updated = await findLinkById(deps.db, id);
    if (!updated) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }
    return c.json(rowToLink(updated), 200);
  });

  // DELETE /api/links/:id
  app.delete("/:id", requireAdmin, async (c) => {
    const id = parseIdParam(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const existing = await findLinkById(deps.db, id);
    if (!existing) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    await deps.db.batch([
      deps.db.delete(links).where(eq(links.id, id)),
    ]);

    return c.body(null, 204);
  });

  return app;
}
