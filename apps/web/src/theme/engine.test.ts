import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import { HP_PRESET_ATTR, HP_STYLE_NODE_IDS } from "./contract";
import {
  applyThemeState,
  ensureStyleNodes,
  resolveColorVariant,
  tokensToCss,
  type ThemeEngineState,
} from "./engine";
import { apertureCss } from "./presets/apertureCss";
import { ledgerCss } from "./presets/ledgerCss";
import { signalCss } from "./presets/signalCss";
import { registry } from "./presets/registry";

const NUM_RUNS = 100;

/** Minimal Document stand-in for node Vitest (no jsdom). */
function createMockDocument(): {
  doc: Document;
  getText: (id: string) => string | null;
  order: string[];
} {
  const nodes = new Map<string, { id: string; textContent: string }>();
  const order: string[] = [];

  const doc = {
    head: {
      appendChild(el: { id: string; textContent: string }) {
        if (!nodes.has(el.id)) {
          order.push(el.id);
        }
        nodes.set(el.id, el);
        return el;
      },
    },
    createElement(_tag: string) {
      return { id: "", textContent: "" };
    },
    getElementById(id: string) {
      return nodes.get(id) ?? null;
    },
    documentElement: {
      attributes: new Map<string, string>(),
      setAttribute(name: string, value: string) {
        this.attributes.set(name, value);
      },
      getAttribute(name: string) {
        return this.attributes.get(name) ?? null;
      },
    },
  };

  return {
    doc: doc as unknown as Document,
    getText: (id: string) => nodes.get(id)?.textContent ?? null,
    order,
  };
}

/** Safe CSS custom-property key fragment (no prefix). */
const tokenKeyArb = fc
  .stringMatching(/^[a-z][a-z0-9-]{0,15}$/)
  .filter((k) => !k.includes("--"));

/**
 * Values without CSS structural breakers.
 * No leading/trailing whitespace (generator emits `: ${v};` literally).
 */
const tokenValueArb = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter(
    (v) =>
      !v.includes(";") &&
      !v.includes("{") &&
      !v.includes("}") &&
      !v.includes("\n") &&
      !v.includes("\r") &&
      v === v.trim() &&
      v.length > 0
  );

const tokenMapArb = fc
  .dictionary(tokenKeyArb, tokenValueArb, { minKeys: 0, maxKeys: 8 })
  .map((m) => {
    // Ensure unique keys after normalization (dictionary already unique).
    return m as Record<string, string>;
  });

const customCssArb = fc.string({ minLength: 0, maxLength: 64 }).filter(
  (s) => !s.includes("\0")
);

const presetIdArb = fc.constantFrom(
  ...registry.list().map((p) => p.id)
) as fc.Arbitrary<ThemeEngineState["presetId"]>;

/** Parse `--hp-<key>: <value>;` using the same single-space form as tokensToCss. */
function extractHpDecls(css: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /--hp-([a-zA-Z0-9-]+): ([^;]*);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    map.set(m[1]!, m[2]!);
  }
  return map;
}

