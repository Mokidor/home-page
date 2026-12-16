/**
 * Search-engine icon resolution (pure).
 *
 * `engines.icon` existed in the schema but nothing rendered or edited it, so
 * engine chips were text-only. Resolution order:
 *   1. an explicit Lucide icon name (operator override, bundled — no request);
 *   2. otherwise the engine's own favicon, derived from its urlTemplate host
 *      and served through the same-origin `/api/icon` proxy (so adding an
 *      engine gives it a recognizable mark with zero configuration);
 *   3. nothing — the caller falls back to the engine's name text.
 */

import { deriveFaviconSources } from "../../lib/favicon";

export type EngineIcon =
  | { kind: "lucide"; name: string }
  | { kind: "image"; sources: readonly string[] }
  | { kind: "none" };

/** Icon pixel size used for engine chips. */
export const ENGINE_ICON_SIZE = 16;

/**
 * Strip the `{q}` placeholder so the template parses as a URL, then derive the
 * favicon source chain for its host. Returns an empty list when unparseable.
 */
export function engineFaviconSources(
  urlTemplate: string,
  size: number = ENGINE_ICON_SIZE,
): string[] {
  // `{q}` is not URL-valid in every position; a literal token keeps parsing safe.
  const probe = urlTemplate.split("{q}").join("q");
  try {
    return deriveFaviconSources(probe, size);
  } catch {
    return [];
  }
}

export function resolveEngineIcon(
  engine: { icon?: string | null; urlTemplate: string },
  size: number = ENGINE_ICON_SIZE,
): EngineIcon {
  const explicit = engine.icon?.trim();
  if (explicit) return { kind: "lucide", name: explicit };

  const sources = engineFaviconSources(engine.urlTemplate, size);
  return sources.length > 0 ? { kind: "image", sources } : { kind: "none" };
}
