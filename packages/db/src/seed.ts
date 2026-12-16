import { eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { DrizzleDB } from "./index";
import { MAX_BOUND_PARAMS, chunkByParamLimit } from "./helpers/chunk";
import { POSITION_STEP } from "./helpers/position";
import { engines, groups, links, pages, settings } from "./schema";

const BUILTIN_ENGINES = [
  {
    name: "Google",
    urlTemplate: "https://www.google.com/search?q={q}",
    bang: "g",
    position: POSITION_STEP,
    isDefault: 1,
  },
  {
    name: "Bing",
    urlTemplate: "https://www.bing.com/search?q={q}",
    bang: "b",
    position: POSITION_STEP * 2,
    isDefault: 0,
  },
  {
    name: "百度",
    urlTemplate: "https://www.baidu.com/s?wd={q}",
    bang: "bd",
    position: POSITION_STEP * 3,
    isDefault: 0,
  },
  {
    name: "DuckDuckGo",
    urlTemplate: "https://duckduckgo.com/?q={q}",
    bang: "ddg",
    position: POSITION_STEP * 4,
    isDefault: 0,
  },
] as const;

const HOME_SLUG = "home";
/** Fixed id so full seed can insert page+group+links in one db.batch (R1 partial-seed). */
const HOME_PAGE_ID = 1;

/**
 * Fixed group ids for the same reason as HOME_PAGE_ID: a single db.batch cannot
 * read `.returning()` of its own earlier statements, so default links need the
 * group ids up front. Only ever used when the groups table is empty, so the
 * explicit ids cannot collide with user rows.
 */
const CLOUD_GROUP_ID = 1;
const DAILY_GROUP_ID = 2;

/**
 * Default links use `iconType: "favicon"`: the card component auto-derives
 * the site icon from the URL hostname via multi-source fallback (Google S2 ->
 * DuckDuckGo -> /favicon.ico). This gives a rich first-paint with real brand
 * icons while gracefully degrading to a letter placeholder offline.
 */
type SeedLinkSpec = { title: string; url: string };

type SeedGroupSpec = {
  id: number;
  name: string;
  position: number;
  links: readonly SeedLinkSpec[];
};

/**
 * Default bookmark tree for a fresh install: two groups under the home page so
 * the first paint is never an empty state. Links use favicon auto-detection;
 * the multi-source fallback ensures icons load even if one provider is blocked.
 * Group icons stay null: the group header does not render one.
 */
export const DEFAULT_GROUP_SPECS: readonly SeedGroupSpec[] = [
  {
    id: CLOUD_GROUP_ID,
    name: "Cloud",
    position: POSITION_STEP,
    links: [
      { title: "Cloudflare", url: "https://dash.cloudflare.com/" },
      { title: "GitHub", url: "https://github.com/" },
      { title: "Vercel", url: "https://vercel.com/dashboard" },
      { title: "Docker Hub", url: "https://hub.docker.com/" },
    ],
  },
  {
    id: DAILY_GROUP_ID,
    name: "Daily",
    position: POSITION_STEP * 2,
    links: [
      { title: "Gmail", url: "https://mail.google.com/" },
      { title: "Google Drive", url: "https://drive.google.com/" },
      { title: "YouTube", url: "https://www.youtube.com/" },
      { title: "Notion", url: "https://www.notion.so/" },
    ],
  },
] as const;

/** Bound parameters per inserted row (all writable columns are given). */
const PARAMS_PER_GROUP_ROW = 8;
const PARAMS_PER_LINK_ROW = 11;

/**
 * Half of D1's 100 bound-parameter cap. Seed rows are few, so trading a couple
 * of extra statements for headroom keeps every insert far from the limit even
 * if links/groups gain columns later.
 */
const SEED_PARAM_BUDGET = Math.floor(MAX_BOUND_PARAMS / 2);

/** Same per-batch statement budget as the import route (R34 AC17). */
const MAX_STATEMENTS_PER_BATCH = 50;

type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

function asBatch(stmts: BatchItem<"sqlite">[]): SqliteBatch {
  if (stmts.length === 0) {
    throw new Error("seed: batch requires at least one statement");
  }
  if (stmts.length > MAX_STATEMENTS_PER_BATCH) {
    throw new Error(
      `seed: batch exceeds ${MAX_STATEMENTS_PER_BATCH} statements (${stmts.length})`
    );
  }
  return stmts as SqliteBatch;
}

/**
 * Statements that create the default groups plus their link cards.
 * Multi-row inserts are chunked by bound-parameter budget, never a single
 * statement sitting right under the D1 cap.
 */
function defaultTreeStatements(
  db: DrizzleDB,
  pageId: number,
  now: number
): BatchItem<"sqlite">[] {
  const groupRows = DEFAULT_GROUP_SPECS.map((g) => ({
    id: g.id,
    pageId,
    name: g.name,
    icon: null,
    position: g.position,
    collapsed: 0,
    createdAt: now,
    updatedAt: now,
  }));

  const linkRows = DEFAULT_GROUP_SPECS.flatMap((g) =>
    g.links.map((l, i) => ({
      groupId: g.id,
      title: l.title,
      url: l.url,
      description: null,
      iconType: "favicon",
      iconValue: null,
      accent: null,
      size: "1x",
      position: POSITION_STEP * (i + 1),
      createdAt: now,
      updatedAt: now,
    }))
  );

  const stmts: BatchItem<"sqlite">[] = [];
  for (const chunk of chunkByParamLimit(
    groupRows,
    PARAMS_PER_GROUP_ROW,
    SEED_PARAM_BUDGET
  )) {
    stmts.push(db.insert(groups).values(chunk));
  }
  for (const chunk of chunkByParamLimit(
    linkRows,
    PARAMS_PER_LINK_ROW,
    SEED_PARAM_BUDGET
  )) {
    stmts.push(db.insert(links).values(chunk));
  }
  return stmts;
}

/**
 * Seed / repair database with built-in engines, default page/groups/links,
 * schema_version.
 * Idempotent and self-healing:
 * - truly empty content DB: single batch with explicit page + group ids
 * - residual settings (schema_version only) or partial content: repair path
 * Writes use db.batch([...]) only (interactive transactions forbidden).
 *
 * A versioned database with a page already has a user-owned tree, even if
 * all groups were removed or the original home page was renamed or replaced.
 */
export async function seed(db: DrizzleDB): Promise<void> {
  await db.run(sql`PRAGMA foreign_keys = ON`);

  const now = Date.now();

  const engineRows = await db.select({ id: engines.id }).from(engines).limit(1);
  const pageRows = await db
    .select({ id: pages.id, slug: pages.slug })
    .from(pages);
  const versionRows = await db
    .select({ key: settings.key })
    .from(settings)
    .where(eq(settings.key, "schema_version"))
    .limit(1);

  if (versionRows.length > 0 && pageRows.length > 0) {
    if (engineRows.length === 0) {
      await db.batch([db.insert(engines).values([...BUILTIN_ENGINES])]);
    }
    return;
  }

  /** No tree at all: safe to write the default groups + links. */
  const groupRows = await db.select({ id: groups.id }).from(groups).limit(1);
  const linkRows = await db.select({ id: links.id }).from(links).limit(1);
  const treeEmpty = groupRows.length === 0 && linkRows.length === 0;

  // Full empty install only when content AND schema_version are absent.
  // If version row already exists (wiped content), use repair path (R01).
  const contentEmpty =
    engineRows.length === 0 && pageRows.length === 0 && treeEmpty;

  if (contentEmpty && versionRows.length === 0) {
    await db.batch(
      asBatch([
        db.insert(engines).values([...BUILTIN_ENGINES]),
        db.insert(pages).values({
          id: HOME_PAGE_ID,
          slug: HOME_SLUG,
          name: "Home",
          icon: null,
          position: POSITION_STEP,
          isPrivate: 0,
          createdAt: now,
          updatedAt: now,
        }),
        db.insert(settings).values({
          key: "schema_version",
          value: JSON.stringify(1),
        }),
        ...defaultTreeStatements(db, HOME_PAGE_ID, now),
      ])
    );
    return;
  }

  // --- Repair path: fill only missing pieces without duplicating ---
  if (engineRows.length === 0) {
    await db.batch([db.insert(engines).values([...BUILTIN_ENGINES])]);
  }

  let home = pageRows.find((p) => p.slug === HOME_SLUG);
  if (!home) {
    // Prefer fixed id when free so later group insert can use HOME_PAGE_ID.
    const idTaken = pageRows.some((p) => p.id === HOME_PAGE_ID);
    await db.batch([
      db.insert(pages).values({
        ...(idTaken ? {} : { id: HOME_PAGE_ID }),
        slug: HOME_SLUG,
        name: "Home",
        icon: null,
        position: POSITION_STEP,
        isPrivate: 0,
        createdAt: now,
        updatedAt: now,
      }),
    ]);
    const [created] = await db
      .select({ id: pages.id, slug: pages.slug })
      .from(pages)
      .where(eq(pages.slug, HOME_SLUG))
      .limit(1);
    home = created;
  }

  if (!home) {
    throw new Error("seed: failed to ensure home page");
  }

  if (treeEmpty) {
    // Re-read: the snapshot above may be stale if another process seeded
    // concurrently. Only an empty tree gets the default bookmarks.
    const liveGroups = await db.select({ id: groups.id }).from(groups).limit(1);
    const liveLinks = await db.select({ id: links.id }).from(links).limit(1);
    if (liveGroups.length === 0 && liveLinks.length === 0) {
      await db.batch(asBatch(defaultTreeStatements(db, home.id, now)));
    }
  }

  if (versionRows.length === 0) {
    await db.batch([
      db.insert(settings).values({
        key: "schema_version",
        value: JSON.stringify(1),
      }),
    ]);
  }
}
