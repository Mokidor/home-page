/**
 * Auth routes — setup / login / logout / session (design §4.3, §4.4; tasks 6.3–6.4).
 */

import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { ZodError } from "zod";
import { loginAttempts, settings } from "@beacon/db";
// `@beacon/db/seed` is Workers-safe (no node: imports, db.batch only) — unlike
// `@beacon/db/migrate`, which is Node-only and banned from the Worker bundle.
import { seed } from "@beacon/db/seed";
import {
  ErrorCode,
  SERVER_SETTINGS_KEYS,
  loginRequestSchema,
  setupRequestSchema,
} from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { hashPassword, verifyPassword } from "../lib/crypto";
import {
  clearLoginFailure,
  recordLoginFailure,
  resolveClientIp,
} from "../lib/rate-limit";
import {
  SESSION_MAX_AGE_SEC,
  buildSessionCookie,
  clearSessionCookie,
  createSession,
  destroySession,
  parseSessionToken,
} from "../lib/session";

const HASH_KEY = SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_HASH;
const SALT_KEY = SERVER_SETTINGS_KEYS.ADMIN_PASSWORD_SALT;

function validationFailed(issues: ZodError["issues"]) {
  return {
    error: "请求体校验失败",
    code: ErrorCode.VALIDATION_FAILED,
    issues: issues.map((i) => ({
      path: i.path.join("."),
      message: i.message,
    })),
  };
}

/** True when admin password hash is stored (system initialized). */
export async function isInitialized(db: AppDeps["db"]): Promise<boolean> {
  const rows = await db
    .select({ key: settings.key })
    .from(settings)
    .where(eq(settings.key, HASH_KEY))
    .limit(1);
  return rows.length > 0;
}

async function readSetting(
  db: AppDeps["db"],
  key: string
): Promise<string | undefined> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  return rows[0]?.value;
}

/** Upsert a settings KV row. */
function settingsUpsert(db: AppDeps["db"], key: string, value: string) {
  return db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value },
    });
}

