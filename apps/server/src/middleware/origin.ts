/**
 * Origin check for write methods only (design §3.3, R29 AC1/AC2).
 * POST/PATCH/PUT/DELETE require Origin host === request Host,
 * or Origin listed in allowedOrigins (local Vite :5173 to API :8080).
 */

import type { MiddlewareHandler } from "hono";
import { ErrorCode } from "@beacon/shared";

const WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * True when Origin header is present and its host matches the service host.
 * Host comes from the Host header, falling back to the request URL host.
 */
export function isSameOrigin(
  origin: string,
  host: string | undefined,
  requestUrl: string,
): boolean {
  try {
    const originUrl = new URL(origin);
    const expectedHost = host ?? new URL(requestUrl).host;
    return originUrl.host.toLowerCase() === expectedHost.toLowerCase();
  } catch {
    return false;
  }
}

/** Normalize origin for allow-list compare (lowercase, no trailing slash). */
export function normalizeOrigin(origin: string): string {
  try {
    const u = new URL(origin);
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return origin.trim().toLowerCase().replace(/\/$/, "");
  }
}

export type OriginCheckOptions = {
  /**
   * Extra origins allowed for write requests (full origin, e.g. http://localhost:5173).
   * Used when the SPA is on a different port than the API (Vite proxy / split dev).
   */
  allowedOrigins?: readonly string[];
};

/**
 * Build origin middleware. Default export `originCheck` has empty allow-list
 * (Host must match Origin host) — same as design.
 */
export function createOriginCheck(
  opts: OriginCheckOptions = {},
): MiddlewareHandler {
  const allowed = new Set(
    (opts.allowedOrigins ?? []).map((o) => normalizeOrigin(o)),
  );

  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (WRITE_METHODS.has(method)) {
      const origin = c.req.header("origin");
      const host = c.req.header("host");
      if (!origin) {
        return c.json(
          { error: "Origin 校验失败", code: ErrorCode.ORIGIN_MISMATCH },
          403,
        );
      }
      const originNorm = normalizeOrigin(origin);
      const allowedHit = allowed.has(originNorm);
      const same = isSameOrigin(origin, host, c.req.url);
      if (!allowedHit && !same) {
        return c.json(
          { error: "Origin 校验失败", code: ErrorCode.ORIGIN_MISMATCH },
          403,
        );
      }
    }
    await next();
  };
}

/** Default: Host must match Origin (no extra allow-list). */
export const originCheck: MiddlewareHandler = createOriginCheck();
