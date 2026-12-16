import { eq } from "drizzle-orm";
import { loginAttempts, type DrizzleDB } from "@beacon/db";

/**
 * Lockout duration in seconds for a given failure count.
 * failCount < 5 -> 0; else min(60 * 2^(n-5), 3600). R9 AC2/AC3.
 */
export function lockoutSeconds(failCount: number): number {
  if (failCount < 5) return 0;
  return Math.min(60 * 2 ** (failCount - 5), 3600);
}

export type ResolveClientIpOptions = {
  /**
   * When true (default), trust first X-Forwarded-For hop if CF header missing.
   * On bare Node/Docker without a trusted reverse proxy, set false so clients
   * cannot rotate XFF to bypass lockout (R8-H2). CF-Connecting-IP is always used
   * when present (platform-set on Workers).
   */
  trustForwarded?: boolean;
};

/**
 * Resolve client IP for rate limiting.
 * Priority: CF-Connecting-IP -> (optional) first X-Forwarded-For hop -> "unknown". R9 AC6.
 */
export function resolveClientIp(
  headers: Headers,
  opts: ResolveClientIpOptions = {},
): string {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;

  const trustForwarded = opts.trustForwarded !== false;
  if (trustForwarded) {
    const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (xff) return xff;
  }

  return "unknown";
}

/**
 * Increment fail_count for ip; set locked_until when fail_count >= 5.
 * Uses db.batch for the write (no db.transaction).
 */
export async function recordLoginFailure(
  db: DrizzleDB,
  ip: string,
  now: number
): Promise<void> {
  const rows = await db
    .select()
    .from(loginAttempts)
    .where(eq(loginAttempts.ip, ip))
    .limit(1);
  const row = rows[0];
  const failCount = (row?.failCount ?? 0) + 1;
  const lockedUntil =
    failCount >= 5
      ? now + lockoutSeconds(failCount) * 1000
      : (row?.lockedUntil ?? null);

  await db.batch([
    db
      .insert(loginAttempts)
      .values({ ip, failCount, lockedUntil })
      .onConflictDoUpdate({
        target: loginAttempts.ip,
        set: { failCount, lockedUntil },
      }),
  ]);
}

/**
 * Clear login failure record for ip after successful login.
 * Delete failures are silent (R9 AC5).
 */
export async function clearLoginFailure(
  db: DrizzleDB,
  ip: string
): Promise<void> {
  try {
    await db.batch([
      db.delete(loginAttempts).where(eq(loginAttempts.ip, ip)),
    ]);
  } catch {
    /* 删除失败不影响登录成功响应,R9 AC5 */
  }
}
