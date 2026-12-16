/**
 * Deterministic favicon URL derivation from a link's host (pure).
 * Source order: same-origin /api/icon proxy first, then direct fallbacks
 * (see deriveFaviconSources for why the proxy leads).
 * Requirements: 13.5
 */

/** Default pixel size requested from the favicon provider. */
export const DEFAULT_FAVICON_SIZE = 64;

/**
 * Extract hostname from an absolute http(s) URL.
 * Throws if `pageUrl` is not a valid absolute URL.
 */
export function hostnameFromUrl(pageUrl: string): string {
  return new URL(pageUrl).hostname;
}

/**
 * Derive a favicon request URL from a page URL's hostname (primary source).
 * Same hostname always yields the same derived address (for a given size).
 */
export function deriveFaviconUrl(
  pageUrl: string,
  size: number = DEFAULT_FAVICON_SIZE
): string {
  const hostname = hostnameFromUrl(pageUrl);
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=${size}`;
}

/**
 * Ordered list of favicon source URLs to try for a given page URL.
 * The component should attempt them in order, advancing on load error.
 *
 * The same-origin PROXY LEADS. Two reasons:
 *
 *  1. CORS. A cross-origin `<img>` to `https://<host>/favicon.ico` is refused by
 *     hosts that send no `Access-Control-Allow-Origin` — google.com, baidu.com
 *     and duckduckgo.com all do — so the browser console filled with CORS errors
 *     on every load and each icon paid a failed request before falling through.
 *  2. Privacy. Leading with a third party exposes the visitor's IP to it for
 *     every card. The proxy queries upstreams server-side, so they see the
 *     Worker, not the visitor.
 *
 * The original order put `https://<host>/favicon.ico` first, on a measurement
 * that no longer holds: /api/icon took 6037ms back when it tried upstreams
 * SEQUENTIALLY with a 3s timeout each. It now races them in parallel with a
 * 1.5s per-attempt budget and caches per-colo, so the stall that justified
 * demoting it is gone.
 *
 * The direct sources remain as fallbacks: if the proxy is down, an icon can
 * still load from a host that does send permissive CORS headers.
 */
export function deriveFaviconSources(
  pageUrl: string,
  size: number = DEFAULT_FAVICON_SIZE
): string[] {
  const hostname = hostnameFromUrl(pageUrl);
  const encoded = encodeURIComponent(hostname);
  return [
    `/api/icon?domain=${encoded}&sz=${size}`,
    `https://${hostname}/favicon.ico`,
    `https://icons.duckduckgo.com/ip3/${hostname}.ico`,
    `https://www.google.com/s2/favicons?domain=${encoded}&sz=${size}`,
  ];
}
