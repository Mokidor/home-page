import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { describe, expect, it } from "vitest";

import * as schema from "./schema";
import { groups, links, pages, engines } from "./schema";
import { migrate } from "./migrate";

const EXPECTED_TABLES = [
  "pages",
  "groups",
  "links",
  "engines",
  "settings",
  "css_revisions",
  "sessions",
  "login_attempts",
] as const;

function createMemoryDb() {
  const client = createClient({ url: "file::memory:" });
  const db = drizzle(client, { schema });
  return { client, db };
}

describe("migrate", () => {
  it("creates all eight application tables", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);

      const rows = await db.all<{ name: string }>(
        sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
      );
      const names = new Set(rows.map((r) => r.name));

      for (const table of EXPECTED_TABLES) {
        expect(names.has(table), `missing table: ${table}`).toBe(true);
      }
      expect(names.has("__drizzle_migrations")).toBe(true);
    } finally {
      client.close();
    }
  });

  it("enforces unique indexes on pages.slug and engines.bang", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = Date.now();

      await db.insert(pages).values({
        slug: "home",
        name: "Home",
        position: 1024,
        isPrivate: 0,
        createdAt: now,
        updatedAt: now,
      });

      await expect(
        db.insert(pages).values({
          slug: "home",
          name: "Home 2",
          position: 2048,
          isPrivate: 0,
          createdAt: now,
          updatedAt: now,
        })
      ).rejects.toThrow();

      await db.insert(engines).values({
        name: "Google",
        urlTemplate: "https://www.google.com/search?q={q}",
        bang: "g",
        position: 1024,
        isDefault: 1,
      });

      await expect(
        db.insert(engines).values({
          name: "Other",
          urlTemplate: "https://example.com/?q={q}",
          bang: "g",
          position: 2048,
          isDefault: 0,
        })
      ).rejects.toThrow();
    } finally {
      client.close();
    }
  });

  it("cascades delete from pages → groups → links", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = Date.now();

      const [page] = await db
        .insert(pages)
        .values({
          slug: "cascade-page",
          name: "Cascade",
          position: 1024,
          isPrivate: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: pages.id });

      const [group] = await db
        .insert(groups)
        .values({
          pageId: page!.id,
          name: "G",
          position: 1024,
          collapsed: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: groups.id });

      await db.insert(links).values({
        groupId: group!.id,
        title: "Example",
        url: "https://example.com",
        position: 1024,
        createdAt: now,
        updatedAt: now,
      });

      await db.delete(groups).where(eq(groups.id, group!.id));
      const linksAfterGroupDelete = await db
        .select({ id: links.id })
        .from(links);
      expect(linksAfterGroupDelete).toHaveLength(0);

      const [page2] = await db
        .insert(pages)
        .values({
          slug: "cascade-page-2",
          name: "Cascade 2",
          position: 1024,
          isPrivate: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: pages.id });

      const [group2] = await db
        .insert(groups)
        .values({
          pageId: page2!.id,
          name: "G2",
          position: 1024,
          collapsed: 0,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: groups.id });

      await db.insert(links).values({
        groupId: group2!.id,
        title: "Example 2",
        url: "https://example.org",
        position: 1024,
        createdAt: now,
        updatedAt: now,
      });

      await db.delete(pages).where(eq(pages.id, page2!.id));

      const groupsLeft = await db
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.pageId, page2!.id));
      const linksLeft = await db.select({ id: links.id }).from(links);

      expect(groupsLeft).toHaveLength(0);
      expect(linksLeft).toHaveLength(0);
    } finally {
      client.close();
    }
  });
});

describe("worker migrate isolation", () => {
  /**
   * Task 8.1 will add apps/server/src/worker.ts.
   * CF worker must never import programmatic migrate (wrangler owns D1 migrations).
   * When the file is absent, this check is a no-op with an explicit note.
   * When present, any migrate import fails the suite.
   */
  it("apps/server/src/worker.ts does not import migrate (when present)", () => {
    const repoRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../.."
    );
    const workerPath = path.join(repoRoot, "apps/server/src/worker.ts");

    if (!fs.existsSync(workerPath)) {
      // worker.ts not landed yet (task 8.1). Isolation enforced once the file exists.
      expect(fs.existsSync(workerPath)).toBe(false);
      return;
    }

    const source = fs.readFileSync(workerPath, "utf8");

    expect(source).not.toMatch(
      /from\s+["']@beacon\/db\/migrate["']/
    );
    expect(source).not.toMatch(
      /import\s*\(\s*["']@beacon\/db\/migrate["']\s*\)/
    );
    expect(source).not.toMatch(
      /require\s*\(\s*["']@beacon\/db\/migrate["']\s*\)/
    );
    // Block relative imports of packages/db migrate entry as well.
    expect(source).not.toMatch(
      /from\s+["'][^"']*\/migrate(?:\.ts)?["']/
    );
  });
});
