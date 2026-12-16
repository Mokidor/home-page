/**
 * Theme routes — custom-CSS revision history.
 * Covers admin gating, snapshot semantics, pruning, and restore.
 */

import { describe, expect, it } from "vitest";
import { cssRevisions, settings } from "@beacon/db";
import { CSS_REVISION_LIMIT } from "@beacon/shared";

import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp, type TestAppContext } from "../test/fixture";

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

async function withAdmin(
  fn: (ctx: TestAppContext, token: string) => Promise<void>,
) {
  const ctx = await createTestApp();
  try {
    const { token } = await createSession(ctx.db, ctx.now());
    await fn(ctx, token);
  } finally {
    ctx.close();
  }
}

/** Write settings.custom_css directly (JSON-encoded, as the route expects). */
async function setCustomCss(ctx: TestAppContext, css: string) {
  await ctx.db
    .insert(settings)
    .values({ key: "custom_css", value: JSON.stringify(css) })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: JSON.stringify(css) },
    });
}

async function readCustomCss(ctx: TestAppContext): Promise<string> {
  const rows = await ctx.db.select().from(settings);
  const row = rows.find((r) => r.key === "custom_css");
  return row ? (JSON.parse(row.value) as string) : "";
}

describe("theme css-revisions: auth", () => {
  it("guests cannot list, snapshot, or restore", async () => {
    const ctx = await createTestApp();
    try {
      const list = await ctx.app.request(
        `${ORIGIN}/api/theme/css-revisions`,
        { method: "GET", headers: { Host: HOST } },
      );
      expect(list.status).toBe(401);

      const snap = await ctx.app.request(
        `${ORIGIN}/api/theme/css-revisions`,
        {
          method: "POST",
          headers: { Host: HOST, Origin: ORIGIN, "Content-Type": "application/json" },
        },
      );
      expect(snap.status).toBe(401);

      const restore = await ctx.app.request(
        `${ORIGIN}/api/theme/css-revisions/1/restore`,
        {
          method: "POST",
          headers: { Host: HOST, Origin: ORIGIN, "Content-Type": "application/json" },
        },
      );
      expect(restore.status).toBe(401);
    } finally {
      ctx.close();
    }
  });
});

describe("theme css-revisions: snapshot", () => {
  it("skips snapshotting when there is no stored CSS", async () => {
    await withAdmin(async (ctx, token) => {
      const res = await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
        method: "POST",
        headers: writeHeaders(token),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, skipped: "empty" });

      const rows = await ctx.db.select().from(cssRevisions);
      expect(rows).toHaveLength(0);
    });
  });

  it("snapshots the current CSS and lists it with a preview", async () => {
    await withAdmin(async (ctx, token) => {
      await setCustomCss(ctx, ".a {\n  color: red;\n}");

      const post = await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
        method: "POST",
        headers: writeHeaders(token),
      });
      expect(post.status).toBe(201);

      const list = await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
        method: "GET",
        headers: { Host: HOST, Cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      expect(list.status).toBe(200);
      const body = (await list.json()) as {
        revisions: { id: number; preview: string; length: number }[];
      };
      expect(body.revisions).toHaveLength(1);
      // Whitespace collapsed for display; length is the real byte count.
      expect(body.revisions[0]!.preview).toBe(".a { color: red; }");
      expect(body.revisions[0]!.length).toBe(".a {\n  color: red;\n}".length);
    });
  });

  it("does not duplicate an unchanged stylesheet", async () => {
    await withAdmin(async (ctx, token) => {
      await setCustomCss(ctx, ".a { color: red }");

      const first = await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
        method: "POST",
        headers: writeHeaders(token),
      });
      expect(first.status).toBe(201);

      const second = await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
        method: "POST",
        headers: writeHeaders(token),
      });
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual({ ok: true, skipped: "unchanged" });

      expect(await ctx.db.select().from(cssRevisions)).toHaveLength(1);
    });
  });

  it("prunes the oldest beyond the limit", async () => {
    await withAdmin(async (ctx, token) => {
      // Seed one more than the cap, each distinct so nothing is skipped.
      for (let i = 0; i < CSS_REVISION_LIMIT + 3; i++) {
        await setCustomCss(ctx, `.rule-${i} { color: red }`);
        const res = await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
          method: "POST",
          headers: writeHeaders(token),
        });
        expect(res.status).toBe(201);
      }

      const rows = await ctx.db.select().from(cssRevisions);
      expect(rows.length).toBeLessThanOrEqual(CSS_REVISION_LIMIT);
      // The oldest rule must be gone, the newest retained.
      const all = rows.map((r) => r.css).join("\n");
      expect(all).not.toContain(".rule-0 ");
      expect(all).toContain(`.rule-${CSS_REVISION_LIMIT + 2} `);
    });
  });
});

describe("theme css-revisions: restore", () => {
  it("writes the revision back into settings and preserves the replaced CSS", async () => {
    await withAdmin(async (ctx, token) => {
      await setCustomCss(ctx, ".good { color: green }");
      await ctx.app.request(`${ORIGIN}/api/theme/css-revisions`, {
        method: "POST",
        headers: writeHeaders(token),
      });

      // Operator then breaks the stylesheet.
      await setCustomCss(ctx, "* { display: none }");

      const rows = await ctx.db.select().from(cssRevisions);
      const goodId = rows[0]!.id;

      const restore = await ctx.app.request(
        `${ORIGIN}/api/theme/css-revisions/${goodId}/restore`,
        { method: "POST", headers: writeHeaders(token) },
      );
      expect(restore.status).toBe(200);
      expect(await restore.json()).toEqual({
        ok: true,
        css: ".good { color: green }",
      });

      // settings now holds the good CSS...
      expect(await readCustomCss(ctx)).toBe(".good { color: green }");
      // ...and the broken CSS was preserved so the restore is itself undoable.
      const after = await ctx.db.select().from(cssRevisions);
      expect(after.map((r) => r.css)).toContain("* { display: none }");
    });
  });

  it("404s for a missing or malformed id", async () => {
    await withAdmin(async (ctx, token) => {
      for (const id of ["9999", "abc", "0", "-1"]) {
        const res = await ctx.app.request(
          `${ORIGIN}/api/theme/css-revisions/${id}/restore`,
          { method: "POST", headers: writeHeaders(token) },
        );
        expect(res.status, `id=${id}`).toBe(404);
      }
    });
  });
});
