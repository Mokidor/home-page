import { createClient } from "@libsql/client";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import * as schema from "@beacon/db";
import { loginAttempts } from "@beacon/db";
import { migrate } from "@beacon/db/migrate";

import {
  clearLoginFailure,
  lockoutSeconds,
  recordLoginFailure,
  resolveClientIp,
} from "./rate-limit";

const NUM_RUNS = 100;

function createMemoryDb() {
  const client = createClient({ url: "file::memory:" });
  const db = drizzle(client, { schema });
  return { client, db };
}

describe("rate-limit", () => {
  // Feature: beacon-web-mvp, Property 28: 限速锁定时长公式
  it("Property 28: lockoutSeconds is min(60×2^(n-5), 3600) for n≥5, else 0", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 200 }), (failCount) => {
        const actual = lockoutSeconds(failCount);
        if (failCount < 5) {
          expect(actual).toBe(0);
        } else {
          expect(actual).toBe(Math.min(60 * 2 ** (failCount - 5), 3600));
        }
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 30: 来源 IP 解析优先级
  // Default / trustForwarded:true — CF > XFF first hop > unknown
  it("Property 30: CF-Connecting-IP > X-Forwarded-For first hop > unknown (trust)", () => {
    fc.assert(
      fc.property(
        fc.option(fc.ipV4(), { nil: undefined }),
        fc.option(
          fc.array(fc.ipV4(), { minLength: 1, maxLength: 5 }),
          { nil: undefined }
        ),
        fc.constantFrom(undefined, true),
        (cfIp, xffHops, trustFlag) => {
          const headers = new Headers();
          if (cfIp !== undefined) {
            headers.set("CF-Connecting-IP", cfIp);
          }
          if (xffHops !== undefined) {
            headers.set("X-Forwarded-For", xffHops.join(", "));
          }

          const opts =
            trustFlag === undefined ? {} : { trustForwarded: true as const };
          const resolved = resolveClientIp(headers, opts);

          if (cfIp !== undefined) {
            expect(resolved).toBe(cfIp);
          } else if (xffHops !== undefined) {
            expect(resolved).toBe(xffHops[0]);
          } else {
            expect(resolved).toBe("unknown");
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // trustForwarded:false — ignore XFF; CF still wins; else unknown
  it("resolveClientIp with trustForwarded:false ignores XFF, still uses CF-Connecting-IP", () => {
    fc.assert(
      fc.property(
        fc.option(fc.ipV4(), { nil: undefined }),
        fc.option(
          fc.array(fc.ipV4(), { minLength: 1, maxLength: 5 }),
          { nil: undefined }
        ),
        (cfIp, xffHops) => {
          const headers = new Headers();
          if (cfIp !== undefined) {
            headers.set("CF-Connecting-IP", cfIp);
          }
          if (xffHops !== undefined) {
            headers.set("X-Forwarded-For", xffHops.join(", "));
          }

          const resolved = resolveClientIp(headers, { trustForwarded: false });

          if (cfIp !== undefined) {
            expect(resolved).toBe(cfIp);
          } else {
            // XFF must not be used when untrusted
            expect(resolved).toBe("unknown");
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("resolveClientIp trims first X-Forwarded-For hop when trusted", () => {
    const headers = new Headers({
      "X-Forwarded-For": "  10.0.0.1 , 10.0.0.2 ",
    });
    expect(resolveClientIp(headers)).toBe("10.0.0.1");
    expect(resolveClientIp(headers, { trustForwarded: true })).toBe("10.0.0.1");
    expect(resolveClientIp(headers, { trustForwarded: false })).toBe("unknown");
  });

  // Feature: beacon-web-mvp, Property 27: 登录失败计数累加
  it("Property 27: n consecutive failures yield fail_count === n for that IP", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);

      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 16 }),
          fc.tuple(
            fc.integer({ min: 1, max: 255 }),
            fc.integer({ min: 0, max: 255 }),
            fc.integer({ min: 0, max: 255 }),
            fc.integer({ min: 0, max: 255 })
          ).map(([a, b, c, d]) => `${a}.${b}.${c}.${d}`),
          async (n, ip) => {
            // Isolate: clear any prior row for this IP (IP space may collide across runs)
            await clearLoginFailure(db, ip);

            const baseNow = 1_700_000_000_000;
            for (let i = 0; i < n; i++) {
              await recordLoginFailure(db, ip, baseNow + i * 1000);
            }

            const rows = await db
              .select()
              .from(loginAttempts)
              .where(eq(loginAttempts.ip, ip))
              .limit(1);

            expect(rows).toHaveLength(1);
            expect(rows[0]!.failCount).toBe(n);

            if (n >= 5) {
              const lastNow = baseNow + (n - 1) * 1000;
              expect(rows[0]!.lockedUntil).toBe(
                lastNow + lockoutSeconds(n) * 1000
              );
            } else {
              expect(rows[0]!.lockedUntil).toBeNull();
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    } finally {
      client.close();
    }
  });

  it("clearLoginFailure removes the row and is silent when missing", async () => {
    const { db, client } = createMemoryDb();
    try {
      await migrate(db);
      const ip = "203.0.113.50";
      await recordLoginFailure(db, ip, Date.now());
      await clearLoginFailure(db, ip);
      const after = await db
        .select()
        .from(loginAttempts)
        .where(eq(loginAttempts.ip, ip));
      expect(after).toHaveLength(0);

      // No throw when already absent
      await expect(clearLoginFailure(db, ip)).resolves.toBeUndefined();
    } finally {
      client.close();
    }
  });
});
