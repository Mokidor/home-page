import { describe, expect, it } from "vitest";

import {
  POSITION_STEP,
  REBALANCE_THRESHOLD,
  computeDropPosition,
  crossParentMove,
  nextPosition,
  rebalance,
} from "./position";

describe("position re-export", () => {
  it("re-exports position helpers from @beacon/db", () => {
    expect(POSITION_STEP).toBe(1024);
    expect(REBALANCE_THRESHOLD).toBe(2);
    expect(nextPosition([])).toBe(1024);
    expect(computeDropPosition(0, 2048).position).toBe(1024);
    expect(rebalance([1, 2])).toEqual([
      { id: 1, position: 1024 },
      { id: 2, position: 2048 },
    ]);
    expect(crossParentMove([1024, 2048], 1).position).toBe(1536);
  });
});
