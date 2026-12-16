/**
 * Warm the engine favicons so switching engines swaps the search-field icon
 * instantly (design follow-up: the first switch used to visibly wait while the
 * fallback chain retried unreachable providers).
 *
 * Populating the HTTP cache is enough — the <img> that renders later hits the
 * same entry. Failures are ignored on purpose: this is a pure warm-up, and
 * EngineIcon still owns the real fallback logic.
 *
 * Uses `<link rel="preload" as="image">` rather than `new Image()`: the link is
 * a declarative hint the browser can schedule against other work, whereas an
 * eager Image() competes with first-paint requests at higher priority. The tag
 * is left in <head> (a few bytes) so a re-render cannot re-trigger the fetch.
 */

import type { Engine } from "@beacon/shared";

import { ENGINE_ICON_SIZE, resolveEngineIcon } from "./engine-icon";

/** URLs already hinted this session (avoid duplicate tags). */
const warmed = new Set<string>();

/** Test seam. */
export function resetWarmedIcons(): void {
  warmed.clear();
}

function preloadUrl(url: string, doc: Document): void {
  if (warmed.has(url)) return;
  warmed.add(url);
  const link = doc.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.href = url;
  doc.head.appendChild(link);
}

/**
 * Preload each engine's FIRST favicon source only.
 *
 * That source is the same-origin `/api/icon` proxy, which resolves for any host
 * (it races the site's own icon, DuckDuckGo and Google S2 server-side), so one
 * hint is enough to make the first engine switch instant.
 *
 * It used to warm the first TWO, from when source 1 was the site's own
 * `/favicon.ico` and could be absent. That is now the cross-origin FALLBACK, and
 * preloading it was actively harmful: a `<link rel=preload as=image>` to a host
 * that sends no `Access-Control-Allow-Origin` logs a CORS error even when nothing
 * ever renders it. google.com, baidu.com and duckduckgo.com all omit that header,
 * so warming their icons printed three console errors on every page load while
 * the visible icons came from the proxy regardless.
 *
 * No `crossOrigin` attribute either: a plain `<img>` fetch is not CORS-gated, so
 * requesting anonymous CORS only made the hint unusable by the very element it
 * was meant to warm — and, worse, turned an opaque failure into a logged one.
 */
export function preloadEngineIcons(
  engines: readonly Pick<Engine, "icon" | "urlTemplate">[],
  size: number = ENGINE_ICON_SIZE,
  doc: Document | undefined = typeof document === "undefined"
    ? undefined
    : document,
): void {
  if (!doc) return;

  for (const engine of engines) {
    const icon = resolveEngineIcon(engine, size);
    if (icon.kind !== "image") continue;
    const first = icon.sources[0];
    if (first) preloadUrl(first, doc);
  }
}
