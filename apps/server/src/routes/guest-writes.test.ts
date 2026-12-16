/**
 * Property 32: guest write rejection + data unchanged (task 6.20).
 * Covers engines / reorder / settings write paths (scope of task-6-ers) plus
 * the data-transfer endpoints GET /api/export and POST /api/import (R34 AC15):
 * a guest gets 401 and the database is byte-for-byte unchanged, including for
 * a fully valid replace bundle (auth is checked before any parse or write).
 */

import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  engines,
  groups,
  links,
  loginAttempts,
  pages,
  sessions,
  settings,
  cssRevisions,
} from "@beacon/db";
import {
  ErrorCode,
  EXPORT_FORMAT,
  EXPORT_SCHEMA_VERSION,
} from "@beacon/shared";

import { createTestApp } from "../test/fixture";

const NUM_RUNS = 100;
const HOST = "localhost";
const ORIGIN = `http://${HOST}`;

type Snapshot = {
  pages: unknown[];
  groups: unknown[];
  links: unknown[];
  engines: unknown[];
  settings: unknown[];
  sessions: unknown[];
  loginAttempts: unknown[];
  cssRevisions: unknown[];
};

async function snapshotDb(
  db: Awaited<ReturnType<typeof createTestApp>>["db"]
): Promise<Snapshot> {
  const [
    pagesRows,
    groupsRows,
    linksRows,
    enginesRows,
    settingsRows,
    sessionsRows,
    loginRows,
    cssRows,
  ] = await Promise.all([
    db.select().from(pages),
    db.select().from(groups),
    db.select().from(links),
    db.select().from(engines),
    db.select().from(settings),
    db.select().from(sessions),
    db.select().from(loginAttempts),
    db.select().from(cssRevisions),
  ]);
  return {
    pages: pagesRows,
    groups: groupsRows,
    links: linksRows,
    engines: enginesRows,
    settings: settingsRows,
    sessions: sessionsRows,
    loginAttempts: loginRows,
    cssRevisions: cssRows,
  };
}

type WriteCase = {
  /** GET is included for /api/export: admin-only read of the whole dataset. */
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
};

/** A structurally valid bundle, so 401 cannot be confused with a 400. */
function guestBundle() {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_SCHEMA_VERSION,
    exportedAt: 1_700_000_000_000,
    data: {
      pages: [
        {
          id: 1,
          slug: "guest-import",
          name: "Guest import",
          icon: null,
          position: 1024,
          isPrivate: false,
        },
      ],
      groups: [
        {
          id: 1,
          pageId: 1,
          name: "Guest group",
          icon: null,
          position: 1024,
          collapsed: false,
        },
      ],
      links: [
        {
          id: 1,
          groupId: 1,
          title: "Guest link",
          url: "https://guest.test/",
          description: null,
          iconType: "favicon",
          iconValue: null,
          accent: null,
          size: "1x",
          position: 1024,
        },
      ],
      engines: [
        {
          id: 1,
          name: "Guest engine",
          urlTemplate: "https://guest.test/?q={q}",
          bang: "guest",
          suggestKind: null,
          icon: null,
          position: 1024,
          isDefault: true,
        },
      ],
      settings: { visitor_mode: true, custom_css: "body{}" },
    },
  };
}

const writeCaseArb: fc.Arbitrary<WriteCase> = fc.oneof(
  fc.constant<WriteCase>({
    method: "POST",
    path: "/api/engines",
    body: {
      name: "GuestEngine",
      urlTemplate: "https://example.com/?q={q}",
      bang: "guestbang",
    },
  }),
  fc.integer({ min: 1, max: 9999 }).map(
    (id): WriteCase => ({
      method: "PATCH",
      path: `/api/engines/${id}`,
      body: { name: "Hijack", isDefault: true },
    })
  ),
  fc.integer({ min: 1, max: 9999 }).map(
    (id): WriteCase => ({
      method: "DELETE",
      path: `/api/engines/${id}`,
    })
  ),
  fc.constant<WriteCase>({
    method: "PATCH",
    path: "/api/reorder",
    body: {
      kind: "engines",
      items: [{ id: 1, position: 1 }],
    },
  }),
  fc.constant<WriteCase>({
    method: "PUT",
    path: "/api/settings",
    body: { locale: "en-US", visitor_mode: false },
  }),
  fc.constant<WriteCase>({
    method: "POST",
    path: "/api/engines",
    body: {
      name: "X",
      urlTemplate: "https://x.test/?q={q}",
    },
  }),
  fc.constant<WriteCase>({
    method: "PATCH",
    path: "/api/reorder",
    body: {
      kind: "pages",
      items: [{ id: 1, position: 2048 }],
    },
  }),
  fc.constant<WriteCase>({
    method: "PUT",
    path: "/api/settings",
    body: { preset: "signal" },
  }),
  // R34 AC15: export is admin-only, for both scopes.
  fc.constantFrom("full", "tree").map(
    (scope): WriteCase => ({
      method: "GET",
      path: `/api/export?scope=${scope}`,
    })
  ),
  // R34 AC15: import is admin-only for every strategy / slice combination,
  // including a valid replace bundle that would otherwise wipe the tree.
  fc
    .tuple(
      fc.constantFrom("merge", "replace"),
      fc.constantFrom(
        ["tree"],
        ["engines"],
        ["settings"],
        ["tree", "engines", "settings"]
      )
    )
    .map(
      ([strategy, include]): WriteCase => ({
        method: "POST",
        path: "/api/import",
        body: {
          bundle: guestBundle(),
          strategy,
          include,
          ...(strategy === "replace" ? { confirmReplace: true } : {}),
        },
      })
    ),
  // Malformed import payloads must also stop at auth, never at validation.
  fc.constant<WriteCase>({
    method: "POST",
    path: "/api/import",
    body: { bundle: { format: "nope" }, strategy: "replace" },
  })
);

describe("guest writes authorization", () => {
  // Feature: beacon-web-mvp, Property 32: 访客写操作拒绝与数据不变
  it("Property 32: guest writes → 401 and identical DB snapshot", async () => {
    await fc.assert(
      fc.asyncProperty(writeCaseArb, async (writeCase) => {
        const ctx = await createTestApp();
        try {
          const before = await snapshotDb(ctx.db);

          const headers: Record<string, string> = {
            Host: HOST,
            Origin: ORIGIN,
          };
          if (writeCase.body !== undefined) {
            headers["Content-Type"] = "application/json";
          }

          const res = await ctx.app.request(`http://${HOST}${writeCase.path}`, {
            method: writeCase.method,
            headers,
            body:
              writeCase.body !== undefined
                ? JSON.stringify(writeCase.body)
                : undefined,
          });

          expect(res.status).toBe(401);
          const body = (await res.json()) as { code: string; error: string };
          expect(body.code).toBe(ErrorCode.UNAUTHORIZED);
          expect(typeof body.error).toBe("string");

          const after = await snapshotDb(ctx.db);
          expect(after).toEqual(before);
        } finally {
          ctx.close();
        }
      }),
      { numRuns: NUM_RUNS }
    );
  });
});
