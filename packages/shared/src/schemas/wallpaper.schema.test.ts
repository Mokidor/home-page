import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  cssColorSubsetSchema,
  isHttpsAbsoluteUrl,
  normalizeWallpaper,
  wallpaperConfigSchema,
  wallpaperImageUrlSchema,
} from "./wallpaper.schema";

const NUM_RUNS = 100;

describe("isHttpsAbsoluteUrl", () => {
  it("accepts valid https URLs", () => {
    expect(isHttpsAbsoluteUrl("https://example.com/w.webp")).toBe(true);
    expect(isHttpsAbsoluteUrl("https://cdn.example.com/img/photo.jpg")).toBe(true);
    expect(isHttpsAbsoluteUrl("https://a.b/path?q=1#frag")).toBe(true);
  });

  it("rejects http, javascript, data, protocol-relative, and relative", () => {
    expect(isHttpsAbsoluteUrl("http://example.com/w.png")).toBe(false);
    expect(isHttpsAbsoluteUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpsAbsoluteUrl("data:image/png;base64,abc")).toBe(false);
    expect(isHttpsAbsoluteUrl("//cdn.example.com/w.png")).toBe(false);
    expect(isHttpsAbsoluteUrl("/relative/path.png")).toBe(false);
    expect(isHttpsAbsoluteUrl("")).toBe(false);
    expect(isHttpsAbsoluteUrl("not a url")).toBe(false);
  });

  it("Property: any https:// URL passes, non-https fails", () => {
    fc.assert(
      fc.property(
        fc.webUrl({ withFragments: true, withQueryParameters: true }),
        (url) => {
          const httpsUrl = url.replace(/^http:\/\//, "https://");
          if (httpsUrl.startsWith("https://")) {
            expect(isHttpsAbsoluteUrl(httpsUrl)).toBe(true);
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});

describe("wallpaperImageUrlSchema", () => {
  it("accepts https URLs up to 2048 chars", () => {
    expect(wallpaperImageUrlSchema.safeParse("https://example.com/w.jpg").success).toBe(true);
  });

  it("rejects strings over 2048 chars", () => {
    const long = "https://example.com/" + "a".repeat(2048);
    expect(wallpaperImageUrlSchema.safeParse(long).success).toBe(false);
  });

  it("rejects non-https schemes", () => {
    expect(wallpaperImageUrlSchema.safeParse("http://x.com/a.png").success).toBe(false);
    expect(wallpaperImageUrlSchema.safeParse("javascript:void(0)").success).toBe(false);
    expect(wallpaperImageUrlSchema.safeParse("data:image/png;base64,x").success).toBe(false);
  });
});

describe("cssColorSubsetSchema", () => {
  it("accepts #rgb and #rrggbb", () => {
    expect(cssColorSubsetSchema.safeParse("#fff").success).toBe(true);
    expect(cssColorSubsetSchema.safeParse("#0a0c10").success).toBe(true);
    expect(cssColorSubsetSchema.safeParse("#ABC").success).toBe(true);
    expect(cssColorSubsetSchema.safeParse("#AABBCC").success).toBe(true);
  });

  it("accepts rgb() and rgba()", () => {
    expect(cssColorSubsetSchema.safeParse("rgb(1,2,3)").success).toBe(true);
    expect(cssColorSubsetSchema.safeParse("rgb( 255 , 128 , 0 )").success).toBe(true);
    expect(cssColorSubsetSchema.safeParse("rgba(0,0,0,0.5)").success).toBe(true);
    expect(cssColorSubsetSchema.safeParse("rgba( 1 , 2 , 3 , 0.1 )").success).toBe(true);
  });

  it("rejects hsl, url, semicolons, and empty", () => {
    expect(cssColorSubsetSchema.safeParse("hsl(120,50%,50%)").success).toBe(false);
    expect(cssColorSubsetSchema.safeParse("url(https://evil)").success).toBe(false);
    expect(cssColorSubsetSchema.safeParse("#fff;").success).toBe(false);
    expect(cssColorSubsetSchema.safeParse("").success).toBe(false);
    expect(cssColorSubsetSchema.safeParse("red").success).toBe(false);
  });

  it("rejects strings over 64 chars", () => {
    const long = "#" + "a".repeat(64);
    expect(cssColorSubsetSchema.safeParse(long).success).toBe(false);
  });
});

describe("wallpaperConfigSchema", () => {
  it("accepts mode none with no extra fields", () => {
    const r = wallpaperConfigSchema.safeParse({ mode: "none" });
    expect(r.success).toBe(true);
  });

  it("accepts solid with color", () => {
    const r = wallpaperConfigSchema.safeParse({ mode: "solid", color: "#0a0c10" });
    expect(r.success).toBe(true);
  });

  it("rejects solid without color", () => {
    const r = wallpaperConfigSchema.safeParse({ mode: "solid" });
    expect(r.success).toBe(false);
  });

  it("accepts gradient with color + color2", () => {
    const r = wallpaperConfigSchema.safeParse({
      mode: "gradient",
      color: "#07080a",
      color2: "#0b3d36",
      angle: 145,
    });
    expect(r.success).toBe(true);
  });

  it("rejects gradient missing color2", () => {
    const r = wallpaperConfigSchema.safeParse({ mode: "gradient", color: "#000" });
    expect(r.success).toBe(false);
  });

  it("accepts image-url with imageUrl", () => {
    const r = wallpaperConfigSchema.safeParse({
      mode: "image-url",
      imageUrl: "https://cdn.example.com/w.webp",
      dim: 0.4,
      ambient: true,
    });
    expect(r.success).toBe(true);
  });

  it("rejects image-url without imageUrl", () => {
    const r = wallpaperConfigSchema.safeParse({ mode: "image-url" });
    expect(r.success).toBe(false);
  });

  it("rejects image-url with http imageUrl", () => {
    const r = wallpaperConfigSchema.safeParse({
      mode: "image-url",
      imageUrl: "http://insecure.example/x.png",
    });
    expect(r.success).toBe(false);
  });

  it("rejects unknown extra fields (strict)", () => {
    const r = wallpaperConfigSchema.safeParse({ mode: "none", evil: true });
    expect(r.success).toBe(false);
  });

  it("rejects angle out of range", () => {
    const r = wallpaperConfigSchema.safeParse({
      mode: "gradient",
      color: "#000",
      color2: "#fff",
      angle: 400,
    });
    expect(r.success).toBe(false);
  });

  it("rejects dim out of range", () => {
    const r = wallpaperConfigSchema.safeParse({
      mode: "image-url",
      imageUrl: "https://x.com/a.png",
      dim: 1.5,
    });
    expect(r.success).toBe(false);
  });

  it("accepts bing-daily with no required fields", () => {
    expect(wallpaperConfigSchema.safeParse({ mode: "bing-daily" }).success).toBe(true);
    expect(
      wallpaperConfigSchema.safeParse({
        mode: "bing-daily",
        bingIndex: 3,
        refreshEveryHours: 12,
      }).success,
    ).toBe(true);
  });

  it("rejects bingIndex out of range / non-integer", () => {
    expect(wallpaperConfigSchema.safeParse({ mode: "bing-daily", bingIndex: 8 }).success).toBe(false);
    expect(wallpaperConfigSchema.safeParse({ mode: "bing-daily", bingIndex: -1 }).success).toBe(false);
    expect(wallpaperConfigSchema.safeParse({ mode: "bing-daily", bingIndex: 1.5 }).success).toBe(false);
  });

  it("rejects refreshEveryHours out of range", () => {
    expect(wallpaperConfigSchema.safeParse({ mode: "bing-daily", refreshEveryHours: 0 }).success).toBe(false);
    expect(wallpaperConfigSchema.safeParse({ mode: "bing-daily", refreshEveryHours: 200 }).success).toBe(false);
  });

  it("accepts api-url with https apiUrl", () => {
    expect(
      wallpaperConfigSchema.safeParse({
        mode: "api-url",
        apiUrl: "https://api.example.com/wp.json",
      }).success,
    ).toBe(true);
  });

  it("rejects api-url without apiUrl", () => {
    expect(wallpaperConfigSchema.safeParse({ mode: "api-url" }).success).toBe(false);
  });

  it("rejects api-url with non-https apiUrl", () => {
    expect(
      wallpaperConfigSchema.safeParse({
        mode: "api-url",
        apiUrl: "http://api.example.com/wp",
      }).success,
    ).toBe(false);
  });
});

describe("normalizeWallpaper", () => {
  it("returns mode none for null/undefined", () => {
    expect(normalizeWallpaper(null)).toEqual({ mode: "none" });
    expect(normalizeWallpaper(undefined)).toEqual({ mode: "none" });
  });

  it("converts legacy https string to image-url config", () => {
    const result = normalizeWallpaper("https://cdn.example.com/bg.jpg");
    expect(result).toEqual({
      mode: "image-url",
      imageUrl: "https://cdn.example.com/bg.jpg",
      dim: 0.35,
      ambient: true,
    });
  });

  it("converts legacy non-https string to mode none", () => {
    expect(normalizeWallpaper("http://x.com/a.png")).toEqual({ mode: "none" });
    expect(normalizeWallpaper("bg.png")).toEqual({ mode: "none" });
    expect(normalizeWallpaper("")).toEqual({ mode: "none" });
  });

  it("passes through valid config objects", () => {
    const config = { mode: "solid" as const, color: "#0a0c10" };
    expect(normalizeWallpaper(config)).toEqual(config);
  });

  it("passes through bing-daily and api-url configs", () => {
    expect(normalizeWallpaper({ mode: "bing-daily" })).toEqual({ mode: "bing-daily" });
    const api = { mode: "api-url" as const, apiUrl: "https://api.example.com/w" };
    expect(normalizeWallpaper(api)).toEqual(api);
  });

  it("returns mode none for invalid objects", () => {
    expect(normalizeWallpaper({ mode: "invalid" })).toEqual({ mode: "none" });
    expect(normalizeWallpaper({ mode: "solid" })).toEqual({ mode: "none" });
    expect(normalizeWallpaper(42)).toEqual({ mode: "none" });
    expect(normalizeWallpaper([])).toEqual({ mode: "none" });
  });
});
