import { describe, expect, it } from "vitest";

import { fuzzyFilter, fuzzyMatch } from "./fuzzy";

describe("fuzzyMatch", () => {
  it("empty query matches everything with score 1", () => {
    expect(fuzzyMatch("", "anything")).toEqual({ matched: true, score: 1 });
    expect(fuzzyMatch("   ", "anything")).toEqual({ matched: true, score: 1 });
  });

  it("ranks prefix > substring > subsequence", () => {
    expect(fuzzyMatch("git", "github").score).toBe(3);
    expect(fuzzyMatch("hub", "github").score).toBe(2);
    expect(fuzzyMatch("gh", "github").score).toBe(1); // g..h subsequence? g,h in order
    expect(fuzzyMatch("xyz", "github").matched).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(fuzzyMatch("GIT", "GitHub").score).toBe(3);
    expect(fuzzyMatch("hub", "GitHub").score).toBe(2);
  });

  it("subsequence requires in-order characters", () => {
    expect(fuzzyMatch("ghb", "github").matched).toBe(true); // g-i-t-h-u-b
    expect(fuzzyMatch("bg", "github").matched).toBe(false); // b after g only
  });
});

describe("fuzzyFilter", () => {
  const items = [
    { label: "GitHub", extra: "code" },
    { label: "Gmail", extra: "mail" },
    { label: "Docs", extra: "github docs" },
  ];

  it("filters and ranks by best text score", () => {
    const out = fuzzyFilter("git", items, (i) => [i.label, i.extra]);
    expect(out.map((i) => i.label)).toEqual(["GitHub", "Docs"]);
  });

  it("empty query keeps all items in original order", () => {
    const out = fuzzyFilter("", items, (i) => [i.label]);
    expect(out.map((i) => i.label)).toEqual(["GitHub", "Gmail", "Docs"]);
  });

  it("uses the best score across texts", () => {
    // "mail" is a prefix of nothing but substring of Gmail label? "mail" in
    // "gmail" -> substring(2); in extra "mail" -> prefix(3).
    const out = fuzzyFilter("mail", items, (i) => [i.label, i.extra]);
    expect(out[0]!.label).toBe("Gmail");
  });
});
