/**
 * Bootstrap route tests — tasks 6.5–6.6.
 * Properties 15, 16, 18, 19, 31.
 */

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  engines,
  groups,
  links,
  pages,
  settings,
} from "@beacon/db";
import {
  ErrorCode,
  GUEST_SETTINGS_KEYS,
  GUEST_SETTINGS_KEY_SET,
  SERVER_SETTINGS_KEYS,
  bootstrapResponseSchema,
} from "@beacon/shared";

import { createTestApp } from "../test/fixture";
import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { computeBootstrapEtag } from "../lib/etag";
import {
  filterForGuest,
  isVisitorModeOn,
  type ApiEngine,
  type ApiGroup,
  type ApiLink,
  type ApiPage,
  type BootstrapBody,
} from "./bootstrap";

const NUM_RUNS = 100;
const SLOW_TIMEOUT_MS = 60_000;

const ORIGIN_HEADERS = {
  Origin: "http://localhost",
  "Content-Type": "application/json",
} as const;

const VALID_PASSWORD = "password-ok-12";

async function setupAdmin(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  const res = await app.request("http://localhost/api/auth/setup", {
    method: "POST",
    headers: ORIGIN_HEADERS,
    body: JSON.stringify({ password: VALID_PASSWORD, visitor_mode: true }),
  });
  expect(res.status).toBe(200);
  return res;
}

function getSetCookie(res: Response): string | null {
  const anyHeaders = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === "function") {
    const list = anyHeaders.getSetCookie();
    const hit = list.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    return hit ?? list[0] ?? null;
  }
  return res.headers.get("set-cookie");
}

function extractSessionToken(setCookie: string | null): string | undefined {
  if (!setCookie) return undefined;
  const m = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return m?.[1] && m[1].length > 0 ? m[1] : undefined;
}

function isSortedByPosition(items: { position: number }[]): boolean {
  for (let i = 1; i < items.length; i++) {
    if (items[i]!.position < items[i - 1]!.position) return false;
  }
  return true;
}

