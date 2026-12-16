/**
 * GET /api/wallpaper/resolve — resolve a Bing-daily or custom-API wallpaper to
 * an absolute https image URL (design §C, KD-34).
 *
 * This is the FIRST place the app performs an outbound fetch (it deliberately
 * never did before). The surface is bounded on purpose:
 *  - every fetched URL is gated by `checkFetchUrl` (SSRF: https-only, no
 *    private/reserved IPs, no internal hostnames);
 *  - `redirect: "error"` (a redirect to a private target is treated as failure);
 *  - a hard 3s `AbortController` timeout;
 *  - a response-size cap and a Content-Type whitelist (json | image/*);
 *  - it reads only small metadata and returns a URL — it NEVER proxies bytes.
 *
 * The browser still loads the image directly (same privacy note as image-url).
 * `fetch` is injected for tests; production uses the global fetch.
 */

import { Hono } from "hono";
import { ErrorCode, isHttpsAbsoluteUrl } from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { checkFetchUrl } from "../lib/ssrf-guard";

const FETCH_TIMEOUT_MS = 3000;
const MAX_META_BYTES = 64 * 1024;
const BING_HOST = "https://www.bing.com";
/** Redirect hops followed by guardedFetch, each re-validated by checkFetchUrl. */
const MAX_REDIRECTS = 3;

type Resolved =
  | { ok: true; imageUrl: string }
  | { ok: false; status: 400 | 415 | 502; message: string };

/** Bing market like "en-US"/"zh-CN"; restrict charset, default en-US. */
export function sanitizeMkt(raw: string | undefined): string {
  return raw && /^[a-z]{2}-[A-Z]{2}$/.test(raw) ? raw : "en-US";
}

/** Bing past-day index 0..7; anything else -> today (0). */
export function clampBingIdx(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 7 ? n : 0;
}

/** Build the UHD image URL from a Bing HPImageArchive urlbase (must be a path). */
export function buildBingImageUrl(urlbase: unknown): string | null {
  if (typeof urlbase !== "string" || !urlbase.startsWith("/")) return null;
  const url = `${BING_HOST}${urlbase}_UHD.jpg`;
  return isHttpsAbsoluteUrl(url) ? url : null;
}

/** First https string among common image-url fields of a JSON payload. */
export function extractImageUrl(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const o = data as Record<string, unknown>;
  for (const k of ["imageUrl", "url", "image"]) {
    const v = o[k];
    if (typeof v === "string" && isHttpsAbsoluteUrl(v)) return v;
  }
  return null;
}

