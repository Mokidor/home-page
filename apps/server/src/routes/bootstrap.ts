/**
 * Bootstrap route — single-request first paint payload (design §4.5; tasks 6.5–6.6).
 *
 * Order of short-circuits:
 *   1. Build filtered+sorted payload + ETag
 *   2. If-None-Match match -> 304 (before visitor-mode check)
 *   3. Guest + visitor_mode off -> 401 VISITOR_MODE_OFF
 *   4. 200 + ETag
 */

import { asc } from "drizzle-orm";
import { Hono } from "hono";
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
  GUEST_SETTINGS_KEY_SET,
  SERVER_SETTINGS_KEYS,
} from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { computeBootstrapEtag } from "../lib/etag";
import { excludeTmpImportTree } from "../lib/tmp-import";
import { isInitialized } from "./auth";

/** Server-only settings keys never exposed in bootstrap (admin or guest). */
const HIDDEN_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH,
  SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_SALT,
]);

export type ApiPage = {
  id: number;
  slug: string;
  name: string;
  icon: string | null;
  position: number;
  isPrivate: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ApiGroup = {
  id: number;
  pageId: number;
  name: string;
  icon: string | null;
  position: number;
  collapsed: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ApiLink = {
  id: number;
  groupId: number;
  title: string;
  url: string;
  description: string | null;
  iconType: string;
  iconValue: string | null;
  accent: string | null;
  size: string;
  rarity?: string | null;
  position: number;
  createdAt: number;
  updatedAt: number;
};

export type ApiEngine = {
  id: number;
  name: string;
  urlTemplate: string;
  bang: string | null;
  suggestKind: string | null;
  icon: string | null;
  position: number;
  isDefault: boolean;
};

export type BootstrapBody = {
  pages: ApiPage[];
  groups: ApiGroup[];
  links: ApiLink[];
  engines: ApiEngine[];
  settings: Record<string, unknown>;
  authenticated: boolean;
  initialized: boolean;
};

function mapPage(row: typeof pages.$inferSelect): ApiPage {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    icon: row.icon,
    position: row.position,
    isPrivate: row.isPrivate === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapGroup(row: typeof groups.$inferSelect): ApiGroup {
  return {
    id: row.id,
    pageId: row.pageId,
    name: row.name,
    icon: row.icon,
    position: row.position,
    collapsed: row.collapsed === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapLink(row: typeof links.$inferSelect): ApiLink {
  return {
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
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapEngine(row: typeof engines.$inferSelect): ApiEngine {
  return {
    id: row.id,
    name: row.name,
    urlTemplate: row.urlTemplate,
    bang: row.bang,
    suggestKind: row.suggestKind,
    icon: row.icon,
    position: row.position,
    isDefault: row.isDefault === 1,
  };
}

function parseSettingValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

async function loadSettingsMap(
  db: DrizzleDB
): Promise<Record<string, unknown>> {
  const rows = await db.select().from(settings);
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    if (HIDDEN_SETTINGS_KEYS.has(row.key)) continue;
    out[row.key] = parseSettingValue(row.value);
  }
  return out;
}

/**
 * Guest filter: drop private page trees; settings ∩ 7 whitelist keys (design §4.5).
 */
export function filterForGuest(raw: {
  pages: ApiPage[];
  groups: ApiGroup[];
  links: ApiLink[];
  engines: ApiEngine[];
  settings: Record<string, unknown>;
}): {
  pages: ApiPage[];
  groups: ApiGroup[];
  links: ApiLink[];
  engines: ApiEngine[];
  settings: Record<string, unknown>;
} {
  const publicPages = raw.pages.filter((p) => !p.isPrivate);
  const publicPageIds = new Set(publicPages.map((p) => p.id));
  const publicGroups = raw.groups.filter((g) => publicPageIds.has(g.pageId));
  const publicGroupIds = new Set(publicGroups.map((g) => g.id));
  const guestSettings: Record<string, unknown> = {};
  for (const key of Object.keys(raw.settings)) {
    if (GUEST_SETTINGS_KEY_SET.has(key)) {
      guestSettings[key] = raw.settings[key];
    }
  }
  return {
    pages: publicPages,
    groups: publicGroups,
    links: raw.links.filter((l) => publicGroupIds.has(l.groupId)),
    engines: raw.engines,
    settings: guestSettings,
  };
}

function sortByPosition<T extends { position: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.position - b.position);
}

/** visitor_mode missing -> treated as on (default open for guests). */
export function isVisitorModeOn(
  settingsMap: Record<string, unknown>
): boolean {
  const v = settingsMap["visitor_mode"];
  if (v === false || v === 0 || v === "false") return false;
  return true;
}

export function bootstrapRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const session = c.get("session");
    const authenticated = session.authenticated;

    const [pageRows, groupRows, linkRows, engineRows, settingsMap, initialized] =
      await Promise.all([
        deps.db.select().from(pages).orderBy(asc(pages.position)),
        deps.db.select().from(groups).orderBy(asc(groups.position)),
        deps.db.select().from(links).orderBy(asc(links.position)),
        deps.db.select().from(engines).orderBy(asc(engines.position)),
        loadSettingsMap(deps.db),
        isInitialized(deps.db),
      ]);

    // Reserved `tmp-import-*` pages are never rendered, for admin or guest:
    // they can only exist as leftovers of an interrupted staged import written
    // by an older build (routes/import.ts no longer stages renamed slugs).
    // Filtering here — not only in export — keeps such an intermediate state
    // invisible to users instead of surfacing it as real navigation data.
    const visibleTree = excludeTmpImportTree({
      pages: pageRows.map(mapPage),
      groups: groupRows.map(mapGroup),
      links: linkRows.map(mapLink),
    });

    const raw = {
      pages: visibleTree.pages,
      groups: visibleTree.groups,
      links: visibleTree.links,
      engines: engineRows.map(mapEngine),
      settings: settingsMap,
    };

    const filtered = authenticated ? raw : filterForGuest(raw);

    const body: BootstrapBody = {
      pages: sortByPosition(filtered.pages),
      groups: sortByPosition(filtered.groups),
      links: sortByPosition(filtered.links),
      engines: sortByPosition(filtered.engines),
      settings: filtered.settings,
      authenticated,
      initialized,
    };

    const etag = await computeBootstrapEtag(body);

    // 304 short-circuit BEFORE visitor-mode check (R6 AC9 / Property 18)
    const ifNoneMatch = c.req.header("if-none-match");
    if (ifNoneMatch === etag) {
      return new Response(null, {
        status: 304,
        headers: { ETag: etag },
      });
    }

    if (!authenticated && !isVisitorModeOn(settingsMap)) {
      return c.json(
        { error: "访客模式已关闭", code: ErrorCode.VISITOR_MODE_OFF },
        401
      );
    }

    return c.json(body, 200, { ETag: etag });
  });

  return app;
}
