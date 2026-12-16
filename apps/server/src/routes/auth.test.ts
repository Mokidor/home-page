/**
 * Auth route tests — tasks 6.3–6.4.
 * Properties 20, 24, 29 (+ flow integration cases).
 */

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { loginAttempts, settings } from "@beacon/db";
import {
  ErrorCode,
  SERVER_SETTINGS_KEYS,
  sessionResponseSchema,
} from "@beacon/shared";

import { createTestApp, DEFAULT_TEST_PEPPER } from "../test/fixture";
import { SESSION_COOKIE_NAME } from "../lib/session";

const NUM_RUNS = 100;
const SLOW_TIMEOUT_MS = 180_000;

const ORIGIN_HEADERS = {
  Origin: "http://localhost",
  "Content-Type": "application/json",
} as const;

function writeHeaders(extra?: Record<string, string>): Record<string, string> {
  return { ...ORIGIN_HEADERS, ...extra };
}

function getSetCookie(res: Response): string | null {
  // undici / Hono may expose getSetCookie()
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

const VALID_PASSWORD = "password-ok-12";

describe("auth routes", () => {
  it("setup → session authenticated; second setup → 409", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      const setupRes = await ctx.app.request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: writeHeaders(),
        body: JSON.stringify({ password: VALID_PASSWORD }),
      });
      expect(setupRes.status).toBe(200);
      const setupBody = (await setupRes.json()) as { ok: boolean };
      expect(setupBody.ok).toBe(true);

      const cookie = getSetCookie(setupRes);
      expect(cookie).toBeTruthy();
      expect(cookie!).toContain("HttpOnly");
      expect(cookie!).toContain("Secure");
      expect(cookie!).toContain("SameSite=Lax");
      expect(cookie!).toMatch(/Max-Age=2592000/);

      const token = extractSessionToken(cookie);
      expect(token).toBeTruthy();

      const sessionRes = await ctx.app.request(
        "http://localhost/api/auth/session",
        {
          method: "GET",
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
        }
      );
      expect(sessionRes.status).toBe(200);
      const sessionBody = await sessionRes.json();
      const parsed = sessionResponseSchema.safeParse(sessionBody);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.authenticated).toBe(true);
        expect(parsed.data.initialized).toBe(true);
        expect(parsed.data.expiresAt).toBeTypeOf("number");
      }

      const again = await ctx.app.request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: writeHeaders(),
        body: JSON.stringify({ password: VALID_PASSWORD }),
      });
      expect(again.status).toBe(409);
      const err = (await again.json()) as { code: string };
      expect(err.code).toBe(ErrorCode.SETUP_ALREADY_DONE);
    } finally {
      ctx.close();
    }
  });

  it("login success + wrong password 401; session guest without cookie", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      await ctx.app.request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: writeHeaders(),
        body: JSON.stringify({ password: VALID_PASSWORD }),
      });

      // Clear any existing attempts
      await ctx.db.delete(loginAttempts);

      const bad = await ctx.app.request("http://localhost/api/auth/login", {
        method: "POST",
        headers: writeHeaders(),
        body: JSON.stringify({ password: "wrong-password-xx" }),
      });
      expect(bad.status).toBe(401);
      const badBody = (await bad.json()) as { code: string };
      expect(badBody.code).toBe(ErrorCode.UNAUTHORIZED);

      const good = await ctx.app.request("http://localhost/api/auth/login", {
        method: "POST",
        headers: writeHeaders(),
        body: JSON.stringify({ password: VALID_PASSWORD }),
      });
      expect(good.status).toBe(200);
      expect(getSetCookie(good)).toContain(SESSION_COOKIE_NAME);

      const guestSession = await ctx.app.request(
        "http://localhost/api/auth/session",
        { method: "GET" }
      );
      expect(guestSession.status).toBe(200);
      const gs = (await guestSession.json()) as {
        authenticated: boolean;
        initialized: boolean;
        expiresAt: number | null;
      };
      expect(gs.authenticated).toBe(false);
      expect(gs.initialized).toBe(true);
      expect(gs.expiresAt).toBeNull();
    } finally {
      ctx.close();
    }
  });

  // Feature: beacon-web-mvp, Property 20: Setup 密码长度校验
  it(
    "Property 20: setup accepts password iff length in [10, 128]",
    async () => {
      // Bias samples toward boundaries + both sides of the [10,128] window.
      const lengthArb = fc.oneof(
        fc.integer({ min: 0, max: 9 }),
        fc.integer({ min: 10, max: 128 }),
        fc.integer({ min: 129, max: 160 }),
        fc.constantFrom(0, 9, 10, 11, 127, 128, 129, 160)
      );
      const passwordArb = lengthArb.chain((len) =>
        fc.string({ minLength: len, maxLength: len })
      );

      await fc.assert(
        fc.asyncProperty(passwordArb, async (password) => {
          const ctx = await createTestApp({ skipSeed: true });
          try {
            const res = await ctx.app.request(
              "http://localhost/api/auth/setup",
              {
                method: "POST",
                headers: writeHeaders(),
                body: JSON.stringify({ password }),
              }
            );
            // zod string.min/max use JS string length (UTF-16 code units)
            const jsLen = password.length;
            if (jsLen >= 10 && jsLen <= 128) {
              expect(res.status).toBe(200);
            } else {
              expect(res.status).toBe(400);
              const body = (await res.json()) as { code: string };
              expect(body.code).toBe(ErrorCode.VALIDATION_FAILED);
            }
          } finally {
            ctx.close();
          }
        }),
        { numRuns: NUM_RUNS }
      );
    },
    SLOW_TIMEOUT_MS
  );

  // Feature: beacon-web-mvp, Property 24: 容错删除不影响成功响应
  it(
    "Property 24: logout always 200 with Max-Age=0 regardless of session state",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom("none", "invalid", "valid") as fc.Arbitrary<
            "none" | "invalid" | "valid"
          >,
          async (mode) => {
            const ctx = await createTestApp({ skipSeed: true });
            try {
              let cookieHeader: string | undefined;
              if (mode === "valid") {
                const setup = await ctx.app.request(
                  "http://localhost/api/auth/setup",
                  {
                    method: "POST",
                    headers: writeHeaders(),
                    body: JSON.stringify({ password: VALID_PASSWORD }),
                  }
                );
                const token = extractSessionToken(getSetCookie(setup));
                cookieHeader = `${SESSION_COOKIE_NAME}=${token}`;
              } else if (mode === "invalid") {
                cookieHeader = `${SESSION_COOKIE_NAME}=not-a-real-token-xyz`;
              }

              const res = await ctx.app.request(
                "http://localhost/api/auth/logout",
                {
                  method: "POST",
                  headers: writeHeaders(
                    cookieHeader ? { Cookie: cookieHeader } : undefined
                  ),
                }
              );
              expect(res.status).toBe(200);
              const setCookie = getSetCookie(res);
              expect(setCookie).toBeTruthy();
              expect(setCookie!).toMatch(/Max-Age=0/);
              expect(setCookie!).toContain("HttpOnly");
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

  // Feature: beacon-web-mvp, Property 29: 锁定期间请求拒绝
  it(
    "Property 29: locked IP login → 429 and Retry-After = ceil remaining seconds",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 3_600_000 }), // remaining ms until unlock
          fc.integer({ min: 5, max: 20 }), // fail_count
          async (remainingMs, failCount) => {
            const fixedNow = 1_700_000_000_000;
            const ctx = await createTestApp({
              skipSeed: true,
              now: () => fixedNow,
            });
            try {
              // Seed password so login reaches lockout check path with body valid
              await ctx.app.request("http://localhost/api/auth/setup", {
                method: "POST",
                headers: writeHeaders(),
                body: JSON.stringify({ password: VALID_PASSWORD }),
              });

              const lockedUntil = fixedNow + remainingMs;
              const ip = "203.0.113.50";
              await ctx.db
                .insert(loginAttempts)
                .values({ ip, failCount, lockedUntil })
                .onConflictDoUpdate({
                  target: loginAttempts.ip,
                  set: { failCount, lockedUntil },
                });

              const res = await ctx.app.request(
                "http://localhost/api/auth/login",
                {
                  method: "POST",
                  headers: writeHeaders({
                    "CF-Connecting-IP": ip,
                  }),
                  body: JSON.stringify({ password: VALID_PASSWORD }),
                }
              );

              expect(res.status).toBe(429);
              const retryAfter = res.headers.get("Retry-After");
              expect(retryAfter).toBeTruthy();
              const expected = Math.ceil(remainingMs / 1000);
              expect(Number(retryAfter)).toBe(expected);
              const body = (await res.json()) as { code: string };
              expect(body.code).toBe(ErrorCode.RATE_LIMITED);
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

  it("setup stores hash/salt under SERVER_SETTINGS_KEYS (not plain password)", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      await ctx.app.request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: writeHeaders(),
        body: JSON.stringify({ password: VALID_PASSWORD, visitor_mode: false }),
      });

      const hashRow = await ctx.db
        .select()
        .from(settings)
        .where(eq(settings.key, SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH))
        .limit(1);
      const saltRow = await ctx.db
        .select()
        .from(settings)
        .where(eq(settings.key, SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_SALT))
        .limit(1);

      expect(hashRow[0]?.value).toMatch(/^[0-9a-f]{64}$/);
      expect(saltRow[0]?.value).toMatch(/^[0-9a-f]{32}$/);
      expect(hashRow[0]?.value).not.toBe(VALID_PASSWORD);

      const vm = await ctx.db
        .select()
        .from(settings)
        .where(eq(settings.key, "visitor_mode"))
        .limit(1);
      expect(JSON.parse(vm[0]!.value)).toBe(false);

      // Fresh installs start with local scenes, without a remote dependency.
      const wp = await ctx.db
        .select()
        .from(settings)
        .where(eq(settings.key, "wallpaper"))
        .limit(1);
      expect(JSON.parse(wp[0]!.value)).toEqual({ mode: "beacon" });

      // pepper used is fixture default
      expect(ctx.authPepper).toBe(DEFAULT_TEST_PEPPER);
    } finally {
      ctx.close();
    }
  });

  // R3-H1: concurrent setup must not double-write admin password (insert-only claim).
  it("concurrent setup: exactly one 200, other 409 SETUP_ALREADY_DONE", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      const bodyA = JSON.stringify({ password: "password-race-a1" });
      const bodyB = JSON.stringify({ password: "password-race-b2" });

      const [resA, resB] = await Promise.all([
        ctx.app.request("http://localhost/api/auth/setup", {
          method: "POST",
          headers: writeHeaders(),
          body: bodyA,
        }),
        ctx.app.request("http://localhost/api/auth/setup", {
          method: "POST",
          headers: writeHeaders(),
          body: bodyB,
        }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const winner = resA.status === 200 ? resA : resB;
      const loser = resA.status === 409 ? resA : resB;
      expect((await winner.json() as { ok: boolean }).ok).toBe(true);
      expect((await loser.json() as { code: string }).code).toBe(
        ErrorCode.SETUP_ALREADY_DONE
      );

      // Single password hash/salt row — no double-write.
      const hashRows = await ctx.db
        .select()
        .from(settings)
        .where(eq(settings.key, SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH));
      const saltRows = await ctx.db
        .select()
        .from(settings)
        .where(eq(settings.key, SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_SALT));
      expect(hashRows).toHaveLength(1);
      expect(saltRows).toHaveLength(1);
      expect(hashRows[0]!.value).toMatch(/^[0-9a-f]{64}$/);
      expect(saltRows[0]!.value).toMatch(/^[0-9a-f]{32}$/);
    } finally {
      ctx.close();
    }
  });
});
