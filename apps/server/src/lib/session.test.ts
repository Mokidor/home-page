import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import * as schema from "@beacon/db";
import { sessions } from "@beacon/db";
import { migrate } from "@beacon/db/migrate";

import { sha256, toHex } from "./crypto";
import {
  RENEW_THRESHOLD_MS,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  THIRTY_DAYS_MS,
  buildSessionCookie,
  clearSessionCookie,
  createSession,
  destroySession,
  parseSessionToken,
  resolveSession,
  toBase64Url,
} from "./session";

const NUM_RUNS = 100;

function createMemoryDb() {
  const client = createClient({ url: "file::memory:" });
  const db = drizzle(client, { schema });
  return { client, db };
}

describe("session", () => {
  it("buildSessionCookie and clearSessionCookie default to Secure", () => {
    const set = buildSessionCookie("tok123");
    expect(set).toBe(
      `${SESSION_COOKIE_NAME}=tok123; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}`
    );
    const cleared = clearSessionCookie();
    expect(cleared).toBe(
      `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
    );
  });

  it("buildSessionCookie and clearSessionCookie omit Secure when secure:false", () => {
    const set = buildSessionCookie("tok123", undefined, { secure: false });
    expect(set).toBe(
      `${SESSION_COOKIE_NAME}=tok123; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}`
    );
    expect(set).not.toContain("Secure");

    const cleared = clearSessionCookie({ secure: false });
    expect(cleared).toBe(
      `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
    );
    expect(cleared).not.toContain("Secure");
  });

  it("parseSessionToken reads session cookie among others", () => {
    expect(parseSessionToken(undefined)).toBeUndefined();
    expect(parseSessionToken("")).toBeUndefined();
    expect(parseSessionToken("a=1; session=abc; b=2")).toBe("abc");
    expect(parseSessionToken("session=")).toBeUndefined();
  });

  it("toBase64Url is stable length for 32 bytes", () => {
    const bytes = new Uint8Array(32).fill(7);
    const s = toBase64Url(bytes);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(s.includes("=")).toBe(false);
  });

  // Feature: beacon-web-mvp, Property 22: 会话 token 摘要存储
  it("Property 22: Session_Store stores SHA-256(token), never the raw token", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);

      await fc.assert(
        fc.asyncProperty(fc.integer({ min: 0, max: 1_000_000_000_000 }), async (now) => {
          const { token, expiresAt } = await createSession(db, now);
          const expectedHash = toHex(await sha256(token));

          const rows = await db
            .select()
            .from(sessions)
            .where(eq(sessions.tokenHash, expectedHash))
            .limit(1);

          expect(rows).toHaveLength(1);
          const row = rows[0]!;
          expect(row.tokenHash).toBe(expectedHash);
          expect(row.tokenHash).not.toBe(token);
          expect(row.expiresAt).toBe(now + THIRTY_DAYS_MS);
          expect(expiresAt).toBe(now + THIRTY_DAYS_MS);
          expect(row.createdAt).toBe(now);

          // Cleanup for next run (unique hash each time)
          await db.batch([
            db.delete(sessions).where(eq(sessions.tokenHash, expectedHash)),
          ]);
        }),
        { numRuns: NUM_RUNS }
      );
    } finally {
      client.close();
    }
  });

  // Feature: beacon-web-mvp, Property 23: 会话滑动续期阈值
  it("Property 23: renew when remaining < 15d; leave unchanged when remaining ≥ 15d", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);

      await fc.assert(
        fc.asyncProperty(
          // remaining ms in [0, 30d) exclusive of expired (0 remaining with expiresAt === now is guest)
          fc.integer({ min: 1, max: THIRTY_DAYS_MS }),
          async (remaining) => {
            const now = 1_700_000_000_000;
            const { token } = await createSession(db, now);
            const tokenHash = toHex(await sha256(token));

            // Force expiry to now + remaining
            const forcedExpires = now + remaining;
            await db.batch([
              db
                .update(sessions)
                .set({ expiresAt: forcedExpires })
                .where(eq(sessions.tokenHash, tokenHash)),
            ]);

            const result = await resolveSession(db, token, now);

            expect(result.authenticated).toBe(true);
            if (!result.authenticated) return;

            if (remaining < RENEW_THRESHOLD_MS) {
              expect(result.renewed).toBe(true);
              expect(result.expiresAt).toBe(now + THIRTY_DAYS_MS);
              const rows = await db
                .select()
                .from(sessions)
                .where(eq(sessions.tokenHash, tokenHash))
                .limit(1);
              expect(rows[0]!.expiresAt).toBe(now + THIRTY_DAYS_MS);
            } else {
              expect(result.renewed).toBe(false);
              expect(result.expiresAt).toBe(forcedExpires);
              const rows = await db
                .select()
                .from(sessions)
                .where(eq(sessions.tokenHash, tokenHash))
                .limit(1);
              expect(rows[0]!.expiresAt).toBe(forcedExpires);
            }

            await db.batch([
              db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)),
            ]);
          }
        ),
        { numRuns: NUM_RUNS }
      );
    } finally {
      client.close();
    }
  });

  // Feature: beacon-web-mvp, Property 25: 失效会话视为访客
  it("Property 25: missing or expired token is equivalent to guest (no cookie)", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);

      await fc.assert(
        fc.asyncProperty(
          fc.oneof(
            // never-created random-looking token
            fc.uint8Array({ minLength: 32, maxLength: 32 }).map((b) => toBase64Url(b)),
            // expired session token
            fc.constant("expired-placeholder")
          ),
          fc.boolean(),
          async (tokenSeed, useExpiredRow) => {
            const now = 1_700_000_000_000;
            let token = tokenSeed;

            if (useExpiredRow) {
              const created = await createSession(db, now - THIRTY_DAYS_MS - 1);
              token = created.token;
              // ensure expired
              const hash = toHex(await sha256(token));
              await db.batch([
                db
                  .update(sessions)
                  .set({ expiresAt: now - 1 })
                  .where(eq(sessions.tokenHash, hash)),
              ]);
            }

            const withToken = await resolveSession(db, token, now);
            const withoutToken = await resolveSession(db, undefined, now);

            expect(withToken).toEqual({ authenticated: false });
            expect(withoutToken).toEqual({ authenticated: false });
            expect(withToken).toEqual(withoutToken);

            // cleanup any leftover rows
            try {
              const hash = toHex(await sha256(token));
              await db.batch([
                db.delete(sessions).where(eq(sessions.tokenHash, hash)),
              ]);
            } catch {
              /* ignore */
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    } finally {
      client.close();
    }
  });

  it("destroySession removes row and is silent when missing", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = Date.now();
      const { token } = await createSession(db, now);
      await destroySession(db, token);
      const again = await resolveSession(db, token, now);
      expect(again.authenticated).toBe(false);
      await expect(destroySession(db, token)).resolves.toBeUndefined();
      await expect(destroySession(db, "no-such-token")).resolves.toBeUndefined();
    } finally {
      client.close();
    }
  });

  it("valid session resolves authenticated without renewal when far from expiry", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = 1_700_000_000_000;
      const { token, expiresAt } = await createSession(db, now);
      const result = await resolveSession(db, token, now);
      expect(result).toEqual({
        authenticated: true,
        expiresAt,
        renewed: false,
      });
    } finally {
      client.close();
    }
  });
});
