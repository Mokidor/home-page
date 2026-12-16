import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import { computeBootstrapEtag, type BootstrapEtagPayload } from "./etag";

const NUM_RUNS = 100;

const TOP_LEVEL_KEYS = [
  "pages",
  "groups",
  "links",
  "engines",
  "settings",
  "authenticated",
  "initialized",
  "extra",
] as const;

const jsonLeaf = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer({ min: -1_000_000, max: 1_000_000 }),
  fc.string({ maxLength: 24 })
);

/** Bootstrap-like payload: fixed key set + JSON-safe leaf/array values. */
const bootstrapPayloadArb: fc.Arbitrary<BootstrapEtagPayload> = fc
  .subarray([...TOP_LEVEL_KEYS], { minLength: 1 })
  .chain((keys) =>
    fc
      .array(
        fc.oneof(jsonLeaf, fc.array(jsonLeaf, { maxLength: 3 })),
        { minLength: keys.length, maxLength: keys.length }
      )
      .map((values) => {
        const payload: BootstrapEtagPayload = {};
        for (let i = 0; i < keys.length; i++) {
          payload[keys[i]!] = values[i];
        }
        return payload;
      })
  );

function stableJson(payload: BootstrapEtagPayload): string {
  return JSON.stringify(payload, Object.keys(payload).sort());
}

describe("etag", () => {
  // Feature: beacon-web-mvp, Property 17: ETag 内容确定性
  it(
    "Property 17: identical content ⇒ same ETag; any difference ⇒ different ETag",
    async () => {
      await fc.assert(
        fc.asyncProperty(bootstrapPayloadArb, async (payload) => {
          const a = await computeBootstrapEtag(payload);
          const b = await computeBootstrapEtag(payload);
          expect(a).toBe(b);
          expect(a).toMatch(/^"[0-9a-f]{64}"$/);

          // Top-level key insertion order must not affect ETag
          const reordered: BootstrapEtagPayload = {};
          for (const key of Object.keys(payload).sort().reverse()) {
            reordered[key] = payload[key];
          }
          expect(await computeBootstrapEtag(reordered)).toBe(a);

          // Any difference in stable final JSON ⇒ different ETag
          const mutated: BootstrapEtagPayload = {
            ...payload,
            __etag_probe: "diff",
          };
          expect(stableJson(mutated)).not.toBe(stableJson(payload));
          expect(await computeBootstrapEtag(mutated)).not.toBe(a);
        }),
        { numRuns: NUM_RUNS }
      );
    },
    15_000
  );

  it(
    "Property 17 (pair): equal stable JSON ⇒ same ETag; else different",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          bootstrapPayloadArb,
          bootstrapPayloadArb,
          async (p1, p2) => {
            const e1 = await computeBootstrapEtag(p1);
            const e2 = await computeBootstrapEtag(p2);
            if (stableJson(p1) === stableJson(p2)) {
              expect(e1).toBe(e2);
            } else {
              expect(e1).not.toBe(e2);
            }
          }
        ),
        { numRuns: NUM_RUNS }
      );
    },
    15_000
  );
});
