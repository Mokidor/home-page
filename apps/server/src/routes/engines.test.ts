/**
 * Engines route property tests — tasks 6.14 / 6.15.
 * Property 13 (bang), Property 37 (default uniqueness).
 */

import { asc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { engines } from "@beacon/db";
import { ErrorCode } from "@beacon/shared";

import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp, type TestAppContext } from "../test/fixture";

const NUM_RUNS = 100;
const HOST = "localhost";
const ORIGIN = `http://${HOST}`;

function writeHeaders(token: string, extra?: Record<string, string>) {
  return {
    Host: HOST,
    Origin: ORIGIN,
    "Content-Type": "application/json",
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
    ...extra,
  };
}

async function withAdmin(
  fn: (ctx: TestAppContext, token: string) => Promise<void>,
  opts?: { skipSeed?: boolean }
) {
  const ctx = await createTestApp(opts);
  try {
    const { token } = await createSession(ctx.db, ctx.now());
    await fn(ctx, token);
  } finally {
    ctx.close();
  }
}

const urlTemplateArb = fc
  .tuple(
    fc.constantFrom("https://www.google.com/search?q=", "https://bing.com/?q=", "http://example.com/s?q="),
    fc.stringMatching(/^[a-z0-9]{0,8}$/)
  )
  .map(([base, suffix]) => `${base}{q}${suffix ? `&x=${suffix}` : ""}`);

const nameArb = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter((s) => s.trim().length > 0)
  .map((s) => s.trim().slice(0, 24) || "E");

const bangArb = fc
  .stringMatching(/^[a-z][a-z0-9]{0,7}$/)
  .filter((s) => s.length >= 1);

