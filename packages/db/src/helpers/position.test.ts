import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  POSITION_STEP,
  REBALANCE_THRESHOLD,
  computeDropPosition,
  nextPosition,
  rebalance,
} from "./position";

const NUM_RUNS = 100;

describe("position helpers", () => {
  // Feature: beacon-web-mvp, Property 1: 新建记录位置步长分配
  it("Property 1: nextPosition is max+1024 (or 1024 when empty)", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 })), (positions) => {
        const result = nextPosition(positions);
        if (positions.length === 0) {
          expect(result).toBe(POSITION_STEP);
        } else {
          expect(result).toBe(Math.max(...positions) + POSITION_STEP);
        }
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 2: 稀疏排序中值计算
  it("Property 2: midpoint is strictly between adjacent positions when gap >= 2", () => {
    fc.assert(
      fc.property(
        fc
          .tuple(
            fc.integer({ min: -1_000_000, max: 1_000_000 }),
            fc.integer({ min: REBALANCE_THRESHOLD, max: 1_000_000 })
          )
          .map(([p1, gap]) => [p1, p1 + gap] as const),
        ([p1, p2]) => {
          expect(p2 - p1).toBeGreaterThanOrEqual(REBALANCE_THRESHOLD);
          const { position, needsRebalance } = computeDropPosition(p1, p2);
          expect(needsRebalance).toBe(false);
          expect(position).toBeGreaterThan(p1);
          expect(position).toBeLessThan(p2);
          expect(position).toBe(Math.floor((p1 + p2) / 2));
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 3: 排序耗尽触发重排
  it("Property 3: exhausted gap flags rebalance; rebalance preserves order with 1024 steps", () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.integer({ min: 1, max: 10_000 }), { minLength: 1, maxLength: 40 })
          .chain((ids) => {
            const uniqueIds = [...new Set(ids)];
            if (uniqueIds.length < 2) {
              return fc.constant({
                orderedIds: uniqueIds.length === 0 ? [1] : uniqueIds,
                positions: [POSITION_STEP] as number[],
              });
            }
            return fc
              .array(fc.integer({ min: 0, max: REBALANCE_THRESHOLD - 1 }), {
                minLength: uniqueIds.length - 1,
                maxLength: uniqueIds.length - 1,
              })
              .map((gaps) => {
                const forcedGaps = [...gaps];
                forcedGaps[0] = 0;
                let cursor = POSITION_STEP;
                const positions: number[] = [cursor];
                for (const g of forcedGaps) {
                  cursor = cursor + g;
                  positions.push(cursor);
                }
                return { orderedIds: uniqueIds, positions };
              });
          }),
        ({ orderedIds, positions }) => {
          for (let i = 0; i < positions.length - 1; i++) {
            const before = positions[i]!;
            const after = positions[i + 1]!;
            const gap = after - before;
            if (gap < REBALANCE_THRESHOLD) {
              const drop = computeDropPosition(before, after);
              expect(drop.needsRebalance).toBe(true);
            }
          }

          const result = rebalance(orderedIds);
          expect(result.map((r) => r.id)).toEqual(orderedIds);
          for (let i = 0; i < result.length; i++) {
            const row = result[i]!;
            expect(row.position).toBe((i + 1) * POSITION_STEP);
            expect(row.position % POSITION_STEP).toBe(0);
          }
          for (let i = 1; i < result.length; i++) {
            expect(result[i]!.position).toBeGreaterThan(result[i - 1]!.position);
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
