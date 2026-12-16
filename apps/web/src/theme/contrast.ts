/**
 * WCAG 2.x relative luminance and contrast ratio (sRGB).
 * Formula: contrastRatio = (L1 + 0.05) / (L2 + 0.05) with L1 ≥ L2.
 * Requirements: 25.7 · Property 61
 */

export type Srgb = { r: number; g: number; b: number; a?: number };

/** Channel 0–255 -> linear light (WCAG / sRGB). */
export function srgbChannelToLinear(channel8: number): number {
  const s = channel8 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** Relative luminance of an sRGB color (0–1). */
export function relativeLuminance(color: Srgb): number {
  const R = srgbChannelToLinear(color.r);
  const G = srgbChannelToLinear(color.g);
  const B = srgbChannelToLinear(color.b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/**
 * Parse `#rgb`, `#rrggbb`, `rgb()`, `rgba()` into 0–255 channels.
 * Throws on unsupported formats.
 */
export function parseCssColor(input: string): Srgb {
  const s = input.trim().toLowerCase();

  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1]!;
    if (h.length === 3) {
      const r = parseInt(h[0]! + h[0]!, 16);
      const g = parseInt(h[1]! + h[1]!, 16);
      const b = parseInt(h[2]! + h[2]!, 16);
      return { r, g, b, a: 1 };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }

  const rgb = s.match(
    /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/
  );
  if (rgb) {
    return {
      r: clampByte(Number(rgb[1])),
      g: clampByte(Number(rgb[2])),
      b: clampByte(Number(rgb[3])),
      a: rgb[4] !== undefined ? Number(rgb[4]) : 1,
    };
  }

  throw new Error(`Unsupported color format: ${input}`);
}

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Composite a (possibly translucent) foreground over an opaque background
 * using standard source-over blending in sRGB.
 */
export function compositeOver(fg: Srgb, bg: Srgb): Srgb {
  const a = fg.a ?? 1;
  const inv = 1 - a;
  return {
    r: Math.round(fg.r * a + bg.r * inv),
    g: Math.round(fg.g * a + bg.g * inv),
    b: Math.round(fg.b * a + bg.b * inv),
    a: 1,
  };
}

/**
 * WCAG contrast ratio of two CSS colors (or pre-parsed Srgb).
 * Higher is better; 1 = identical luminance.
 */
export function contrastRatio(
  foreground: string | Srgb,
  background: string | Srgb
): number {
  const fg = typeof foreground === "string" ? parseCssColor(foreground) : foreground;
  const bg = typeof background === "string" ? parseCssColor(background) : background;

  // If foreground is translucent, blend onto background first (as painted).
  const painted =
    fg.a !== undefined && fg.a < 1 ? compositeOver(fg, bg) : { ...fg, a: 1 };

  const L1 = relativeLuminance(painted);
  const L2 = relativeLuminance(bg);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}
