import { describe, expect, it } from "vitest";

import { nextColorSchemeToggle } from "./toggle";

describe("nextColorSchemeToggle (v3 §D one-click dark/light)", () => {
  it("flips an explicit scheme regardless of system preference", () => {
    expect(nextColorSchemeToggle("dark", false)).toBe("light");
    expect(nextColorSchemeToggle("dark", true)).toBe("light");
    expect(nextColorSchemeToggle("light", false)).toBe("dark");
    expect(nextColorSchemeToggle("light", true)).toBe("dark");
  });

  it("flips away from the effective variant when scheme is auto", () => {
    // auto resolves to the system variant; toggle picks the opposite explicitly.
    expect(nextColorSchemeToggle("auto", true)).toBe("light");
    expect(nextColorSchemeToggle("auto", false)).toBe("dark");
  });

  it("always returns an explicit variant (never auto)", () => {
    const schemes: ColorSchemeInput[] = ["auto", "dark", "light"];
    for (const s of schemes) {
      for (const sys of [true, false]) {
        const out = nextColorSchemeToggle(s, sys);
        expect(out === "dark" || out === "light").toBe(true);
      }
    }
  });
});

type ColorSchemeInput = Parameters<typeof nextColorSchemeToggle>[0];
