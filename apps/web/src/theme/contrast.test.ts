import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  compositeOver,
  contrastRatio,
  parseCssColor,
  relativeLuminance,
  srgbChannelToLinear,
  type Srgb,
} from "./contrast";
import {
  APERTURE_DARK_TOKENS,
  APERTURE_LIGHT_TOKENS,
  LEDGER_DARK_TOKENS,
  LEDGER_LIGHT_TOKENS,
  SIGNAL_DARK_TOKENS,
  SIGNAL_LIGHT_TOKENS,
  type ThemeTokens,
} from "./tokens";

const NUM_RUNS = 100;

const channelArb = fc.integer({ min: 0, max: 255 });

const srgbArb: fc.Arbitrary<Srgb> = fc.record({
  r: channelArb,
  g: channelArb,
  b: channelArb,
  a: fc.constant(1),
});

function toHex({ r, g, b }: Srgb): string {
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Independent WCAG relative luminance for oracle checks. */
function oracleLuminance(c: Srgb): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function oracleContrast(fg: Srgb, bg: Srgb): number {
  const L1 = oracleLuminance(fg);
  const L2 = oracleLuminance(bg);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Effective card surface for Aperture dark: translucent white over page bg
 * (design.md §6.3 ≈ #15161a).
 */
function apertureDarkSurfaceEffective(): Srgb {
  const surface = parseCssColor(APERTURE_DARK_TOKENS.surface);
  const bg = parseCssColor(APERTURE_DARK_TOKENS.bg);
  return compositeOver(surface, bg);
}

describe("contrast", () => {
  // Feature: beacon-web-mvp, Property 61: 对比度计算正确性
  it("Property 61: contrastRatio equals WCAG (L1+0.05)/(L2+0.05) for any sRGB pair", () => {
    fc.assert(
      fc.property(srgbArb, srgbArb, (fg, bg) => {
        const expected = oracleContrast(fg, bg);
        const actual = contrastRatio(toHex(fg), toHex(bg));
        expect(actual).toBeCloseTo(expected, 10);

        // Also via parsed objects
        expect(contrastRatio(fg, bg)).toBeCloseTo(expected, 10);

        // Ratio is always ≥ 1
        expect(actual).toBeGreaterThanOrEqual(1 - 1e-12);

        // Luminance helpers stay consistent with oracle
        expect(relativeLuminance(fg)).toBeCloseTo(oracleLuminance(fg), 12);
        expect(srgbChannelToLinear(fg.r)).toBeCloseTo(
          fg.r / 255 <= 0.04045
            ? fg.r / 255 / 12.92
            : ((fg.r / 255 + 0.055) / 1.055) ** 2.4,
          12
        );
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 61: 对比度计算正确性
  it("Property 61: Aperture dark/light body text ≥7:1 and muted ≥4.6:1", () => {
    // Dark: text/muted on blended glass surface over bg
    const darkSurface = apertureDarkSurfaceEffective();
    const darkText = contrastRatio(APERTURE_DARK_TOKENS.text, darkSurface);
    const darkMuted = contrastRatio(APERTURE_DARK_TOKENS.muted, darkSurface);

    expect(darkText).toBeGreaterThanOrEqual(7);
    expect(darkMuted).toBeGreaterThanOrEqual(4.6);

    // Light: text/muted on solid white card surface
    const lightSurface = APERTURE_LIGHT_TOKENS.surface;
    const lightText = contrastRatio(APERTURE_LIGHT_TOKENS.text, lightSurface);
    const lightMuted = contrastRatio(APERTURE_LIGHT_TOKENS.muted, lightSurface);

    expect(lightText).toBeGreaterThanOrEqual(7);
    expect(lightMuted).toBeGreaterThanOrEqual(4.6);

    // Sanity vs design.md approximate figures
    expect(darkText).toBeGreaterThan(10);
    expect(lightText).toBeGreaterThan(15);
  });

  // Feature: beacon-web-mvp, Property 61: 对比度计算正确性
  it("Property 61: every shipped variant keeps text ≥7:1 and muted ≥4.6:1", () => {
    // Validates: Requirements 25.7
    const variants: Array<[string, ThemeTokens]> = [
      ["aperture dark", APERTURE_DARK_TOKENS],
      ["aperture light", APERTURE_LIGHT_TOKENS],
      ["signal dark", SIGNAL_DARK_TOKENS],
      ["signal light", SIGNAL_LIGHT_TOKENS],
      ["ledger dark", LEDGER_DARK_TOKENS],
      ["ledger light", LEDGER_LIGHT_TOKENS],
    ];

    fc.assert(
      fc.property(fc.constantFrom(...variants), ([label, tokens]) => {
        // Card surface as painted: (possibly translucent) surface over page bg.
        const surface = compositeOver(
          parseCssColor(tokens.surface),
          parseCssColor(tokens.bg)
        );
        const text = contrastRatio(tokens.text, surface);
        const muted = contrastRatio(tokens.muted, surface);

        expect(text, `${label} body text`).toBeGreaterThanOrEqual(7);
        expect(muted, `${label} muted text`).toBeGreaterThanOrEqual(4.6);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("parseCssColor accepts hex and rgb/rgba", () => {
    expect(parseCssColor("#07080a")).toEqual({ r: 7, g: 8, b: 10, a: 1 });
    expect(parseCssColor("#f2f")).toEqual({ r: 255, g: 34, b: 255, a: 1 });
    expect(parseCssColor("rgba(255,255,255,0.045)")).toMatchObject({
      r: 255,
      g: 255,
      b: 255,
      a: 0.045,
    });
  });
});
