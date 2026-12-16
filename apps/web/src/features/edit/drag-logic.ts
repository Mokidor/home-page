/**
 * Pure drag/reorder planning + a11y announce helpers (R21).
 * Free of React / dnd-kit so Property 53–54 tests stay in node env.
 */

import type { ReorderKind, ReorderRequest } from "@beacon/shared";

import {
  computeDropPosition,
  crossParentMove,
  rebalance,
} from "./position";

export type MoveDirection = "up" | "down";

export interface PositionedItem {
  id: number;
  position: number;
  /** Parent foreign key when relevant (pageId / groupId). */
  parentId?: number | null;
}

/** Move item at `from` to index `to` (same semantics as dnd-kit arrayMove). */
export function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to) return list.slice();
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list.slice();
  }
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/**
 * Swap an element with its adjacent sibling (mobile up/down).
 * Boundary clicks return a shallow copy with unchanged order (R21.7).
 */
export function swapAdjacent<T>(
  ordered: readonly T[],
  index: number,
  direction: MoveDirection,
): T[] {
  const n = ordered.length;
  if (n === 0) return [];
  if (index < 0 || index >= n) return ordered.slice();
  if (direction === "up" && index === 0) return ordered.slice();
  if (direction === "down" && index === n - 1) return ordered.slice();
  const j = direction === "up" ? index - 1 : index + 1;
  const next = ordered.slice();
  const tmp = next[index]!;
  next[index] = next[j]!;
  next[j] = tmp;
  return next;
}

/**
 * Build PATCH /api/reorder items for an adjacent swap of positions.
 * Returns null when the click is a no-op at a list boundary.
 */
export function buildAdjacentSwapItems(
  ordered: readonly PositionedItem[],
  index: number,
  direction: MoveDirection,
): Array<{ id: number; position: number }> | null {
  const n = ordered.length;
  if (n === 0 || index < 0 || index >= n) return null;
  if (direction === "up" && index === 0) return null;
  if (direction === "down" && index === n - 1) return null;
  const j = direction === "up" ? index - 1 : index + 1;
  const a = ordered[index]!;
  const b = ordered[j]!;
  return [
    { id: a.id, position: b.position },
    { id: b.id, position: a.position },
  ];
}

export function buildAdjacentSwapRequest(
  kind: ReorderKind,
  ordered: readonly PositionedItem[],
  index: number,
  direction: MoveDirection,
): ReorderRequest | null {
  const items = buildAdjacentSwapItems(ordered, index, direction);
  if (!items) return null;
  return { kind, items };
}

/**
 * Keyboard-drag aria-live announcement (Property 53 / R21.5).
 * `index` is 0-based among siblings; text uses 1-based position.
 * Format matches design.md §4.8: "{index} / {total}".
 */
export function formatDragAnnounce(index: number, total: number): string {
  const safeTotal = Math.max(0, total);
  if (safeTotal === 0) return "0 / 0";
  const clamped = Math.min(Math.max(0, index), safeTotal - 1);
  return `${clamped + 1} / ${safeTotal}`;
}

/** Parse announce text back to 1-based position and total. */
export function parseDragAnnounce(
  text: string,
): { position: number; total: number } | null {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(text.trim());
  if (!m) return null;
  return { position: Number(m[1]), total: Number(m[2]) };
}

/**
 * Plan same-parent reorder after active lands over overId.
 * Returns null when nothing changes.
 */
export function planSameParentDrop(
  sorted: readonly PositionedItem[],
  activeId: number,
  overId: number,
): Array<{ id: number; position: number }> | null {
  if (activeId === overId) return null;
  const ids = sorted.map((i) => i.id);
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0) return null;

  const newOrder = arrayMove(ids, from, to);
  const idx = newOrder.indexOf(activeId);
  const posMap = new Map(sorted.map((i) => [i.id, i.position]));

  const beforeId = idx > 0 ? newOrder[idx - 1]! : null;
  const afterId = idx < newOrder.length - 1 ? newOrder[idx + 1]! : null;
  const before = beforeId != null ? (posMap.get(beforeId) ?? null) : null;
  const after = afterId != null ? (posMap.get(afterId) ?? null) : null;

  const { position, needsRebalance } = computeDropPosition(before, after);
  if (needsRebalance) {
    return rebalance(newOrder);
  }
  return [{ id: activeId, position }];
}

/**
 * Plan cross-parent move: insert active into target list at dropIndex
 * (0..target.length). Always sets parentId on the moved item.
 * When rebalance is required, rebalances the entire new target order.
 */
export function planCrossParentDrop(
  targetSorted: readonly PositionedItem[],
  activeId: number,
  targetParentId: number,
  dropIndex: number,
): Array<{ id: number; position: number; parentId?: number }> {
  const positions = targetSorted.map((i) => i.position);
  const clamped = Math.max(0, Math.min(dropIndex, targetSorted.length));
  const { position, needsRebalance } = crossParentMove(positions, clamped);

  if (needsRebalance) {
    const without = targetSorted.filter((i) => i.id !== activeId);
    const ids = without.map((i) => i.id);
    ids.splice(clamped, 0, activeId);
    return rebalance(ids).map((item) =>
      item.id === activeId
        ? { ...item, parentId: targetParentId }
        : item,
    );
  }

  return [{ id: activeId, position, parentId: targetParentId }];
}

/** Build a full reorder request from planned items. */
export function toReorderRequest(
  kind: ReorderKind,
  items: Array<{ id: number; position: number; parentId?: number | null }>,
): ReorderRequest {
  return {
    kind,
    items: items.map((i) => ({
      id: i.id,
      position: i.position,
      ...(i.parentId !== undefined && i.parentId !== null
        ? { parentId: i.parentId }
        : {}),
    })),
  };
}
