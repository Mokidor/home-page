import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  arrayMove,
  buildAdjacentSwapItems,
  formatDragAnnounce,
  parseDragAnnounce,
  planCrossParentDrop,
  planSameParentDrop,
  swapAdjacent,
} from "./drag-logic";
import { reorderInteractionBlocked } from "./DragSorter";
import {
  POSITION_STEP,
  REBALANCE_THRESHOLD,
  computeDropPosition,
  rebalance,
} from "./position";

const NUM_RUNS = 100;

// ---------------------------------------------------------------------------
// T2: block second reorder while previous mutation pending
// ---------------------------------------------------------------------------

describe("reorderInteractionBlocked (pending reorder guard)", () => {
  it("blocks when either disabled or isPending", () => {
    expect(reorderInteractionBlocked(false, false)).toBe(false);
    expect(reorderInteractionBlocked(true, false)).toBe(true);
    expect(reorderInteractionBlocked(false, true)).toBe(true);
    expect(reorderInteractionBlocked(true, true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Feature: beacon-web-mvp, Property 53: aria-live 位置播报映射
// ---------------------------------------------------------------------------

describe("Property 53: aria-live position announce mapping", () => {
  it("announce text position and total match index i and total N", () => {
    // Feature: beacon-web-mvp, Property 53: aria-live 位置播报映射
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 40 }),
        fc.nat(),
        (total, rawIndex) => {
          const index = rawIndex % total; // 0-based in [0, N)
          const text = formatDragAnnounce(index, total);
          const parsed = parseDragAnnounce(text);
          expect(parsed).not.toBeNull();
          // 1-based position in the live region equals i+1; total equals N
          expect(parsed!.position).toBe(index + 1);
          expect(parsed!.total).toBe(total);
          expect(text).toBe(`${index + 1} / ${total}`);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("empty list announces 0 / 0", () => {
    expect(formatDragAnnounce(0, 0)).toBe("0 / 0");
  });
});

// ---------------------------------------------------------------------------
// Feature: beacon-web-mvp, Property 54: 上移下移边界交换
// ---------------------------------------------------------------------------

describe("Property 54: up/down boundary swap", () => {
  it("interior up/down swap neighbors; boundaries are no-ops", () => {
    // Feature: beacon-web-mvp, Property 54: 上移下移边界交换
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 30 }),
        fc.nat(),
        (n, rawIndex) => {
          const list = Array.from({ length: n }, (_, i) => i + 1);
          const i = rawIndex % n;

          // Up
          const up = swapAdjacent(list, i, "up");
          if (i === 0) {
            expect(up).toEqual(list);
          } else {
            const expected = list.slice();
            expected[i] = list[i - 1]!;
            expected[i - 1] = list[i]!;
            expect(up).toEqual(expected);
          }

          // Down
          const down = swapAdjacent(list, i, "down");
          if (i === n - 1) {
            expect(down).toEqual(list);
          } else {
            const expected = list.slice();
            expected[i] = list[i + 1]!;
            expected[i + 1] = list[i]!;
            expect(down).toEqual(expected);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("buildAdjacentSwapItems returns null at boundaries and swaps positions inside", () => {
    // Feature: beacon-web-mvp, Property 54: 上移下移边界交换
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 20 }),
        fc.nat(),
        (n, rawIndex) => {
          const ordered = Array.from({ length: n }, (_, i) => ({
            id: i + 1,
            position: (i + 1) * POSITION_STEP,
          }));
          const i = rawIndex % n;

          expect(buildAdjacentSwapItems(ordered, 0, "up")).toBeNull();
          expect(buildAdjacentSwapItems(ordered, n - 1, "down")).toBeNull();

          if (i > 0) {
            const items = buildAdjacentSwapItems(ordered, i, "up");
            expect(items).not.toBeNull();
            expect(items).toHaveLength(2);
            const a = ordered[i]!;
            const b = ordered[i - 1]!;
            expect(items).toEqual(
              expect.arrayContaining([
                { id: a.id, position: b.position },
                { id: b.id, position: a.position },
              ]),
            );
          }
          if (i < n - 1) {
            const items = buildAdjacentSwapItems(ordered, i, "down");
            expect(items).not.toBeNull();
            const a = ordered[i]!;
            const b = ordered[i + 1]!;
            expect(items).toEqual(
              expect.arrayContaining([
                { id: a.id, position: b.position },
                { id: b.id, position: a.position },
              ]),
            );
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------------------------------------------------------------------------
// Drop planning unit checks
// ---------------------------------------------------------------------------

describe("planSameParentDrop / planCrossParentDrop", () => {
  it("moves item and assigns midpoint when gap is wide", () => {
    const sorted = [
      { id: 1, position: 1024 },
      { id: 2, position: 2048 },
      { id: 3, position: 3072 },
    ];
    // move 1 after 2 → order 2,1,3; midpoint between 2048 and 3072
    const plan = planSameParentDrop(sorted, 1, 2);
    expect(plan).not.toBeNull();
    expect(plan).toHaveLength(1);
    expect(plan![0]).toMatchObject({ id: 1 });
    expect(plan![0]!.position).toBeGreaterThan(2048);
    expect(plan![0]!.position).toBeLessThan(3072);
  });

  it("rebalances when gap exhausted", () => {
    const sorted = [
      { id: 1, position: 10 },
      { id: 2, position: 11 },
    ];
    const plan = planSameParentDrop(sorted, 2, 1);
    expect(plan).not.toBeNull();
    // needs rebalance -> full plan
    expect(plan!.length).toBe(2);
    expect(plan!.map((p) => p.id)).toEqual([2, 1]);
    expect(plan!.map((p) => p.position)).toEqual([
      POSITION_STEP,
      POSITION_STEP * 2,
    ]);
  });

  it("cross-parent sets parentId", () => {
    const target = [
      { id: 10, position: 1024 },
      { id: 11, position: 2048 },
    ];
    const plan = planCrossParentDrop(target, 99, 5, 1);
    expect(plan.some((p) => p.id === 99 && p.parentId === 5)).toBe(true);
  });

  it("arrayMove preserves length and membership", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer(), { minLength: 1, maxLength: 20 }),
        fc.nat(),
        fc.nat(),
        (arr, a, b) => {
          const from = a % arr.length;
          const to = b % arr.length;
          const next = arrayMove(arr, from, to);
          expect(next).toHaveLength(arr.length);
          expect([...next].sort()).toEqual([...arr].sort());
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("position helpers (web copy)", () => {
  it("computeDropPosition midpoint when gap >= threshold", () => {
    const { position, needsRebalance } = computeDropPosition(100, 200);
    expect(needsRebalance).toBe(false);
    expect(position).toBeGreaterThan(100);
    expect(position).toBeLessThan(200);
  });

  it("rebalance assigns STEP multiples", () => {
    const plan = rebalance([3, 1, 2]);
    expect(plan).toEqual([
      { id: 3, position: POSITION_STEP },
      { id: 1, position: POSITION_STEP * 2 },
      { id: 2, position: POSITION_STEP * 3 },
    ]);
  });

  it("exhausted gap flags rebalance", () => {
    const { needsRebalance } = computeDropPosition(5, 5 + REBALANCE_THRESHOLD - 1);
    expect(needsRebalance).toBe(true);
  });
});
