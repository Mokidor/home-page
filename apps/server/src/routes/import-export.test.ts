/**
 * Import / export route tests (requirements R34, experience-v2 design D.3/D.4).
 *
 * Covers the data-integrity contract of POST /api/import:
 *   - export -> replace import of the exported bundle is semantically equal
 *   - a write-phase failure never leaves a duplicate page tree, never leaves a
 *     user-visible `tmp-import-*` record, and never strips engine bangs
 *   - merge never rewrites `visitor_mode`
 *   - 1MB hard gate (413) and zod / preflight rejection (400 + field issues)
 *
 * Write-phase failures are injected by wrapping the injected db so every
 * `db.batch([...])` plan gets one extra always-failing statement appended. The
 * driver therefore executes the real plan and then fails, which is what makes
 * the atomicity boundary observable (single batch = all-or-nothing).
 */

import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import {
  engines,
  groups,
  links,
  pages,
  settings,
  type DrizzleDB,
} from "@beacon/db";
import {
  ErrorCode,
  EXPORT_FORMAT,
  EXPORT_SCHEMA_VERSION,
  IMPORT_SOFT_LIMITS,
} from "@beacon/shared";

import { createApp } from "../app";
import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp, type TestAppContext } from "../test/fixture";

const NUM_RUNS = 100;
const HOST = "localhost";
const ORIGIN = `http://${HOST}`;

// ---------------------------------------------------------------------------
// Bundle shapes (structural; mirrors packages/shared export schema)
// ---------------------------------------------------------------------------

type BundlePage = {
  id: number;
  slug: string;
  name: string;
  icon: string | null;
  position: number;
  isPrivate: boolean;
};

type BundleGroup = {
  id: number;
  pageId: number;
  name: string;
  icon: string | null;
  position: number;
  collapsed: boolean;
};

type BundleLink = {
  id: number;
  groupId: number;
  title: string;
  url: string;
  description: string | null;
  iconType: string;
  iconValue: string | null;
  accent: string | null;
  size: string;
  position: number;
};

type BundleEngine = {
  id: number;
  name: string;
  urlTemplate: string;
  bang: string | null;
  suggestKind: string | null;
  icon: string | null;
  position: number;
  isDefault: boolean;
};

type BundleData = {
  pages: BundlePage[];
  groups: BundleGroup[];
  links: BundleLink[];
  engines?: BundleEngine[];
  settings?: Record<string, unknown>;
};

type Bundle = {
  format: string;
  version: number;
  exportedAt: number;
  meta?: { appVersion?: string };
  data: BundleData;
};

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

function readHeaders(token: string): Record<string, string> {
  return {
    Host: HOST,
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
  };
}

function writeHeaders(token: string): Record<string, string> {
  return {
    Host: HOST,
    Origin: ORIGIN,
    "Content-Type": "application/json",
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
  };
}

async function withAdmin(
  fn: (ctx: TestAppContext, token: string) => Promise<void>,
  opts?: { skipSeed?: boolean }
): Promise<void> {
  const ctx = await createTestApp(opts);
  try {
    const { token } = await createSession(ctx.db, ctx.now());
    await fn(ctx, token);
  } finally {
    ctx.close();
  }
}

async function fetchExport(
  ctx: TestAppContext,
  token: string,
  scope: "full" | "tree" = "full"
): Promise<Bundle> {
  const res = await ctx.app.request(
    `http://${HOST}/api/export?scope=${scope}`,
    { headers: readHeaders(token) }
  );
  expect(res.status).toBe(200);
  return (await res.json()) as Bundle;
}

