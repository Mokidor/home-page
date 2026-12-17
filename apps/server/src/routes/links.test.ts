/**
 * Tasks 6.12–6.13 — links routes + properties 8, 14, 36.
 */

import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { eq } from "drizzle-orm";
import { groups, links, pages, POSITION_STEP } from "@beacon/db";
import { DEFAULT_GROUP_SPECS } from "@beacon/db/seed";
import {
  ErrorCode,
  linkResponseSchema,
  type Link,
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

/** First seeded group on the home page (DEFAULT_GROUP_SPECS[0], e.g. "Cloud"). */
async function defaultGroupId(
  ctx: Awaited<ReturnType<typeof createTestApp>>
): Promise<number> {
  const home = (
    await ctx.db.select().from(pages).where(eq(pages.slug, "home"))
  )[0]!;
  const rows = await ctx.db
    .select()
    .from(groups)
    .where(eq(groups.pageId, home.id));
  const first = rows.find((g) => g.name === DEFAULT_GROUP_SPECS[0]!.name)!;
  return first.id;
}

function httpUrlArbitrary(): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.constantFrom("http", "https"),
      fc.stringMatching(/^[a-z]{2,8}$/),
      fc.constantFrom("com", "org", "net", "io")
    )
    .map(([proto, label, tld]) => `${proto}://${label}.${tld}/path`);
}

