/**
 * Tasks 6.9–6.11 — groups routes + properties 34 (partial), 12 (cascade).
 */

import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { eq } from "drizzle-orm";
import { groups, links, pages, POSITION_STEP } from "@beacon/db";
import { DEFAULT_GROUP_SPECS } from "@beacon/db/seed";
import {
  ErrorCode,
  groupResponseSchema,
  pageResponseSchema,
} from "@beacon/shared";

import { createSession } from "../lib/session";
import { createTestApp } from "../test/fixture";

const NUM_RUNS = 100;

function writeHeaders(token: string, host = "localhost") {
  return {
    "content-type": "application/json",
    cookie: `session=${token}`,
    host,
    origin: `http://${host}`,
  };
}

async function seedPageId(ctx: Awaited<ReturnType<typeof createTestApp>>) {
  const home = (
    await ctx.db.select().from(pages).where(eq(pages.slug, "home"))
  )[0];
  return home!.id;
}

describe("groups routes", () => {
  it("POST creates group under page with next position; missing page → PARENT_NOT_FOUND", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const pageId = await seedPageId(ctx);

      const ok = await ctx.app.request("http://localhost/api/groups", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ pageId, name: "Tools" }),
      });
      expect(ok.status).toBe(201);
      const body = groupResponseSchema.parse(await ok.json());
      expect(body.pageId).toBe(pageId);
      expect(body.name).toBe("Tools");
      expect(body.collapsed).toBe(false);
      // Seed puts DEFAULT_GROUP_SPECS.length groups on home at 1024, 2048, ...
      expect(body.position).toBe(
        POSITION_STEP * (DEFAULT_GROUP_SPECS.length + 1)
      );

      const bad = await ctx.app.request("http://localhost/api/groups", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ pageId: 9_999_999, name: "X" }),
      });
      expect(bad.status).toBe(400);
      expect((await bad.json() as { code: string }).code).toBe(
        ErrorCode.PARENT_NOT_FOUND
      );
    } finally {
      ctx.close();
    }
  });

  it("DELETE group cascades links in one batch", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const pageId = await seedPageId(ctx);

      const gRes = await ctx.app.request("http://localhost/api/groups", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ pageId, name: "DelMe" }),
      });
      const group = groupResponseSchema.parse(await gRes.json());

      const lRes = await ctx.app.request("http://localhost/api/links", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          groupId: group.id,
          title: "Link",
          url: "https://example.org/a",
        }),
      });
      expect(lRes.status).toBe(201);
      const link = (await lRes.json()) as { id: number };

      const batchSpy = vi.spyOn(ctx.db, "batch");
      const del = await ctx.app.request(
        `http://localhost/api/groups/${group.id}`,
        {
          method: "DELETE",
          headers: writeHeaders(token),
        }
      );
      expect(del.status).toBe(204);
      expect(batchSpy).toHaveBeenCalledTimes(1);

      expect(
        await ctx.db.select().from(groups).where(eq(groups.id, group.id))
      ).toHaveLength(0);
      expect(
        await ctx.db.select().from(links).where(eq(links.id, link.id))
      ).toHaveLength(0);
    } finally {
      ctx.close();
    }
  });

  // Feature: beacon-web-mvp, Property 34: 部分更新最小改动与持久化
  it("Property 34: PATCH only changes provided fields; updated_at increases", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          name: fc.option(fc.string({ minLength: 1, maxLength: 20 }), {
            nil: undefined,
          }),
          icon: fc.option(
            fc.constantFrom("Folder", "Star", "Home", null as string | null),
            { nil: undefined }
          ),
          collapsed: fc.option(fc.boolean(), { nil: undefined }),
        }).filter(
          (p) =>
            p.name !== undefined ||
            p.icon !== undefined ||
            p.collapsed !== undefined
        ),
        async (patchFields) => {
          let t = 1_700_000_000_000;
          const ctx = await createTestApp({ now: () => t });
          try {
            const { token } = await createSession(ctx.db, t);
            const pageId = await seedPageId(ctx);

            const create = await ctx.app.request("http://localhost/api/groups", {
              method: "POST",
              headers: writeHeaders(token),
              body: JSON.stringify({
                pageId,
                name: "Base",
                icon: "Box",
                collapsed: false,
              }),
            });
            const before = groupResponseSchema.parse(await create.json());

            t += 10_000;
            const body: Record<string, unknown> = {};
            if (patchFields.name !== undefined) body.name = patchFields.name;
            if (patchFields.icon !== undefined) body.icon = patchFields.icon;
            if (patchFields.collapsed !== undefined)
              body.collapsed = patchFields.collapsed;

            const patch = await ctx.app.request(
              `http://localhost/api/groups/${before.id}`,
              {
                method: "PATCH",
                headers: writeHeaders(token),
                body: JSON.stringify(body),
              }
            );
            expect(patch.status).toBe(200);
            const after = groupResponseSchema.parse(await patch.json());

            expect(after.id).toBe(before.id);
            expect(after.pageId).toBe(before.pageId);
            expect(after.position).toBe(before.position);
            expect(after.createdAt).toBe(before.createdAt);
            expect(after.updatedAt).toBeGreaterThan(before.updatedAt);

            expect(after.name).toBe(
              patchFields.name !== undefined ? patchFields.name : before.name
            );
            expect(after.icon).toBe(
              patchFields.icon !== undefined ? patchFields.icon : before.icon
            );
            expect(after.collapsed).toBe(
              patchFields.collapsed !== undefined
                ? patchFields.collapsed
                : before.collapsed
            );

            // re-read from DB for persistence
            const rows = await ctx.db
              .select()
              .from(groups)
              .where(eq(groups.id, before.id));
            expect(rows).toHaveLength(1);
            expect(rows[0]!.name).toBe(after.name);
            expect(rows[0]!.collapsed).toBe(after.collapsed ? 1 : 0);
          } finally {
            ctx.close();
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 12: 级联删除完整性
  it("Property 12: deleting page/group removes all descendants in one batch", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 3 }),
        async (groupCount, linksPerGroup) => {
          const ctx = await createTestApp();
          try {
            const { token } = await createSession(ctx.db, ctx.now());

            // dedicated page (keep seed home alive)
            const pRes = await ctx.app.request("http://localhost/api/pages", {
              method: "POST",
              headers: writeHeaders(token),
              body: JSON.stringify({
                name: "Tree",
                slug: `tree-${groupCount}-${linksPerGroup}-${Math.random().toString(36).slice(2, 8)}`,
              }),
            });
            expect(pRes.status).toBe(201);
            const page = pageResponseSchema.parse(await pRes.json());

            const groupIds: number[] = [];
            const linkIds: number[] = [];
            for (let i = 0; i < groupCount; i++) {
              const gRes = await ctx.app.request("http://localhost/api/groups", {
                method: "POST",
                headers: writeHeaders(token),
                body: JSON.stringify({ pageId: page.id, name: `G${i}` }),
              });
              expect(gRes.status).toBe(201);
              const g = groupResponseSchema.parse(await gRes.json());
              groupIds.push(g.id);
              for (let j = 0; j < linksPerGroup; j++) {
                const lRes = await ctx.app.request(
                  "http://localhost/api/links",
                  {
                    method: "POST",
                    headers: writeHeaders(token),
                    body: JSON.stringify({
                      groupId: g.id,
                      title: `L${i}-${j}`,
                      url: `https://example.com/${i}/${j}`,
                    }),
                  }
                );
                expect(lRes.status).toBe(201);
                linkIds.push(((await lRes.json()) as { id: number }).id);
              }
            }

            // Also test group-level cascade on a separate group
            if (groupIds.length > 0) {
              const victim = groupIds[0]!;
              const batchSpy = vi.spyOn(ctx.db, "batch");
              const delG = await ctx.app.request(
                `http://localhost/api/groups/${victim}`,
                {
                  method: "DELETE",
                  headers: writeHeaders(token),
                }
              );
              expect(delG.status).toBe(204);
              expect(batchSpy).toHaveBeenCalledTimes(1);
              batchSpy.mockRestore();

              expect(
                await ctx.db.select().from(groups).where(eq(groups.id, victim))
              ).toHaveLength(0);
              const victimLinks = await ctx.db
                .select()
                .from(links)
                .where(eq(links.groupId, victim));
              expect(victimLinks).toHaveLength(0);
            }

            // Page cascade for remaining tree
            const batchSpy = vi.spyOn(ctx.db, "batch");
            const delP = await ctx.app.request(
              `http://localhost/api/pages/${page.id}`,
              {
                method: "DELETE",
                headers: writeHeaders(token),
              }
            );
            expect(delP.status).toBe(204);
            expect(batchSpy).toHaveBeenCalledTimes(1);

            expect(
              await ctx.db.select().from(pages).where(eq(pages.id, page.id))
            ).toHaveLength(0);
            for (const gid of groupIds) {
              expect(
                await ctx.db.select().from(groups).where(eq(groups.id, gid))
              ).toHaveLength(0);
            }
            for (const lid of linkIds) {
              expect(
                await ctx.db.select().from(links).where(eq(links.id, lid))
              ).toHaveLength(0);
            }
          } finally {
            ctx.close();
          }
        }
      ),
      { numRuns: NUM_RUNS } // tree setup is heavier, but spec mandates >= 100 runs
    );
  });

  it("Property 35: missing group id → 404", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
        async (missingId) => {
          const ctx = await createTestApp();
          try {
            const { token } = await createSession(ctx.db, ctx.now());
            for (const method of ["PATCH", "DELETE"] as const) {
              const res = await ctx.app.request(
                `http://localhost/api/groups/${missingId}`,
                {
                  method,
                  headers: writeHeaders(token),
                  body:
                    method === "PATCH"
                      ? JSON.stringify({ name: "x" })
                      : undefined,
                }
              );
              expect(res.status).toBe(404);
              expect((await res.json() as { code: string }).code).toBe(
                ErrorCode.NOT_FOUND
              );
            }
          } finally {
            ctx.close();
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