describe("bootstrap routes", () => {
  it("GET /api/bootstrap returns full shape for guest when visitor_mode on (seeded)", async () => {
    const ctx = await createTestApp();
    try {
      // Enable visitor mode so guests get 200
      await ctx.db
        .insert(settings)
        .values({ key: "visitor_mode", value: JSON.stringify(true) })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: JSON.stringify(true) },
        });

      const res = await ctx.app.request("http://localhost/api/bootstrap");
      expect(res.status).toBe(200);
      expect(res.headers.get("ETag")).toMatch(/^"[0-9a-f]{64}"$/);

      const body = await res.json();
      const parsed = bootstrapResponseSchema.safeParse(body);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.authenticated).toBe(false);
        expect(parsed.data.initialized).toBe(false);
        expect(parsed.data.pages.length).toBeGreaterThanOrEqual(1);
        expect(parsed.data.engines.length).toBeGreaterThanOrEqual(1);
        expect(parsed.data.settings).not.toHaveProperty(
          SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH
        );
      }
    } finally {
      ctx.close();
    }
  });

  it("authenticated admin sees private pages; guest does not", async () => {
    const ctx = await createTestApp();
    try {
      const setupRes = await setupAdmin(ctx.app);
      const token = extractSessionToken(getSetCookie(setupRes))!;

      const now = Date.now();
      await ctx.db.batch([
        ctx.db.insert(pages).values({
          slug: "secret",
          name: "Secret",
          icon: null,
          position: 9999,
          isPrivate: 1,
          createdAt: now,
          updatedAt: now,
        }),
      ]);
      const [priv] = await ctx.db
        .select()
        .from(pages)
        .where(eq(pages.slug, "secret"))
        .limit(1);
      await ctx.db.batch([
        ctx.db.insert(groups).values({
          pageId: priv!.id,
          name: "Hidden Group",
          icon: null,
          position: 100,
          collapsed: 0,
          createdAt: now,
          updatedAt: now,
        }),
      ]);
      const [g] = await ctx.db
        .select()
        .from(groups)
        .where(eq(groups.pageId, priv!.id))
        .limit(1);
      await ctx.db.batch([
        ctx.db.insert(links).values({
          groupId: g!.id,
          title: "Hidden Link",
          url: "https://example.com/secret",
          description: null,
          iconType: "favicon",
          iconValue: null,
          accent: null,
          size: "1x",
          position: 50,
          createdAt: now,
          updatedAt: now,
        }),
      ]);

      const adminRes = await ctx.app.request("http://localhost/api/bootstrap", {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      expect(adminRes.status).toBe(200);
      const adminBody = (await adminRes.json()) as BootstrapBody;
      expect(adminBody.authenticated).toBe(true);
      expect(adminBody.pages.some((p) => p.slug === "secret")).toBe(true);
      expect(adminBody.groups.some((g) => g.name === "Hidden Group")).toBe(
        true
      );
      expect(adminBody.links.some((l) => l.title === "Hidden Link")).toBe(
        true
      );

      const guestRes = await ctx.app.request("http://localhost/api/bootstrap");
      expect(guestRes.status).toBe(200);
      const guestBody = (await guestRes.json()) as BootstrapBody;
      expect(guestBody.authenticated).toBe(false);
      expect(guestBody.pages.some((p) => p.slug === "secret")).toBe(false);
      expect(guestBody.groups.some((g) => g.name === "Hidden Group")).toBe(
        false
      );
      expect(guestBody.links.some((l) => l.title === "Hidden Link")).toBe(
        false
      );
    } finally {
      ctx.close();
    }
  });

  // Feature: beacon-web-mvp, Property 15: 访客私有内容过滤
  it("Property 15: filterForGuest drops private page trees", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.integer({ min: 1, max: 1000 }),
            isPrivate: fc.boolean(),
            position: fc.integer(),
          }),
          { minLength: 0, maxLength: 12 }
        ),
        (pageSpecs) => {
          // Unique ids
          const seen = new Set<number>();
          const unique = pageSpecs.filter((p) => {
            if (seen.has(p.id)) return false;
            seen.add(p.id);
            return true;
          });

          const apiPages: ApiPage[] = unique.map((p) => ({
            id: p.id,
            slug: `p-${p.id}`,
            name: `Page ${p.id}`,
            icon: null,
            position: p.position,
            isPrivate: p.isPrivate,
            createdAt: 0,
            updatedAt: 0,
          }));

          const apiGroups: ApiGroup[] = apiPages.flatMap((p) => [
            {
              id: p.id * 10,
              pageId: p.id,
              name: `G-${p.id}`,
              icon: null,
              position: 0,
              collapsed: false,
              createdAt: 0,
              updatedAt: 0,
            },
          ]);

          const apiLinks: ApiLink[] = apiGroups.map((g) => ({
            id: g.id * 10,
            groupId: g.id,
            title: `L-${g.id}`,
            url: "https://example.com",
            description: null,
            iconType: "favicon",
            iconValue: null,
            accent: null,
            size: "1x",
            position: 0,
            createdAt: 0,
            updatedAt: 0,
          }));

          const enginesList: ApiEngine[] = [
            {
              id: 1,
              name: "G",
              urlTemplate: "https://g.test/?q={q}",
              bang: "g",
              suggestKind: null,
              icon: null,
              position: 0,
              isDefault: true,
            },
          ];

          const filtered = filterForGuest({
            pages: apiPages,
            groups: apiGroups,
            links: apiLinks,
            engines: enginesList,
            settings: { schema_version: 1, secret_key: "x" },
          });

          for (const p of filtered.pages) {
            expect(p.isPrivate).toBe(false);
          }
          const publicIds = new Set(filtered.pages.map((p) => p.id));
          for (const g of filtered.groups) {
            expect(publicIds.has(g.pageId)).toBe(true);
          }
          const groupIds = new Set(filtered.groups.map((g) => g.id));
          for (const l of filtered.links) {
            expect(groupIds.has(l.groupId)).toBe(true);
          }
          // engines untouched
          expect(filtered.engines).toEqual(enginesList);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 16: 访客设置键子集
  it("Property 16: guest settings keys ⊆ GUEST_SETTINGS_KEYS ∩ full set", () => {
    fc.assert(
      fc.property(
        fc.dictionary(
          fc.string({ minLength: 1, maxLength: 24 }),
          fc.oneof(fc.boolean(), fc.integer(), fc.string({ maxLength: 8 })),
          { maxKeys: 20 }
        ),
        (fullSettings) => {
          // Always include some known keys + server keys + garbage
          const settingsMap: Record<string, unknown> = {
            ...fullSettings,
            schema_version: 1,
            preset: "aperture",
            wallpaper: { mode: "none" },
            [SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH]: "deadbeef",
            admin_extra: true,
          };

          const filtered = filterForGuest({
            pages: [],
            groups: [],
            links: [],
            engines: [],
            settings: settingsMap,
          });

          const keys = Object.keys(filtered.settings);
          for (const k of keys) {
            expect(GUEST_SETTINGS_KEY_SET.has(k)).toBe(true);
          }
          // Intersection: every guest key present in full set appears
          for (const gk of GUEST_SETTINGS_KEYS) {
            if (Object.prototype.hasOwnProperty.call(settingsMap, gk)) {
              expect(filtered.settings).toHaveProperty(gk);
            } else {
              expect(filtered.settings).not.toHaveProperty(gk);
            }
          }
          expect(filtered.settings).not.toHaveProperty(
            SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH
          );
          // wallpaper is now guest-visible (8-key whitelist)
          expect(filtered.settings).toHaveProperty("wallpaper");
          expect(filtered.settings).not.toHaveProperty("admin_extra");
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 19: 集合排序不变量
  it("Property 19: bootstrap collections sorted by position ascending", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      await ctx.db
        .insert(settings)
        .values({ key: "visitor_mode", value: JSON.stringify(true) });

      const now = Date.now();
      // Insert out of order positions
      await ctx.db.batch([
        ctx.db.insert(pages).values([
          {
            slug: "c",
            name: "C",
            icon: null,
            position: 3000,
            isPrivate: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            slug: "a",
            name: "A",
            icon: null,
            position: 1000,
            isPrivate: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            slug: "b",
            name: "B",
            icon: null,
            position: 2000,
            isPrivate: 0,
            createdAt: now,
            updatedAt: now,
          },
        ]),
        ctx.db.insert(engines).values([
          {
            name: "E2",
            urlTemplate: "https://e2.test/?q={q}",
            bang: "e2",
            position: 50,
            isDefault: 0,
          },
          {
            name: "E1",
            urlTemplate: "https://e1.test/?q={q}",
            bang: "e1",
            position: 10,
            isDefault: 1,
          },
        ]),
      ]);

      const pageRows = await ctx.db.select().from(pages);
      const a = pageRows.find((p) => p.slug === "a")!;
      const b = pageRows.find((p) => p.slug === "b")!;
      await ctx.db.batch([
        ctx.db.insert(groups).values([
          {
            pageId: a.id,
            name: "G2",
            icon: null,
            position: 200,
            collapsed: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            pageId: a.id,
            name: "G1",
            icon: null,
            position: 100,
            collapsed: 0,
            createdAt: now,
            updatedAt: now,
          },
          {
            pageId: b.id,
            name: "G3",
            icon: null,
            position: 150,
            collapsed: 0,
            createdAt: now,
            updatedAt: now,
          },
        ]),
      ]);
      const groupRows = await ctx.db.select().from(groups);
      const g1 = groupRows.find((g) => g.name === "G1")!;
      await ctx.db.batch([
        ctx.db.insert(links).values([
          {
            groupId: g1.id,
            title: "L2",
            url: "https://example.com/2",
            description: null,
            iconType: "favicon",
            iconValue: null,
            accent: null,
            size: "1x",
            position: 20,
            createdAt: now,
            updatedAt: now,
          },
          {
            groupId: g1.id,
            title: "L1",
            url: "https://example.com/1",
            description: null,
            iconType: "favicon",
            iconValue: null,
            accent: null,
            size: "1x",
            position: 5,
            createdAt: now,
            updatedAt: now,
          },
        ]),
      ]);

      const res = await ctx.app.request("http://localhost/api/bootstrap");
      expect(res.status).toBe(200);
      const body = (await res.json()) as BootstrapBody;
      expect(isSortedByPosition(body.pages)).toBe(true);
      expect(isSortedByPosition(body.groups)).toBe(true);
      expect(isSortedByPosition(body.links)).toBe(true);
      expect(isSortedByPosition(body.engines)).toBe(true);
      expect(body.pages.map((p) => p.slug)).toEqual(["a", "b", "c"]);
      expect(body.engines.map((e) => e.name)).toEqual(["E1", "E2"]);
    } finally {
      ctx.close();
    }
  });

  // Feature: beacon-web-mvp, Property 31: 访客模式关闭时的拒绝
  it(
    "Property 31: visitor_mode off + guest → 401 with error field",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.boolean(), async (includePrivatePage) => {
          const ctx = await createTestApp({ skipSeed: true });
          try {
            await ctx.db.batch([
              ctx.db.insert(settings).values({
                key: "visitor_mode",
                value: JSON.stringify(false),
              }),
              ctx.db.insert(settings).values({
                key: "schema_version",
                value: JSON.stringify(1),
              }),
            ]);

            if (includePrivatePage) {
              const now = Date.now();
              await ctx.db.insert(pages).values({
                slug: "p",
                name: "P",
                icon: null,
                position: 1,
                isPrivate: 1,
                createdAt: now,
                updatedAt: now,
              });
            }

            const res = await ctx.app.request(
              "http://localhost/api/bootstrap"
            );
            expect(res.status).toBe(401);
            const body = (await res.json()) as {
              error: string;
              code: string;
            };
            expect(body.error).toBeTruthy();
            expect(body.code).toBe(ErrorCode.VISITOR_MODE_OFF);
          } finally {
            ctx.close();
          }
        }),
        { numRuns: NUM_RUNS }
      );
    },
    SLOW_TIMEOUT_MS
  );

  // Feature: beacon-web-mvp, Property 18: 304 优先级规则
  it(
    "Property 18: If-None-Match match → 304 regardless of session / visitor_mode",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.boolean(), // visitor_mode on?
          fc.boolean(), // use auth cookie?
          async (visitorOn, useAuth) => {
            const fixedNow = 1_700_000_000_000;
            const ctx = await createTestApp({
              skipSeed: true,
              now: () => fixedNow,
            });
            try {
              await ctx.db.insert(settings).values([
                {
                  key: "visitor_mode",
                  value: JSON.stringify(visitorOn),
                },
                {
                  key: "schema_version",
                  value: JSON.stringify(1),
                },
                {
                  key: "preset",
                  value: JSON.stringify("aperture"),
                },
              ]);

              let cookie: string | undefined;
              if (useAuth) {
                // Create session without full setup for authenticated=true path
                // Need initialized hash for isInitialized; optional
                const { token } = await createSession(ctx.db, fixedNow);
                cookie = `${SESSION_COOKIE_NAME}=${token}`;
                // Also plant password so initialized can be true
                await ctx.db.insert(settings).values({
                  key: SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH,
                  value: "a".repeat(64),
                });
              }

              const headers: Record<string, string> = {};
              if (cookie) headers.Cookie = cookie;

              // Handler builds body+ETag before visitor-mode 401. Recompute that ETag
              // so If-None-Match still short-circuits when guest + visitor_mode off.
              const sessionAuth = !!useAuth;
              const pageRows = await ctx.db.select().from(pages);
              const groupRows = await ctx.db.select().from(groups);
              const linkRows = await ctx.db.select().from(links);
              const engineRows = await ctx.db.select().from(engines);
              const settingRows = await ctx.db.select().from(settings);
              const settingsMap: Record<string, unknown> = {};
              for (const row of settingRows) {
                if (
                  row.key === SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH ||
                  row.key === SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_SALT
                ) {
                  continue;
                }
                try {
                  settingsMap[row.key] = JSON.parse(row.value);
                } catch {
                  settingsMap[row.key] = row.value;
                }
              }
              const raw = {
                pages: pageRows.map((r) => ({
                  id: r.id,
                  slug: r.slug,
                  name: r.name,
                  icon: r.icon,
                  position: r.position,
                  isPrivate: r.isPrivate === 1,
                  createdAt: r.createdAt,
                  updatedAt: r.updatedAt,
                })),
                groups: groupRows.map((r) => ({
                  id: r.id,
                  pageId: r.pageId,
                  name: r.name,
                  icon: r.icon,
                  position: r.position,
                  collapsed: r.collapsed === 1,
                  createdAt: r.createdAt,
                  updatedAt: r.updatedAt,
                })),
                links: linkRows.map((r) => ({
                  id: r.id,
                  groupId: r.groupId,
                  title: r.title,
                  url: r.url,
                  description: r.description,
                  iconType: r.iconType,
                  iconValue: r.iconValue,
                  accent: r.accent,
                  size: r.size,
                  rarity: r.rarity,
                  position: r.position,
                  createdAt: r.createdAt,
                  updatedAt: r.updatedAt,
                })),
                engines: engineRows.map((r) => ({
                  id: r.id,
                  name: r.name,
                  urlTemplate: r.urlTemplate,
                  bang: r.bang,
                  suggestKind: r.suggestKind,
                  icon: r.icon,
                  position: r.position,
                  isDefault: r.isDefault === 1,
                })),
                settings: settingsMap,
              };
              const filtered = sessionAuth ? raw : filterForGuest(raw);
              const byPos = <T extends { position: number }>(xs: T[]) =>
                [...xs].sort((a, b) => a.position - b.position);
              const body: BootstrapBody = {
                pages: byPos(filtered.pages),
                groups: byPos(filtered.groups),
                links: byPos(filtered.links),
                engines: byPos(filtered.engines),
                settings: filtered.settings,
                authenticated: sessionAuth,
                initialized: !!useAuth,
              };
              const expectedEtag = await computeBootstrapEtag(body);

              const matchRes = await ctx.app.request(
                "http://localhost/api/bootstrap",
                {
                  headers: {
                    ...headers,
                    "If-None-Match": expectedEtag,
                  },
                }
              );
              expect(matchRes.status).toBe(304);
              expect(matchRes.headers.get("ETag")).toBe(expectedEtag);
              const text = await matchRes.text();
              expect(text).toBe("");
            } finally {
              ctx.close();
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    },
    SLOW_TIMEOUT_MS
  );

  it("isVisitorModeOn treats missing/true as on, false as off", () => {
    expect(isVisitorModeOn({})).toBe(true);
    expect(isVisitorModeOn({ visitor_mode: true })).toBe(true);
    expect(isVisitorModeOn({ visitor_mode: false })).toBe(false);
  });
});
