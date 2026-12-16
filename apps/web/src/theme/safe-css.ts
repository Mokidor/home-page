/**
 * `?safecss` escape hatch (design.md §0 deferred item, now implemented).
 *
 * Custom CSS is injected into `#hp-user`, the highest-priority style node, so a
 * single bad rule (`* { display: none }`, a huge z-index overlay, `pointer-events`
 * on the shell) can make the settings panel unreachable — which is exactly the
 * UI you would need to fix it. Appending `?safecss` to the URL skips the
 * injection for that page load only: the stored CSS is untouched, it simply is
 * not applied, so the operator can open settings and repair or roll back.
 *
 * Kept as a pure function of the query string so it is unit-testable and usable
 * from both the theme hook and the notice banner.
 */

/** Query keys that disable custom CSS for the current page load. */
const SAFE_CSS_KEYS = ["safecss", "safe-css"] as const;

/**
 * True when the location's query string requests safe-CSS mode.
 *
 * Accepts a bare flag (`?safecss`) as well as explicit values (`?safecss=1`);
 * only an explicit falsy value (`0` / `false`) opts back out, so a typo like
 * `?safecss=yes` still protects the operator rather than silently doing nothing.
 */
export function isSafeCssMode(search: string): boolean {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  for (const key of SAFE_CSS_KEYS) {
    if (!params.has(key)) continue;
    const raw = (params.get(key) ?? "").trim().toLowerCase();
    if (raw === "0" || raw === "false" || raw === "off") return false;
    return true;
  }
  return false;
}

/** Read safe-CSS mode from the live location (no-op outside the browser). */
export function isSafeCssModeFromLocation(
  loc: Pick<Location, "search"> | undefined = typeof location === "undefined"
    ? undefined
    : location,
): boolean {
  return loc ? isSafeCssMode(loc.search) : false;
}
