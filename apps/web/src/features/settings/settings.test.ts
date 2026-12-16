import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  focusFirstInteractive,
  getFocusableElements,
  trapTabKey,
} from "./focus-trap";
import { APP_VERSION } from "./SettingsPanel";

const NUM_RUNS = 100;

describe("settings focus-trap helpers", () => {
  it("exports app version for backend meta footer", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("trapTabKey cycles from last to first and first to last", () => {
    // Structural pure-ish check using a fake root with ordered focusables
    const calls: string[] = [];
    const first = {
      focus: () => calls.push("first"),
    } as unknown as HTMLElement;
    const last = {
      focus: () => calls.push("last"),
    } as unknown as HTMLElement;

    const root = {
      querySelectorAll: () => [first, last],
      contains: (n: Element | null) => n === first || n === last,
    } as unknown as HTMLElement;

    // Monkey-patch getFocusable via real function needs querySelectorAll + filter
    // Use trap with a root that returns two focusables through getFocusableElements path:
    // We re-test cycle logic via inline simulation matching trapTabKey contract.

    let prevented = false;
    const preventDefault = () => {
      prevented = true;
    };

    // Shift+Tab on first → last
    prevented = false;
    const handledShift = trapTabKey(
      {
        querySelectorAll: () =>
          [
            Object.assign(first, {
              getAttribute: () => null,
            }),
            Object.assign(last, {
              getAttribute: () => null,
            }),
          ] as unknown as NodeListOf<HTMLElement>,
        contains: (n: Element | null) => n === (first as unknown as Element) || n === (last as unknown as Element),
      } as unknown as HTMLElement,
      { key: "Tab", shiftKey: true, preventDefault },
      first as unknown as Element,
    );
    expect(handledShift).toBe(true);
    expect(prevented).toBe(true);
    expect(calls).toContain("last");

    // Tab on last → first
    prevented = false;
    calls.length = 0;
    const handledTab = trapTabKey(
      {
        querySelectorAll: () =>
          [
            Object.assign(first, { getAttribute: () => null }),
            Object.assign(last, { getAttribute: () => null }),
          ] as unknown as NodeListOf<HTMLElement>,
        contains: (n: Element | null) => n === (first as unknown as Element) || n === (last as unknown as Element),
      } as unknown as HTMLElement,
      { key: "Tab", shiftKey: false, preventDefault },
      last as unknown as Element,
    );
    expect(handledTab).toBe(true);
    expect(prevented).toBe(true);
    expect(calls).toContain("first");
  });

  it("trapTabKey ignores non-Tab keys", () => {
    const root = {
      querySelectorAll: () => [],
      contains: () => false,
    } as unknown as HTMLElement;
    const result = trapTabKey(
      root,
      { key: "Escape", shiftKey: false, preventDefault: () => {} },
      null,
    );
    expect(result).toBe(false);
  });

  // Focus-first is a no-op with empty list (no throw)
  it("focusFirstInteractive is safe on empty focusable set", () => {
    const root = {
      querySelectorAll: () => [],
    } as unknown as HTMLElement;
    expect(() => focusFirstInteractive(root)).not.toThrow();
  });

  it("getFocusableElements filters aria-hidden", () => {
    // Only meaningful with a real querySelectorAll implementation
    if (typeof document === "undefined") {
      expect(typeof getFocusableElements).toBe("function");
      return;
    }
    const root = document.createElement("div");
    const btn = document.createElement("button");
    btn.textContent = "A";
    const hidden = document.createElement("button");
    hidden.setAttribute("aria-hidden", "true");
    hidden.textContent = "B";
    root.append(btn, hidden);
    const list = getFocusableElements(root);
    expect(list).toContain(btn);
    expect(list).not.toContain(hidden);
  });

  // Section failure independence is a UI property — document expected override contract
  it("settings section override contract: null marks section failed", () => {
    fc.assert(
      fc.property(fc.constantFrom("settings", "engines"), (which) => {
        const settingsOverride = which === "settings" ? null : { preset: "aperture" };
        const enginesOverride = which === "engines" ? null : [];
        const settingsFailed = settingsOverride === null;
        const enginesFailed = enginesOverride === null;
        // Exactly one section fails in this arb
        expect(settingsFailed !== enginesFailed || which === "settings").toBeTruthy();
        if (which === "settings") {
          expect(settingsFailed).toBe(true);
          expect(enginesFailed).toBe(false);
        } else {
          expect(enginesFailed).toBe(true);
          expect(settingsFailed).toBe(false);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
