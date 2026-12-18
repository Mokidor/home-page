/**
 * Pages CRUD — POST/PATCH/DELETE /api/pages (tasks 6.7–6.8, design §4.2).
 * Writes: requireAdmin -> read -> zod -> single db.batch (no db.transaction).
 */

import { and, eq, exists, ne, notLike } from "drizzle-orm";
import { Hono } from "hono";
import {
  nextPosition,
  pages,
  type DrizzleDB,
} from "@beacon/db";
import {
  createPageSchema,
  ErrorCode,
  generateSlugFromName,
  pageResponseSchema,
  TMP_IMPORT_SLUG_PREFIX,
  VAULT_PAGE_SLUG,
  updatePageSchema,
  type Page,
} from "@beacon/shared";
import type { ZodIssue } from "zod";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

export { generateSlugFromName };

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

function rowToPage(row: typeof pages.$inferSelect): Page {
  return pageResponseSchema.parse({
    id: row.id,
    slug: row.slug,
    name: row.name,
    icon: row.icon,
    position: row.position,
    isPrivate: row.isPrivate === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

async function findPageById(db: DrizzleDB, id: number) {
  const rows = await db.select().from(pages).where(eq(pages.id, id)).limit(1);
  return rows[0] ?? null;
}

async function findPageBySlug(db: DrizzleDB, slug: string) {
  const rows = await db
    .select()
    .from(pages)
    .where(eq(pages.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

export function pagesRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const now = () => deps.now?.() ?? Date.now();

  // POST /api/pages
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

    const parsed = createPageSchema.safeParse(body);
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
    const slug = input.slug ?? generateSlugFromName(input.name);

    const conflict = await findPageBySlug(deps.db, slug);
    if (conflict) {
      return c.json(
        { error: "slug 已存在", code: ErrorCode.SLUG_CONFLICT },
        409
      );
    }

    const positionRows = await deps.db
      .select({ position: pages.position })
      .from(pages);
    const position = nextPosition(positionRows.map((r) => r.position));
    const ts = now();
    const isPrivate = input.isPrivate === true ? 1 : 0;

    await deps.db.batch([
      deps.db.insert(pages).values({
        slug,
        name: input.name,
        icon: input.icon === undefined ? null : input.icon,
        position,
        isPrivate,
        createdAt: ts,
        updatedAt: ts,
      }),
    ]);

    const created = await findPageBySlug(deps.db, slug);
    if (!created) {
      return c.json(
        { error: "服务器内部错误", code: ErrorCode.INTERNAL_ERROR },
        500
      );
    }
    return c.json(rowToPage(created), 201);
  });

  // PATCH /api/pages/:id
  app.patch("/:id", requireAdmin, async (c) => {
    const id = parseIdParam(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    const existing = await findPageById(deps.db, id);
    if (!existing || existing.slug === VAULT_PAGE_SLUG) {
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

    const parsed = updatePageSchema.safeParse(body);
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
    if (input.slug !== undefined) {
      const conflict = await findPageBySlug(deps.db, input.slug);
      if (conflict && conflict.id !== id) {
        return c.json(
          { error: "slug 已存在", code: ErrorCode.SLUG_CONFLICT },
          409
        );
      }
    }

    const patch: Partial<typeof pages.$inferInsert> = {
      updatedAt: now(),
    };
    if (input.name !== undefined) patch.name = input.name;
    if (input.slug !== undefined) patch.slug = input.slug;
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.isPrivate !== undefined) patch.isPrivate = input.isPrivate ? 1 : 0;

    await deps.db.batch([
      deps.db.update(pages).set(patch).where(eq(pages.id, id)),
    ]);

    const updated = await findPageById(deps.db, id);
    if (!updated) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }
    return c.json(rowToPage(updated), 200);
  });

  // DELETE /api/pages/:id — cascade groups+links in one batch; min 1 page
  app.delete("/:id", requireAdmin, async (c) => {
    const id = parseIdParam(c.req.param("id"));
    if (id === null) {
      return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
    }

    // Check the last-page invariant at write time. Both FK edges have
    // ON DELETE CASCADE, so the statement stays constant-size for large pages.
    const otherPage = deps.db.select({ id: pages.id }).from(pages).where(
      and(
        ne(pages.id, id),
        notLike(pages.slug, `${TMP_IMPORT_SLUG_PREFIX}%`),
        ne(pages.slug, VAULT_PAGE_SLUG),
      )
    );
    const [deleted] = await deps.db.batch([
      deps.db.delete(pages)
        .where(
          and(
            eq(pages.id, id),
            ne(pages.slug, VAULT_PAGE_SLUG),
            exists(otherPage),
          )
        )
        .returning({ id: pages.id }),
    ]);
    if (!deleted.length) {
      const target = await findPageById(deps.db, id);
      if (!target || target.slug === VAULT_PAGE_SLUG) {
        return c.json({ error: "资源不存在", code: ErrorCode.NOT_FOUND }, 404);
      }
      return c.json(
        {
          error: "至少保留一个页面",
          code: ErrorCode.MIN_COUNT_VIOLATION,
        },
        409
      );
    }

    return c.body(null, 204);
  });

  return app;
}