describe("links routes", () => {
  it("POST creates link with next position; DELETE returns 204", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const groupId = await defaultGroupId(ctx);

      const res = await ctx.app.request("http://localhost/api/links", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          groupId,
          title: "GitHub",
          url: "https://github.com",
        }),
      });
      expect(res.status).toBe(201);
      const body = linkResponseSchema.parse(await res.json());
      expect(body.groupId).toBe(groupId);
      expect(body.title).toBe("GitHub");
      expect(body.url).toBe("https://github.com");
      expect(body.iconType).toBe("favicon");
      expect(body.size).toBe("1x");
      // Group already holds its seeded default cards at 1024, 2048, ...
      expect(body.position).toBe(
        POSITION_STEP * (DEFAULT_GROUP_SPECS[0]!.links.length + 1)
      );

      const del = await ctx.app.request(
        `http://localhost/api/links/${body.id}`,
        {
          method: "DELETE",
          headers: writeHeaders(token),
        }
      );
      expect(del.status).toBe(204);
      expect(
        await ctx.db.select().from(links).where(eq(links.id, body.id))
      ).toHaveLength(0);
    } finally {
      ctx.close();
    }
  });

  // Feature: beacon-web-mvp, Property 36: 父级外键前置校验顺序
  it("Property 36: missing groupId → PARENT_NOT_FOUND even with illegal other fields", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
        fc.anything(),
        fc.anything(),
        async (missingGroupId, badTitle, badUrl) => {
          const ctx = await createTestApp();
          try {
            const { token } = await createSession(ctx.db, ctx.now());
            const res = await ctx.app.request("http://localhost/api/links", {
              method: "POST",
              headers: writeHeaders(token),
              body: JSON.stringify({
                groupId: missingGroupId,
                title: badTitle,
                url: badUrl,
                size: "not-a-size",
                iconType: 123,
              }),
            });
            expect(res.status).toBe(400);
            const body = (await res.json()) as {
              code: string;
              error: string;
              issues?: unknown;
            };
            expect(body.code).toBe(ErrorCode.PARENT_NOT_FOUND);
            expect(body.error).toMatch(/父分组/);
            // parent check wins — no field-level issues array required
            expect(body.issues).toBeUndefined();
          } finally {
            ctx.close();
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 8: 写请求体 Schema 校验总相关性
  it("Property 8: invalid link body → 400 with non-empty issues; valid → accept", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.constant({ kind: "invalid" as const }),
          fc.record({
            kind: fc.constant("valid" as const),
            title: fc.string({ minLength: 1, maxLength: 30 }),
            url: httpUrlArbitrary(),
            size: fc.constantFrom("1x", "2x"),
            iconType: fc.constantFrom("favicon", "lucide", "custom"),
          })
        ),
        async (case_) => {
          const ctx = await createTestApp();
          try {
            const { token } = await createSession(ctx.db, ctx.now());
            const groupId = await defaultGroupId(ctx);

            if (case_.kind === "invalid") {
              const res = await ctx.app.request("http://localhost/api/links", {
                method: "POST",
                headers: writeHeaders(token),
                body: JSON.stringify({
                  groupId,
                  title: "",
                  url: "ftp://bad.example",
                  size: "3x",
                }),
              });
              expect(res.status).toBe(400);
              const body = (await res.json()) as {
                error: string;
                code: string;
                issues: Array<{ path: string; message: string }>;
              };
              expect(body.code).toBe(ErrorCode.VALIDATION_FAILED);
              expect(body.error).toBeTruthy();
              expect(Array.isArray(body.issues)).toBe(true);
              expect(body.issues.length).toBeGreaterThan(0);
              for (const issue of body.issues) {
                expect(issue).toEqual(
                  expect.objectContaining({
                    path: expect.any(String),
                    message: expect.any(String),
                  })
                );
              }
            } else {
              const res = await ctx.app.request("http://localhost/api/links", {
                method: "POST",
                headers: writeHeaders(token),
                body: JSON.stringify({
                  groupId,
                  title: case_.title,
                  url: case_.url,
                  size: case_.size,
                  iconType: case_.iconType,
                }),
              });
              expect(res.status).toBe(201);
              linkResponseSchema.parse(await res.json());
            }
          } finally {
            ctx.close();
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 14: 时间戳字段不变量
  it("Property 14: created_at/updated_at are ms integers near operation time", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 20 }),
        httpUrlArbitrary(),
        async (title, url) => {
          let t = 1_700_000_000_000;
          const ctx = await createTestApp({ now: () => t });
          try {
            const { token } = await createSession(ctx.db, t);
            const groupId = await defaultGroupId(ctx);

            const before = t;
            const res = await ctx.app.request("http://localhost/api/links", {
              method: "POST",
              headers: writeHeaders(token),
              body: JSON.stringify({ groupId, title, url }),
            });
            const after = t;
            expect(res.status).toBe(201);
            const created = linkResponseSchema.parse(await res.json()) as Link;

            expect(Number.isInteger(created.createdAt)).toBe(true);
            expect(Number.isInteger(created.updatedAt)).toBe(true);
            expect(created.createdAt).toBeGreaterThanOrEqual(before);
            expect(created.createdAt).toBeLessThanOrEqual(after);
            expect(created.updatedAt).toBe(created.createdAt);

            t += 50_000;
            const patchBefore = t;
            const patch = await ctx.app.request(
              `http://localhost/api/links/${created.id}`,
              {
                method: "PATCH",
                headers: writeHeaders(token),
                body: JSON.stringify({ title: `${title}-x` }),
              }
            );
            const patchAfter = t;
            expect(patch.status).toBe(200);
            const updated = linkResponseSchema.parse(await patch.json());
            expect(updated.createdAt).toBe(created.createdAt);
            expect(updated.updatedAt).toBeGreaterThanOrEqual(patchBefore);
            expect(updated.updatedAt).toBeLessThanOrEqual(patchAfter);
            expect(updated.updatedAt).toBeGreaterThan(created.updatedAt);
          } finally {
            ctx.close();
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("Property 35: missing link id → 404", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1_000_000, max: 2_000_000_000 }),
        async (missingId) => {
          const ctx = await createTestApp();
          try {
            const { token } = await createSession(ctx.db, ctx.now());
            for (const method of ["PATCH", "DELETE"] as const) {
              const res = await ctx.app.request(
                `http://localhost/api/links/${missingId}`,
                {
                  method,
                  headers: writeHeaders(token),
                  body:
                    method === "PATCH"
                      ? JSON.stringify({ title: "x" })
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

  it("PATCH supports partial field updates", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const groupId = await defaultGroupId(ctx);
      const create = await ctx.app.request("http://localhost/api/links", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          groupId,
          title: "A",
          url: "https://a.example",
          size: "1x",
        }),
      });
      const link = linkResponseSchema.parse(await create.json());

      const patch = await ctx.app.request(
        `http://localhost/api/links/${link.id}`,
        {
          method: "PATCH",
          headers: writeHeaders(token),
          body: JSON.stringify({
            title: "B",
            size: "2x",
            accent: "#ff00aa",
            description: "desc",
          }),
        }
      );
      expect(patch.status).toBe(200);
      const updated = linkResponseSchema.parse(await patch.json());
      expect(updated.title).toBe("B");
      expect(updated.size).toBe("2x");
      expect(updated.accent).toBe("#ff00aa");
      expect(updated.description).toBe("desc");
      expect(updated.url).toBe("https://a.example");
      expect(updated.groupId).toBe(groupId);
    } finally {
      ctx.close();
    }
  });

  it("persists optional link rarity across POST/PATCH and rejects unknown tiers", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const groupId = await defaultGroupId(ctx);

      const create = await ctx.app.request("http://localhost/api/links", {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          groupId,
          title: "Gacha",
          url: "https://gacha.example",
          rarity: "SSR",
        }),
      });
      expect(create.status).toBe(201);
      const created = linkResponseSchema.parse(await create.json());
      expect(created.rarity).toBe("SSR");

      const upgrade = await ctx.app.request(
        `http://localhost/api/links/${created.id}`,
        {
          method: "PATCH",
          headers: writeHeaders(token),
          body: JSON.stringify({ rarity: "UR" }),
        },
      );
      expect(upgrade.status).toBe(200);
      expect(linkResponseSchema.parse(await upgrade.json()).rarity).toBe("UR");

      const clear = await ctx.app.request(
        `http://localhost/api/links/${created.id}`,
        {
          method: "PATCH",
          headers: writeHeaders(token),
          body: JSON.stringify({ rarity: null }),
        },
      );
      expect(clear.status).toBe(200);
      expect(linkResponseSchema.parse(await clear.json()).rarity).toBeNull();

      const invalid = await ctx.app.request(
        `http://localhost/api/links/${created.id}`,
        {
          method: "PATCH",
          headers: writeHeaders(token),
          body: JSON.stringify({ rarity: "EX" }),
        },
      );
      expect(invalid.status).toBe(400);
    } finally {
      ctx.close();
    }
  });
});
