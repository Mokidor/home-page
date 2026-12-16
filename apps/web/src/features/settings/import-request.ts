/**
 * Import request assembly for the settings Data section.
 *
 * Extracted from DataSection so the slice selection is unit-testable: the
 * `include` list decides which parts of a bundle the server is allowed to
 * overwrite, and hard-coding it once caused merge imports to silently rewrite
 * appearance settings and `visitor_mode`.
 *
 * Rules:
 *   - single-page exports contain only a tree. The server requires at least
 *     one page or engine for each corresponding slice we select;
 *   - `settings` is opt-in, because it overwrites custom CSS, wallpaper and the
 *     theme preset; the checkbox in DataSection states that;
 *   - `visitor_mode` is additionally refused server-side for merge imports, so
 *     no bundle can silently change whether guests may read the site;
 *   - `replace` always carries `confirmReplace: true`; the server rejects a
 *     replace without it.
 */

import type { ImportInclude, ImportStrategy } from "@beacon/shared";
import { t } from "../../copy";

export type { ImportInclude, ImportStrategy };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function buildImportInclude(bundle: unknown, includeSettings: boolean): ImportInclude[] {
  if (!isRecord(bundle) || !isRecord(bundle.data)) return [];
  const { pages, groups, links, engines, settings } = bundle.data;
  const include: ImportInclude[] = [];
  if (Array.isArray(pages) && pages.length > 0 && Array.isArray(groups) && Array.isArray(links)) {
    include.push("tree");
  }
  if (Array.isArray(engines) && engines.length > 0) include.push("engines");
  if (includeSettings && isRecord(settings)) include.push("settings");
  return include;
}

export function buildImportBody(
  bundle: unknown,
  strategy: ImportStrategy,
  includeSettings: boolean
): Record<string, unknown> {
  const include = buildImportInclude(bundle, includeSettings);
  // An empty selection is invalid. Never omit it, as the API defaults to tree.
  if (include.length === 0) throw new Error(t("data.importFailed"));
  return {
    bundle,
    strategy,
    include,
    ...(strategy === "replace" ? { confirmReplace: true } : {}),
  };
}