async function postImport(
  app: TestAppContext["app"],
  token: string,
  body: unknown
): Promise<Response> {
  return app.request(`http://${HOST}/api/import`, {
    method: "POST",
    headers: writeHeaders(token),
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// DB snapshot / canonicalization
// ---------------------------------------------------------------------------

type DbSnapshot = {
  pages: unknown[];
  groups: unknown[];
  links: unknown[];
  engines: unknown[];
  settings: unknown[];
};

async function snapshotDb(db: DrizzleDB): Promise<DbSnapshot> {
  const [pageRows, groupRows, linkRows, engineRows, settingRows] =
    await Promise.all([
      db.select().from(pages),
      db.select().from(groups),
      db.select().from(links),
      db.select().from(engines),
      db.select().from(settings),
    ]);
  return {
    pages: pageRows,
    groups: groupRows,
    links: linkRows,
    engines: engineRows,
    settings: settingRows,
  };
}

/** Structural view of a bundle tree with every primary key stripped. */
function canonicalTree(data: BundleData) {
  const groupsByPage = new Map<number, BundleGroup[]>();
  for (const g of data.groups) {
    const list = groupsByPage.get(g.pageId) ?? [];
    list.push(g);
    groupsByPage.set(g.pageId, list);
  }
  const linksByGroup = new Map<number, BundleLink[]>();
  for (const l of data.links) {
    const list = linksByGroup.get(l.groupId) ?? [];
    list.push(l);
    linksByGroup.set(l.groupId, list);
  }
  return [...data.pages]
    .sort((a, b) => a.position - b.position || a.slug.localeCompare(b.slug))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      icon: p.icon,
      position: p.position,
      isPrivate: p.isPrivate,
      groups: [...(groupsByPage.get(p.id) ?? [])]
        .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
        .map((g) => ({
          name: g.name,
          icon: g.icon,
          position: g.position,
          collapsed: g.collapsed,
          links: [...(linksByGroup.get(g.id) ?? [])]
            .sort(
              (a, b) => a.position - b.position || a.url.localeCompare(b.url)
            )
            .map((l) => ({
              title: l.title,
              url: l.url,
              description: l.description,
              iconType: l.iconType,
              iconValue: l.iconValue,
              accent: l.accent,
              size: l.size,
              position: l.position,
            })),
        })),
    }));
}

function canonicalEngines(data: BundleData) {
  return [...(data.engines ?? [])]
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
    .map((e) => ({
      name: e.name,
      urlTemplate: e.urlTemplate,
      bang: e.bang,
      suggestKind: e.suggestKind,
      icon: e.icon,
      position: e.position,
      isDefault: e.isDefault,
    }));
}

function canonicalBundle(bundle: Bundle) {
  return {
    tree: canonicalTree(bundle.data),
    engines: canonicalEngines(bundle.data),
    settings: bundle.data.settings ?? {},
  };
}

// ---------------------------------------------------------------------------
// Write-phase failure injection
// ---------------------------------------------------------------------------

/**
 * Wrap a db so the `failAtCall`-th `db.batch(plan)` runs `plan` plus one
 * appended statement that always violates a constraint (`settings.key` is the
 * primary key and `schema_version` always exists after seed). Earlier batches
 * run for real.
 *
 * Failing INSIDE a real batch (instead of refusing to call it) is what makes
 * the atomicity boundary observable: whatever survives is decided by the
 * batch's own transaction semantics. Parameterizing `failAtCall` means a
 * multi-batch replace would be caught too - its earlier batches would already
 * have published a second copy of the tree before the failure.
 */
type WrapOptions = {
  /** 1-based index of the batch call to poison (omit for none). */
  failAtCall?: number;
  /** Collects the statement count of every batch call. */
  sizes?: number[];
};

