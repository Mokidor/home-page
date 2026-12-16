import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "@beacon/db";
import { migrate } from "@beacon/db/migrate";
import { ErrorCode } from "@beacon/shared";

import { createSession } from "../lib/session";
import { bodyLimitMiddleware, BODY_LIMIT_BYTES } from "./body-limit";
import { errorBoundary, errorHandler } from "./error";
import { isSameOrigin, originCheck } from "./origin";
import { requireAdmin, sessionResolver } from "./auth";

const NUM_RUNS = 100;

const WRITE_METHODS = ["POST", "PATCH", "PUT", "DELETE"] as const;
const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"] as const;

/** Patterns that must never appear in error response bodies (Property 70). */
const LEAK_PATTERNS = [
  /SELECT\s+/i,
  /INSERT\s+INTO/i,
  /UPDATE\s+/i,
  /DELETE\s+FROM/i,
  /FROM\s+sessions/i,
  /at\s+\S+\s+\(/, // stack frame: "at foo ("
  /\n\s+at\s+/, // multi-line stack
  /Error:\s+.*\n\s+at\s/s,
];

function createMemoryDb() {
  const client = createClient({ url: "file::memory:" });
  const db = drizzle(client, { schema });
  return { client, db };
}

/** Register error handler + boundary in pipeline order (body-limit → error → origin). */
function pipelineApp(opts?: {
  throwError?: unknown;
  includeOrigin?: boolean;
  includeBodyLimit?: boolean;
}) {
  const app = new Hono();
  app.onError(errorHandler);
  if (opts?.includeBodyLimit !== false) {
    app.use("*", bodyLimitMiddleware);
  }
  app.use("*", errorBoundary);
  if (opts?.includeOrigin !== false) {
    app.use("*", originCheck);
  }
  app.all("/ok", (c) => c.json({ ok: true }));
  app.all("/boom", () => {
    throw opts?.throwError ?? new Error("unexpected");
  });
  return app;
}

describe("middleware", () => {
  // Feature: beacon-web-mvp, Property 68: Origin 校验正确性
  it("Property 68: write methods pass iff Origin host matches Host; fail → 403", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...WRITE_METHODS),
        fc.constantFrom(
          "example.com",
          "localhost:8787",
          "app.beacon.test:8080",
          "127.0.0.1:3000"
        ),
        fc.constantFrom(
          "https",
          "http"
        ),
        fc.option(
          fc.constantFrom(
            "same", // match host
            "https://evil.example",
            "http://other.host:9999",
            "not-a-url",
            ""
          ),
          { nil: undefined }
        ),
        async (method, host, scheme, originMode) => {
          const app = new Hono();
          app.use("*", originCheck);
          app.all("*", (c) => c.json({ ok: true }));

          let origin: string | undefined;
          if (originMode === undefined) {
            origin = undefined;
          } else if (originMode === "same") {
            origin = `${scheme}://${host}`;
          } else if (originMode === "") {
            origin = "";
          } else {
            origin = originMode;
          }

          const headers: Record<string, string> = { Host: host };
          if (origin !== undefined) {
            headers.Origin = origin;
          }

          const res = await app.request(`http://${host}/api/x`, {
            method,
            headers,
          });

          const shouldPass =
            origin !== undefined &&
            origin !== "" &&
            isSameOrigin(origin, host, `http://${host}/api/x`);

          if (shouldPass) {
            expect(res.status).toBe(200);
          } else {
            expect(res.status).toBe(403);
            const body = (await res.json()) as {
              error: string;
              code: string;
            };
            expect(body.code).toBe(ErrorCode.ORIGIN_MISMATCH);
            expect(typeof body.error).toBe("string");
            expect(body.error.length).toBeGreaterThan(0);
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("Property 68 unit: safe methods skip Origin check", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...SAFE_METHODS),
        async (method) => {
          const app = new Hono();
          app.use("*", originCheck);
          app.all("*", (c) => c.json({ ok: true }));

          const res = await app.request("http://localhost/x", {
            method,
            // no Origin
          });
          expect(res.status).toBe(200);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 69: 请求体大小限制
  it("Property 69: body accepted iff size ≤ 1MB; larger → 413", async () => {
    await fc.assert(
      fc.asyncProperty(
        // sizes around the boundary + a few far values (via Content-Length)
        fc.oneof(
          fc.integer({ min: 0, max: 64 }),
          fc.constant(BODY_LIMIT_BYTES),
          fc.constant(BODY_LIMIT_BYTES + 1),
          fc.integer({
            min: BODY_LIMIT_BYTES + 1,
            max: BODY_LIMIT_BYTES + 50_000,
          })
        ),
        async (size) => {
          const app = pipelineApp({ includeOrigin: false });
          // Early Content-Length check rejects oversized claims without allocating the body
          const res = await app.request("http://localhost/ok", {
            method: "POST",
            headers: {
              "Content-Length": String(size),
              "Content-Type": "application/octet-stream",
            },
            body: size <= 256 ? new Uint8Array(size) : undefined,
          });

          if (size <= BODY_LIMIT_BYTES) {
            expect(res.status).toBe(200);
          } else {
            expect(res.status).toBe(413);
            const body = (await res.json()) as { error: string; code: string };
            expect(body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 70: 统一错误响应结构
  it("Property 70: error responses are {error,code} without SQL/stack leaks", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(
            new Error("SELECT * FROM sessions WHERE token_hash = 'x'"),
            new Error("INSERT INTO login_attempts VALUES (1)"),
            Object.assign(new Error("db boom"), {
              stack:
                "Error: db boom\n    at resolveSession (session.ts:42:11)\n    at async Object.fetch",
            }),
            "plain string throw",
            { message: "UPDATE pages SET name=1; --", query: "DELETE FROM pages" }
          ),
          async (thrown) => {
            const app = pipelineApp({
              throwError: thrown,
              includeOrigin: false,
              includeBodyLimit: false,
            });
            const res = await app.request("http://localhost/boom", {
              method: "GET",
            });
            expect(res.status).toBe(500);
            const text = await res.text();
            const body = JSON.parse(text) as Record<string, unknown>;

            expect(Object.keys(body).sort()).toEqual(["code", "error"]);
            expect(body.code).toBe(ErrorCode.INTERNAL_ERROR);
            expect(typeof body.error).toBe("string");

            for (const re of LEAK_PATTERNS) {
              expect(text).not.toMatch(re);
            }
            // Must not echo the raw thrown message if it contains SQL
            expect(text.toLowerCase()).not.toContain("select * from");
            expect(text.toLowerCase()).not.toContain("insert into");
            expect(text).not.toContain("at resolveSession");
          }
        ),
        { numRuns: NUM_RUNS }
      );
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  // Feature: beacon-web-mvp, Property 71: 中间件顺序决定的优先级确定性
  it("Property 71: body-limit before origin → 413 wins over 403", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...WRITE_METHODS),
        fc.integer({
          min: BODY_LIMIT_BYTES + 1,
          max: BODY_LIMIT_BYTES + 10_000,
        }),
        fc.option(
          fc.constantFrom("", "https://evil.test", "http://wrong:1"),
          { nil: undefined }
        ),
        async (method, size, badOrigin) => {
          // Fixed registration order: body-limit → error → origin
          const app = new Hono();
          app.onError(errorHandler);
          app.use("*", bodyLimitMiddleware);
          app.use("*", errorBoundary);
          app.use("*", originCheck);
          app.all("*", (c) => c.json({ ok: true }));

          const headers: Record<string, string> = {
            Host: "localhost:8787",
            "Content-Length": String(size),
            "Content-Type": "application/octet-stream",
          };
          if (badOrigin !== undefined) {
            headers.Origin = badOrigin;
          }
          // No Origin or mismatched Origin — both fail origin check

          const res = await app.request("http://localhost:8787/api/x", {
            method,
            headers,
          });

          expect(res.status).toBe(413);
          expect(res.status).not.toBe(403);
          const body = (await res.json()) as { code: string };
          expect(body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("requireAdmin returns 401 for guest and allows authenticated", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = 1_700_000_000_000;
      const { token } = await createSession(db, now);

      const app = new Hono<{
        Variables: import("./auth").SessionVariables;
      }>();
      app.use(
        "*",
        sessionResolver({
          db,
          now: () => now,
        })
      );
      app.post("/admin", requireAdmin, (c) => c.json({ ok: true }));

      const guest = await app.request("http://localhost/admin", {
        method: "POST",
      });
      expect(guest.status).toBe(401);
      const guestBody = (await guest.json()) as { code: string };
      expect(guestBody.code).toBe(ErrorCode.UNAUTHORIZED);

      const admin = await app.request("http://localhost/admin", {
        method: "POST",
        headers: { Cookie: `session=${token}` },
      });
      expect(admin.status).toBe(200);
    } finally {
      client.close();
    }
  });

  it("sessionResolver renews cookie when remaining < 15d", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const now = 1_700_000_000_000;
      const { token } = await createSession(db, now);
      // Force near-expiry: remaining 1 day
      const { sessions } = schema;
      const { eq } = await import("drizzle-orm");
      const { sha256, toHex } = await import("../lib/crypto");
      const hash = toHex(await sha256(token));
      await db.batch([
        db
          .update(sessions)
          .set({ expiresAt: now + 24 * 60 * 60 * 1000 })
          .where(eq(sessions.tokenHash, hash)),
      ]);

      const app = new Hono<{ Variables: { session: { authenticated: boolean; renewed?: boolean; expiresAt?: number } } }>();
      app.use("*", sessionResolver({ db, now: () => now }));
      app.get("/me", (c) => {
        const s = c.get("session");
        return c.json(s);
      });

      const res = await app.request("http://localhost/me", {
        headers: { Cookie: `session=${token}` },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as { authenticated: boolean; renewed: boolean };
      expect(body.authenticated).toBe(true);
      expect(body.renewed).toBe(true);
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("session=");
      expect(setCookie).toContain("Max-Age=2592000");
      expect(setCookie).toContain("HttpOnly");
    } finally {
      client.close();
    }
  });

  it("isSameOrigin pure checks", () => {
    expect(
      isSameOrigin("https://example.com", "example.com", "https://example.com/")
    ).toBe(true);
    // URL drops default https port 443 → host is example.com
    expect(
      isSameOrigin("https://example.com:443", "example.com", "https://example.com/")
    ).toBe(true);
    expect(
      isSameOrigin("https://evil.com", "example.com", "https://example.com/")
    ).toBe(false);
    expect(
      isSameOrigin("https://example.com:8443", "example.com", "https://example.com/")
    ).toBe(false);
    expect(isSameOrigin("not-url", "example.com", "https://example.com/")).toBe(
      false
    );
  });
});