describe("theme engine", () => {
  it("ensureStyleNodes creates #hp-tokens, #hp-preset, #hp-user in order", () => {
    const { doc, order } = createMockDocument();
    ensureStyleNodes(doc);
    expect(order).toEqual([
      HP_STYLE_NODE_IDS.tokens,
      HP_STYLE_NODE_IDS.preset,
      HP_STYLE_NODE_IDS.user,
    ]);
    // Idempotent
    ensureStyleNodes(doc);
    expect(order).toHaveLength(3);
  });

  it("registers aperture, signal, ledger presets", () => {
    const ids = registry.list().map((p) => p.id);
    expect(ids).toEqual(["aperture", "signal", "ledger"]);
    expect(registry.get("aperture").css.length).toBeGreaterThan(0);
    expect(registry.get("signal").css.length).toBeGreaterThan(0);
    expect(registry.get("ledger").css.length).toBeGreaterThan(0);
    expect(registry.get("aperture").variants).toEqual(["dark", "light"]);
    expect(registry.get("signal").variants).toEqual(["dark", "light"]);
    expect(registry.get("ledger").variants).toEqual(["dark", "light"]);
    // Presets supply blur tokens; the shared card face consumes them.
    const css = registry.get("aperture").css;
    expect(css).toContain("--hp-bg: #0a0a0f");
    expect(css).toContain("--hp-accent: #40e8c8");
    expect(css).toContain("--hp-bg: #f2f2f7");
    expect(css).toContain("--hp-accent: #0b9e86");
    expect(css).toContain("--hp-blur: 24px");
    expect(css).toContain("--hp-blur: 0px");
    expect(css).toContain("animation: hp-drift 60s linear infinite");
    expect(css).toContain("color-mix(in srgb, var(--hp-accent) 18%");
    // Signal CSS carries warm amber tokens, golden specular, 60s drift
    const scss = registry.get("signal").css;
    expect(scss).toContain("--hp-bg: #080810");
    expect(scss).toContain("--hp-accent: #f0a030");
    expect(scss).toContain("--hp-bg: #f5f0e8");
    expect(scss).toContain("--hp-accent: #c07818");
    expect(scss).toContain("--hp-blur: 20px");
    // design.md §6.5: the backdrop drift period is 60s for every preset
    expect(scss).toContain("animation: hp-signal-drift 60s linear infinite");
    expect(scss).toContain("--hp-specular-hi: color-mix(in srgb, #ffd080 28%, transparent)");
  });

  it("caps shared card glass at 15px and removes it under reduced transparency", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const contract = readFileSync(join(dir, "../styles/contract.css"), "utf8");
    const face = contract.match(/\.hp-card-face::before\s*\{([^}]*)\}/)?.[1];
    const reduced = contract.match(
      /@media\s*\(prefers-reduced-transparency:\s*reduce\)\s*\{\s*\.hp-card-face::before\s*\{([^}]*)\}/,
    )?.[1];
    for (const prefix of ["", "-webkit-"]) {
      const property = "  " + prefix + "backdrop-filter: ";
      expect(face).toContain(property + "blur(min(var(--hp-blur), 15px)) saturate(1.28);");
      expect(reduced).toContain(property + "none;");
    }
  });

  it("aperture.css file stays in sync with apertureCss string export", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const fromFile = readFileSync(join(dir, "presets", "aperture.css"), "utf8");
    // Normalize trailing newline differences between disk and template literal
    expect(fromFile.replace(/\r\n/g, "\n").trimEnd()).toBe(
      apertureCss.replace(/\r\n/g, "\n").trimEnd()
    );
  });

  it("signal.css file stays in sync with signalCss string export", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const fromFile = readFileSync(join(dir, "presets", "signal.css"), "utf8");
    expect(fromFile.replace(/\r\n/g, "\n").trimEnd()).toBe(
      signalCss.replace(/\r\n/g, "\n").trimEnd()
    );
  });

  it("ledger.css file stays in sync with ledgerCss string export", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const fromFile = readFileSync(join(dir, "presets", "ledger.css"), "utf8");
    expect(fromFile.replace(/\r\n/g, "\n").trimEnd()).toBe(
      ledgerCss.replace(/\r\n/g, "\n").trimEnd()
    );
  });

  it("applyThemeState sets data-hp-preset and all three presets style visible surfaces distinctly", () => {
    const { doc } = createMockDocument();
    const a = registry.get("aperture").css;
    const s = registry.get("signal").css;
    const l = registry.get("ledger").css;
    for (const css of [a, s, l]) {
      expect(css).toContain("--hp-sun:");
      expect(css).toContain(".hp-search");
      expect(css).toContain(".hp-group");
      expect(css).toContain(".hp-sky");
    }
    expect(a).toContain("border-radius: 999px;");
    expect(s).toContain("border-radius: 20px;");
    expect(l).toContain("border-radius: 8px;");

    const prev: ThemeEngineState = { tokens: {}, presetId: "aperture", customCss: "" };
    applyThemeState(doc, null, prev);
    expect(doc.documentElement.getAttribute(HP_PRESET_ATTR)).toBe("aperture");

    const next: ThemeEngineState = { tokens: {}, presetId: "ledger", customCss: "" };
    applyThemeState(doc, prev, next);
    expect(doc.documentElement.getAttribute(HP_PRESET_ATTR)).toBe("ledger");
  });

  // Feature: beacon-web-mvp, Property 57: Token 变量 CSS 生成
  it("Property 57: tokensToCss emits exactly one --hp-<key> per map entry", () => {
    fc.assert(
      fc.property(tokenMapArb, (tokens) => {
        const css = tokensToCss(tokens);
        const decls = extractHpDecls(css);

        expect(decls.size).toBe(Object.keys(tokens).length);
        for (const [k, v] of Object.entries(tokens)) {
          expect(decls.has(k)).toBe(true);
          expect(decls.get(k)).toBe(v);
        }
        // No extra --hp-* beyond the map
        for (const key of decls.keys()) {
          expect(Object.prototype.hasOwnProperty.call(tokens, key)).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 57: Token 变量 CSS 生成
  it("Property 57: #hp-tokens node text matches tokensToCss for any map", () => {
    fc.assert(
      fc.property(tokenMapArb, customCssArb, (tokens, customCss) => {
        const { doc, getText } = createMockDocument();
        const next: ThemeEngineState = {
          tokens,
          presetId: "aperture",
          customCss,
        };
        applyThemeState(doc, null, next);
        expect(getText(HP_STYLE_NODE_IDS.tokens)).toBe(tokensToCss(tokens));
        const decls = extractHpDecls(getText(HP_STYLE_NODE_IDS.tokens) ?? "");
        expect(decls.size).toBe(Object.keys(tokens).length);
        for (const [k, v] of Object.entries(tokens)) {
          expect(decls.get(k)).toBe(v);
        }
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 58: 仅更新变化节点的 diff 策略
  it("Property 58: only tokens change → #hp-user textContent byte-identical", () => {
    fc.assert(
      fc.property(
        tokenMapArb,
        tokenMapArb,
        customCssArb,
        presetIdArb,
        (tokensA, tokensB, customCss, presetId) => {
          fc.pre(
            JSON.stringify(tokensA) !== JSON.stringify(tokensB) ||
              Object.keys(tokensA).length === 0
          );

          const { doc, getText } = createMockDocument();
          const prev: ThemeEngineState = {
            tokens: tokensA,
            presetId,
            customCss,
          };
          const next: ThemeEngineState = {
            tokens: tokensB,
            presetId,
            customCss,
          };

          applyThemeState(doc, null, prev);
          const userBefore = getText(HP_STYLE_NODE_IDS.user);
          const presetBefore = getText(HP_STYLE_NODE_IDS.preset);
          const tokensBefore = getText(HP_STYLE_NODE_IDS.tokens);

          applyThemeState(doc, prev, next);

          // User node must be byte-level unchanged
          expect(getText(HP_STYLE_NODE_IDS.user)).toBe(userBefore);
          expect(getText(HP_STYLE_NODE_IDS.user)).toBe(customCss);
          // Preset unchanged when presetId unchanged
          expect(getText(HP_STYLE_NODE_IDS.preset)).toBe(presetBefore);

          if (tokensToCss(tokensA) !== tokensToCss(tokensB)) {
            expect(getText(HP_STYLE_NODE_IDS.tokens)).toBe(tokensToCss(tokensB));
            expect(getText(HP_STYLE_NODE_IDS.tokens)).not.toBe(tokensBefore);
          } else {
            expect(getText(HP_STYLE_NODE_IDS.tokens)).toBe(tokensBefore);
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 58: 仅更新变化节点的 diff 策略
  it("Property 58: only customCss change → #hp-tokens textContent byte-identical", () => {
    fc.assert(
      fc.property(
        tokenMapArb,
        customCssArb,
        customCssArb,
        presetIdArb,
        (tokens, cssA, cssB, presetId) => {
          fc.pre(cssA !== cssB);

          const { doc, getText } = createMockDocument();
          const prev: ThemeEngineState = {
            tokens,
            presetId,
            customCss: cssA,
          };
          const next: ThemeEngineState = {
            tokens,
            presetId,
            customCss: cssB,
          };

          applyThemeState(doc, null, prev);
          const tokensBefore = getText(HP_STYLE_NODE_IDS.tokens);
          const presetBefore = getText(HP_STYLE_NODE_IDS.preset);

          applyThemeState(doc, prev, next);

          expect(getText(HP_STYLE_NODE_IDS.tokens)).toBe(tokensBefore);
          expect(getText(HP_STYLE_NODE_IDS.tokens)).toBe(tokensToCss(tokens));
          expect(getText(HP_STYLE_NODE_IDS.preset)).toBe(presetBefore);
          expect(getText(HP_STYLE_NODE_IDS.user)).toBe(cssB);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 60: auto 配色始终跟随系统偏好
  it("Property 60: auto always equals system preference, ignoring default variant", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.constantFrom("dark" as const, "light" as const),
        (systemPrefersDark, _configuredDefaultVariant) => {
          // configuredDefaultVariant is intentionally unused: auto must ignore it
          void _configuredDefaultVariant;
          const resolved = resolveColorVariant("auto", systemPrefersDark);
          expect(resolved).toBe(systemPrefersDark ? "dark" : "light");
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 60: auto 配色始终跟随系统偏好
  it("Property 60: non-auto schemes keep fixed variant regardless of system", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("dark" as const, "light" as const),
        fc.boolean(),
        (scheme, systemPrefersDark) => {
          expect(resolveColorVariant(scheme, systemPrefersDark)).toBe(scheme);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