function wrapBatchDb(db: DrizzleDB, opts: WrapOptions): DrizzleDB {
  type BatchFn = (stmts: unknown[]) => Promise<unknown>;
  const realBatch = (db.batch as unknown as BatchFn).bind(db);
  let call = 0;
  return new Proxy(db as unknown as object, {
    get(target, prop, receiver) {
      if (prop === "batch") {
        return async (stmts: unknown[]) => {
          call += 1;
          opts.sizes?.push(stmts.length);
          if (call !== opts.failAtCall) return realBatch(stmts);
          return realBatch([
            ...stmts,
            db.insert(settings).values({
              key: "schema_version",
              value: JSON.stringify(999),
            }),
          ]);
        };
      }
      const value = Reflect.get(target, prop, receiver) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  }) as unknown as DrizzleDB;
}

function createWrappedApp(
  ctx: TestAppContext,
  opts: WrapOptions
): TestAppContext["app"] {
  return createApp({
    db: wrapBatchDb(ctx.db, opts),
    authPepper: ctx.authPepper,
    now: ctx.now,
  });
}

// ---------------------------------------------------------------------------
// Tree fixtures / generators
// ---------------------------------------------------------------------------

type LinkSpec = {
  title: string;
  description: string | null;
  size: "1x" | "2x";
  iconType: "favicon" | "lucide" | "custom";
};

type GroupSpec = { name: string; collapsed: boolean; linkSpecs: LinkSpec[] };
type PageSpec = { name: string; isPrivate: boolean; groupSpecs: GroupSpec[] };

const labelArb = fc
  .string({ minLength: 1, maxLength: 12 })
  .map((s) => s.replace(/[\s\u0000-\u001f]/g, " ").trim())
  .filter((s) => s.length > 0);

const linkSpecArb: fc.Arbitrary<LinkSpec> = fc.record({
  title: labelArb,
  description: fc.option(fc.string({ maxLength: 16 }), { nil: null }),
  size: fc.constantFrom<"1x" | "2x">("1x", "2x"),
  iconType: fc.constantFrom<"favicon" | "lucide" | "custom">(
    "favicon",
    "lucide",
    "custom"
  ),
});

const treeSpecArb: fc.Arbitrary<PageSpec[]> = fc.array(
  fc.record({
    name: labelArb,
    isPrivate: fc.boolean(),
    groupSpecs: fc.array(
      fc.record({
        name: labelArb,
        collapsed: fc.boolean(),
        linkSpecs: fc.array(linkSpecArb, { maxLength: 3 }),
      }),
      { maxLength: 2 }
    ),
  }),
  { minLength: 1, maxLength: 3 }
);

/**
 * Replace the whole tree with `spec` using explicit primary keys, so the test
 * knows every id without reading `.returning()`.
 */
async function writeTree(
  db: DrizzleDB,
  spec: PageSpec[],
  ts: number
): Promise<void> {
  await db.batch([db.delete(links), db.delete(groups), db.delete(pages)]);

  const pageRows: Array<typeof pages.$inferInsert> = [];
  const groupRows: Array<typeof groups.$inferInsert> = [];
  const linkRows: Array<typeof links.$inferInsert> = [];

  let groupId = 0;
  let linkId = 0;
  spec.forEach((page, pi) => {
    const pageId = pi + 1;
    pageRows.push({
      id: pageId,
      slug: `page-${pageId}`,
      name: page.name,
      icon: null,
      position: (pi + 1) * 1024,
      isPrivate: page.isPrivate ? 1 : 0,
      createdAt: ts,
      updatedAt: ts,
    });
    page.groupSpecs.forEach((group, gi) => {
      groupId += 1;
      const currentGroupId = groupId;
      groupRows.push({
        id: currentGroupId,
        pageId,
        name: `${gi + 1}. ${group.name}`,
        icon: null,
        position: (gi + 1) * 1024,
        collapsed: group.collapsed ? 1 : 0,
        createdAt: ts,
        updatedAt: ts,
      });
      group.linkSpecs.forEach((link, li) => {
        linkId += 1;
        linkRows.push({
          id: linkId,
          groupId: currentGroupId,
          title: link.title,
          url: `https://example.test/${pageId}/${currentGroupId}/${li + 1}`,
          description: link.description,
          iconType: link.iconType,
          iconValue: null,
          accent: null,
          size: link.size,
          position: (li + 1) * 1024,
          createdAt: ts,
          updatedAt: ts,
        });
      });
    });
  });

  await db.batch([
    db.insert(pages).values(pageRows),
    ...(groupRows.length > 0 ? [db.insert(groups).values(groupRows)] : []),
    ...(linkRows.length > 0 ? [db.insert(links).values(linkRows)] : []),
  ]);
}

/** A minimal valid bundle: 1 page / 1 group / 1 link / 1 engine. */
function minimalBundle(): Bundle {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_SCHEMA_VERSION,
    exportedAt: 1_700_000_000_000,
    meta: { appVersion: "0.2.0" },
    data: {
      pages: [
        {
          id: 1,
          slug: "imported",
          name: "Imported",
          icon: null,
          position: 1024,
          isPrivate: false,
        },
      ],
      groups: [
        {
          id: 1,
          pageId: 1,
          name: "Imported group",
          icon: null,
          position: 1024,
          collapsed: false,
        },
      ],
      links: [
        {
          id: 1,
          groupId: 1,
          title: "Imported link",
          url: "https://imported.test/",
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
          name: "Imported engine",
          urlTemplate: "https://imported.test/?q={q}",
          bang: "imp",
          suggestKind: null,
          icon: null,
          position: 1024,
          isDefault: true,
        },
      ],
      settings: {},
    },
  };
}

