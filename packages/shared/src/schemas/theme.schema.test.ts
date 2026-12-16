import { describe, expect, it } from "vitest";

import {
  CSS_REVISION_LIMIT,
  CSS_REVISION_PREVIEW_CHARS,
  cssPreview,
  revisionIdsToPrune,
} from "./theme.schema";

describe("cssPreview", () => {
  it("collapses whitespace so a multi-line rule stays on one line", () => {
    expect(cssPreview(".a {\n  color: red;\n}")).toBe(".a { color: red; }");
  });

  it("clips long CSS and marks the truncation", () => {
    const long = "x".repeat(CSS_REVISION_PREVIEW_CHARS + 40);
    const out = cssPreview(long);
    expect(out).toHaveLength(CSS_REVISION_PREVIEW_CHARS + 1); // + ellipsis
    expect(out.endsWith("…")).toBe(true);
  });

  it("returns an empty string for whitespace-only CSS", () => {
    expect(cssPreview("   \n\t ")).toBe("");
  });

  it("honours a custom preview length", () => {
    expect(cssPreview("abcdefghij", 4)).toBe("abcd…");
  });
});

describe("revisionIdsToPrune", () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: i + 1, createdAt: 1000 + i }));

  it("keeps nothing to prune below the limit", () => {
    expect(revisionIdsToPrune(rows(5), 20)).toEqual([]);
    expect(revisionIdsToPrune(rows(20), 20)).toEqual([]);
  });

  it("prunes the OLDEST beyond the limit", () => {
    // 23 rows, limit 20 -> the three oldest (ids 1,2,3) go.
    const prune = revisionIdsToPrune(rows(23), 20);
    expect(prune.sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it("is order-independent (rows may arrive unsorted)", () => {
    const shuffled = [...rows(23)].reverse();
    const prune = revisionIdsToPrune(shuffled, 20);
    expect(prune.sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it("breaks createdAt ties on the id (larger id = newer)", () => {
    const tied = [
      { id: 1, createdAt: 500 },
      { id: 2, createdAt: 500 },
      { id: 3, createdAt: 500 },
    ];
    expect(revisionIdsToPrune(tied, 2)).toEqual([1]);
  });

  it("defaults to the shared limit", () => {
    expect(revisionIdsToPrune(rows(CSS_REVISION_LIMIT + 1))).toHaveLength(1);
  });
});
