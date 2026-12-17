/**
 * Export route — GET /api/export (admin-only).
 * Produces a beacon.export v1 bundle (design §D.3).
 * scope=tree: pages+groups+links; scope=full (default): +engines+settings.
 * pageSlug=<slug>: restrict the tree to a single page (v3 §E) — 404 if absent.
 * Excludes tmp-import-* pages (and their groups/links).
 */

import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import {
  engines,
  groups,
  links,
  pages,
  settings,
} from "@beacon/db";
import {
  APP_VERSION,
  ErrorCode,
  EXPORT_FORMAT,
  EXPORT_SCHEMA_VERSION,
  SERVER_SETTINGS_KEYS,
} from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { excludeTmpImportTree } from "../lib/tmp-import";
import { requireAdmin } from "../middleware/auth";

/** Server-only settings keys excluded from export. */
const HIDDEN_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH,
  SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_SALT,
]);

function parseSettingValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

export function exportRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { db } = deps;
  const now = () => deps.now?.() ?? Date.now();

  app.get("/", requireAdmin, async (c) => {
    const scopeParam = c.req.query("scope") ?? "full";
    const scope = scopeParam === "tree" ? "tree" : "full";
    const pageSlug = c.req.query("pageSlug");

    const [pageRows, groupRows, linkRows] = await Promise.all([
      db.select().from(pages).orderBy(asc(pages.position)),
      db.select().from(groups).orderBy(asc(groups.position)),
      db.select().from(links).orderBy(asc(links.position)),
    ]);

    // Exclude tmp-import-* pages and their descendants (same filter bootstrap
    // applies, so export and the rendered site can never disagree).
    let {
      pages: filteredPages,
      groups: filteredGroups,
      links: filteredLinks,
    } = excludeTmpImportTree({
      pages: pageRows,
      groups: groupRows,
      links: linkRows,
    });

    // Single-page export (v3 §E): restrict the tree to one page's subtree.
    if (pageSlug !== undefined) {
      const target = filteredPages.find((p) => p.slug === pageSlug);
      if (!target) {
        return c.json(
          { error: `未找到页面 ${pageSlug}`, code: ErrorCode.NOT_FOUND },
          404,
        );
      }
      filteredPages = [target];
      filteredGroups = filteredGroups.filter((g) => g.pageId === target.id);
      const keptGroupIds = new Set(filteredGroups.map((g) => g.id));
      filteredLinks = filteredLinks.filter((l) => keptGroupIds.has(l.groupId));
    }

    const data: {
      pages: Array<{
        id: number;
        slug: string;
        name: string;
        icon: string | null;
        position: number;
        isPrivate: boolean;
      }>;
      groups: Array<{
        id: number;
        pageId: number;
        name: string;
        icon: string | null;
        position: number;
        collapsed: boolean;
      }>;
      links: Array<{
        id: number;
        groupId: number;
        title: string;
        url: string;
        description: string | null;
        iconType: string;
        iconValue: string | null;
        accent: string | null;
        size: string;
        rarity: string | null;
        position: number;
      }>;
      engines?: Array<{
        id: number;
        name: string;
        urlTemplate: string;
        bang: string | null;
        suggestKind: string | null;
        icon: string | null;
        position: number;
        isDefault: boolean;
      }>;
      settings?: Record<string, unknown>;
    } = {
      pages: filteredPages.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        icon: row.icon,
        position: row.position,
        isPrivate: row.isPrivate === 1,
      })),
      groups: filteredGroups.map((row) => ({
        id: row.id,
        pageId: row.pageId,
        name: row.name,
        icon: row.icon,
        position: row.position,
        collapsed: row.collapsed === 1,
      })),
      links: filteredLinks.map((row) => ({
        id: row.id,
        groupId: row.groupId,
        title: row.title,
        url: row.url,
        description: row.description,
        iconType: row.iconType,
        iconValue: row.iconValue,
        accent: row.accent,
        size: row.size,
        rarity: row.rarity,
        position: row.position,
      })),
    };

    if (scope === "full") {
      const engineRows = await db
        .select()
        .from(engines)
        .orderBy(asc(engines.position));
      data.engines = engineRows.map((row) => ({
        id: row.id,
        name: row.name,
        urlTemplate: row.urlTemplate,
        bang: row.bang,
        suggestKind: row.suggestKind,
        icon: row.icon,
        position: row.position,
        isDefault: row.isDefault === 1,
      }));

      const settingsRows = await db.select().from(settings);
      const settingsMap: Record<string, unknown> = {};
      for (const row of settingsRows) {
        if (HIDDEN_SETTINGS_KEYS.has(row.key)) continue;
        settingsMap[row.key] = parseSettingValue(row.value);
      }
      data.settings = settingsMap;
    }

    // Version metadata (v3 §E): appVersion from the shared single source;
    // sourceSchemaVersion from the settings KV when it parses as an integer.
    const schemaVersionRow = await db
      .select()
      .from(settings)
      .where(eq(settings.key, "schema_version"))
      .limit(1);
    const rawSchemaVersion = schemaVersionRow[0]
      ? parseSettingValue(schemaVersionRow[0].value)
      : undefined;
    const sourceSchemaVersion =
      typeof rawSchemaVersion === "number" && Number.isInteger(rawSchemaVersion)
        ? rawSchemaVersion
        : undefined;

    const bundle = {
      format: EXPORT_FORMAT,
      version: EXPORT_SCHEMA_VERSION,
      exportedAt: now(),
      meta: {
        appVersion: APP_VERSION,
        ...(sourceSchemaVersion !== undefined ? { sourceSchemaVersion } : {}),
      },
      data,
    };

    return c.json(bundle, 200);
  });

  return app;
}
