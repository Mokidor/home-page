/**
 * Hidden group vault routes — passphrase-unlocked private bookmark group.
 *
 * - GET  /api/vault/meta    : non-secret `{ enabled, digest }` for synchronous search-bar match
 * - POST /api/vault/unlock  : verifies passphrase, ensures hidden group exists, returns group + links
 * - GET  /api/vault/config  : admin-only configuration & link count
 * - PUT  /api/vault/config  : admin-only update of enabled flag, group name, and custom passphrase
 *
 * All writes use `db.batch(...)` for Cloudflare D1 compatibility.
 */

import type { BatchItem } from "drizzle-orm/batch";
import { asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import type { ZodIssue } from "zod";
import { groups, links, pages, settings, type DrizzleDB } from "@beacon/db";
import {
  DEFAULT_VAULT_GROUP_NAME,
  DEFAULT_VAULT_PASSPHRASE,
  ErrorCode,
  SERVER_SETTINGS_KEYS,
  VAULT_PAGE_SLUG,
  groupResponseSchema,
  linkResponseSchema,
  vaultConfigPutSchema,
  vaultPassphraseDigest,
  vaultUnlockRequestSchema,
  type Group,
  type Link,
  type VaultConfigResponse,
  type VaultMetaResponse,
} from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { requireAdmin } from "../middleware/auth";
import { isVisitorModeOn } from "./bootstrap";

type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const VAULT_SETTING_KEYS = [
  SERVER_SETTINGS_KEYS.VAULT_ENABLED,
  SERVER_SETTINGS_KEYS.VAULT_PASSPHRASE,
  SERVER_SETTINGS_KEYS.VAULT_GROUP_NAME,
  "visitor_mode",
] as const;

function issuesFromZod(zodIssues: ZodIssue[]) {
  return zodIssues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
}

function parseJsonValue(raw: string | undefined): unknown {
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

interface ResolvedVaultSettings {
  enabled: boolean;
  passphrase: string;
  hasCustomPassphrase: boolean;
  groupName: string;
  visitorModeOn: boolean;
}

async function resolveVaultSettings(db: DrizzleDB): Promise<ResolvedVaultSettings> {
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, [...VAULT_SETTING_KEYS]));

  const map = new Map<string, unknown>();
  for (const row of rows) {
    map.set(row.key, parseJsonValue(row.value));
  }

  const rawEnabled = map.get(SERVER_SETTINGS_KEYS.VAULT_ENABLED);
  const enabled = rawEnabled === false || rawEnabled === 0 || rawEnabled === "false"
    ? false
    : true;

  const rawPassphrase = map.get(SERVER_SETTINGS_KEYS.VAULT_PASSPHRASE);
  const customPassphrase =
    typeof rawPassphrase === "string" && rawPassphrase.trim().length > 0
      ? rawPassphrase.trim()
      : null;

  const rawGroupName = map.get(SERVER_SETTINGS_KEYS.VAULT_GROUP_NAME);
  const groupName =
    typeof rawGroupName === "string" && rawGroupName.trim().length > 0
      ? rawGroupName.trim()
      : DEFAULT_VAULT_GROUP_NAME;

  const visitorModeOn = isVisitorModeOn({
    visitor_mode: map.get("visitor_mode"),
  });

  return {
    enabled,
    passphrase: customPassphrase ?? DEFAULT_VAULT_PASSPHRASE,
    hasCustomPassphrase: customPassphrase !== null,
    groupName,
    visitorModeOn,
  };
}

function toMeta(state: ResolvedVaultSettings): VaultMetaResponse {
  return {
    enabled: state.enabled,
    digest: state.enabled ? vaultPassphraseDigest(state.passphrase) : null,
  };
}

