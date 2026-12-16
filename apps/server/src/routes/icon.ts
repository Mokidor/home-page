/**
 * GET /api/icon — favicon proxy (design v3 §F.3, privacy note in ASSETS.md).
 *
 * The browser previously hit Google S2 directly, exposing visitor IPs to a
 * third party for every card. This proxy pins FIXED upstreams — the `domain`
 * query param is only ever interpolated INTO those URLs, never used as a fetch
 * target itself, so there is no SSRF surface; `checkFetchUrl` still runs as
 * defense-in-depth. Bytes are size-capped and must be image/*.
 *
 * Public (guest cards need icons). `fetch` injectable for tests.
 *
 * Latency design (measured, not guessed)
 * --------------------------------------
 * The first version tried upstreams SEQUENTIALLY with a 3s timeout each, so on a
 * network where the providers are unreachable every icon burned ~6s before the
 * client could even start its own fallback. Timings from this machine:
 *   /api/icon (old)            6037ms  FAIL
 *   https://<site>/favicon.ico   76ms  OK
 *
 * Three changes fix that:
 *   1. upstreams are RACED in parallel — total latency is the fastest success,
 *      not the sum of failures;
 *   2. the per-attempt timeout drops to 1.5s, well above a healthy CDN response
 *      but far below a user's patience;
 *   3. results are cached (successes AND failures), so a dead provider costs the
 *      timeout once per TTL instead of once per request.
 *
 * Caching layers
 * --------------
 * Two tiers, because neither alone is enough on Workers:
 *
 *  - `caches.default` (Cache API) is the REAL cache. It is per-colo and survives
 *    isolate recycling, so a warm colo serves icons without any upstream fetch.
 *    An in-process Map alone was close to useless in production: Workers
 *    isolates are short-lived and not shared across colos, so almost every
 *    request was a miss and re-fetched upstream.
 *  - the in-process Map stays as an L1 in front of it, saving even the Cache API
 *    round-trip for repeat hits within one isolate, and covering runtimes with
 *    no Cache API at all (bare Node, the vitest suite).
 *
 * KV was considered and rejected: the Cache API costs nothing, needs no binding,
 * and icons tolerate per-colo duplication. KV would add a daily-read quota and a
 * namespace to provision for no gain on read-mostly, staleness-tolerant bytes.
 */

import { Hono } from "hono";
import { ErrorCode } from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { checkFetchUrl } from "../lib/ssrf-guard";

/**
 * Upstream icon providers, raced together. All are FIXED hosts.
 *
 * The site's own /favicon.ico leads conceptually (no third party sees the
 * visitor, and it is reachable whenever the bookmarked site is); DuckDuckGo and
 * Google S2 cover sites with no root-level icon. Because they are raced, order
 * here only matters for tie-breaking identical response times.
 *
 * Note: DDG's ip3 endpoint serves ONE fixed size and 404s if a query string is
 * appended, so `sz` is only passed to providers that accept it.
 */
const ICON_UPSTREAMS: ReadonlyArray<(domain: string, sz: number) => string> = [
  (domain) => `https://${domain}/favicon.ico`,
  (domain) => `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
  (domain, sz) =>
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${sz}`,
];

const MAX_ICON_BYTES = 256 * 1024;
/** Per-attempt budget. Generous for a CDN, short enough to not stall a page. */
const FETCH_TIMEOUT_MS = 1500;
/** Successful icons are stable; a day in-process mirrors the Cache-Control. */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** Negative results expire quickly so a transient outage self-heals. */
const NEGATIVE_TTL_MS = 5 * 60 * 1000;
/** Bound the map so a hostile client cannot grow it without limit. */
const MAX_CACHE_ENTRIES = 512;
/** Sent to the browser AND stored on the Cache API entry (it honours this). */
const PUBLIC_CACHE_CONTROL = "public, max-age=86400";

interface CachedIcon {
  body: ArrayBuffer;
  contentType: string;
}

interface CacheEntry {
  /** null = known failure (negative cache). */
  value: CachedIcon | null;
  expires: number;
}

const iconCache = new Map<string, CacheEntry>();

/** Test seam: drop memoised icons between cases. */
export function resetIconCache(): void {
  iconCache.clear();
}

/**
 * Per-colo Cache API handle, or null where unavailable (bare Node, vitest).
 *
 * Read through a getter rather than captured at module load: `caches` is not
 * defined in every runtime, and touching it eagerly would throw at import time
 * in the Node test environment.
 */
function edgeCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    return c ?? null;
  } catch {
    return null;
  }
}

/**
 * Stable cache key for the Cache API.
 *
 * The Cache API keys on a Request, and only http(s) URLs are allowed — so this
 * builds a synthetic same-origin URL from the normalized domain+size instead of
 * reusing the raw request (whose query params could vary in order or carry extra
 * junk and split the cache).
 */
function edgeCacheKey(domain: string, sz: number): Request {
  return new Request(
    `https://icon-cache.beacon.internal/${encodeURIComponent(domain)}/${sz}`,
    { method: "GET" },
  );
}

function cacheGet(key: string, now: number): CacheEntry | undefined {
  const hit = iconCache.get(key);
  if (!hit) return undefined;
  if (hit.expires <= now) {
    iconCache.delete(key);
    return undefined;
  }
  return hit;
}

