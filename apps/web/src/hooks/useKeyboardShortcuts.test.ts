import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  digitFromKey,
  isLocaleToggleKey,
  isPaletteChord,
  isTextInputElement,
  isThemeToggleKey,
  mapDigitKeyToActiveSlug,
  pageIndexForDigitKey,
  runEscSearchActions,
} from "./useKeyboardShortcuts";

const NUM_RUNS = 100;

describe("useKeyboardShortcuts helpers", () => {
  it("isTextInputElement recognizes text-like controls", () => {
    const asTarget = (o: object) => o as EventTarget;
    expect(isTextInputElement(asTarget({ tagName: "INPUT", type: "text" }))).toBe(
      true,
    );
    expect(
      isTextInputElement(asTarget({ tagName: "INPUT", type: "search" })),
    ).toBe(true);
    expect(isTextInputElement(asTarget({ tagName: "TEXTAREA" }))).toBe(true);
    expect(isTextInputElement(asTarget({ tagName: "SELECT" }))).toBe(true);
    expect(
      isTextInputElement(asTarget({ tagName: "INPUT", type: "button" })),
    ).toBe(false);
    expect(
      isTextInputElement(asTarget({ tagName: "INPUT", type: "checkbox" })),
    ).toBe(false);
    expect(isTextInputElement(asTarget({ tagName: "BUTTON" }))).toBe(false);
    expect(isTextInputElement(null)).toBe(false);
    expect(
      isTextInputElement(
        asTarget({ tagName: "DIV", isContentEditable: true }),
      ),
    ).toBe(true);
  });

  it("digitFromKey parses main row and rejects non-digits", () => {
    expect(digitFromKey("1")).toBe(1);
    expect(digitFromKey("9")).toBe(9);
    expect(digitFromKey("0")).toBeNull();
    expect(digitFromKey("a")).toBeNull();
    expect(digitFromKey("/")).toBeNull();
    expect(digitFromKey("5", "Numpad5")).toBe(5);
    expect(digitFromKey("", "Numpad3")).toBe(3);
  });

  it("isThemeToggleKey matches t/T only (design v3 §D)", () => {
    expect(isThemeToggleKey("t")).toBe(true);
    expect(isThemeToggleKey("T")).toBe(true);
    expect(isThemeToggleKey("a")).toBe(false);
    expect(isThemeToggleKey("1")).toBe(false);
    expect(isThemeToggleKey("/")).toBe(false);
    expect(isThemeToggleKey("Tab")).toBe(false);
  });

  it("isLocaleToggleKey matches l/L only (design v3 §F)", () => {
    expect(isLocaleToggleKey("l")).toBe(true);
    expect(isLocaleToggleKey("L")).toBe(true);
    expect(isLocaleToggleKey("k")).toBe(false);
    expect(isLocaleToggleKey("Tab")).toBe(false);
  });

  it("isPaletteChord matches Ctrl/Cmd+K without Alt (design v3 §F)", () => {
    const ev = (key: string, ctrl: boolean, meta: boolean, alt = false) => ({
      key,
      ctrlKey: ctrl,
      metaKey: meta,
      altKey: alt,
    });
    expect(isPaletteChord(ev("k", true, false))).toBe(true);
    expect(isPaletteChord(ev("K", false, true))).toBe(true);
    expect(isPaletteChord(ev("k", false, false))).toBe(false); // bare k
    expect(isPaletteChord(ev("k", true, false, true))).toBe(false); // Alt held
    expect(isPaletteChord(ev("j", true, false))).toBe(false);
  });

  // Feature: beacon-web-mvp, Property 63: 数字键切页边界映射
  it("Property 63: digit n maps to nth page when n <= T, else keeps current", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 9 }),
        fc.integer({ min: 0, max: 12 }),
        fc.option(fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/), {
          nil: null,
        }),
        (digit, total, currentSlug) => {
          const sortedSlugs = Array.from({ length: total }, (_, i) => `page-${i + 1}`);
          // Prefer a current slug that exists when possible
          const current =
            currentSlug ??
            (sortedSlugs.length > 0
              ? sortedSlugs[Math.min(digit - 1, sortedSlugs.length - 1)]!
              : null);

          const next = mapDigitKeyToActiveSlug(digit, sortedSlugs, current);
          const index = pageIndexForDigitKey(digit, total);

          if (digit > total || total === 0) {
            expect(next).toBe(current);
            expect(index).toBeNull();
          } else {
            expect(index).toBe(digit - 1);
            expect(next).toBe(sortedSlugs[digit - 1]);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 63: 数字键切页边界映射
  it("Property 63: out-of-range and invalid digits never change active page", () => {
    fc.assert(
      fc.property(
        fc.array(fc.stringMatching(/^[a-z]{1,8}$/), {
          minLength: 0,
          maxLength: 9,
        }),
        fc.stringMatching(/^[a-z]{1,8}$/),
        fc.integer({ min: 10, max: 99 }),
        (slugs, current, badDigit) => {
          expect(mapDigitKeyToActiveSlug(badDigit, slugs, current)).toBe(current);
          expect(mapDigitKeyToActiveSlug(0, slugs, current)).toBe(current);
          expect(mapDigitKeyToActiveSlug(-1, slugs, current)).toBe(current);
          // digit > length within 1-9
          if (slugs.length < 9) {
            const high = slugs.length + 1;
            if (high <= 9) {
              expect(mapDigitKeyToActiveSlug(high, slugs, current)).toBe(current);
            }
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 64: Esc 双动作独立性
  it("Property 64: clear and blur both succeed when neither throws", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (query) => {
        let text = query;
        let focused = true;
        const result = runEscSearchActions(
          () => {
            text = "";
          },
          () => {
            focused = false;
          },
        );
        expect(result.cleared).toBe(true);
        expect(result.blurred).toBe(true);
        expect(text).toBe("");
        expect(focused).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 64: Esc 双动作独立性
  it("Property 64: one action throwing does not prevent the other", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("clear", "blur") as fc.Arbitrary<"clear" | "blur">,
        fc.string({ minLength: 1, maxLength: 40 }),
        (failWhich, initial) => {
          let text = initial;
          let focused = true;

          const result = runEscSearchActions(
            () => {
              if (failWhich === "clear") {
                throw new Error("clear failed");
              }
              text = "";
            },
            () => {
              if (failWhich === "blur") {
                throw new Error("blur failed");
              }
              focused = false;
            },
          );

          if (failWhich === "clear") {
            expect(result.cleared).toBe(false);
            expect(result.blurred).toBe(true);
            expect(text).toBe(initial);
            expect(focused).toBe(false);
          } else {
            expect(result.cleared).toBe(true);
            expect(result.blurred).toBe(false);
            expect(text).toBe("");
            expect(focused).toBe(true);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 64: Esc 双动作独立性
  it("Property 64: both throwing still isolates failures", () => {
    const result = runEscSearchActions(
      () => {
        throw new Error("clear");
      },
      () => {
        throw new Error("blur");
      },
    );
    expect(result).toEqual({ cleared: false, blurred: false });
  });
});