describe("engines routes", () => {
  it("POST creates engine 201 and assigns next position", async () => {
    await withAdmin(async (ctx, token) => {
      const before = await ctx.db.select().from(engines);
      const res = await ctx.app.request(`http://${HOST}/api/engines`, {
        method: "POST",
        headers: writeHeaders(token),
        body: JSON.stringify({
          name: "Custom",
          urlTemplate: "https://example.com/search?q={q}",
          bang: "cx",
        }),
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        id: number;
        name: string;
        bang: string;
        isDefault: boolean;
        position: number;
      };
      expect(body.name).toBe("Custom");
      expect(body.bang).toBe("cx");
      expect(body.isDefault).toBe(false);
      const maxPos = Math.max(...before.map((e) => e.position));
      expect(body.position).toBe(maxPos + 1024);
    });
  });

  it("DELETE last engine returns 409 MIN_COUNT_VIOLATION", async () => {
    await withAdmin(
      async (ctx, token) => {
        await ctx.db.batch([
          ctx.db.insert(engines).values({
            name: "Only",
            urlTemplate: "https://example.com/?q={q}",
            bang: "o",
            position: 1024,
            isDefault: 1,
          }),
        ]);
        const [row] = await ctx.db.select().from(engines);
        const res = await ctx.app.request(
          `http://${HOST}/api/engines/${row!.id}`,
          { method: "DELETE", headers: writeHeaders(token) }
        );
        expect(res.status).toBe(409);
        const body = (await res.json()) as { code: string };
        expect(body.code).toBe(ErrorCode.MIN_COUNT_VIOLATION);
      },
      { skipSeed: true }
    );
  });

  // Feature: beacon-web-mvp, Property 13: 唯一约束一致性(bang 部分)
  it("Property 13: duplicate bang on create/update → 409 BANG_CONFLICT", async () => {
    await fc.assert(
      fc.asyncProperty(bangArb, bangArb, nameArb, urlTemplateArb, async (bang1, bang2, name, url) => {
        // Need two distinct bangs for baseline; then conflict on bang1.
        fc.pre(bang1 !== bang2);

        await withAdmin(async (ctx, token) => {
          // Clear seed engines for isolation.
          const seedRows = await ctx.db.select().from(engines);
          for (const r of seedRows) {
            // Keep at least one by re-using seed for min-count; just free bangs via unique names.
            if (r.bang === bang1 || r.bang === bang2) {
              await ctx.db.batch([
                ctx.db
                  .update(engines)
                  .set({ bang: `z${r.id}${bang1.slice(0, 2)}` })
                  .where(eq(engines.id, r.id)),
              ]);
            }
          }

          const create1 = await ctx.app.request(`http://${HOST}/api/engines`, {
            method: "POST",
            headers: writeHeaders(token),
            body: JSON.stringify({ name, urlTemplate: url, bang: bang1 }),
          });
          expect(create1.status).toBe(201);

          const createDup = await ctx.app.request(`http://${HOST}/api/engines`, {
            method: "POST",
            headers: writeHeaders(token),
            body: JSON.stringify({
              name: `${name}-2`,
              urlTemplate: url,
              bang: bang1,
            }),
          });
          expect(createDup.status).toBe(409);
          const dupBody = (await createDup.json()) as { code: string };
          expect(dupBody.code).toBe(ErrorCode.BANG_CONFLICT);

          const create2 = await ctx.app.request(`http://${HOST}/api/engines`, {
            method: "POST",
            headers: writeHeaders(token),
            body: JSON.stringify({
              name: `${name}-3`,
              urlTemplate: url,
              bang: bang2,
            }),
          });
          expect(create2.status).toBe(201);
          const e2 = (await create2.json()) as { id: number };

          const patchDup = await ctx.app.request(
            `http://${HOST}/api/engines/${e2.id}`,
            {
              method: "PATCH",
              headers: writeHeaders(token),
              body: JSON.stringify({ bang: bang1 }),
            }
          );
          expect(patchDup.status).toBe(409);
          const patchBody = (await patchDup.json()) as { code: string };
          expect(patchBody.code).toBe(ErrorCode.BANG_CONFLICT);
        });
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 37: 默认引擎唯一性维护
  it("Property 37: set-default PATCH and delete-default leave exactly one default", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 5 }),
        fc.boolean(),
        async (extraCount, deleteDefault) => {
          await withAdmin(
            async (ctx, token) => {
              // Start empty then insert controlled set.
              const names = Array.from({ length: extraCount }, (_, i) => `E${i}`);
              for (let i = 0; i < names.length; i++) {
                const res = await ctx.app.request(`http://${HOST}/api/engines`, {
                  method: "POST",
                  headers: writeHeaders(token),
                  body: JSON.stringify({
                    name: names[i],
                    urlTemplate: `https://example.com/${i}?q={q}`,
                    bang: `b${i}x`,
                    isDefault: i === 0,
                  }),
                });
                expect(res.status).toBe(201);
              }

              let rows = await ctx.db
                .select()
                .from(engines)
                .orderBy(asc(engines.position), asc(engines.id));
              expect(rows.filter((r) => r.isDefault === 1)).toHaveLength(1);

              // Pick a non-default to promote (or the only non-default).
              const nonDefaults = rows.filter((r) => r.isDefault === 0);
              const target =
                nonDefaults[nonDefaults.length - 1] ?? rows[rows.length - 1]!;

              const patchRes = await ctx.app.request(
                `http://${HOST}/api/engines/${target.id}`,
                {
                  method: "PATCH",
                  headers: writeHeaders(token),
                  body: JSON.stringify({ isDefault: true }),
                }
              );
              expect(patchRes.status).toBe(200);
              const patched = (await patchRes.json()) as {
                id: number;
                isDefault: boolean;
              };
              expect(patched.isDefault).toBe(true);
              expect(patched.id).toBe(target.id);

              rows = await ctx.db.select().from(engines);
              const defaultsAfterPatch = rows.filter((r) => r.isDefault === 1);
              expect(defaultsAfterPatch).toHaveLength(1);
              expect(defaultsAfterPatch[0]!.id).toBe(target.id);

              if (deleteDefault) {
                const delRes = await ctx.app.request(
                  `http://${HOST}/api/engines/${target.id}`,
                  { method: "DELETE", headers: writeHeaders(token) }
                );
                expect(delRes.status).toBe(204);

                rows = await ctx.db
                  .select()
                  .from(engines)
                  .orderBy(asc(engines.position), asc(engines.id));
                expect(rows.length).toBeGreaterThan(0);
                const defaults = rows.filter((r) => r.isDefault === 1);
                expect(defaults).toHaveLength(1);
                // Promoted should be min position remaining.
                const minPos = Math.min(...rows.map((r) => r.position));
                const expected = rows
                  .filter((r) => r.position === minPos)
                  .sort((a, b) => a.id - b.id)[0]!;
                expect(defaults[0]!.id).toBe(expected.id);
              }
            },
            { skipSeed: true }
          );
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("guest POST returns 401", async () => {
    const ctx = await createTestApp();
    try {
      const res = await ctx.app.request(`http://${HOST}/api/engines`, {
        method: "POST",
        headers: {
          Host: HOST,
          Origin: ORIGIN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "X",
          urlTemplate: "https://example.com/?q={q}",
        }),
      });
      expect(res.status).toBe(401);
    } finally {
      ctx.close();
    }
  });
});
