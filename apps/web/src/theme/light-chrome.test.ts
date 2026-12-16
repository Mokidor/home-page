/**
 * Light-scheme chrome: controls keep a visible boundary and every chrome color
 * flows through --hp-* tokens so a light variant can override it.
 * Requirements: 25.7, 27.5
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import { compositeOver, parseCssColor, relativeLuminance } from "./contrast";

const NUM_RUNS = 100;
const WEB_SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const LAYOUT_CSS = readFileSync(join(WEB_SRC, "styles", "layout.css"), "utf8");
const SETTINGS_CSS = readFileSync(
  join(WEB_SRC, "features", "settings", "settings-panel.css"),
  "utf8",
);

/** Tokens every control in layout.css resolves its chrome through. */
const CONTROL_TOKENS = [
  "--hp-control-bg",
  "--hp-control-bg-hover",
  "--hp-control-bg-active",
  "--hp-control-border",
  "--hp-control-border-strong",
  "--hp-control-glow",
  "--hp-control-glow-strong",
  "--hp-scrim",
  "--hp-panel-bg",
] as const;

/** Extract a `:root...{ ... }` declaration block by selector. */
function tokenBlock(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "m");
  const body = re.exec(LAYOUT_CSS)?.[1];
  if (body == null) throw new Error(`missing token block: ${selector}`);
  return body;
}

function tokenValue(block: string, name: string): string | null {
  const re = new RegExp(`${name}:\\s*([^;]+);`);
  return re.exec(block)?.[1]?.trim() ?? null;
}

/** layout.css with all :root token blocks removed (rules only). */
function rulesOnly(): string {
  return LAYOUT_CSS.replace(/:root(\[[^\]]*\])?\s*\{[^}]*\}/g, "");
}

function collectTsx(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) collectTsx(full, out);
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) out.push(full);
  }
  return out;
}

const DARK_TOKENS = tokenBlock(":root");
const LIGHT_TOKENS = tokenBlock(':root[data-hp-scheme="light"]');

describe("light-scheme chrome", () => {
  it("chrome colors are tokens, not hardcoded whites, outside :root blocks", () => {
    const rules = rulesOnly();
    expect(rules).not.toMatch(/rgba\(\s*255\s*,\s*255\s*,\s*255/);
    expect(rules).not.toMatch(/#fff\b|#ffffff\b/i);
  });

  it("both schemes define the full control token set", () => {
    for (const token of CONTROL_TOKENS) {
      expect(tokenValue(DARK_TOKENS, token), `dark ${token}`).not.toBeNull();
      expect(tokenValue(LIGHT_TOKENS, token), `light ${token}`).not.toBeNull();
    }
    // Light variant replaces blur with a border (design.md §6.3).
    expect(tokenValue(LIGHT_TOKENS, "--hp-blur")).toBe("0px");
  });

  it("buttons, inputs, tabs and chips draw a tokenized border", () => {
    for (const selector of [".hp-btn", ".hp-input", ".hp-tab", ".hp-engine"]) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\n${escaped}\\s*\\{([^}]*)\\}`, "m");
      const body = re.exec(LAYOUT_CSS)?.[1];
      expect(body, `${selector} rule`).toBeTruthy();
      expect(body!, `${selector} border`).toMatch(
        /border:\s*1px solid var\(--hp-control-border\)/
      );
      // A `border: 0` reset would erase the boundary again.
      expect(body!).not.toMatch(/border:\s*0/);
    }
  });

  // Light controls must read as bounded shapes on a light surface.
  it("light control borders are perceptibly darker than the surface", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          "--hp-control-border",
          "--hp-control-border-strong"
        ),
        (token) => {
          const surface = parseCssColor(
            tokenValue(LIGHT_TOKENS, "--hp-surface")!
          );
          const raw = parseCssColor(tokenValue(LIGHT_TOKENS, token)!);
          const painted = compositeOver(raw, surface);
          const borderL = relativeLuminance(painted);
          const surfaceL = relativeLuminance(surface);
          expect(borderL).toBeLessThan(surfaceL * 0.85);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  /**
   * Regression: the top-right chrome entry buttons (settings gear, theme
   * toggle) sit ON the page surface, not on the panel's dark scrim. They
   * hardcoded dark-mode values (#f5f5f7 icon on a 7% white fill), so in the
   * light scheme they painted white-on-cream and were invisible.
   */
  it("chrome entry buttons follow scheme tokens, not hardcoded dark values", () => {
    const entryRule = /\.bs-settings-entry\s*\{([^}]*)\}/.exec(SETTINGS_CSS)?.[1];
    expect(entryRule, ".bs-settings-entry rule").toBeTruthy();

    expect(entryRule!).toMatch(/color:\s*var\(--hp-/);
    expect(entryRule!).toMatch(/background:\s*var\(--hp-/);
    expect(entryRule!).toMatch(/border:\s*1px solid var\(--hp-/);

    // No hardcoded whites / hex literals in the entry button or its states.
    const stateRules = [
      entryRule!,
      /\.bs-settings-entry:hover\s*\{([^}]*)\}/.exec(SETTINGS_CSS)?.[1] ?? "",
      /\.bs-settings-entry:active\s*\{([^}]*)\}/.exec(SETTINGS_CSS)?.[1] ?? "",
      /\.bs-settings-entry:focus-visible\s*\{([^}]*)\}/.exec(SETTINGS_CSS)?.[1] ?? "",
    ].join("\n");
    expect(stateRules).not.toMatch(/rgba\(\s*255\s*,\s*255\s*,\s*255/);
    expect(stateRules).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  it("inputs keep an accent focus ring (R27.5)", () => {    const focus = /\.hp-input:focus\s*\{([^}]*)\}/.exec(LAYOUT_CSS)?.[1];
    expect(focus).toBeTruthy();
    expect(focus!).not.toMatch(/outline:\s*none/);

    const focusVisible = /\.hp-input:focus-visible\s*\{([^}]*)\}/.exec(
      LAYOUT_CSS
    )?.[1];
    expect(focusVisible).toBeTruthy();
    expect(focusVisible!).toMatch(/outline:[^;]*var\(--hp-accent\)/);
  });

  it("primary buttons are used for submit actions and differ from cancel", () => {
    expect(LAYOUT_CSS).toMatch(/\.hp-btn-primary\s*\{/);

    // Contract-scoped forms only; the settings panel keeps its own .bs- scope.
    const sources = collectTsx(WEB_SRC)
      .map((file) => ({ file, text: readFileSync(file, "utf8") }))
      .filter(
        ({ text }) =>
          text.includes('type="submit"') && text.includes('className="hp-btn')
      );

    expect(sources.length).toBeGreaterThan(0);
    for (const { file, text } of sources) {
      expect(text, `${file} submit button must be primary`).toMatch(
        /hp-btn hp-btn-primary/
      );
    }

    // Cancel keeps the ghost variant, so primary/secondary read differently.
    const primary = /\.hp-btn-primary\s*\{([^}]*)\}/.exec(LAYOUT_CSS)?.[1];
    const ghost = /\.hp-btn-ghost\s*\{([^}]*)\}/.exec(LAYOUT_CSS)?.[1];
    expect(primary!).toMatch(/var\(--hp-accent\)/);
    expect(ghost!).toMatch(/background:\s*transparent/);
    expect(primary).not.toBe(ghost);
  });
});
