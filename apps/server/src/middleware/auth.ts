/**
 * Session resolve middleware + requireAdmin guard (design §1.2, §3.3).
 * Mounts c.var.session; writes without auth -> 401 UNAUTHORIZED.
 */

import type { Context, MiddlewareHandler } from "hono";
import type { DrizzleDB } from "@beacon/db";
import { ErrorCode } from "@beacon/shared";

import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  buildSessionCookie,
  parseSessionToken,
  resolveSession,
  type SessionInfo,
} from "../lib/session";

/** Minimal deps for session middleware (subset of AppDeps; app.ts is out of scope). */
export type SessionMiddlewareDeps = {
  db: DrizzleDB;
  now?: () => number;
  /** When false, omit Secure on renewed cookies (plain HTTP). Default true. */
  cookieSecure?: boolean;
};

/**
 * Hono Variables shape for session (use with Hono<{ Variables: SessionVariables }>).
 */
export type SessionVariables = {
  session: SessionInfo;
};

type SessionEnv = { Variables: SessionVariables };

type SessionContext = Context<SessionEnv>;

/**
 * Read Cookie -> resolveSession -> c.set("session", …).
 * When renewed, re-issue Set-Cookie with Max-Age=2592000 (R8 AC5).
 */
export function sessionResolver(
  deps: SessionMiddlewareDeps
): MiddlewareHandler<SessionEnv> {
  return async (c, next) => {
    const token = parseSessionToken(c.req.header("cookie"));
    const now = deps.now?.() ?? Date.now();
    const session = await resolveSession(deps.db, token, now);
    c.set("session", session);

    if (session.authenticated && session.renewed && token) {
      c.header(
        "Set-Cookie",
        buildSessionCookie(token, SESSION_MAX_AGE_SEC, {
          secure: deps.cookieSecure !== false,
        }),
        { append: true },
      );
    }

    await next();
  };
}

/**
 * Guard for admin-only write handlers. Guests / missing session -> 401.
 */
export const requireAdmin: MiddlewareHandler<SessionEnv> = async (c, next) => {
  const session = c.get("session");
  if (!session || !session.authenticated) {
    return c.json(
      { error: "未授权", code: ErrorCode.UNAUTHORIZED },
      401
    );
  }
  await next();
};

/** Helper for untyped contexts (tests / gradual adoption). */
export function getSession(c: Context): SessionInfo | undefined {
  try {
    return (c as SessionContext).get("session");
  } catch {
    return undefined;
  }
}

export { SESSION_COOKIE_NAME };
