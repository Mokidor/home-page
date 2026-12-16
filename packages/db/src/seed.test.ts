import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { describe, expect, it } from "vitest";

import * as schema from "./schema";
import { engines, groups, links, pages, settings } from "./schema";
import { MAX_BOUND_PARAMS } from "./helpers/chunk";
import { migrate } from "./migrate";
import { DEFAULT_GROUP_SPECS, seed } from "./seed";

/** Same cap the import route uses for statements inside one db.batch. */
const MAX_STATEMENTS_PER_BATCH = 50;

const DEFAULT_GROUP_COUNT = DEFAULT_GROUP_SPECS.length;
const DEFAULT_LINK_COUNT = DEFAULT_GROUP_SPECS.reduce(
  (sum, g) => sum + g.links.length,
  0
);

function createMemoryDb() {
  const client = createClient({ url: "file::memory:" });
  const db = drizzle(client, { schema });
  return { client, db };
}

type SqlLog = { sql: string; params: unknown[] };

/**
 * Wrap db.batch so tests can measure statements per batch and bound params per
 * statement against the D1 limits, on the real statements seed submits.
 */
function recordBatches(db: ReturnType<typeof createMemoryDb>["db"]): SqlLog[][] {
  const batches: SqlLog[][] = [];
  const target = db as unknown as {
    batch: (stmts: unknown[]) => Promise<unknown>;
  };
  const original = target.batch.bind(target);
  target.batch = (stmts: unknown[]) => {
    batches.push(
      stmts.map((s) => (s as { toSQL: () => SqlLog }).toSQL())
    );
    return original(stmts);
  };
  return batches;
}

