/**
 * Wallpaper luminance analysis (design v3 §C follow-up).
 *
 * The theme's text color follows the color SCHEME (auto/dark/light), but the
 * wallpaper is independent of it: a dark Bing photo under the light scheme left
 * near-black text on a near-black backdrop. This module measures what is
 * actually painted behind the content and reports which text polarity is
 * readable, so the shell can force the right one.
 *
 * Pure helpers are separated from the DOM/canvas work so they stay unit-testable.
 */

import { parseCssColor, relativeLuminance, type Srgb } from "../theme/contrast";

/** Text polarity that stays readable over a given backdrop. */
export type TextPolarity = "light-on-dark" | "dark-on-light";

/** Downscale target for sampling; tiny is plenty for average luminance. */
export const SAMPLE_EDGE = 24;

/**
 * Luminance above which a backdrop counts as "light" (so text must be dark).
 * 0.42 rather than 0.5: mid-tone photos read as busy/dark to the eye, and light
 * text over mid-tone is more forgiving than dark text over mid-tone.
 */
export const LIGHT_BACKDROP_THRESHOLD = 0.42;

/** Average luminance (0-1) of raw RGBA pixels, ignoring fully transparent ones. */
export function averageLuminance(pixels: Uint8ClampedArray | number[]): number {
  let total = 0;
  let counted = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const alpha = pixels[i + 3]! / 255;
    if (alpha === 0) continue;
    const color: Srgb = { r: pixels[i]!, g: pixels[i + 1]!, b: pixels[i + 2]! };
    total += relativeLuminance(color) * alpha;
    counted += alpha;
  }
  return counted === 0 ? 0 : total / counted;
}

/**
 * Effective luminance after the wallpaper's dim overlay (`rgba(0,0,0,dim)`),
 * which the backdrop paints over image modes.
 */
export function dimmedLuminance(luminance: number, dim: number): number {
  const d = Math.min(Math.max(dim, 0), 1);
  // Black overlay scales linear light by (1 - alpha).
  return luminance * (1 - d);
}

/** Which text polarity to use over a backdrop of this luminance. */
export function polarityForLuminance(luminance: number): TextPolarity {
  return luminance >= LIGHT_BACKDROP_THRESHOLD
    ? "dark-on-light"
    : "light-on-dark";
}

/**
 * Best-effort polarity for an image wallpaper.
 *
 * Measuring the image is preferred, but most image hosts (bing.com included)
 * serve no CORS headers, which taints the canvas and makes the pixels
 * unreadable. In that case fall back to the dim overlay: the backdrop always
 * paints `rgba(0,0,0,dim)` over image modes, so any non-trivial dim darkens the
 * composite enough that light text is the safe choice. This is why the feature
 * works on Bing photos even though their pixels cannot be sampled.
 */
export function polarityForImageWallpaper(
  measured: number | null,
  dim: number,
): TextPolarity {
  if (measured !== null) {
    return polarityForLuminance(dimmedLuminance(measured, dim));
  }
  // Unmeasurable (no CORS): a dimmed photo is dark far more often than not.
  return dim >= 0.15 ? "light-on-dark" : "dark-on-light";
}

/**
 * Polarity for solid/gradient modes, whose colors we already know exactly.
 * Returns null when the color cannot be parsed (caller keeps the default).
 */
export function polarityForColorWallpaper(
  colors: readonly (string | undefined)[],
): TextPolarity | null {
  const parsed: number[] = [];
  for (const c of colors) {
    if (!c) continue;
    try {
      parsed.push(relativeLuminance(parseCssColor(c)));
    } catch {
      // Unsupported format (e.g. hsl): ignore this stop.
    }
  }
  if (parsed.length === 0) return null;
  const avg = parsed.reduce((a, b) => a + b, 0) / parsed.length;
  return polarityForLuminance(avg);
}

/**
 * Load an image and measure its average luminance via an offscreen canvas.
 * Resolves null when the image cannot be read (network failure, or a canvas
 * tainted by a cross-origin image served without CORS headers).
 */
export async function measureImageLuminance(
  src: string,
  doc: Document = document,
): Promise<number | null> {
  if (typeof Image === "undefined") return null;
  try {
    const img = new Image();
    // Needed for getImageData; hosts without CORS headers simply fail closed.
    img.crossOrigin = "anonymous";
    const loaded = await new Promise<boolean>((resolve) => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = src;
    });
    if (!loaded || img.naturalWidth === 0) return null;

    const canvas = doc.createElement("canvas");
    canvas.width = SAMPLE_EDGE;
    canvas.height = SAMPLE_EDGE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, SAMPLE_EDGE, SAMPLE_EDGE);
    const data = ctx.getImageData(0, 0, SAMPLE_EDGE, SAMPLE_EDGE).data;
    return averageLuminance(data);
  } catch {
    // Tainted canvas (no CORS) or any other read failure: caller keeps default.
    return null;
  }
}
