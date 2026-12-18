/**
 * Import route — POST /api/import (admin-only).
 * Replace + merge logic (design §D.4).
 * Preflight is fully read-only; zero writes on validation failure.
 * All writes via db.batch; interactive transactions are forbidden by iron rule 1.
 *
 * ---------------------------------------------------------------------------
 * Atomicity boundary (replace strategy)
 * ---------------------------------------------------------------------------
 * D1 exposes no interactive transactions, but a single `db.batch([...])` IS an
 * implicit transaction on both D1 and libsql: every statement commits or none
 * does. Replace therefore builds ONE statement plan, ordered
 *
 *   [delete old links, delete old groups, delete old pages,
 *    insert new pages, insert new groups, insert new links]
 *
 * and submits it as ONE batch whenever the plan fits the batch budget of
 * MAX_STATEMENTS_PER_BATCH (50, R34 AC17). Deletes precede inserts inside that
 * batch, so the UNIQUE slug constraint can never collide and no `tmp-import-*`
 * staging rows are needed (this supersedes KD-14 / R34 AC9's rename-then-delete
 * staging, which only existed to survive multi-batch execution). New primary
 * keys are assigned explicitly (max existing id + offset) because a single
 * batch cannot read `.returning()` values of its own earlier statements.
 * Multi-row `values([...])` inserts keep every statement under the D1 limit of
 * 100 bound parameters.
 *
 * Where the boundary sits: a payload at IMPORT_SOFT_LIMITS needs about 89
 * insert statements (40 pages / 12 per statement, 120 groups / 12, 600 links /
 * 8), plus one delete statement per 100 existing rows. Such a plan cannot fit
 * in 50 statements, so large imports are submitted as ordered chunks of <= 50
 * statements instead:
 *
 *   - plan <= 50 statements: strictly atomic, all-or-nothing. This covers the
 *     everyday case (a few hundred links or fewer with a comparable live tree).
 *   - plan > 50 statements: NOT atomic. Chunks are ordered so that every delete
 *     runs before any insert, so a mid-plan failure leaves a partially written
 *     NEW tree - never old+new duplicates, never a staged/temporary record.
 *     A single retry of the same import repairs it.
 *
 * Legacy `tmp-import-*` rows (interrupted staged replace from an older build,
 * or a hand-crafted slug) are filtered on every read path that renders the site
 * (lib/tmp-import.ts, used by bootstrap and export), so an intermediate state
 * is never presented as real data, and any successful replace deletes them
 * along with the rest of the old tree.
 */

import { eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { Hono } from "hono";
import {
  chunkByParamLimit,
  engines,
  groups,
  links,
  pages,
  settings,
} from "@beacon/db";
import {
  ErrorCode,
  IMPORT_SOFT_LIMITS,
  SETTINGS_WRITABLE_KEY_SET,
  VAULT_PAGE_SLUG,
  importRequestSchema,
  normalizeEngineDefaults,
  settingsValueSchemas,
} from "@beacon/shared";
import type { z } from "zod";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";

type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const MAX_STATEMENTS_PER_BATCH = 50;

function zodIssues(err: z.ZodError) {
  return err.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
}

function asBatch(stmts: BatchItem<"sqlite">[]): SqliteBatch {
  if (stmts.length === 0) {
    throw new Error("batch requires at least one statement");
  }
  return stmts as SqliteBatch;
}

/**
 * Run statements in chunks of MAX_STATEMENTS_PER_BATCH via db.batch.
 * Returns concatenated results. Used by merge paths, which need `.returning()`
 * ids of earlier statements and are additive (no destructive intermediate).
 */
async function runChunked(
  db: AppDeps["db"],
  stmts: BatchItem<"sqlite">[]
): Promise<unknown[]> {
  const results: unknown[] = [];
  for (let i = 0; i < stmts.length; i += MAX_STATEMENTS_PER_BATCH) {
    const chunk = stmts.slice(i, i + MAX_STATEMENTS_PER_BATCH);
    const res = await db.batch(asBatch(chunk));
    results.push(...res);
  }
  return results;
}

/**
 * Upper bound of statements submitted as ONE atomic batch.
 * Equal to the per-batch statement cap (R34 AC17): a plan is either small
 * enough to be one atomic batch, or it is split into ordered chunks of the
 * same size. Never larger, so the cap holds on every code path.
 */
const MAX_ATOMIC_BATCH_STATEMENTS = MAX_STATEMENTS_PER_BATCH;

/**
 * Execute a destructive plan (deletes first, inserts after).
 *
 * Fits in one batch: strictly atomic (all-or-nothing).
 * Does not fit: ordered chunks of MAX_STATEMENTS_PER_BATCH. Not atomic, but the
 * delete-first ordering means a mid-plan failure leaves a partially inserted
 * NEW tree, never old+new duplicates and never a staged/temporary record.
 */
async function runDestructivePlan(
  db: AppDeps["db"],
  stmts: BatchItem<"sqlite">[]
): Promise<void> {
  if (stmts.length === 0) return;
  if (stmts.length <= MAX_ATOMIC_BATCH_STATEMENTS) {
    await db.batch(asBatch(stmts));
    return;
  }
  await runChunked(db, stmts);
}

/** Largest id present, or 0 for an empty table. */
function maxId(rows: ReadonlyArray<{ id: number }>): number {
  let out = 0;
  for (const row of rows) {
    if (row.id > out) out = row.id;
  }
  return out;
}

/** Bound parameters per inserted row (must stay <= 100 per statement). */
const PARAMS_PER_PAGE_ROW = 8;
const PARAMS_PER_GROUP_ROW = 8;
const PARAMS_PER_LINK_ROW = 13;
const PARAMS_PER_ENGINE_ROW = 7;

export function importRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  const now = () => deps.now?.() ?? Date.now();

  app.post("/", requireAdmin, async (c) => {
    // -----------------------------------------------------------------------
    // Parse body
    // -----------------------------------------------------------------------
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: "请求体无效",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Invalid JSON body" }],
        },
        400
      );
    }

    const parsed = importRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: zodIssues(parsed.error),
        },
        400
      );
    }

    const { bundle, strategy, include } = parsed.data;
    const includeSet = new Set(include);
    const data = bundle.data;

    // -----------------------------------------------------------------------
    // D.4.0 Preflight — ALL read-only, before ANY mutation
    // -----------------------------------------------------------------------

    // 2. Soft caps check
    if (includeSet.has("tree")) {
      if (data.pages.length > IMPORT_SOFT_LIMITS.pages) {
        return c.json(
          {
            error: `pages 超出软限制 (${IMPORT_SOFT_LIMITS.pages})`,
            code: ErrorCode.VALIDATION_FAILED,
            issues: [
              {
                path: "bundle.data.pages",
                message: `exceeds soft limit of ${IMPORT_SOFT_LIMITS.pages}`,
              },
            ],
          },
          400
        );
      }
      if (data.groups.length > IMPORT_SOFT_LIMITS.groups) {
        return c.json(
          {
            error: `groups 超出软限制 (${IMPORT_SOFT_LIMITS.groups})`,
            code: ErrorCode.VALIDATION_FAILED,
            issues: [
              {
                path: "bundle.data.groups",
                message: `exceeds soft limit of ${IMPORT_SOFT_LIMITS.groups}`,
              },
            ],
          },
          400
        );
      }
      if (data.links.length > IMPORT_SOFT_LIMITS.links) {
        return c.json(
          {
            error: `links 超出软限制 (${IMPORT_SOFT_LIMITS.links})`,
            code: ErrorCode.VALIDATION_FAILED,
            issues: [
              {
                path: "bundle.data.links",
                message: `exceeds soft limit of ${IMPORT_SOFT_LIMITS.links}`,
              },
            ],
          },
          400
        );
      }
    }

    if (includeSet.has("engines")) {
      const engineCount = data.engines?.length ?? 0;
      if (engineCount > IMPORT_SOFT_LIMITS.engines) {
        return c.json(
          {
            error: `engines 超出软限制 (${IMPORT_SOFT_LIMITS.engines})`,
            code: ErrorCode.VALIDATION_FAILED,
            issues: [
              {
                path: "bundle.data.engines",
                message: `exceeds soft limit of ${IMPORT_SOFT_LIMITS.engines}`,
              },
            ],
          },
          400
        );
      }
    }

    // 3. Settings validation (only writable keys; unknown/secret ignored)
    const validatedSettings: Array<[string, unknown]> = [];
    /**
     * Keys a merge import never writes.
     *
     * `visitor_mode` decides whether the whole site is readable by guests.
     * Merge is the non-destructive default strategy (and the one the UI uses
     * without a confirm dialog), so letting a bundle flip site exposure there
     * would be a silent security change. Replace still applies it: replace is
     * explicit and gated by `confirmReplace: true`.
     *
     * Appearance keys (`custom_css`, `wallpaper`, `preset`, ...) ARE still
     * applied in merge mode, but the settings slice is now opt-in and labelled
     * in the UI (apps/web/src/features/settings/DataSection.tsx), so the
     * overwrite is disclosed rather than silent.
     */
    const MERGE_PROTECTED_SETTINGS_KEYS: ReadonlySet<string> = new Set([
      "visitor_mode",
    ]);
    const skippedSettingsKeys: string[] = [];
    if (includeSet.has("settings") && data.settings) {
      for (const [key, value] of Object.entries(data.settings)) {
        if (!SETTINGS_WRITABLE_KEY_SET.has(key)) continue; // skip unknown/secret
        const schema = settingsValueSchemas[key as keyof typeof settingsValueSchemas];
        if (!schema) continue;
        // Validate every writable key even when it will not be written, so the
        // 400 contract does not depend on the strategy.
        const result = schema.safeParse(value);
        if (!result.success) {
          return c.json(
            {
              error: `设置键 "${key}" 校验失败`,
              code: ErrorCode.VALIDATION_FAILED,
              issues: result.error.issues.map((i) => ({
                path: `bundle.data.settings.${key}.${i.path.join(".")}`,
                message: i.message,
              })),
            },
            400
          );
        }
        if (strategy === "merge" && MERGE_PROTECTED_SETTINGS_KEYS.has(key)) {
          skippedSettingsKeys.push(key);
          continue;
        }
        validatedSettings.push([key, result.data]);
      }
    }

    // 4. Tree referential integrity + slug uniqueness
    if (includeSet.has("tree")) {
      const bundlePageIds = new Set(data.pages.map((p) => p.id));
      const bundleGroupIds = new Set(data.groups.map((g) => g.id));

      for (const g of data.groups) {
        if (!bundlePageIds.has(g.pageId)) {
          return c.json(
            {
              error: "引用完整性错误: group.pageId 不存在于 bundle pages",
              code: ErrorCode.VALIDATION_FAILED,
              issues: [
                {
                  path: "bundle.data.groups",
                  message: `group id=${g.id} references missing pageId=${g.pageId}`,
                },
              ],
            },
            400
          );
        }
      }

      for (const l of data.links) {
        if (!bundleGroupIds.has(l.groupId)) {
          return c.json(
            {
              error: "引用完整性错误: link.groupId 不存在于 bundle groups",
              code: ErrorCode.VALIDATION_FAILED,
              issues: [
                {
                  path: "bundle.data.links",
                  message: `link id=${l.id} references missing groupId=${l.groupId}`,
                },
              ],
            },
            400
          );
        }
      }

      // Slug uniqueness within bundle
      const slugSet = new Set<string>();
      for (const p of data.pages) {
        if (slugSet.has(p.slug)) {
          return c.json(
            {
              error: `bundle 内 slug 重复: ${p.slug}`,
              code: ErrorCode.VALIDATION_FAILED,
              issues: [
                {
                  path: "bundle.data.pages",
                  message: `duplicate slug: ${p.slug}`,
                },
              ],
            },
            400
          );
        }
        slugSet.add(p.slug);
      }
    }

    // 5. Engines: at least 1
    if (includeSet.has("engines")) {
      if (!data.engines || data.engines.length < 1) {
        return c.json(
          {
            error: "engines 导入至少需要 1 个引擎",
            code: ErrorCode.VALIDATION_FAILED,
            issues: [
              {
                path: "bundle.data.engines",
                message: "at least 1 engine required",
              },
            ],
          },
          400
        );
      }
    }

    // -----------------------------------------------------------------------
    // MUTATION PHASE — preflight passed, proceed with writes
    // -----------------------------------------------------------------------

    const counts = {
      pages: 0,
      groups: 0,
      links: 0,
      engines: undefined as number | undefined,
      settings: undefined as number | undefined,
    };

    // -----------------------------------------------------------------------
    // D.4.1 Tree replace — ONE ordered plan (delete old tree, insert new),
    // submitted as ONE batch when it fits the 50-statement budget and as
    // delete-first chunks when it does not (see the atomicity boundary at the
    // top of this file).
    // Staged `tmp-import-*` slugs are no longer needed: deletes run before the
    // inserts, so UNIQUE(slug) never collides, a single-batch failure rolls the
    // whole plan back, and a chunked failure can only leave a partial NEW tree
    // (never a duplicate tree, never a leftover staging row).
    // -----------------------------------------------------------------------
    if (includeSet.has("tree") && strategy === "replace") {
      const ts = now();

      // Read-only phase: delete targets (KD-14 explicit id lists) + pk bases.
      const existingPages = await db
        .select({ id: pages.id, slug: pages.slug })
        .from(pages);
      const existingGroups = await db
        .select({ id: groups.id, pageId: groups.pageId })
        .from(groups);
      const existingLinks = await db
        .select({ id: links.id, groupId: links.groupId })
        .from(links);

      const vaultPageIds = new Set(
        existingPages.filter((p) => p.slug === VAULT_PAGE_SLUG).map((p) => p.id)
      );
      const vaultGroupIds = new Set(
        existingGroups
          .filter((g) => vaultPageIds.has(g.pageId))
          .map((g) => g.id)
      );
      const deletablePages = existingPages.filter((p) => !vaultPageIds.has(p.id));
      const deletableGroups = existingGroups.filter((g) => !vaultGroupIds.has(g.id));
      const deletableLinks = existingLinks.filter((l) => !vaultGroupIds.has(l.groupId));

      // A single batch cannot read `.returning()` of its own earlier
      // statements, so file id -> db id remapping is computed up front from
      // explicit primary keys. Bases start above every live id; if a
      // concurrent writer took an id first, the batch fails and rolls back
      // instead of overwriting anything.
      const pageIdBase = maxId(existingPages);
      const groupIdBase = maxId(existingGroups);
      const linkIdBase = maxId(existingLinks);

      const pageMap = new Map<number, number>(); // fileId -> newDbId
      const pageRows = data.pages.map((p, i) => {
        const id = pageIdBase + 1 + i;
        pageMap.set(p.id, id);
        return {
          id,
          slug: p.slug,
          name: p.name,
          icon: p.icon,
          position: p.position,
          isPrivate: p.isPrivate ? 1 : 0,
          createdAt: ts,
          updatedAt: ts,
        };
      });

      const groupMap = new Map<number, number>(); // fileId -> newDbId
      const groupRows = data.groups.map((g, i) => {
        const id = groupIdBase + 1 + i;
        groupMap.set(g.id, id);
        return {
          id,
          pageId: pageMap.get(g.pageId)!,
          name: g.name,
          icon: g.icon,
          position: g.position,
          collapsed: g.collapsed ? 1 : 0,
          createdAt: ts,
          updatedAt: ts,
        };
      });

      const linkRows = data.links.map((l, i) => ({
        id: linkIdBase + 1 + i,
        groupId: groupMap.get(l.groupId)!,
        title: l.title,
        url: l.url,
        description: l.description,
        iconType: l.iconType,
        iconValue: l.iconValue,
        accent: l.accent,
        size: l.size,
        rarity: l.rarity ?? null,
        position: l.position,
        createdAt: ts,
        updatedAt: ts,
      }));

      const plan: BatchItem<"sqlite">[] = [];

      // Deletes first (links -> groups -> pages); CASCADE stays belt-and-braces.
      for (const chunk of chunkByParamLimit(
        deletableLinks.map((l) => l.id),
        1
      )) {
        plan.push(db.delete(links).where(inArray(links.id, chunk)));
      }
      for (const chunk of chunkByParamLimit(
        deletableGroups.map((g) => g.id),
        1
      )) {
        plan.push(db.delete(groups).where(inArray(groups.id, chunk)));
      }
      for (const chunk of chunkByParamLimit(
        deletablePages.map((p) => p.id),
        1
      )) {
        plan.push(db.delete(pages).where(inArray(pages.id, chunk)));
      }

      // Inserts: multi-row statements chunked to stay <= 100 bound params.
      for (const chunk of chunkByParamLimit(pageRows, PARAMS_PER_PAGE_ROW)) {
        plan.push(db.insert(pages).values(chunk));
      }
      for (const chunk of chunkByParamLimit(groupRows, PARAMS_PER_GROUP_ROW)) {
        plan.push(db.insert(groups).values(chunk));
      }
      for (const chunk of chunkByParamLimit(linkRows, PARAMS_PER_LINK_ROW)) {
        plan.push(db.insert(links).values(chunk));
      }

      await runDestructivePlan(db, plan);

      counts.pages = pageRows.length;
      counts.groups = groupRows.length;
      counts.links = linkRows.length;
    }

    // -----------------------------------------------------------------------
    // Tree merge (default strategy)
    // -----------------------------------------------------------------------
    if (includeSet.has("tree") && strategy === "merge") {
      const ts = now();

      // Load existing pages for slug matching
      const existingPages = await db.select().from(pages);
      const existingPageBySlug = new Map(existingPages.map((p) => [p.slug, p]));

      const pageMap = new Map<number, number>(); // fileId -> dbId

      // Pages: match by slug -> update; no match -> create
      const pageUpdateStmts: BatchItem<"sqlite">[] = [];
      const pageCreateEntries: Array<{ filePage: (typeof data.pages)[number]; position: number }> = [];

      for (const fp of data.pages) {
        const existing = existingPageBySlug.get(fp.slug);
        if (existing) {
          pageMap.set(fp.id, existing.id);
          pageUpdateStmts.push(
            db
              .update(pages)
              .set({
                name: fp.name,
                icon: fp.icon,
                isPrivate: fp.isPrivate ? 1 : 0,
                position: fp.position,
                updatedAt: ts,
              })
              .where(eq(pages.id, existing.id))
          );
          counts.pages++;
        } else {
          pageCreateEntries.push({ filePage: fp, position: fp.position });
        }
      }

      if (pageUpdateStmts.length > 0) {
        await runChunked(db, pageUpdateStmts);
      }

      // Create new pages
      if (pageCreateEntries.length > 0) {
        const createStmts: BatchItem<"sqlite">[] = pageCreateEntries.map(
          ({ filePage: fp }) =>
            db
              .insert(pages)
              .values({
                slug: fp.slug,
                name: fp.name,
                icon: fp.icon,
                position: fp.position,
                isPrivate: fp.isPrivate ? 1 : 0,
                createdAt: ts,
                updatedAt: ts,
              })
              .returning()
        );
        const createResults = await runChunked(db, createStmts);
        let idx = 0;
        for (const res of createResults) {
          const rows = res as Array<{ id: number }>;
          if (rows && rows.length > 0) {
            pageMap.set(pageCreateEntries[idx]!.filePage.id, rows[0]!.id);
          }
          idx++;
          counts.pages++;
        }
      }

      // Groups: match by (pageId, name) -> reuse; no match -> create
      const existingGroups = await db.select().from(groups);
      const existingGroupByPageAndName = new Map<
        number,
        Map<string, (typeof existingGroups)[number]>
      >();
      for (const group of existingGroups) {
        let byName = existingGroupByPageAndName.get(group.pageId);
        if (!byName) {
          byName = new Map();
          existingGroupByPageAndName.set(group.pageId, byName);
        }
        byName.set(group.name, group);
      }
      const groupMap = new Map<number, number>(); // fileId -> dbId

      const groupCreateEntries: Array<{ fileGroup: (typeof data.groups)[number] }> = [];
      for (const fg of data.groups) {
        const dbPageId = pageMap.get(fg.pageId);
        if (dbPageId === undefined) continue; // should not happen after preflight
        const match = existingGroupByPageAndName.get(dbPageId)?.get(fg.name);
        if (match) {
          groupMap.set(fg.id, match.id);
        } else {
          groupCreateEntries.push({ fileGroup: fg });
        }
      }

      if (groupCreateEntries.length > 0) {
        const createStmts: BatchItem<"sqlite">[] = groupCreateEntries.map(
          ({ fileGroup: fg }) =>
            db
              .insert(groups)
              .values({
                pageId: pageMap.get(fg.pageId)!,
                name: fg.name,
                icon: fg.icon,
                position: fg.position,
                collapsed: fg.collapsed ? 1 : 0,
                createdAt: ts,
                updatedAt: ts,
              })
              .returning()
        );
        const createResults = await runChunked(db, createStmts);
        let idx = 0;
        for (const res of createResults) {
          const rows = res as Array<{ id: number }>;
          if (rows && rows.length > 0) {
            groupMap.set(groupCreateEntries[idx]!.fileGroup.id, rows[0]!.id);
          }
          idx++;
        }
      }
      counts.groups = groupCreateEntries.length;

      // Links: match by (groupId, url) -> SKIP; no match -> create
      const existingLinks = await db.select().from(links);
      const existingLinkByGroupAndUrl = new Map<
        number,
        Map<string, (typeof existingLinks)[number]>
      >();
      for (const link of existingLinks) {
        let byUrl = existingLinkByGroupAndUrl.get(link.groupId);
        if (!byUrl) {
          byUrl = new Map();
          existingLinkByGroupAndUrl.set(link.groupId, byUrl);
        }
        byUrl.set(link.url, link);
      }
      const linkCreateEntries: Array<{ fileLink: (typeof data.links)[number] }> = [];

      for (const fl of data.links) {
        const dbGroupId = groupMap.get(fl.groupId);
        if (dbGroupId === undefined) continue; // should not happen after preflight
        const match = existingLinkByGroupAndUrl.get(dbGroupId)?.get(fl.url);
        if (!match) {
          linkCreateEntries.push({ fileLink: fl });
        }
      }

      if (linkCreateEntries.length > 0) {
        const createStmts: BatchItem<"sqlite">[] = linkCreateEntries.map(
          ({ fileLink: fl }) =>
            db.insert(links).values({
              groupId: groupMap.get(fl.groupId)!,
              title: fl.title,
              url: fl.url,
              description: fl.description,
              iconType: fl.iconType,
              iconValue: fl.iconValue,
              accent: fl.accent,
              size: fl.size,
              rarity: fl.rarity ?? null,
              position: fl.position,
              createdAt: ts,
              updatedAt: ts,
            })
        );
        await runChunked(db, createStmts);
      }
      counts.links = linkCreateEntries.length;
    }

    // -----------------------------------------------------------------------
    // Engine replace
    // -----------------------------------------------------------------------
    if (includeSet.has("engines") && strategy === "replace") {
      const bundleEngines = normalizeEngineDefaults(data.engines ?? []);

      const existingEngines = await db.select({ id: engines.id }).from(engines);

      // ONE plan, ONE batch: delete old rows first, then insert the bundle.
      // Deleting before inserting inside the same batch frees UNIQUE(bang)
      // without ever nulling bangs, so a failed insert can no longer strip
      // every existing bang shortcut (the whole plan rolls back instead).
      // Always strictly atomic: at IMPORT_SOFT_LIMITS.engines (32) the plan is
      // 3 insert statements plus one delete per 100 live rows, far under the
      // 50-statement budget, so the chunked fallback is unreachable here.
      const plan: BatchItem<"sqlite">[] = [];
      for (const chunk of chunkByParamLimit(
        existingEngines.map((e) => e.id),
        1
      )) {
        plan.push(db.delete(engines).where(inArray(engines.id, chunk)));
      }
      const engineRows = bundleEngines.map((e) => ({
        name: e.name,
        urlTemplate: e.urlTemplate,
        bang: e.bang ?? null,
        suggestKind: e.suggestKind ?? null,
        icon: e.icon ?? null,
        position: e.position,
        isDefault: e.isDefault ? 1 : 0,
      }));
      for (const chunk of chunkByParamLimit(
        engineRows,
        PARAMS_PER_ENGINE_ROW
      )) {
        plan.push(db.insert(engines).values(chunk));
      }

      await runDestructivePlan(db, plan);
      counts.engines = bundleEngines.length;
    }

    // -----------------------------------------------------------------------
    // Engine merge
    // -----------------------------------------------------------------------
    if (includeSet.has("engines") && strategy === "merge") {
      const bundleEngines = data.engines ?? [];
      const existingEngines = await db.select().from(engines);

      const toCreate: Array<(typeof bundleEngines)[number]> = [];
      for (const be of bundleEngines) {
        let matched = false;
        if (be.bang) {
          matched = existingEngines.some((ee) => ee.bang === be.bang);
        }
        if (!matched) {
          matched = existingEngines.some(
            (ee) => ee.name === be.name && ee.urlTemplate === be.urlTemplate
          );
        }
        if (!matched) {
          toCreate.push(be);
        }
      }

      if (toCreate.length > 0) {
        const insertStmts: BatchItem<"sqlite">[] = toCreate.map((e) =>
          db.insert(engines).values({
            name: e.name,
            urlTemplate: e.urlTemplate,
            bang: e.bang ?? null,
            suggestKind: e.suggestKind ?? null,
            icon: e.icon ?? null,
            position: e.position,
            isDefault: 0, // merge never overrides default
          })
        );
        await runChunked(db, insertStmts);
      }
      counts.engines = toCreate.length;
    }

    // -----------------------------------------------------------------------
    // Settings mutate (both strategies)
    // -----------------------------------------------------------------------
    if (includeSet.has("settings") && validatedSettings.length > 0) {
      const upsertStmts: BatchItem<"sqlite">[] = validatedSettings.map(
        ([key, value]) =>
          db
            .insert(settings)
            .values({ key, value: JSON.stringify(value) })
            .onConflictDoUpdate({
              target: settings.key,
              set: { value: JSON.stringify(value) },
            })
      );
      await runChunked(db, upsertStmts);
      counts.settings = validatedSettings.length;
    } else if (includeSet.has("settings")) {
      counts.settings = 0;
    }

    // -----------------------------------------------------------------------
    // Response
    // -----------------------------------------------------------------------
    const response: {
      ok: true;
      strategy: string;
      counts: {
        pages: number;
        groups: number;
        links: number;
        engines?: number;
        settings?: number;
      };
      note?: string;
    } = {
      ok: true,
      strategy,
      counts: {
        pages: counts.pages,
        groups: counts.groups,
        links: counts.links,
      },
    };

    if (counts.engines !== undefined) {
      response.counts.engines = counts.engines;
    }
    if (counts.settings !== undefined) {
      response.counts.settings = counts.settings;
    }
    if (skippedSettingsKeys.length > 0) {
      response.note = `合并导入已跳过设置键: ${skippedSettingsKeys.join(", ")}`;
    }

    return c.json(response, 200);
  });

  return app;
}