async function readSetting(
  db: DrizzleDB,
  key: string
): Promise<unknown | undefined> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  const row = rows[0];
  if (!row) return undefined;
  try {
    return JSON.parse(row.value) as unknown;
  } catch {
    return row.value;
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("export route", () => {
  it("returns a beacon.export v1 bundle; scope=tree omits engines and settings", async () => {
    await withAdmin(async (ctx, token) => {
      const full = await fetchExport(ctx, token, "full");
      expect(full.format).toBe(EXPORT_FORMAT);
      expect(full.version).toBe(EXPORT_SCHEMA_VERSION);
      expect(Number.isInteger(full.exportedAt)).toBe(true);
      expect(full.data.engines?.length).toBeGreaterThan(0);
      expect(full.data.settings).toBeTruthy();
      // Password material is never exported (R34 AC3).
      expect(Object.keys(full.data.settings ?? {})).not.toContain(
        "admin_password_hash"
      );

      const tree = await fetchExport(ctx, token, "tree");
      expect(tree.data.engines).toBeUndefined();
      expect(tree.data.settings).toBeUndefined();
    });
  });
});

describe("import round-trip", () => {
  // Feature: beacon-web-mvp, R34 AC1/AC5/AC9/AC11 round-trip equivalence
  // **Validates: Requirements 34.1, 34.5, 34.9, 34.11**
  it("export then replace-import of the exported bundle is semantically equivalent", async () => {
    await fc.assert(
      fc.asyncProperty(treeSpecArb, fc.boolean(), async (spec, visitorMode) => {
        await withAdmin(async (ctx, token) => {
          await writeTree(ctx.db, spec, ctx.now());
          await ctx.db.batch([
            ctx.db
              .insert(settings)
              .values({ key: "locale", value: JSON.stringify("zh-CN") })
              .onConflictDoUpdate({
                target: settings.key,
                set: { value: JSON.stringify("zh-CN") },
              }),
            ctx.db
              .insert(settings)
              .values({
                key: "visitor_mode",
                value: JSON.stringify(visitorMode),
              })
              .onConflictDoUpdate({
                target: settings.key,
                set: { value: JSON.stringify(visitorMode) },
              }),
          ]);

          const before = await fetchExport(ctx, token, "full");

          const res = await postImport(ctx.app, token, {
            bundle: before,
            strategy: "replace",
            include: ["tree", "engines", "settings"],
            confirmReplace: true,
          });
          expect(res.status).toBe(200);
          const body = (await res.json()) as {
            ok: boolean;
            counts: { pages: number; groups: number; links: number };
          };
          expect(body.ok).toBe(true);
          expect(body.counts.pages).toBe(before.data.pages.length);
          expect(body.counts.groups).toBe(before.data.groups.length);
          expect(body.counts.links).toBe(before.data.links.length);

          const after = await fetchExport(ctx, token, "full");
          expect(canonicalBundle(after)).toEqual(canonicalBundle(before));
        });
      }),
      { numRuns: NUM_RUNS }
    );
  });
});

describe("import write-phase failure", () => {
  // Feature: beacon-web-mvp, R34 AC16/AC17 failure containment
  // **Validates: Requirements 34.16, 34.17**
  it("failed replace leaves exactly one tree and no visible tmp-import records", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await fc.assert(
        fc.asyncProperty(
          treeSpecArb,
          treeSpecArb,
          fc.integer({ min: 1, max: 6 }),
          async (existing, incoming, failAtCall) => {
          await withAdmin(async (ctx, token) => {
            await writeTree(ctx.db, existing, ctx.now());
            const before = await snapshotDb(ctx.db);
            const beforeSlugs = (before.pages as Array<{ slug: string }>)
              .map((p) => p.slug)
              .sort();

            // Bundle with slugs disjoint from the live tree, so a duplicate
            // tree would be immediately visible.
            const bundle = minimalBundle();
            bundle.data.pages = incoming.map((page, pi) => ({
              id: pi + 1,
              slug: `incoming-${pi + 1}`,
              name: page.name,
              icon: null,
              position: (pi + 1) * 1024,
              isPrivate: page.isPrivate,
            }));
            bundle.data.groups = incoming.map((_page, pi) => ({
              id: pi + 1,
              pageId: pi + 1,
              name: `incoming group ${pi + 1}`,
              icon: null,
              position: 1024,
              collapsed: false,
            }));
            bundle.data.links = incoming.map((_page, pi) => ({
              id: pi + 1,
              groupId: pi + 1,
              title: `incoming link ${pi + 1}`,
              url: `https://incoming.test/${pi + 1}`,
              description: null,
              iconType: "favicon",
              iconValue: null,
              accent: null,
              size: "1x",
              position: 1024,
            }));

            const incomingSlugs = bundle.data.pages.map((p) => p.slug).sort();

            const poisonApp = createWrappedApp(ctx, { failAtCall });
            const res = await postImport(poisonApp, token, {
              bundle,
              strategy: "replace",
              include: ["tree"],
              confirmReplace: true,
            });
            // Replace submits exactly ONE batch, so only poisoning the first
            // call can fail the import; later calls do not exist. This pins
            // the atomicity boundary: a regression to a multi-batch replace
            // would fail here (status 500 for failAtCall > 1) and would also
            // trip the duplicate-tree assertions below.
            const failed = failAtCall === 1;
            expect(res.status).toBe(failed ? 500 : 200);
            if (failed) {
              const errBody = (await res.json()) as { code: string };
              expect(errBody.code).toBe(ErrorCode.INTERNAL_ERROR);
            }

            const after = await snapshotDb(ctx.db);
            const afterPages = after.pages as Array<{ slug: string }>;
            const afterSlugs = afterPages.map((p) => p.slug).sort();

            // No staged/temporary record is ever left behind...
            expect(
              afterSlugs.filter((s) => s.startsWith("tmp-import-"))
            ).toEqual([]);
            // ...and old and new trees never coexist.
            const hasOld = afterSlugs.some((s) => s.startsWith("page-"));
            const hasNew = afterSlugs.some((s) => s.startsWith("incoming-"));
            expect(hasOld && hasNew).toBe(false);

            if (failed) {
              // Single-batch plan: a mid-plan failure rolls everything back.
              expect(afterSlugs).toEqual(beforeSlugs);
              expect(after).toEqual(before);
            } else {
              expect(afterSlugs).toEqual(incomingSlugs);
            }

            // The rendered site never shows a half-written tree either.
            const bootstrapRes = await ctx.app.request(
              `http://${HOST}/api/bootstrap`,
              { headers: readHeaders(token) }
            );
            expect(bootstrapRes.status).toBe(200);
            const bootstrapBody = (await bootstrapRes.json()) as {
              pages: Array<{ slug: string }>;
            };
            expect(
              bootstrapBody.pages.filter((p) =>
                p.slug.startsWith("tmp-import-")
              )
            ).toEqual([]);
            expect(bootstrapBody.pages.map((p) => p.slug).sort()).toEqual(
              failed ? beforeSlugs : incomingSlugs
            );
          });
          }
        ),
        { numRuns: NUM_RUNS }
      );
    } finally {
      errSpy.mockRestore();
    }
  });

  // Feature: beacon-web-mvp, R34 AC16/AC17 engine bang preservation
  // **Validates: Requirements 34.16, 34.17**
  it("failed engine replace preserves every existing bang", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await fc.assert(
        fc.asyncProperty(
          fc.array(labelArb, { minLength: 1, maxLength: 4 }),
          fc.integer({ min: 1, max: 4 }),
          async (names, failAtCall) => {
            await withAdmin(async (ctx, token) => {
              const before = await ctx.db.select().from(engines);
              const bangsBefore = before
                .map((e) => e.bang)
                .filter((b): b is string => b !== null)
                .sort();
              expect(bangsBefore.length).toBeGreaterThan(0);

              const bundle = minimalBundle();
              bundle.data.engines = names.map((name, i) => ({
                id: i + 1,
                name,
                urlTemplate: `https://engine-${i + 1}.test/?q={q}`,
                bang: `nb${i + 1}`,
                suggestKind: null,
                icon: null,
                position: (i + 1) * 1024,
                isDefault: i === 0,
              }));

              const poisonApp = createWrappedApp(ctx, { failAtCall });
              const res = await postImport(poisonApp, token, {
                bundle,
                strategy: "replace",
                include: ["engines"],
                confirmReplace: true,
              });
              // Engine replace also submits exactly ONE batch (delete old rows
              // + insert new rows), so only the first call can be poisoned.
              const failed = failAtCall === 1;
              expect(res.status).toBe(failed ? 500 : 200);

              const after = await ctx.db.select().from(engines);
              const bangsAfter = after
                .map((e) => e.bang)
                .filter((b): b is string => b !== null)
                .sort();

              if (failed) {
                // Bangs are never nulled as a separate step, so a failed
                // insert cannot strip them: they roll back with the plan.
                expect(bangsAfter).toEqual(bangsBefore);
                expect(after).toEqual(before);
              } else {
                // Success: every bundle bang landed, none was left null.
                expect(bangsAfter).toEqual(
                  bundle.data.engines!.map((e) => e.bang!).sort()
                );
                expect(after.every((e) => e.bang !== null)).toBe(true);
              }
            });
          }
        ),
        { numRuns: NUM_RUNS }
      );
    } finally {
      errSpy.mockRestore();
    }
  });

  it("db.batch is atomic on the driver: a failing statement rolls back earlier ones", async () => {
    await withAdmin(async (ctx) => {
      const before = await ctx.db.select().from(pages);
      const ts = ctx.now();
      await expect(
        ctx.db.batch([
          ctx.db.insert(pages).values({
            slug: "atomic-probe",
            name: "Atomic probe",
            icon: null,
            position: 9999,
            isPrivate: 0,
            createdAt: ts,
            updatedAt: ts,
          }),
          ctx.db
            .insert(settings)
            .values({ key: "schema_version", value: JSON.stringify(999) }),
        ])
      ).rejects.toThrow();
      const after = await ctx.db.select().from(pages);
      expect(after).toEqual(before);
    });
  });
});

