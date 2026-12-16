/**
 * Settings route property tests — tasks 6.18 / 6.19.
 * Property 40 (round-trip), Property 41 (unknown keys wholesale reject).
 */

import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { settings } from "@beacon/db";
import {
  ErrorCode,
  GUEST_SETTINGS_KEYS,
  SETTINGS_KEYS,
} from "@beacon/shared";

import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp, type TestAppContext } from "../test/fixture";

const NUM_RUNS = 100;
const HOST = "localhost";
const ORIGIN = `http://${HOST}`;

function writeHeaders(token: string) {
  return {
    Host: HOST,
    Origin: ORIGIN,
    "Content-Type": "application/json",
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
  };
}

async function withAdmin(fn: (ctx: TestAppContext, token: string) => Promise<void>) {
  const ctx = await createTestApp();
  try {
    const { token } = await createSession(ctx.db, ctx.now());
    await fn(ctx, token);
  } finally {
    ctx.close();
  }
}

const presetArb = fc.constantFrom("aperture", "signal", "ledger");
const colorSchemeArb = fc.constantFrom("auto", "dark", "light");
const localeArb = fc.constantFrom("zh-CN", "en-US", "ja-JP", "en");
const themeTokensArb = fc.dictionary(
  fc.stringMatching(/^--hp-[a-z]{1,8}$/),
  fc.stringMatching(/^#[0-9a-f]{6}$/),
  { maxKeys: 4 }
);

const legalPutArb = fc.record({
  preset: fc.option(presetArb, { nil: undefined }),
  color_scheme: fc.option(colorSchemeArb, { nil: undefined }),
  locale: fc.option(localeArb, { nil: undefined }),
  visitor_mode: fc.option(fc.boolean(), { nil: undefined }),
  custom_css: fc.option(
    fc.string({ maxLength: 40 }).map((s) => `/* ${s} */`),
    { nil: undefined }
  ),
  theme_tokens: fc.option(themeTokensArb, { nil: undefined }),
  wallpaper: fc.option(
    fc.oneof(
      fc.constant(null),
      fc.constant({ mode: "none" as const }),
      fc.constant({ mode: "solid" as const, color: "#0a0c10" }),
      fc.constant({
        mode: "image-url" as const,
        imageUrl: "https://example.com/w.jpg",
        dim: 0.35,
        ambient: true,
      })
    ),
    { nil: undefined }
  ),
}).map((obj) => {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) cleaned[k] = v;
  }
  if (Object.keys(cleaned).length === 0) {
    cleaned.locale = "zh-CN";
  }
  return cleaned;
});

const unknownKeyArb = fc
  .string({ minLength: 1, maxLength: 16 })
  .filter((k) => !SETTINGS_KEYS.includes(k as (typeof SETTINGS_KEYS)[number]))
  .filter((k) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k));

