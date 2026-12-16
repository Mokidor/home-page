/**
 * Tiny fuzzy matcher for the command palette (design v3 §F, KD: no dependency).
 *
 * Ranking: exact prefix (3) > substring (2) > in-order subsequence (1) > no
 * match (0). Case-insensitive; query is trimmed. Empty query matches all with
 * score 1 so the palette can show every item before typing.
 */

export interface FuzzyResult {
  matched: boolean;
  /** 0 no match; 1 subsequence; 2 substring; 3 prefix. */
  score: number;
}

export function fuzzyMatch(query: string, text: string): FuzzyResult {
  const q = query.trim().toLowerCase();
  const t = text.toLowerCase();
  if (q.length === 0) return { matched: true, score: 1 };
  if (t.startsWith(q)) return { matched: true, score: 3 };
  if (t.includes(q)) return { matched: true, score: 2 };

  // In-order subsequence: every query char appears in order in the text.
  let ti = 0;
  for (const ch of q) {
    ti = t.indexOf(ch, ti);
    if (ti === -1) return { matched: false, score: 0 };
    ti += 1;
  }
  return { matched: true, score: 1 };
}

/**
 * Filter + rank items by the best score across their searchable texts.
 * Stable within equal scores (Array.prototype.sort stability).
 */
export function fuzzyFilter<T>(
  query: string,
  items: readonly T[],
  textsOf: (item: T) => readonly string[],
): T[] {
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    let best = 0;
    for (const text of textsOf(item)) {
      const r = fuzzyMatch(query, text);
      if (r.score > best) best = r.score;
      if (best === 3) break;
    }
    if (best > 0) scored.push({ item, score: best });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}