export function wallpaperRoutes(
  _deps: AppDeps,
  fetchImpl: typeof fetch = fetch,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /**
   * Guarded, bounded fetch. Returns decoded text only for JSON responses.
   *
   * Redirects are followed MANUALLY (max 3 hops), re-running `checkFetchUrl` on
   * every Location. `redirect: "error"` was the original design, but Bing
   * regionally redirects HPImageArchive depending on the edge colo the request
   * exits from, so a hard failure on any 3xx made the wallpaper unresolvable in
   * production while working fine locally. Re-validating each hop keeps the SSRF
   * property intact (a redirect toward a private target is still refused)
   * without treating a legitimate redirect as an error.
   */
  async function guardedFetch(
    url: string,
  ): Promise<
    | { ok: true; contentType: string; text: string; finalUrl: string }
    | { ok: false; status: 400 | 502; message: string }
  > {
    let current = url;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const guard = checkFetchUrl(current);
      if (!guard.ok) {
        return { ok: false, status: 400, message: `blocked:${guard.reason}` };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetchImpl(current, {
          signal: controller.signal,
          redirect: "manual",
          headers: {
            accept: "application/json, image/*",
            /*
             * Bing's HPImageArchive endpoint rejects requests without a
             * browser-like User-Agent, and Workers sends its own by default —
             * so production returned an upstream error for a URL that resolves
             * fine from any normal client.
             */
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
              "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "accept-language": "en-US,en;q=0.9",
          },
        });

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location) {
            return { ok: false, status: 502, message: `upstream:${res.status}-no-location` };
          }
          let next: string;
          try {
            next = new URL(location, current).toString();
          } catch {
            return { ok: false, status: 502, message: "upstream:bad-location" };
          }
          current = next;
          continue;
        }

        if (!res.ok) {
          return { ok: false, status: 502, message: `upstream:${res.status}` };
        }

        const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
        const declared = res.headers.get("content-length");
        if (declared != null && Number(declared) > MAX_META_BYTES) {
          return { ok: false, status: 502, message: "upstream:too-large" };
        }
        // Image responses: we only need the content-type; never read bytes.
        const text = contentType.includes("application/json") ? await res.text() : "";
        if (text.length > MAX_META_BYTES) {
          return { ok: false, status: 502, message: "upstream:too-large" };
        }
        return { ok: true, contentType, text, finalUrl: current };
      } catch (err) {
        const reason =
          err instanceof Error && err.name === "AbortError" ? "timeout" : "fetch-failed";
        return { ok: false, status: 502, message: `upstream:${reason}` };
      } finally {
        clearTimeout(timer);
      }
    }

    return { ok: false, status: 502, message: "upstream:too-many-redirects" };
  }

  async function resolveBing(idx: number, mkt: string): Promise<Resolved> {
    const endpoint = `${BING_HOST}/HPImageArchive.aspx?format=js&idx=${idx}&n=1&mkt=${mkt}`;
    const r = await guardedFetch(endpoint);
    if (!r.ok) return r;
    if (!r.contentType.includes("application/json")) {
      return { ok: false, status: 502, message: "bing:not-json" };
    }
    let data: unknown;
    try {
      data = JSON.parse(r.text);
    } catch {
      return { ok: false, status: 502, message: "bing:bad-json" };
    }
    const urlbase = (data as { images?: Array<{ urlbase?: unknown }> }).images?.[0]
      ?.urlbase;
    const imageUrl = buildBingImageUrl(urlbase);
    return imageUrl
      ? { ok: true, imageUrl }
      : { ok: false, status: 502, message: "bing:no-image" };
  }

  async function resolveApi(rawUrl: string): Promise<Resolved> {
    const r = await guardedFetch(rawUrl);
    if (!r.ok) return r;
    /*
     * Endpoint serves the image directly -> the (guarded) URL is the image.
     * Use the FINAL url, not the requested one: a random-wallpaper API commonly
     * 302s to the actual file, and returning the pre-redirect URL made the
     * browser repeat the redirect instead of loading the resolved image.
     */
    if (r.contentType.startsWith("image/")) {
      return { ok: true, imageUrl: r.finalUrl };
    }
    if (r.contentType.includes("application/json")) {
      let data: unknown;
      try {
        data = JSON.parse(r.text);
      } catch {
        return { ok: false, status: 502, message: "api:bad-json" };
      }
      const imageUrl = extractImageUrl(data);
      return imageUrl
        ? { ok: true, imageUrl }
        : { ok: false, status: 502, message: "api:no-image" };
    }
    return { ok: false, status: 415, message: "api:unsupported-content-type" };
  }

  app.get("/resolve", async (c) => {
    const source = c.req.query("source");
    let result: Resolved;
    if (source === "bing") {
      result = await resolveBing(
        clampBingIdx(c.req.query("idx")),
        sanitizeMkt(c.req.query("mkt")),
      );
    } else if (source === "api") {
      result = await resolveApi(c.req.query("url") ?? "");
    } else {
      return c.json(
        { error: "invalid source", code: ErrorCode.VALIDATION_FAILED },
        400,
      );
    }

    if (result.ok) return c.json({ imageUrl: result.imageUrl });
    const code =
      result.status === 400 ? ErrorCode.VALIDATION_FAILED : ErrorCode.INTERNAL_ERROR;
    return c.json({ error: result.message, code }, result.status);
  });

  return app;
}