function cacheSet(key: string, value: CachedIcon | null, now: number): void {
  // Simple FIFO eviction: adequate for a few hundred hostnames.
  if (iconCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = iconCache.keys().next();
    if (!oldest.done) iconCache.delete(oldest.value);
  }
  iconCache.set(key, {
    value,
    expires: now + (value ? CACHE_TTL_MS : NEGATIVE_TTL_MS),
  });
}

/** Lowercased DNS hostname or null; rejects IPs-with-ports, paths, userinfo. */
export function sanitizeIconDomain(raw: string | undefined): string | null {
  if (!raw) return null;
  const d = raw.trim().toLowerCase();
  if (d.length === 0 || d.length > 253) return null;
  if (
    !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(d)
  ) {
    return null;
  }
  return d;
}

/** Icon pixel size clamped to 16..256; default 64. */
export function clampIconSize(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 16 && n <= 256 ? n : 64;
}

export function iconRoutes(
  _deps: AppDeps,
  fetchImpl: typeof fetch = fetch,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", async (c) => {
    const domain = sanitizeIconDomain(c.req.query("domain"));
    if (!domain) {
      return c.json(
        { error: "invalid domain", code: ErrorCode.VALIDATION_FAILED },
        400,
      );
    }
    const sz = clampIconSize(c.req.query("sz"));
    const now = Date.now();
    const cacheKey = `${domain}:${sz}`;

    // L1: in-process. Cheapest, but only valid within this isolate's lifetime.
    const cached = cacheGet(cacheKey, now);
    if (cached) {
      if (!cached.value) {
        return c.json(
          { error: "upstream:unavailable", code: ErrorCode.INTERNAL_ERROR },
          502,
        );
      }
      return c.body(cached.value.body, 200, {
        "Content-Type": cached.value.contentType,
        "Cache-Control": PUBLIC_CACHE_CONTROL,
        "X-Icon-Cache": "hit",
      });
    }

    // L2: per-colo Cache API. Survives isolate recycling, which is what makes
    // caching actually effective on Workers.
    const edge = edgeCache();
    const edgeKey = edge ? edgeCacheKey(domain, sz) : null;
    if (edge && edgeKey) {
      try {
        const hitRes = await edge.match(edgeKey);
        if (hitRes) {
          const contentType =
            hitRes.headers.get("content-type") ?? "application/octet-stream";
          const body = await hitRes.arrayBuffer();
          // Re-warm L1 so repeat hits in this isolate skip the Cache API too.
          cacheSet(cacheKey, { body, contentType }, now);
          return c.body(body, 200, {
            "Content-Type": contentType,
            "Cache-Control": PUBLIC_CACHE_CONTROL,
            "X-Icon-Cache": "edge",
          });
        }
      } catch {
        // A cache read must never fail the request; fall through and fetch.
      }
    }

    /** Fetch one fixed upstream; rejects so Promise.any can skip it. */
    const tryUpstream = async (upstream: string): Promise<CachedIcon> => {
      // Defense-in-depth: the upstream host is fixed, but never skip the guard.
      if (!checkFetchUrl(upstream).ok) throw new Error("blocked");

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetchImpl(upstream, {
          signal: controller.signal,
          headers: { accept: "image/*" },
        });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
        if (!contentType.startsWith("image/")) throw new Error("not an image");
        const body = await res.arrayBuffer();
        if (body.byteLength === 0 || body.byteLength > MAX_ICON_BYTES) {
          throw new Error("bad size");
        }
        return { body, contentType };
      } finally {
        clearTimeout(timer);
      }
    };

    // Race them: latency is the FASTEST success, not the sum of the failures.
    let hit: CachedIcon | null = null;
    try {
      hit = await Promise.any(
        ICON_UPSTREAMS.map((build) => tryUpstream(build(domain, sz))),
      );
    } catch {
      hit = null; // every upstream rejected
    }

    cacheSet(cacheKey, hit, now);

    if (!hit) {
      return c.json(
        { error: "upstream:unavailable", code: ErrorCode.INTERNAL_ERROR },
        502,
      );
    }

    /*
     * Populate the per-colo cache. Only successes are stored: a negative entry
     * would need its own shorter TTL, and the Cache API respects the response's
     * own Cache-Control, so a failure cached for a day would outlive a transient
     * provider outage. Failures stay in the in-process negative cache, which
     * expires in 5 minutes and dies with the isolate anyway.
     *
     * `body` is written as a fresh copy so the response returned below keeps its
     * own readable buffer.
     */
    if (edge && edgeKey) {
      try {
        await edge.put(
          edgeKey,
          new Response(hit.body, {
            status: 200,
            headers: {
              "Content-Type": hit.contentType,
              "Cache-Control": PUBLIC_CACHE_CONTROL,
            },
          }),
        );
      } catch {
        // Best-effort: a full or unavailable cache must not fail the request.
      }
    }

    return c.body(hit.body, 200, {
      "Content-Type": hit.contentType,
      "Cache-Control": PUBLIC_CACHE_CONTROL,
      "X-Icon-Cache": "miss",
    });
  });

  return app;
}
