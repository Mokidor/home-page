/**
 * Session token create / resolve (sliding renewal) / destroy (design §4.3).
 * Store only SHA-256(token) + expiry; raw token lives in HttpOnly cookie.
 * All writes go through db.batch([...]).
 */

import { eq } from "drizzle-orm";
import { sessions, type DrizzleDB } from "@beacon/db";

import { sha256, toHex } from "./crypto";

/** Cookie name for the raw session token. */
export const SESSION_COOKIE_NAME = "session";

/** 30 days in seconds — Cookie Max-Age. */
export const SESSION_MAX_AGE_SEC = 2_592_000;

/** 30 days in ms — session row expiry. */
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** Renew when remaining lifetime is strictly less than 15 days. */
export const RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;

export type GuestSession = { authenticated: false };

export type AuthSession = {
  authenticated: true;
  expiresAt: number;
  renewed: boolean;
};

export type SessionInfo = GuestSession | AuthSession;

/** Base64url (no padding) from raw bytes — cookie-safe alphabet. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export type SessionCookieOptions = {
  /**
   * When true (default), emit `Secure` (HTTPS / CF Workers).
   * Set false for plain-HTTP local/Docker behind no TLS (R8-H1).
   */
  secure?: boolean;
};

/**
 * Build a Set-Cookie value fragment for the session cookie.
 * Attrs: HttpOnly; SameSite=Lax; Path=/; Max-Age=…; Secure when opts.secure !== false.
 * Logout uses maxAge = 0.
 */
export function buildSessionCookie(
  token: string,
  maxAge: number = SESSION_MAX_AGE_SEC,
  opts: SessionCookieOptions = {},
): string {
  const age = Number.isFinite(maxAge) ? maxAge : SESSION_MAX_AGE_SEC;
  const secure = opts.secure !== false;
  const securePart = secure ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly${securePart}; SameSite=Lax; Path=/; Max-Age=${age}`;
}

/** Clear session cookie (Max-Age=0). */
export function clearSessionCookie(opts: SessionCookieOptions = {}): string {
  return buildSessionCookie("", 0, opts);
}

/**
 * Extract raw session token from a Cookie header string.
 */
export function parseSessionToken(
  cookieHeader: string | undefined | null
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = trimmed.slice(eqIdx + 1).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

/**
 * Create a session: 32-byte random token, store SHA-256 hash + expiry via batch.
 */
export async function createSession(
  db: DrizzleDB,
  now: number
): Promise<{ token: string; expiresAt: number }> {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64Url(tokenBytes);
  const tokenHash = toHex(await sha256(token));
  const expiresAt = now + THIRTY_DAYS_MS;

  await db.batch([
    db.insert(sessions).values({
      tokenHash,
      createdAt: now,
      expiresAt,
    }),
  ]);

  return { token, expiresAt };
}

/**
 * Resolve session from raw cookie token.
 * Missing / unknown / expired -> guest (R8 AC8).
 * Remaining < 15d -> renew to now + 30d (R8 AC5).
 */
export async function resolveSession(
  db: DrizzleDB,
  token: string | undefined,
  now: number
): Promise<SessionInfo> {
  if (!token) return { authenticated: false };

  const tokenHash = toHex(await sha256(token));
  const rows = await db
    .select()
    .from(sessions)
    .where(eq(sessions.tokenHash, tokenHash))
    .limit(1);
  const row = rows[0];

  if (!row || row.expiresAt <= now) {
    return { authenticated: false };
  }

  let renewed = false;
  let expiresAt = row.expiresAt;

  if (row.expiresAt - now < RENEW_THRESHOLD_MS) {
    expiresAt = now + THIRTY_DAYS_MS;
    await db.batch([
      db
        .update(sessions)
        .set({ expiresAt })
        .where(eq(sessions.tokenHash, tokenHash)),
    ]);
    renewed = true;
  }

  return { authenticated: true, expiresAt, renewed };
}

/**
 * Delete session by raw token. Failures are silent (R8 AC6).
 */
export async function destroySession(
  db: DrizzleDB,
  token: string
): Promise<void> {
  try {
    const tokenHash = toHex(await sha256(token));
    await db.batch([
      db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)),
    ]);
  } catch {
    /* 删除失败不影响登出响应,R8 AC6 */
  }
}
