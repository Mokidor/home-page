/**
 * Tasks 6.7–6.8 — pages routes + properties 13 (slug), 33, 35 (page part).
 */

import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { eq } from "drizzle-orm";
import { groups, links, MAX_BOUND_PARAMS, pages, POSITION_STEP } from "@beacon/db";
import { ErrorCode, pageResponseSchema } from "@beacon/shared";

import { createSession } from "../lib/session";
import { createTestApp } from "../test/fixture";
import { generateSlugFromName } from "./pages";

const NUM_RUNS = 100;

function writeHeaders(token: string, host = "localhost") {
  return {
    "content-type": "application/json",
    cookie: `session=${token}`,
    host,
    origin: `http://${host}`,
  };
}

describe("pages routes", () => {
  it("keeps the reserved import prefix out of created and renamed page slugs", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const headers = writeHeaders(token);
      for (const method of ["POST", "PATCH"]) {
        const path = method === "POST" ? "pages" : "pages/1";
        const res = await ctx.app.request(`http://localhost/api/${path}`, {
          method, headers,
          body: JSON.stringify({ name: "Work", slug: "tmp-import-work" }),
        });
        expect(res.status).toBe(400);
      }
      const res = await ctx.app.request("http://localhost/api/pages", {
        method: "POST", headers,
        body: JSON.stringify({ name: "Tmp Import Work" }),
      });
      expect(res.status).toBe(201);
      const page = pageResponseSchema.parse(await res.json());
      expect(page.slug).not.toMatch(/^tmp-import-/);
    } finally {
      ctx.close();
    }
  });

  it("does not count leftover staging rows toward the last page", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      await ctx.db.insert(pages).values({
        slug: "tmp-import-abc-1", name: "Staged", createdAt: ctx.now(), updatedAt: ctx.now(),
      });
      const res = await ctx.app.request("http://localhost/api/pages/1", {
        method: "DELETE", headers: writeHeaders(token),
      });
      expect(res.status).toBe(409);
      expect(await ctx.db.select().from(groups)).toHaveLength(2);
      expect(await ctx.db.select().from(links)).toHaveLength(8);
    } finally {
      ctx.close();
    }
  });

  it("deletes a page with over 100 groups within the SQL parameter limit", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      await ctx.db.insert(pages).values({
        slug: "other", name: "Other", createdAt: ctx.now(), updatedAt: ctx.now(),
      });
      await ctx.db.insert(groups).values(Array.from({ length: 101 }, (_, i) => ({
        pageId: 1, name: `G${i}`, createdAt: ctx.now(), updatedAt: ctx.now(),
      })));
      const batch = vi.spyOn(ctx.db, "batch");
      const res = await ctx.app.request("http://localhost/api/pages/1", {
        method: "DELETE", headers: writeHeaders(token),
      });
      expect(res.status).toBe(204);
      expect(batch).toHaveBeenCalledTimes(1);
      for (const stmt of batch.mock.calls[0]![0]) {
        const { params } = (stmt as unknown as { toSQL(): { params: unknown[] } }).toSQL();
        expect(params.length).toBeLessThanOrEqual(MAX_BOUND_PARAMS);
      }
      expect(await ctx.db.select().from(groups)).toHaveLength(0);
      expect(await ctx.db.select().from(links)).toHaveLength(0);
    } finally {
      ctx.close();
    }
  });

  it("POST creates page with next position, optional slug, isPrivate", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const res = await ctx.app.request("http://localhost/api/pages", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          name: "Work",
          slug: "work",
          isPrivate: true,
        }),
      });
      expect(res.status).toBe(201);
      const body = pageResponseSchema.parse(await res.json());
      expect(body.slug).toBe("work");
      expect(body.name).toBe("Work");
      expect(body.isPrivate).toBe(true);
      expect(body.position).toBe(POSITION_STEP * 2); // seed home = 1024
      expect(body.createdAt).toBeTypeOf("number");
      expect(body.updatedAt).toBe(body.createdAt);
    } finally {
      ctx.close();
    }
  });

  it("POST without slug generates from name; guest gets 401", async () => {
    const ctx = await createTestApp();
    try {
      const guest = await ctx.app.request("http://localhost/api/pages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost",
          origin: "http://localhost",
        },
        body: JSON.stringify({ name: "Hello World" }),
      });
      expect(guest.status).toBe(401);
      expect((await guest.json() as { code: string }).code).toBe(
        ErrorCode.UNAUTHORIZED
      );

      const { token } = await createSession(ctx.db, ctx.now());
      const res = await ctx.app.request("http://localhost/api/pages", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ name: "Hello World" }),
      });
      expect(res.status).toBe(201);
      const body = pageResponseSchema.parse(await res.json());
      expect(body.slug).toBe("hello-world");
    } finally {
      ctx.close();
    }
  });

  it("PATCH updates only provided fields and bumps updated_at", async () => {
    let t = 1_700_000_000_000;
    const ctx = await createTestApp({ now: () => t });
    try {
      const { token } = await createSession(ctx.db, t);
      const create = await ctx.app.request("http://localhost/api/pages", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ name: "A", slug: "a-page", isPrivate: false }),
      });
      const created = pageResponseSchema.parse(await create.json());

      t += 5_000;
      const patch = await ctx.app.request(
        `http://localhost/api/pages/${created.id}`,
        {
          method: "PATCH",
          headers: writeHeaders(token),
          body: JSON.stringify({ name: "B", isPrivate: true }),
        }
      );
      expect(patch.status).toBe(200);
      const updated = pageResponseSchema.parse(await patch.json());
      expect(updated.name).toBe("B");
      expect(updated.isPrivate).toBe(true);
      expect(updated.slug).toBe("a-page");
      expect(updated.updatedAt).toBeGreaterThan(created.updatedAt);
    } finally {
      ctx.close();
    }
  });

  it("DELETE cascades groups/links in one batch; last page → 409", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());

      // Create second page so we can delete one
      const create = await ctx.app.request("http://localhost/api/pages", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ name: "Extra", slug: "extra" }),
      });
      const page = pageResponseSchema.parse(await create.json());

      const gRes = await ctx.app.request("http://localhost/api/groups", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({ pageId: page.id, name: "G1" }),
      });
      expect(gRes.status).toBe(201);
      const group = (await gRes.json()) as { id: number };

      const lRes = await ctx.app.request("http://localhost/api/links", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          groupId: group.id,
          title: "L1",
          url: "https://example.com",
        }),
      });
      expect(lRes.status).toBe(201);
      const link = (await lRes.json()) as { id: number };

      const batchSpy = vi.spyOn(ctx.db, "batch");
      const del = await ctx.app.request(
        `http://localhost/api/pages/${page.id}`,
        {
          method: "DELETE",
          headers: writeHeaders(token),
        }
      );
      expect(del.status).toBe(204);
      expect(batchSpy).toHaveBeenCalledTimes(1);

      const gLeft = await ctx.db
        .select()
        .from(groups)
        .where(eq(groups.id, group.id));
      const lLeft = await ctx.db
        .select()
        .from(links)
        .where(eq(links.id, link.id));
      const pLeft = await ctx.db
        .select()
        .from(pages)
        .where(eq(pages.id, page.id));
      expect(gLeft).toHaveLength(0);
      expect(lLeft).toHaveLength(0);
      expect(pLeft).toHaveLength(0);

      // Only home remains — cannot delete last
      const home = (
        await ctx.db.select().from(pages).where(eq(pages.slug, "home"))
      )[0]!;
      const last = await ctx.app.request(
        `http://localhost/api/pages/${home.id}`,
        {
          method: "DELETE",
          headers: writeHeaders(token),
        }
      );
      expect(last.status).toBe(409);
      expect((await last.json() as { code: string }).code).toBe(
        ErrorCode.MIN_COUNT_VIOLATION
      );
    } finally {
      ctx.close();
    }
  });

  // Feature: beacon-web-mvp, Property 13: 唯一约束一致性(slug 部分)
  it(
    "Property 13: duplicate slug on create/update → 409 SLUG_CONFLICT",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc
            .array(fc.stringMatching(/^[a-z0-9]{1,6}$/), {
              minLength: 1,
              maxLength: 3,
            })
            .map((parts) => parts.join("-")),
          async (slug) => {
            const ctx = await createTestApp();
            try {
              const { token } = await createSession(ctx.db, ctx.now());
              // avoid seed "home" collision
              const s = slug === "home" ? "home-x" : slug;
              const first = await ctx.app.request("http://localhost/api/pages", {
                method: "POST",
                headers: writeHeaders(token),
                body: JSON.stringify({ name: "N1", slug: s }),
              });
              expect(first.status).toBe(201);

              const second = await ctx.app.request(
                "http://localhost/api/pages",
                {
                  method: "POST",
                  headers: writeHeaders(token),
                  body: JSON.stringify({ name: "N2", slug: s }),
                }
              );
              expect(second.status).toBe(409);
              expect((await second.json() as { code: string }).code).toBe(
                ErrorCode.SLUG_CONFLICT
              );

              const other = await ctx.app.request(
                "http://localhost/api/pages",
                {
                  method: "POST",
                  headers: writeHeaders(token),
                  body: JSON.stringify({ name: "N3", slug: `${s}-other` }),
                }
              );
              expect(other.status).toBe(201);
              const otherPage = pageResponseSchema.parse(await other.json());
              const patch = await ctx.app.request(
                `http://localhost/api/pages/${otherPage.id}`,
                {
                  method: "PATCH",
                  headers: writeHeaders(token),
                  body: JSON.stringify({ slug: s }),
                }
              );
              expect(patch.status).toBe(409);
              expect((await patch.json() as { code: string }).code).toBe(
                ErrorCode.SLUG_CONFLICT
              );
            } finally {
              ctx.close();
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    },
    60_000
  );

  // Feature: beacon-web-mvp, Property 33: slug 生成格式
  it(
    "Property 33: generated slug is only [a-z0-9-] for any name",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 40 }),
          async (name) => {
            const gen = generateSlugFromName(name);
            expect(gen).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

            const ctx = await createTestApp();
            try {
              const { token } = await createSession(ctx.db, ctx.now());
              const res = await ctx.app.request("http://localhost/api/pages", {
                method: "POST",
                headers: writeHeaders(token),
                body: JSON.stringify({ name }),
              });
              // may 201 or 409 (slug collision with home / previous)
              if (res.status === 201) {
                const body = pageResponseSchema.parse(await res.json());
                expect(body.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
                expect(body.slug).toBe(gen);
              } else {
                expect(res.status).toBe(409);
              }
            } finally {
              ctx.close();
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    },
    60_000
  );

  // Feature: beacon-web-mvp, Property 35: 404 一致性 (page)
  it(
    "Property 35: missing page id → 404 for PATCH/DELETE",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
          fc.constantFrom("PATCH", "DELETE") as fc.Arbitrary<
            "PATCH" | "DELETE"
          >,
          async (missingId, method) => {
            const ctx = await createTestApp();
            try {
              const { token } = await createSession(ctx.db, ctx.now());
              const res = await ctx.app.request(
                `http://localhost/api/pages/${missingId}`,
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
              const body = (await res.json()) as {
                error: string;
                code: string;
              };
              expect(body.error).toBeTruthy();
              expect(body.code).toBe(ErrorCode.NOT_FOUND);
            } finally {
              ctx.close();
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    },
    60_000
  );
});
