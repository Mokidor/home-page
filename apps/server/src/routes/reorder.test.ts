/**
 * Reorder route property tests — tasks 6.16 / 6.17.
 * Property 4 (batch atomicity), Property 5 (cross-parent FK).
 */

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { engines, groups, links, pages, POSITION_STEP } from "@beacon/db";

import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp, type TestAppContext } from "../test/fixture";

const NUM_RUNS = 100;
const HOST = "localhost";
const ORIGIN = `http://${HOST}`;

function writeHeaders(token: string) {
  return {
    Host: HOST,
    Origin: ORIGIN,
    "Content-Type": "application/json",
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
  };
}

async function withAdmin(fn: (ctx: TestAppContext, token: string) => Promise<void>) {
  const ctx = await createTestApp();
  try {
    const { token } = await createSession(ctx.db, ctx.now());
    await fn(ctx, token);
  } finally {
    ctx.close();
  }
}

describe("reorder routes", () => {
  it("rejects invalid body with 400 issues", async () => {
    await withAdmin(async (ctx, token) => {
      const res = await ctx.app.request(`http://${HOST}/api/reorder`, {
        method: "PATCH",
        headers: writeHeaders(token),
        body: JSON.stringify({ kind: "nope", items: [] }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { issues?: unknown[] };
      expect(Array.isArray(body.issues)).toBe(true);
      expect(body.issues!.length).toBeGreaterThan(0);
    });
  });

  // Feature: beacon-web-mvp, Property 4: 重排请求批量原子性
  it("Property 4: reorder updates all engine positions (incl. multi-chunk sizes)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 45 }),
        async (count) => {
          await withAdmin(async (ctx, token) => {
            // Seed already has 4 engines; pad to `count` total when needed.
            let rows = await ctx.db.select().from(engines);
            let i = 0;
            while (rows.length < count) {
              await ctx.db.batch([
                ctx.db.insert(engines).values({
                  name: `Extra${i}`,
                  urlTemplate: `https://example.com/${i}?q={q}`,
                  bang: `x${i}${count}`,
                  position: (rows.length + 1) * POSITION_STEP,
                  isDefault: 0,
                }),
              ]);
              i++;
              rows = await ctx.db.select().from(engines);
            }
            // Use first `count` engines.
            rows = rows.slice(0, count);
            const reversed = [...rows].reverse();
            const items = reversed.map((r, idx) => ({
              id: r.id,
              position: (idx + 1) * POSITION_STEP,
            }));

            const res = await ctx.app.request(`http://${HOST}/api/reorder`, {
              method: "PATCH",
              headers: writeHeaders(token),
              body: JSON.stringify({ kind: "engines", items }),
            });
            expect(res.status).toBe(200);
            const body = (await res.json()) as { updated: number };
            expect(body.updated).toBe(items.length);

            for (const item of items) {
              const [row] = await ctx.db
                .select()
                .from(engines)
                .where(eq(engines.id, item.id))
                .limit(1);
              expect(row?.position).toBe(item.position);
            }
          });
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 5: 跨父级移动同步外键
  it("Property 5: cross-parent parentId updates group pageId / link groupId", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 2 }),
        async (variant) => {
          await withAdmin(async (ctx, token) => {
            const now = ctx.now();
            // Two pages, two groups (one per page), one link under first group.
            await ctx.db.batch([
              ctx.db.insert(pages).values({
                slug: `p-a-${variant}-${now}`,
                name: "A",
                position: POSITION_STEP,
                isPrivate: 0,
                createdAt: now,
                updatedAt: now,
              }),
              ctx.db.insert(pages).values({
                slug: `p-b-${variant}-${now}`,
                name: "B",
                position: POSITION_STEP * 2,
                isPrivate: 0,
                createdAt: now,
                updatedAt: now,
              }),
            ]);
            const pageRows = await ctx.db.select().from(pages);
            const pageA = pageRows.find((p) => p.slug.startsWith("p-a-"))!;
            const pageB = pageRows.find((p) => p.slug.startsWith("p-b-"))!;

            await ctx.db.batch([
              ctx.db.insert(groups).values({
                pageId: pageA.id,
                name: "GA",
                position: POSITION_STEP,
                collapsed: 0,
                createdAt: now,
                updatedAt: now,
              }),
              ctx.db.insert(groups).values({
                pageId: pageB.id,
                name: "GB",
                position: POSITION_STEP,
                collapsed: 0,
                createdAt: now,
                updatedAt: now,
              }),
            ]);
            const groupRows = await ctx.db.select().from(groups);
            const groupA = groupRows.find((g) => g.pageId === pageA.id)!;
            const groupB = groupRows.find((g) => g.pageId === pageB.id)!;

            await ctx.db.batch([
              ctx.db.insert(links).values({
                groupId: groupA.id,
                title: "L1",
                url: "https://example.com/",
                position: POSITION_STEP,
                createdAt: now,
                updatedAt: now,
              }),
            ]);
            const [link] = await ctx.db.select().from(links).where(eq(links.groupId, groupA.id));

            // Move groupA to pageB.
            const moveGroup = await ctx.app.request(`http://${HOST}/api/reorder`, {
              method: "PATCH",
              headers: writeHeaders(token),
              body: JSON.stringify({
                kind: "groups",
                items: [
                  {
                    id: groupA.id,
                    position: POSITION_STEP * 3,
                    parentId: pageB.id,
                  },
                ],
              }),
            });
            expect(moveGroup.status).toBe(200);
            const [gAfter] = await ctx.db
              .select()
              .from(groups)
              .where(eq(groups.id, groupA.id));
            expect(gAfter!.pageId).toBe(pageB.id);
            expect(gAfter!.position).toBe(POSITION_STEP * 3);

            // Move link to groupB.
            const moveLink = await ctx.app.request(`http://${HOST}/api/reorder`, {
              method: "PATCH",
              headers: writeHeaders(token),
              body: JSON.stringify({
                kind: "links",
                items: [
                  {
                    id: link!.id,
                    position: POSITION_STEP * 2,
                    parentId: groupB.id,
                  },
                ],
              }),
            });
            expect(moveLink.status).toBe(200);
            const [lAfter] = await ctx.db
              .select()
              .from(links)
              .where(eq(links.id, link!.id));
            expect(lAfter!.groupId).toBe(groupB.id);
            expect(lAfter!.position).toBe(POSITION_STEP * 2);

            // parentId null/omit keeps current parent.
            const keep = await ctx.app.request(`http://${HOST}/api/reorder`, {
              method: "PATCH",
              headers: writeHeaders(token),
              body: JSON.stringify({
                kind: "links",
                items: [{ id: link!.id, position: POSITION_STEP * 5 }],
              }),
            });
            expect(keep.status).toBe(200);
            const [lKeep] = await ctx.db
              .select()
              .from(links)
              .where(eq(links.id, link!.id));
            expect(lKeep!.groupId).toBe(groupB.id);
            expect(lKeep!.position).toBe(POSITION_STEP * 5);
          });
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