function mapGroup(row: typeof groups.$inferSelect): Group {
  return groupResponseSchema.parse({
    id: row.id,
    pageId: row.pageId,
    name: row.name,
    icon: row.icon,
    position: row.position,
    collapsed: row.collapsed === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function mapLink(row: typeof links.$inferSelect): Link {
  return linkResponseSchema.parse({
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
  });
}

async function findVaultPage(db: DrizzleDB) {
  const rows = await db
    .select()
    .from(pages)
    .where(eq(pages.slug, VAULT_PAGE_SLUG))
    .limit(1);
  return rows[0] ?? null;
}

async function findVaultGroup(db: DrizzleDB, pageId: number) {
  const rows = await db
    .select()
    .from(groups)
    .where(eq(groups.pageId, pageId))
    .orderBy(asc(groups.position))
    .limit(1);
  return rows[0] ?? null;
}

async function ensureVaultGroup(
  db: DrizzleDB,
  groupName: string,
  now: () => number,
) {
  let page = await findVaultPage(db);
  if (!page) {
    const ts = now();
    await db.batch([
      db
        .insert(pages)
        .values({
          slug: VAULT_PAGE_SLUG,
          name: groupName,
          icon: null,
          position: 1_000_000,
          isPrivate: 1,
          createdAt: ts,
          updatedAt: ts,
        })
        .onConflictDoNothing(),
    ]);
    page = await findVaultPage(db);
  }
  if (!page) {
    throw new Error("Failed to initialize hidden vault page");
  }

  let group = await findVaultGroup(db, page.id);
  if (!group) {
    const ts = now();
    await db.batch([
      db.insert(groups).values({
        pageId: page.id,
        name: groupName,
        icon: null,
        position: 1024,
        collapsed: 0,
        createdAt: ts,
        updatedAt: ts,
      }),
    ]);
    group = await findVaultGroup(db, page.id);
  }
  if (!group) {
    throw new Error("Failed to initialize hidden vault group");
  }

  return { page, group };
}

async function countVaultLinks(db: DrizzleDB): Promise<number> {
  const page = await findVaultPage(db);
  if (!page) return 0;
  const group = await findVaultGroup(db, page.id);
  if (!group) return 0;
  const rows = await db
    .select({ id: links.id })
    .from(links)
    .where(eq(links.groupId, group.id));
  return rows.length;
}

export function vaultRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const now = () => deps.now?.() ?? Date.now();

  // GET /api/vault/meta — non-secret digest for synchronous search-bar recognition
  app.get("/meta", async (c) => {
    const session = c.get("session");
    const state = await resolveVaultSettings(deps.db);
    if (!session.authenticated && !state.visitorModeOn) {
      return c.json(
        { error: "访客模式已关闭", code: ErrorCode.VISITOR_MODE_OFF },
        401,
      );
    }
    return c.json(toMeta(state), 200, { "Cache-Control": "no-store" });
  });

  // POST /api/vault/unlock — verify passphrase and return hidden group + links
  app.post("/unlock", async (c) => {
    const session = c.get("session");
    const state = await resolveVaultSettings(deps.db);
    if (!session.authenticated && !state.visitorModeOn) {
      return c.json(
        { error: "访客模式已关闭", code: ErrorCode.VISITOR_MODE_OFF },
        401,
      );
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Invalid JSON body" }],
        },
        400,
      );
    }

    const parsed = vaultUnlockRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: issuesFromZod(parsed.error.issues),
        },
        400,
      );
    }

    if (
      !state.enabled ||
      !constantTimeEqual(parsed.data.passphrase, state.passphrase)
    ) {
      return c.json({ unlocked: false }, 200, { "Cache-Control": "no-store" });
    }

    const { group } = await ensureVaultGroup(deps.db, state.groupName, now);
    const linkRows = await deps.db
      .select()
      .from(links)
      .where(eq(links.groupId, group.id))
      .orderBy(asc(links.position));

    return c.json(
      {
        unlocked: true,
        group: mapGroup(group),
        links: linkRows.map(mapLink),
      },
      200,
      { "Cache-Control": "no-store" },
    );
  });

  // GET /api/vault/config — admin configuration view
  app.get("/config", requireAdmin, async (c) => {
    const [state, linkCount] = await Promise.all([
      resolveVaultSettings(deps.db),
      countVaultLinks(deps.db),
    ]);
    const payload: VaultConfigResponse = {
      enabled: state.enabled,
      hasCustomPassphrase: state.hasCustomPassphrase,
      groupName: state.groupName,
      linkCount,
      meta: toMeta(state),
    };
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  });

  // PUT /api/vault/config — admin update for enabled, groupName, and passphrase
  app.put("/config", requireAdmin, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: [{ path: "", message: "Invalid JSON body" }],
        },
        400,
      );
    }

    const parsed = vaultConfigPutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "请求体校验失败",
          code: ErrorCode.VALIDATION_FAILED,
          issues: issuesFromZod(parsed.error.issues),
        },
        400,
      );
    }

    const input = parsed.data;
    const ts = now();
    const stmts: BatchItem<"sqlite">[] = [];

    if (input.enabled !== undefined) {
      const value = JSON.stringify(input.enabled);
      stmts.push(
        deps.db
          .insert(settings)
          .values({
            key: SERVER_SETTINGS_KEYS.VAULT_ENABLED,
            value,
          })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value },
          }),
      );
    }

    if (input.passphrase !== undefined) {
      if (input.passphrase === null || input.passphrase.length === 0) {
        stmts.push(
          deps.db
            .delete(settings)
            .where(eq(settings.key, SERVER_SETTINGS_KEYS.VAULT_PASSPHRASE)),
        );
      } else {
        const value = JSON.stringify(input.passphrase);
        stmts.push(
          deps.db
            .insert(settings)
            .values({
              key: SERVER_SETTINGS_KEYS.VAULT_PASSPHRASE,
              value,
            })
            .onConflictDoUpdate({
              target: settings.key,
              set: { value },
            }),
        );
      }
    }

    if (input.groupName !== undefined) {
      const value = JSON.stringify(input.groupName);
      stmts.push(
        deps.db
          .insert(settings)
          .values({
            key: SERVER_SETTINGS_KEYS.VAULT_GROUP_NAME,
            value,
          })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value },
          }),
      );

      const page = await findVaultPage(deps.db);
      if (page) {
        stmts.push(
          deps.db
            .update(pages)
            .set({ name: input.groupName, updatedAt: ts })
            .where(eq(pages.id, page.id)),
        );
        const group = await findVaultGroup(deps.db, page.id);
        if (group) {
          stmts.push(
            deps.db
              .update(groups)
              .set({ name: input.groupName, updatedAt: ts })
              .where(eq(groups.id, group.id)),
          );
        }
      }
    }

    if (stmts.length > 0) {
      await deps.db.batch(stmts as SqliteBatch);
    }

    const [state, linkCount] = await Promise.all([
      resolveVaultSettings(deps.db),
      countVaultLinks(deps.db),
    ]);
    const payload: VaultConfigResponse = {
      enabled: state.enabled,
      hasCustomPassphrase: state.hasCustomPassphrase,
      groupName: state.groupName,
      linkCount,
      meta: toMeta(state),
    };
    return c.json(payload, 200, { "Cache-Control": "no-store" });
  });

  return app;
}