export function authRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const now = () => deps.now?.() ?? Date.now();

  /**
   * POST /api/auth/setup
   * Uninitialized only; password length [10,128]; writes hash + initial settings; session cookie.
   */
  app.post("/setup", async (c) => {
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
        400
      );
    }

    const parsed = setupRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(validationFailed(parsed.error.issues), 400);
    }

    if (await isInitialized(deps.db)) {
      return c.json(
        { error: "系统已初始化", code: ErrorCode.SETUP_ALREADY_DONE },
        409
      );
    }

    const { password, preset, visitor_mode } = parsed.data;
    const { hash, salt } = await hashPassword(password, deps.authPepper);
    const t = now();

    const presetValue = preset ?? "aperture";
    const visitorModeValue = visitor_mode ?? true;
    const cookieOpts = { secure: deps.cookieSecure !== false };

    // Re-check after slow hash (R3-H1 concurrent setup race).
    if (await isInitialized(deps.db)) {
      return c.json(
        { error: "系统已初始化", code: ErrorCode.SETUP_ALREADY_DONE },
        409
      );
    }

    // Claim init with insert-only for password hash (PK conflict -> 409).
    try {
      await deps.db.batch([
        deps.db.insert(settings).values({ key: HASH_KEY, value: hash }),
        deps.db.insert(settings).values({ key: SALT_KEY, value: salt }),
        settingsUpsert(deps.db, "preset", JSON.stringify(presetValue)),
        settingsUpsert(
          deps.db,
          "visitor_mode",
          JSON.stringify(visitorModeValue)
        ),
        settingsUpsert(deps.db, "color_scheme", JSON.stringify("auto")),
        settingsUpsert(deps.db, "theme_tokens", JSON.stringify({})),
        settingsUpsert(deps.db, "custom_css", JSON.stringify("")),
        settingsUpsert(deps.db, "locale", JSON.stringify("zh-CN")),
        // Start offline with the local scenes. Bing UHD remains selectable.
        settingsUpsert(
          deps.db,
          "wallpaper",
          JSON.stringify({ mode: "beacon" })
        ),
      ]);
    } catch {
      // Unique constraint or concurrent claim won the race.
      if (await isInitialized(deps.db)) {
        return c.json(
          { error: "系统已初始化", code: ErrorCode.SETUP_ALREADY_DONE },
          409
        );
      }
      throw new Error("setup_write_failed");
    }

    const session = await createSession(deps.db, t);

    /*
     * Seed the default content tree (engines, home page, groups, links).
     *
     * This is the ONLY place a fresh Cloudflare install gets seeded. On Node,
     * `node.ts` and `migrate-cli.ts` call seed() at boot, but on Workers there
     * is no boot step — `wrangler d1 migrations apply` creates the tables and
     * nothing populates them. Without this the app came up initialized but
     * completely empty: no search engines, no page tabs, no cards, leaving only
     * the theme toggle and the settings button.
     *
     * seed() is idempotent (returns early when fully seeded, otherwise fills
     * only what is missing) and D1-safe (db.batch only, never an interactive
     * transaction), so running it here is safe even when tables already hold
     * content.
     *
     * Failure is deliberately non-fatal: the password hash and session are
     * already committed above, so throwing would leave the user locked out of
     * an account that does exist. An empty tree is repairable from the UI; a
     * lost login is not.
     */
    try {
      await seed(deps.db);
    } catch {
      // Swallowed on purpose — see above.
    }

    c.header(
      "Set-Cookie",
      buildSessionCookie(session.token, SESSION_MAX_AGE_SEC, cookieOpts),
    );
    return c.json({ ok: true as const }, 200);
  });

  /**
   * POST /api/auth/login
   * Lockout check -> verify password -> clear failures + session, or record failure.
   */
  app.post("/login", async (c) => {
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
        400
      );
    }

    const parsed = loginRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(validationFailed(parsed.error.issues), 400);
    }

    const t = now();
    const ip = resolveClientIp(c.req.raw.headers, {
      trustForwarded: deps.trustForwarded !== false,
    });
    const cookieOpts = { secure: deps.cookieSecure !== false };

    // Lockout check first (R9 AC4)
    const lockedRows = await deps.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.ip, ip))
      .limit(1);
    const attempt = lockedRows[0];

    if (attempt?.lockedUntil != null && attempt.lockedUntil > t) {
      const retryAfterSec = Math.ceil((attempt.lockedUntil - t) / 1000);
      c.header("Retry-After", String(retryAfterSec));
      return c.json(
        { error: "登录尝试过于频繁，请稍后再试", code: ErrorCode.RATE_LIMITED },
        429
      );
    }

    if (!(await isInitialized(deps.db))) {
      return c.json(
        { error: "系统未初始化", code: ErrorCode.UNAUTHORIZED },
        401
      );
    }

    const storedHash = await readSetting(deps.db, HASH_KEY);
    const storedSalt = await readSetting(deps.db, SALT_KEY);
    if (!storedHash || !storedSalt) {
      return c.json(
        { error: "系统未初始化", code: ErrorCode.UNAUTHORIZED },
        401
      );
    }

    const ok = await verifyPassword(
      parsed.data.password,
      deps.authPepper,
      storedHash,
      storedSalt
    );

    if (!ok) {
      await recordLoginFailure(deps.db, ip, t);
      return c.json(
        { error: "密码错误", code: ErrorCode.UNAUTHORIZED },
        401
      );
    }

    await clearLoginFailure(deps.db, ip);
    const session = await createSession(deps.db, t);
    c.header(
      "Set-Cookie",
      buildSessionCookie(session.token, SESSION_MAX_AGE_SEC, cookieOpts),
    );
    return c.json({ ok: true as const }, 200);
  });

  /**
   * POST /api/auth/logout — always 200; clear cookie; tolerate delete failures (R8 AC6).
   */
  app.post("/logout", async (c) => {
    const cookieOpts = { secure: deps.cookieSecure !== false };
    const token = parseSessionToken(c.req.header("cookie"));
    if (token) {
      await destroySession(deps.db, token);
    }
    c.header("Set-Cookie", clearSessionCookie(cookieOpts));
    return c.json({ ok: true as const }, 200);
  });

  /**
   * GET /api/auth/session — { authenticated, initialized, expiresAt }.
   */
  app.get("/session", async (c) => {
    const session = c.get("session");
    const initialized = await isInitialized(deps.db);
    if (session.authenticated) {
      return c.json(
        {
          authenticated: true,
          initialized,
          expiresAt: session.expiresAt,
        },
        200
      );
    }
    return c.json(
      {
        authenticated: false,
        initialized,
        expiresAt: null,
      },
      200
    );
  });

  return app;
}