describe("seed", () => {
  it("inserts built-in engines, home page, default groups + links, and schema_version", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      await seed(db);

      const engineRows = await db.select().from(engines);
      expect(engineRows).toHaveLength(4);
      expect(engineRows.map((e) => e.bang).sort()).toEqual(
        ["b", "bd", "ddg", "g"].sort()
      );
      expect(engineRows.filter((e) => e.isDefault === 1)).toHaveLength(1);

      const pageRows = await db.select().from(pages);
      expect(pageRows).toHaveLength(1);
      expect(pageRows[0]?.slug).toBe("home");

      const groupRows = await db.select().from(groups);
      expect(groupRows).toHaveLength(DEFAULT_GROUP_COUNT);
      expect(groupRows.map((g) => g.name)).toEqual(["Cloud", "Daily"]);
      expect(groupRows.map((g) => g.position)).toEqual([1024, 2048]);
      for (const g of groupRows) {
        expect(g.pageId).toBe(pageRows[0]?.id);
        expect(g.icon).toBeNull();
      }

      const settingRows = await db.select().from(settings);
      expect(settingRows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: "schema_version",
            value: JSON.stringify(1),
          }),
        ])
      );
    } finally {
      client.close();
    }
  });

  it("default links belong to the right group with favicon icons and sparse positions", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      await seed(db);

      const groupRows = await db.select().from(groups);
      const linkRows = await db.select().from(links);
      expect(linkRows).toHaveLength(DEFAULT_LINK_COUNT);

      const groupIdByName = new Map(groupRows.map((g) => [g.name, g.id]));
      for (const spec of DEFAULT_GROUP_SPECS) {
        const gid = groupIdByName.get(spec.name)!;
        const own = linkRows
          .filter((l) => l.groupId === gid)
          .sort((a, b) => a.position - b.position);
        expect(own.map((l) => l.title)).toEqual(spec.links.map((l) => l.title));
        expect(own.map((l) => l.url)).toEqual(spec.links.map((l) => l.url));
        expect(own.map((l) => l.position)).toEqual(
          spec.links.map((_, i) => 1024 * (i + 1))
        );
      }

      for (const l of linkRows) {
        expect(l.iconType).toBe("favicon");
        expect(l.iconValue).toBeNull();
        expect(l.description).toBeNull();
        expect(l.accent).toBeNull();
        expect(l.size).toBe("1x");
        expect(l.createdAt).toBe(l.updatedAt);
      }
      // Every seeded row shares one timestamp.
      expect(new Set(linkRows.map((l) => l.createdAt)).size).toBe(1);
    } finally {
      client.close();
    }
  });

  it("all default links use favicon iconType for automatic icon derivation", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      await seed(db);

      const linkRows = await db.select().from(links);
      expect(linkRows).toHaveLength(DEFAULT_LINK_COUNT);
      expect(linkRows.every((l) => l.iconType === "favicon")).toBe(true);
      expect(linkRows.every((l) => l.iconValue === null)).toBe(true);
    } finally {
      client.close();
    }
  });

  it("keeps every batch within 50 statements and 100 bound params per statement", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const batches = recordBatches(db);
      await seed(db);

      expect(batches.length).toBeGreaterThan(0);
      for (const batch of batches) {
        expect(batch.length).toBeLessThanOrEqual(MAX_STATEMENTS_PER_BATCH);
        for (const stmt of batch) {
          expect(stmt.params.length).toBeLessThanOrEqual(MAX_BOUND_PARAMS);
        }
      }
      // Links are split across statements, never one insert hugging the cap.
      const linkStatements = batches
        .flat()
        .filter((s) => /insert into "links"/i.test(s.sql));
      expect(linkStatements.length).toBeGreaterThan(1);
      for (const stmt of linkStatements) {
        expect(stmt.params.length).toBeLessThanOrEqual(
          Math.floor(MAX_BOUND_PARAMS / 2)
        );
      }
    } finally {
      client.close();
    }
  });

  it("is idempotent: second run does not duplicate engines/pages/groups/links", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      await seed(db);
      await seed(db);

      const engineCount = (await db.select().from(engines)).length;
      const pageCount = (await db.select().from(pages)).length;
      const groupCount = (await db.select().from(groups)).length;
      const linkCount = (await db.select().from(links)).length;
      const settingCount = (await db.select().from(settings)).length;

      expect(engineCount).toBe(4);
      expect(pageCount).toBe(1);
      expect(groupCount).toBe(DEFAULT_GROUP_COUNT);
      expect(linkCount).toBe(DEFAULT_LINK_COUNT);
      expect(settingCount).toBe(1);
    } finally {
      client.close();
    }
  });

  it("repairs when only schema_version exists (content empty)", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      await db.batch([
        db.insert(settings).values({
          key: "schema_version",
          value: JSON.stringify(1),
        }),
      ]);

      await seed(db);

      expect((await db.select().from(engines)).length).toBe(4);
      expect((await db.select().from(pages)).length).toBe(1);
      expect((await db.select().from(groups)).length).toBe(DEFAULT_GROUP_COUNT);
      expect((await db.select().from(links)).length).toBe(DEFAULT_LINK_COUNT);
      expect((await db.select().from(settings)).length).toBe(1);

      await seed(db);
      expect((await db.select().from(engines)).length).toBe(4);
      expect((await db.select().from(links)).length).toBe(DEFAULT_LINK_COUNT);
    } finally {
      client.close();
    }
  });

  it("keeps a renamed page and an intentionally empty tree on restart", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      await seed(db);
      await db.batch([
        db.update(pages).set({ slug: "work", name: "Work" }),
        db.delete(groups),
      ]);
      const batches = recordBatches(db);
      await seed(db);
      expect((await db.select().from(pages)).map((p) => p.slug)).toEqual(["work"]);
      expect(await db.select().from(groups)).toEqual([]);
      expect(await db.select().from(links)).toEqual([]);
      expect(batches).toHaveLength(0);
    } finally {
      client.close();
    }
  });

  it("repairs partial seed: engines+page without groups get the default tree", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = Date.now();
      // Simulate crash mid-seed: engines + home page only
      await db.batch([
        db.insert(engines).values([
          {
            name: "Google",
            urlTemplate: "https://www.google.com/search?q={q}",
            bang: "g",
            position: 1024,
            isDefault: 1,
          },
        ]),
        db.insert(pages).values({
          slug: "home",
          name: "Home",
          icon: null,
          position: 1024,
          isPrivate: 0,
          createdAt: now,
          updatedAt: now,
        }),
      ]);

      expect((await db.select().from(groups)).length).toBe(0);

      await seed(db);

      const groupRows = await db.select().from(groups);
      expect(groupRows.map((g) => g.name)).toEqual(["Cloud", "Daily"]);
      expect((await db.select().from(links)).length).toBe(DEFAULT_LINK_COUNT);

      const settingRows = await db.select().from(settings);
      expect(settingRows.some((s) => s.key === "schema_version")).toBe(true);

      // Still idempotent after repair
      await seed(db);
      expect((await db.select().from(groups)).length).toBe(DEFAULT_GROUP_COUNT);
      expect((await db.select().from(links)).length).toBe(DEFAULT_LINK_COUNT);
    } finally {
      client.close();
    }
  });

  it("never pushes default bookmarks into a user-owned tree", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = Date.now();
      // User built their own page + group, then wiped engines/schema_version.
      await db.batch([
        db.insert(pages).values({
          slug: "work",
          name: "Work",
          icon: null,
          position: 1024,
          isPrivate: 0,
          createdAt: now,
          updatedAt: now,
        }),
      ]);
      const [work] = await db.select().from(pages);
      await db.batch([
        db.insert(groups).values({
          pageId: work!.id,
          name: "Mine",
          icon: null,
          position: 1024,
          collapsed: 0,
          createdAt: now,
          updatedAt: now,
        }),
      ]);

      await seed(db);

      const groupRows = await db.select().from(groups);
      expect(groupRows.map((g) => g.name)).toEqual(["Mine"]);
      expect((await db.select().from(links)).length).toBe(0);
      // Missing engines / home page / schema_version are still repaired.
      expect((await db.select().from(engines)).length).toBe(4);
      expect(
        (await db.select().from(pages)).some((p) => p.slug === "home")
      ).toBe(true);
    } finally {
      client.close();
    }
  });
});
