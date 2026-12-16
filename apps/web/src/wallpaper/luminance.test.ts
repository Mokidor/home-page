import { describe, expect, it } from "vitest";

import {
  LIGHT_BACKDROP_THRESHOLD,
  averageLuminance,
  dimmedLuminance,
  polarityForColorWallpaper,
  polarityForImageWallpaper,
  polarityForLuminance,
} from "./luminance";

/** Build RGBA pixel data from [r,g,b,a] tuples. */
function rgba(...px: Array<[number, number, number, number]>): Uint8ClampedArray {
  return new Uint8ClampedArray(px.flat());
}

describe("averageLuminance", () => {
  it("returns 0 for black and ~1 for white", () => {
    expect(averageLuminance(rgba([0, 0, 0, 255]))).toBeCloseTo(0, 5);
    expect(averageLuminance(rgba([255, 255, 255, 255]))).toBeCloseTo(1, 5);
  });

  it("averages across pixels", () => {
    const mixed = averageLuminance(
      rgba([0, 0, 0, 255], [255, 255, 255, 255]),
    );
    expect(mixed).toBeGreaterThan(0.4);
    expect(mixed).toBeLessThan(0.6);
  });

  it("ignores fully transparent pixels", () => {
    // A transparent white must not lighten an otherwise black sample.
    expect(averageLuminance(rgba([0, 0, 0, 255], [255, 255, 255, 0]))).toBeCloseTo(0, 5);
  });

  it("returns 0 for empty / fully transparent input", () => {
    expect(averageLuminance(new Uint8ClampedArray())).toBe(0);
    expect(averageLuminance(rgba([255, 255, 255, 0]))).toBe(0);
  });
});

describe("dimmedLuminance", () => {
  it("scales by the black overlay alpha", () => {
    expect(dimmedLuminance(1, 0)).toBe(1);
    expect(dimmedLuminance(1, 0.5)).toBeCloseTo(0.5, 5);
    expect(dimmedLuminance(1, 1)).toBe(0);
  });

  it("clamps out-of-range dim values", () => {
    expect(dimmedLuminance(1, -1)).toBe(1);
    expect(dimmedLuminance(1, 5)).toBe(0);
  });
});

describe("polarityForLuminance", () => {
  it("dark backdrops take light text and vice versa", () => {
    expect(polarityForLuminance(0)).toBe("light-on-dark");
    expect(polarityForLuminance(1)).toBe("dark-on-light");
    expect(polarityForLuminance(LIGHT_BACKDROP_THRESHOLD)).toBe("dark-on-light");
    expect(polarityForLuminance(LIGHT_BACKDROP_THRESHOLD - 0.01)).toBe(
      "light-on-dark",
    );
  });
});

describe("polarityForColorWallpaper", () => {
  it("reads solid and gradient colors", () => {
    expect(polarityForColorWallpaper(["#000000"])).toBe("light-on-dark");
    expect(polarityForColorWallpaper(["#ffffff"])).toBe("dark-on-light");
    // Gradient averages its stops.
    expect(polarityForColorWallpaper(["#ffffff", "#f0f0f0"])).toBe("dark-on-light");
    expect(polarityForColorWallpaper(["#000000", "#101010"])).toBe("light-on-dark");
  });

  it("skips unparseable stops and reports null when none remain", () => {
    expect(polarityForColorWallpaper(["hsl(120,50%,50%)"])).toBeNull();
    expect(polarityForColorWallpaper([undefined, ""])).toBeNull();
    // One good stop is enough.
    expect(polarityForColorWallpaper(["hsl(1,2%,3%)", "#ffffff"])).toBe(
      "dark-on-light",
    );
  });
});

describe("polarityForImageWallpaper", () => {
  it("uses the measured luminance when available, after dimming", () => {
    // A bright photo with no dim stays light -> dark text.
    expect(polarityForImageWallpaper(0.9, 0)).toBe("dark-on-light");
    // The same photo heavily dimmed becomes dark -> light text.
    expect(polarityForImageWallpaper(0.9, 0.8)).toBe("light-on-dark");
  });

  it("falls back to the dim overlay when pixels are unreadable (no CORS)", () => {
    // This is the Bing case: cross-origin image taints the canvas.
    expect(polarityForImageWallpaper(null, 0.35)).toBe("light-on-dark");
    expect(polarityForImageWallpaper(null, 0)).toBe("dark-on-light");
  });
});
