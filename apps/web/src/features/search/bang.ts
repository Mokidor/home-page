/**
 * Bang parse + search URL construction (pure).
 * Requirements: 18.4, 18.6, 18.7
 */

/** Minimal engine shape needed for bang resolution. */
export interface BangEngine {
  /** Engine bang token (e.g. "g"); null/undefined engines never match. */
  bang: string | null;
}

export interface ParseBangResult<T extends BangEngine> {
  engine: T;
  /** Query text to substitute into the engine urlTemplate. */
  query: string;
}

/**
 * Parse `!<bang> <text>` against the engine list.
 *
 * If input matches `!<bang> <remainder>` and `<bang>` equals some engine's
 * `bang` field, returns that engine and the remainder (text after the space).
 * Otherwise (no `!` prefix, no space after bang, or unknown bang), returns
 * `currentEngine` and the full original input.
 *
 * When multiple bangs could match, the longest bang wins (prefix safety).
 */
export function parseBang<T extends BangEngine>(
  input: string,
  engines: readonly T[],
  currentEngine: T
): ParseBangResult<T> {
  if (!input.startsWith("!")) {
    return { engine: currentEngine, query: input };
  }

  const candidates = engines
    .filter((e): e is T & { bang: string } => e.bang != null && e.bang.length > 0)
    .slice()
    .sort((a, b) => b.bang.length - a.bang.length);

  for (const engine of candidates) {
    const prefix = `!${engine.bang} `;
    if (input.startsWith(prefix)) {
      return { engine, query: input.slice(prefix.length) };
    }
  }

  return { engine: currentEngine, query: input };
}

/**
 * Build a search URL by replacing every `{q}` in `urlTemplate` with the
 * URL-encoded query. All other characters of the template are left unchanged.
 */
export function buildSearchUrl(urlTemplate: string, query: string): string {
  const encoded = encodeURIComponent(query);
  return urlTemplate.split("{q}").join(encoded);
}
