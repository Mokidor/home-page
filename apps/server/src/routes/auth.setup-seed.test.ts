/**
 * POST /api/auth/setup must seed the default content tree.
 *
 * Regression (found in production on Cloudflare): seed() was only ever called
 * from `node.ts` and `migrate-cli.ts`, both Node-only boot paths. On Workers
 * there is no boot step — `wrangler d1 migrations apply` creates the tables and
 * nothing populates them — so a fresh install finished the setup wizard and came
 * up with `initialized: true` but zero engines, pages, groups and links. The UI
 * had no search engines, no page tabs and no cards: only the theme toggle and
 * the settings button.
 *
 * `skipSeed: true` reproduces exactly that state (migrated, never seeded).
 */

import { describe, expect, it } from "vitest";
import { engines, groups, links, pages } from "@beacon/db";

import { createTestApp } from "../test/fixture";

const SETUP_HEADERS = {
  Origin: "http://localhost",
  "Content-Type": "application/json",
} as const;

const PASSWORD = "correct-horse-battery";

describe("setup seeds default content (Workers has no boot-time seed)", () => {
  it("an unseeded database gets engines, home page, groups and links", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      // Precondition: this is the Cloudflare shape — tables exist, all empty.
      expect(await ctx.db.select({ id: engines.id }).from(engines)).toHaveLength(0);
      expect(await ctx.db.select({ id: pages.id }).from(pages)).toHaveLength(0);
      expect(await ctx.db.select({ id: groups.id }).from(groups)).toHaveLength(0);
      expect(await ctx.db.select({ id: links.id }).from(links)).toHaveLength(0);

      const res = await ctx.app.request("/api/auth/setup", {
        method: "POST",
        headers: SETUP_HEADERS,
        body: JSON.stringify({ password: PASSWORD }),
      });
      expect(res.status).toBe(200);

      const engineRows = await ctx.db.select({ id: engines.id }).from(engines);
      const pageRows = await ctx.db
        .select({ id: pages.id, slug: pages.slug })
        .from(pages);
      const groupRows = await ctx.db.select({ id: groups.id }).from(groups);
      const linkRows = await ctx.db.select({ id: links.id }).from(links);

      expect(engineRows.length).toBeGreaterThanOrEqual(4);
      expect(pageRows.some((p) => p.slug === "home")).toBe(true);
      expect(groupRows.length).toBeGreaterThan(0);
      expect(linkRows.length).toBeGreaterThan(0);
    } finally {
      ctx.close();
    }
  });

  it("bootstrap after setup exposes a non-empty tree", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      await ctx.app.request("/api/auth/setup", {
        method: "POST",
        headers: SETUP_HEADERS,
        body: JSON.stringify({ password: PASSWORD }),
      });

      const res = await ctx.app.request("/api/bootstrap");
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        initialized: boolean;
        pages: unknown[];
        groups: unknown[];
        links: unknown[];
        engines: unknown[];
      };

      // The exact production symptom: initialized yet everything empty.
      expect(body.initialized).toBe(true);
      expect(body.engines.length).toBeGreaterThan(0);
      expect(body.pages.length).toBeGreaterThan(0);
      expect(body.groups.length).toBeGreaterThan(0);
      expect(body.links.length).toBeGreaterThan(0);
    } finally {
      ctx.close();
    }
  });

  it("setup on an ALREADY seeded database does not duplicate content", async () => {
    const ctx = await createTestApp(); // seeded by the fixture
    try {
      const before = {
        engines: (await ctx.db.select({ id: engines.id }).from(engines)).length,
        pages: (await ctx.db.select({ id: pages.id }).from(pages)).length,
        groups: (await ctx.db.select({ id: groups.id }).from(groups)).length,
        links: (await ctx.db.select({ id: links.id }).from(links)).length,
      };

      const res = await ctx.app.request("/api/auth/setup", {
        method: "POST",
        headers: SETUP_HEADERS,
        body: JSON.stringify({ password: PASSWORD }),
      });
      expect(res.status).toBe(200);

      const after = {
        engines: (await ctx.db.select({ id: engines.id }).from(engines)).length,
        pages: (await ctx.db.select({ id: pages.id }).from(pages)).length,
        groups: (await ctx.db.select({ id: groups.id }).from(groups)).length,
        links: (await ctx.db.select({ id: links.id }).from(links)).length,
      };
      expect(after).toEqual(before);
    } finally {
      ctx.close();
    }
  });

  it("a second setup call is still rejected as already-initialized", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      const first = await ctx.app.request("/api/auth/setup", {
        method: "POST",
        headers: SETUP_HEADERS,
        body: JSON.stringify({ password: PASSWORD }),
      });
      expect(first.status).toBe(200);

      const second = await ctx.app.request("/api/auth/setup", {
        method: "POST",
        headers: SETUP_HEADERS,
        body: JSON.stringify({ password: PASSWORD }),
      });
      expect(second.status).toBe(409);
    } finally {
      ctx.close();
    }
  });
});