describe("settings routes", () => {
  it("GET as guest only returns whitelist keys", async () => {
    const ctx = await createTestApp();
    try {
      // Insert wallpaper (now guest-visible) and visitor_mode
      const wallpaperValue = { mode: "solid", color: "#0a0c10" };
      await ctx.db.batch([
        ctx.db
          .insert(settings)
          .values({ key: "wallpaper", value: JSON.stringify(wallpaperValue) })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value: JSON.stringify(wallpaperValue) },
          }),
        ctx.db
          .insert(settings)
          .values({ key: "visitor_mode", value: JSON.stringify(true) })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value: JSON.stringify(true) },
          }),
      ]);

      const res = await ctx.app.request(`http://${HOST}/api/settings`, {
        method: "GET",
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      for (const key of Object.keys(body)) {
        expect(GUEST_SETTINGS_KEYS).toContain(key);
      }
      // wallpaper is now in guest whitelist (8 keys)
      expect(body).toHaveProperty("wallpaper");
      expect(body.wallpaper).toEqual(wallpaperValue);
      expect(body).toHaveProperty("schema_version");
    } finally {
      ctx.close();
    }
  });

  it("GET as admin includes wallpaper when present", async () => {
    await withAdmin(async (ctx, token) => {
      const wallpaperValue = { mode: "gradient", color: "#07080a", color2: "#0b3d36", angle: 145 };
      await ctx.db.batch([
        ctx.db
          .insert(settings)
          .values({ key: "wallpaper", value: JSON.stringify(wallpaperValue) })
          .onConflictDoUpdate({
            target: settings.key,
            set: { value: JSON.stringify(wallpaperValue) },
          }),
      ]);
      const res = await ctx.app.request(`http://${HOST}/api/settings`, {
        method: "GET",
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.wallpaper).toEqual(wallpaperValue);
    });
  });

  // Feature: beacon-web-mvp, Property 40: settings 读写往返
  it("Property 40: PUT then GET returns semantically equal values", async () => {
    await fc.assert(
      fc.asyncProperty(legalPutArb, async (payload) => {
        await withAdmin(async (ctx, token) => {
          const putRes = await ctx.app.request(`http://${HOST}/api/settings`, {
            method: "PUT",
            headers: writeHeaders(token),
            body: JSON.stringify(payload),
          });
          expect(putRes.status).toBe(200);
          const putBody = (await putRes.json()) as Record<string, unknown>;

          for (const [k, v] of Object.entries(payload)) {
            expect(putBody[k]).toEqual(v);
          }

          const getRes = await ctx.app.request(`http://${HOST}/api/settings`, {
            method: "GET",
            headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
          });
          expect(getRes.status).toBe(200);
          const getBody = (await getRes.json()) as Record<string, unknown>;
          for (const [k, v] of Object.entries(payload)) {
            expect(getBody[k]).toEqual(v);
          }
        });
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 41: settings 未知键整体拒绝
  it("Property 41: unknown keys reject wholly; no keys written", async () => {
    await fc.assert(
      fc.asyncProperty(legalPutArb, unknownKeyArb, fc.anything(), async (legal, unknownKey, junk) => {
        await withAdmin(async (ctx, token) => {
          const beforeRows = await ctx.db.select().from(settings);
          const beforeMap = new Map(beforeRows.map((r) => [r.key, r.value]));

          const body = {
            ...legal,
            [unknownKey]: junk === undefined ? "x" : junk,
          };

          const res = await ctx.app.request(`http://${HOST}/api/settings`, {
            method: "PUT",
            headers: writeHeaders(token),
            body: JSON.stringify(body),
          });
          expect(res.status).toBe(400);
          const resBody = (await res.json()) as {
            code: string;
            unknownKeys: string[];
            settings: Record<string, unknown>;
          };
          expect(resBody.code).toBe(ErrorCode.UNKNOWN_SETTINGS_KEY);
          expect(resBody.unknownKeys).toContain(unknownKey);
          expect(resBody.settings).toBeTypeOf("object");

          const afterRows = await ctx.db.select().from(settings);
          const afterMap = new Map(afterRows.map((r) => [r.key, r.value]));
          expect(afterMap).toEqual(beforeMap);

          // Legal keys from the mixed body must not have been applied.
          for (const k of Object.keys(legal)) {
            if (!beforeMap.has(k)) {
              expect(afterMap.has(k)).toBe(false);
            } else {
              expect(afterMap.get(k)).toBe(beforeMap.get(k));
            }
          }
        });
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // R1: schema_version is read-only — not client-writable via PUT /api/settings
  it("PUT with schema_version is rejected and does not change stored schema_version; writable keys still work", async () => {
    await withAdmin(async (ctx, token) => {
      const beforeRows = await ctx.db.select().from(settings);
      const beforeSchema = beforeRows.find((r) => r.key === "schema_version");
      expect(beforeSchema).toBeDefined();
      const beforeSchemaValue = beforeSchema!.value;

      // Alone
      const aloneRes = await ctx.app.request(`http://${HOST}/api/settings`, {
        method: "PUT",
        headers: writeHeaders(token),
        body: JSON.stringify({ schema_version: 999 }),
      });
      expect(aloneRes.status).toBe(400);
      const aloneBody = (await aloneRes.json()) as { code: string; unknownKeys?: string[] };
      expect([
        ErrorCode.UNKNOWN_SETTINGS_KEY,
        ErrorCode.VALIDATION_FAILED,
      ]).toContain(aloneBody.code);
      if (aloneBody.code === ErrorCode.UNKNOWN_SETTINGS_KEY) {
        expect(aloneBody.unknownKeys).toContain("schema_version");
      }

      // Mixed with a legal writable key — wholesale reject, no partial write
      const mixedRes = await ctx.app.request(`http://${HOST}/api/settings`, {
        method: "PUT",
        headers: writeHeaders(token),
        body: JSON.stringify({ schema_version: 999, locale: "en-US" }),
      });
      expect(mixedRes.status).toBe(400);
      const mixedBody = (await mixedRes.json()) as { code: string; unknownKeys?: string[] };
      expect([
        ErrorCode.UNKNOWN_SETTINGS_KEY,
        ErrorCode.VALIDATION_FAILED,
      ]).toContain(mixedBody.code);
      if (mixedBody.code === ErrorCode.UNKNOWN_SETTINGS_KEY) {
        expect(mixedBody.unknownKeys).toContain("schema_version");
      }

      const midRows = await ctx.db.select().from(settings);
      const midSchema = midRows.find((r) => r.key === "schema_version");
      expect(midSchema?.value).toBe(beforeSchemaValue);
      const midLocale = midRows.find((r) => r.key === "locale");
      const beforeLocale = beforeRows.find((r) => r.key === "locale");
      expect(midLocale?.value).toBe(beforeLocale?.value);

      // Writable keys still accepted after rejection
      const okRes = await ctx.app.request(`http://${HOST}/api/settings`, {
        method: "PUT",
        headers: writeHeaders(token),
        body: JSON.stringify({ locale: "ja-JP", color_scheme: "dark" }),
      });
      expect(okRes.status).toBe(200);
      const okBody = (await okRes.json()) as Record<string, unknown>;
      expect(okBody.locale).toBe("ja-JP");
      expect(okBody.color_scheme).toBe("dark");
      // schema_version still unchanged after successful writable PUT
      expect(okBody.schema_version).toEqual(JSON.parse(beforeSchemaValue));

      const afterRows = await ctx.db.select().from(settings);
      const afterSchema = afterRows.find((r) => r.key === "schema_version");
      expect(afterSchema?.value).toBe(beforeSchemaValue);
    });
  });
});