describe("large import chunking", () => {
  /** Bundle big enough to exceed the 50-statement batch budget. */
  function largeBundle(pageCount: number, linkCount: number): Bundle {
    const bundle = minimalBundle();
    bundle.data.pages = Array.from({ length: pageCount }, (_v, i) => ({
      id: i + 1,
      slug: `incoming-${i + 1}`,
      name: `Incoming ${i + 1}`,
      icon: null,
      position: (i + 1) * 1024,
      isPrivate: false,
    }));
    bundle.data.groups = Array.from({ length: pageCount }, (_v, i) => ({
      id: i + 1,
      pageId: i + 1,
      name: `Incoming group ${i + 1}`,
      icon: null,
      position: 1024,
      collapsed: false,
    }));
    bundle.data.links = Array.from({ length: linkCount }, (_v, i) => ({
      id: i + 1,
      groupId: (i % pageCount) + 1,
      title: `Incoming link ${i + 1}`,
      url: `https://incoming.test/link-${i + 1}`,
      description: null,
      iconType: "favicon",
      iconValue: null,
      accent: null,
      size: "1x",
      position: (i + 1) * 16,
    }));
    return bundle;
  }

  it("never submits more than 50 statements in one batch (R34 AC17)", async () => {
    await withAdmin(async (ctx, token) => {
      const sizes: number[] = [];
      const app = createWrappedApp(ctx, { sizes });
      const res = await postImport(app, token, {
        bundle: largeBundle(10, 500),
        strategy: "replace",
        include: ["tree", "engines", "settings"],
        confirmReplace: true,
      });
      expect(res.status).toBe(200);
      expect(sizes.length).toBeGreaterThan(1); // chunked, as designed
      expect(Math.max(...sizes)).toBeLessThanOrEqual(50);
    });
  });

  it("a failure in a later chunk leaves no duplicate tree, and a retry repairs it", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await withAdmin(async (ctx, token) => {
        await writeTree(
          ctx.db,
          [
            { name: "Existing", isPrivate: false, groupSpecs: [] },
            { name: "Existing two", isPrivate: true, groupSpecs: [] },
          ],
          ctx.now()
        );

        const bundle = largeBundle(10, 500);
        const failing = createWrappedApp(ctx, { failAtCall: 2 });
        const res = await postImport(failing, token, {
          bundle,
          strategy: "replace",
          include: ["tree"],
          confirmReplace: true,
        });
        expect(res.status).toBe(500);

        const midPages = await ctx.db.select().from(pages);
        const midSlugs = midPages.map((p) => p.slug);
        // Deletes are ordered before inserts, so the old tree is gone and the
        // partially written new tree is all the user can see: no duplicates,
        // no staged records.
        expect(midSlugs.filter((s) => s.startsWith("page-"))).toEqual([]);
        expect(midSlugs.filter((s) => s.startsWith("tmp-import-"))).toEqual([]);
        const bundleSlugs = new Set(bundle.data.pages.map((p) => p.slug));
        expect(midSlugs.every((s) => bundleSlugs.has(s))).toBe(true);

        // A single retry of the same import repairs the partial state.
        const retry = await postImport(ctx.app, token, {
          bundle,
          strategy: "replace",
          include: ["tree"],
          confirmReplace: true,
        });
        expect(retry.status).toBe(200);
        const finalPages = await ctx.db.select().from(pages);
        expect(finalPages.map((p) => p.slug).sort()).toEqual(
          [...bundleSlugs].sort()
        );
        const finalLinks = await ctx.db.select().from(links);
        expect(finalLinks.length).toBe(bundle.data.links.length);
      });
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe("tmp-import leftovers", () => {
  // Feature: beacon-web-mvp, R34 AC4 + intermediate state invisibility
  // **Validates: Requirements 34.4, 34.16**
  it("leftover tmp-import-* trees are invisible to bootstrap and export", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        fc.stringMatching(/^[a-z0-9]{4,10}$/),
        async (legacyId, nonce) => {
          await withAdmin(async (ctx, token) => {
            const ts = ctx.now();
            const tmpSlug = `tmp-import-${nonce}-${legacyId}`;
            await ctx.db.batch([
              ctx.db.insert(pages).values({
                slug: tmpSlug,
                name: "Leftover",
                icon: null,
                position: 1,
                isPrivate: 0,
                createdAt: ts,
                updatedAt: ts,
              }),
            ]);
            const [tmpPage] = await ctx.db
              .select()
              .from(pages)
              .where(eq(pages.slug, tmpSlug))
              .limit(1);
            expect(tmpPage).toBeDefined();
            await ctx.db.batch([
              ctx.db.insert(groups).values({
                pageId: tmpPage!.id,
                name: "Leftover group",
                icon: null,
                position: 1,
                collapsed: 0,
                createdAt: ts,
                updatedAt: ts,
              }),
            ]);
            const [tmpGroup] = await ctx.db
              .select()
              .from(groups)
              .where(eq(groups.pageId, tmpPage!.id))
              .limit(1);
            const leftoverUrl = "https://leftover.test/";
            await ctx.db.batch([
              ctx.db.insert(links).values({
                groupId: tmpGroup!.id,
                title: "Leftover link",
                url: leftoverUrl,
                description: null,
                iconType: "favicon",
                iconValue: null,
                accent: null,
                size: "1x",
                position: 1,
                createdAt: ts,
                updatedAt: ts,
              }),
            ]);

            const bootstrapRes = await ctx.app.request(
              `http://${HOST}/api/bootstrap`,
              { headers: readHeaders(token) }
            );
            expect(bootstrapRes.status).toBe(200);
            const bootstrapBody = (await bootstrapRes.json()) as {
              pages: Array<{ id: number; slug: string }>;
              groups: Array<{ id: number }>;
              links: Array<{ id: number; url: string }>;
            };
            expect(bootstrapBody.pages.map((p) => p.slug)).not.toContain(
              tmpSlug
            );
            expect(bootstrapBody.groups.map((g) => g.id)).not.toContain(
              tmpGroup!.id
            );
            expect(bootstrapBody.links.map((l) => l.url)).not.toContain(
              leftoverUrl
            );

            const guestRes = await ctx.app.request(
              `http://${HOST}/api/bootstrap`,
              { headers: { Host: HOST } }
            );
            expect(guestRes.status).toBe(200);
            const guestBody = (await guestRes.json()) as {
              pages: Array<{ slug: string }>;
            };
            expect(guestBody.pages.map((p) => p.slug)).not.toContain(tmpSlug);

            const bundle = await fetchExport(ctx, token, "full");
            expect(bundle.data.pages.map((p) => p.slug)).not.toContain(tmpSlug);
            expect(bundle.data.groups.map((g) => g.id)).not.toContain(
              tmpGroup!.id
            );
            expect(bundle.data.links.map((l) => l.url)).not.toContain(
              leftoverUrl
            );
          });
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});

describe("merge strategy settings safety", () => {
  // Feature: beacon-web-mvp, R34 AC8/AC14 merge never flips site exposure
  // **Validates: Requirements 34.8, 34.14**
  it("merge never rewrites visitor_mode; replace applies it", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.string({ maxLength: 24 }),
        async (current, incoming, css) => {
          await withAdmin(async (ctx, token) => {
            await ctx.db.batch([
              ctx.db
                .insert(settings)
                .values({
                  key: "visitor_mode",
                  value: JSON.stringify(current),
                })
                .onConflictDoUpdate({
                  target: settings.key,
                  set: { value: JSON.stringify(current) },
                }),
            ]);

            const bundle = minimalBundle();
            bundle.data.settings = {
              visitor_mode: incoming,
              custom_css: css,
              locale: "en-US",
            };

            const mergeRes = await postImport(ctx.app, token, {
              bundle,
              strategy: "merge",
              include: ["settings"],
            });
            expect(mergeRes.status).toBe(200);
            const mergeBody = (await mergeRes.json()) as {
              counts: { settings?: number };
              note?: string;
            };
            // visitor_mode is skipped and the skip is reported, not silent.
            expect(mergeBody.note ?? "").toContain("visitor_mode");
            expect(mergeBody.counts.settings).toBe(2);
            expect(await readSetting(ctx.db, "visitor_mode")).toBe(current);
            // Disclosed appearance keys still apply in merge mode.
            expect(await readSetting(ctx.db, "custom_css")).toBe(css);
            expect(await readSetting(ctx.db, "locale")).toBe("en-US");

            const replaceRes = await postImport(ctx.app, token, {
              bundle,
              strategy: "replace",
              include: ["settings"],
              confirmReplace: true,
            });
            expect(replaceRes.status).toBe(200);
            const replaceBody = (await replaceRes.json()) as { note?: string };
            expect(replaceBody.note).toBeUndefined();
            expect(await readSetting(ctx.db, "visitor_mode")).toBe(incoming);
          });
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});

describe("import rejection paths", () => {
  it("body over 1MB is rejected with 413 before any write", async () => {
    await withAdmin(async (ctx, token) => {
      const before = await snapshotDb(ctx.db);
      const bundle = minimalBundle();
      bundle.data.links[0]!.description = "x".repeat(1024 * 1024 + 4096);

      const res = await postImport(ctx.app, token, {
        bundle,
        strategy: "replace",
        include: ["tree"],
        confirmReplace: true,
      });
      expect(res.status).toBe(413);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
      expect(await snapshotDb(ctx.db)).toEqual(before);
    });
  });

  // Feature: beacon-web-mvp, R34 AC7/AC10/AC12 rejection keeps DB untouched
  // **Validates: Requirements 34.7, 34.10, 34.12**
  it("invalid import bodies are rejected with 400 + field issues and zero writes", async () => {
    type InvalidCase = { label: string; body: unknown };

    const withBundle = (
      label: string,
      mutate: (b: Bundle) => void,
      extra: Record<string, unknown> = {}
    ): InvalidCase => {
      const bundle = minimalBundle();
      mutate(bundle);
      return {
        label,
        body: { bundle, strategy: "merge", include: ["tree"], ...extra },
      };
    };

    const invalidCaseArb: fc.Arbitrary<InvalidCase> = fc.oneof(
      fc
        .string({ maxLength: 10 })
        .filter((s) => s !== EXPORT_FORMAT)
        .map((format) =>
          withBundle("bad format", (b) => {
            b.format = format;
          })
        ),
      fc.integer({ min: 2, max: 99 }).map((version) =>
        withBundle("bad version", (b) => {
          b.version = version;
        })
      ),
      fc.constant(
        withBundle("replace without confirmReplace", () => {}, {
          strategy: "replace",
        })
      ),
      fc.stringMatching(/^[A-Z][A-Za-z]{0,6}$/).map((slug) =>
        withBundle("invalid slug", (b) => {
          b.data.pages[0]!.slug = slug;
        })
      ),
      fc.integer({ min: 1, max: 20 }).map((extra) =>
        withBundle("pages over soft limit", (b) => {
          const total = IMPORT_SOFT_LIMITS.pages + extra;
          b.data.pages = Array.from({ length: total }, (_v, i) => ({
            id: i + 1,
            slug: `over-${i + 1}`,
            name: `Over ${i + 1}`,
            icon: null,
            position: (i + 1) * 1024,
            isPrivate: false,
          }));
          b.data.groups = [];
          b.data.links = [];
        })
      ),
      fc
        .oneof(
          fc.integer().map((v) => v as unknown),
          fc.boolean().map((v) => v as unknown),
          fc.constant({} as unknown)
        )
        .map((value) =>
          withBundle(
            "invalid settings value",
            (b) => {
              b.data.settings = { custom_css: value };
            },
            { include: ["settings"] }
          )
        ),
      fc.constant(
        withBundle("group references missing page", (b) => {
          b.data.groups[0]!.pageId = 999;
          b.data.links = [];
        })
      ),
      fc.constant(
        withBundle("link references missing group", (b) => {
          b.data.links[0]!.groupId = 999;
        })
      ),
      fc.constant(
        withBundle("duplicate slug in bundle", (b) => {
          b.data.pages.push({ ...b.data.pages[0]!, id: 2 });
        })
      ),
      fc.constant(
        withBundle(
          "engines slice with zero engines",
          (b) => {
            b.data.engines = [];
          },
          { include: ["engines"] }
        )
      ),
      fc.constant(withBundle("empty include", () => {}, { include: [] })),
      fc.constant(
        withBundle("tree slice with zero pages", (b) => {
          b.data.pages = [];
          b.data.groups = [];
          b.data.links = [];
        })
      ),
      fc.constant(
        withBundle("non http link url", (b) => {
          b.data.links[0]!.url = "javascript:alert(1)";
        })
      )
    );

    await fc.assert(
      fc.asyncProperty(invalidCaseArb, async (invalid) => {
        await withAdmin(async (ctx, token) => {
          const before = await snapshotDb(ctx.db);
          const res = await postImport(ctx.app, token, invalid.body);
          expect(res.status, invalid.label).toBe(400);
          const body = (await res.json()) as {
            error: string;
            code: string;
            issues: Array<{ path: string; message: string }>;
          };
          expect(body.code, invalid.label).toBe(ErrorCode.VALIDATION_FAILED);
          expect(Array.isArray(body.issues), invalid.label).toBe(true);
          expect(body.issues.length, invalid.label).toBeGreaterThan(0);
          for (const issue of body.issues) {
            expect(typeof issue.path).toBe("string");
            expect(typeof issue.message).toBe("string");
            expect(issue.message.length).toBeGreaterThan(0);
          }
          expect(await snapshotDb(ctx.db), invalid.label).toEqual(before);
        });
      }),
      { numRuns: NUM_RUNS }
    );
  });
});
