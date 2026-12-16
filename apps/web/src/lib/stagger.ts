/**
 * Card entrance stagger rules (design.md §6.2 / Property 45).
 *
 * R17.8: 20ms step per card, at most 12 cards participate. The index is
 * page-global (it spans groups), so the cap is evaluated on that global index
 * rather than per group. There are exactly 12 delay tiers: 0..11 -> 0..220ms.
 *
 * Requirements: 17.8, 28.1
 */

/** Number of cards allowed to play the entrance animation on a page. */
export const HP_STAGGER_MAX_CARDS = 12;

/** Per-tier delay step in milliseconds. */
export const HP_STAGGER_STEP_MS = 20;

/** Highest 0-based delay tier (12 tiers -> 0..11). */
export const HP_STAGGER_LAST_INDEX = HP_STAGGER_MAX_CARDS - 1;

/** Whether a page-global card index takes part in the stagger entrance. */
export function participatesInStagger(globalIndex: number): boolean {
  return (
    Number.isInteger(globalIndex) &&
    globalIndex >= 0 &&
    globalIndex <= HP_STAGGER_LAST_INDEX
  );
}

/**
 * Delay tier for a page-global card index, or `null` when the card is past the
 * cap (those cards render with no entrance animation at all).
 */
export function staggerIndexFor(globalIndex: number): number | null {
  return participatesInStagger(globalIndex) ? globalIndex : null;
}

/** How many of `totalCards` animate — always `min(N, 12)` (Property 45). */
export function staggerParticipantCount(totalCards: number): number {
  if (!Number.isFinite(totalCards) || totalCards <= 0) return 0;
  return Math.min(Math.floor(totalCards), HP_STAGGER_MAX_CARDS);
}

/** Delay in milliseconds for a participating tier index. */
export function staggerDelayMs(globalIndex: number): number {
  if (!participatesInStagger(globalIndex)) return 0;
  return globalIndex * HP_STAGGER_STEP_MS;
}

/** All delay tiers in order: exactly 12 values, 0ms..220ms. */
export function staggerDelayLadder(): number[] {
  return Array.from(
    { length: HP_STAGGER_MAX_CARDS },
    (_, i) => i * HP_STAGGER_STEP_MS,
  );
}
