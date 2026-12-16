/**
 * Sparse position helpers for client-side drag/reorder planning.
 * Mirrors packages/db helpers (web has no @beacon/db dependency).
 * design.md §4.1 / §4.8
 */

export const POSITION_STEP = 1024;
export const REBALANCE_THRESHOLD = 2;

/** Append a new record after the current max (empty -> STEP). */
export function nextPosition(existingPositions: number[]): number {
  if (existingPositions.length === 0) return POSITION_STEP;
  return Math.max(...existingPositions) + POSITION_STEP;
}

/**
 * Same-parent drop between [before, after].
 * null before = start; null after = end.
 */
export function computeDropPosition(
  before: number | null,
  after: number | null,
): { position: number; needsRebalance: boolean } {
  if (before === null && after === null) {
    return { position: POSITION_STEP, needsRebalance: false };
  }
  if (before === null) {
    return {
      position: after! - POSITION_STEP,
      needsRebalance: after! - POSITION_STEP < 1,
    };
  }
  if (after === null) {
    return { position: before + POSITION_STEP, needsRebalance: false };
  }

  const gap = after - before;
  if (gap < REBALANCE_THRESHOLD) {
    return { position: before + gap / 2, needsRebalance: true };
  }
  return { position: Math.floor((before + after) / 2), needsRebalance: false };
}

/** Keep relative order; reassign 1024-step positions. */
export function rebalance(
  orderedIds: number[],
): Array<{ id: number; position: number }> {
  return orderedIds.map((id, i) => ({
    id,
    position: (i + 1) * POSITION_STEP,
  }));
}

/**
 * Cross-parent insert at dropIndex among target sibling positions
 * (positions of items already in the target parent, before insert).
 */
export function crossParentMove(
  targetSiblingPositions: number[],
  dropIndex: number,
): { position: number; needsRebalance: boolean } {
  const before =
    dropIndex > 0 ? (targetSiblingPositions[dropIndex - 1] ?? null) : null;
  const after =
    dropIndex < targetSiblingPositions.length
      ? (targetSiblingPositions[dropIndex] ?? null)
      : null;
  return computeDropPosition(before, after);
}
