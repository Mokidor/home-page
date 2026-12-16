import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import { MAX_BOUND_PARAMS, chunkByParamLimit } from "./chunk";

const NUM_RUNS = 100;

describe("chunkByParamLimit", () => {
  // Feature: beacon-web-mvp, Property 6: 绑定参数分块切分
  it("Property 6: each chunk param total ≤ 100; concat preserves order without drop/dup", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer(), { maxLength: 500 }),
        fc.integer({ min: 1, max: MAX_BOUND_PARAMS }),
        (items, paramsPerItem) => {
          const chunks = chunkByParamLimit(items, paramsPerItem, MAX_BOUND_PARAMS);

          expect(chunks.flat()).toEqual(items);

          const perChunk = Math.max(1, Math.floor(MAX_BOUND_PARAMS / paramsPerItem));
          for (const chunk of chunks) {
            expect(chunk.length).toBeLessThanOrEqual(perChunk);
            expect(chunk.length * paramsPerItem).toBeLessThanOrEqual(MAX_BOUND_PARAMS);
          }

          if (items.length === 0) {
            expect(chunks).toEqual([]);
          } else {
            expect(chunks.length).toBe(Math.ceil(items.length / perChunk));
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
