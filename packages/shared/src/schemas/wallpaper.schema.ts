import { z } from "zod";

/**
 * Wallpaper image: absolute https only (production).
 * Rejects data:/javascript:/http:/protocol-relative.
 */
export function isHttpsAbsoluteUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

export const wallpaperImageUrlSchema = z
  .string()
  .max(2048)
  .refine(isHttpsAbsoluteUrl, {
    message: "wallpaper imageUrl must be an absolute https URL",
  });

/**
 * CSS color subset aligned with apps/web theme/contrast.parseCssColor:
 * #rgb | #rrggbb | rgb() | rgba() only. No hsl(), no url(), no semicolons.
 */
export const cssColorSubsetSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(
    (s) => {
      const t = s.trim().toLowerCase();
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(t)) return true;
      if (
        /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\)$/.test(
          t,
        )
      )
        return true;
      return false;
    },
    { message: "color must be #rgb/#rrggbb/rgb()/rgba()" },
  );

export const wallpaperModeSchema = z.enum([
  "beacon",
  "none",
  "solid",
  "gradient",
  "image-url",
  "bing-daily",
  "api-url",
]);

export type WallpaperMode = z.infer<typeof wallpaperModeSchema>;

export const wallpaperConfigSchema = z
  .object({
    mode: wallpaperModeSchema,
    color: cssColorSubsetSchema.optional(),
    color2: cssColorSubsetSchema.optional(),
    /** degrees 0-360; apply layer appends "deg" when writing CSS var */
    angle: z.number().min(0).max(360).optional(),
    imageUrl: wallpaperImageUrlSchema.optional(),
    /** Custom wallpaper API endpoint (api-url mode). https only, resolved server-side. */
    apiUrl: wallpaperImageUrlSchema.optional(),
    /** Cache throttle in hours; default applied by consumers (server/client). */
    refreshEveryHours: z.number().int().min(1).max(168).optional(),
    /** Bing past-day index 0..7 (0 = today's image). */
    bingIndex: z.number().int().min(0).max(7).optional(),
    dim: z.number().min(0).max(1).optional(),
    ambient: z.boolean().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.mode === "solid" && !val.color) {
      ctx.addIssue({
        code: "custom",
        message: "solid requires color",
        path: ["color"],
      });
    }
    if (val.mode === "gradient" && (!val.color || !val.color2)) {
      ctx.addIssue({
        code: "custom",
        message: "gradient requires color and color2",
        path: ["color"],
      });
    }
    if (val.mode === "image-url" && !val.imageUrl) {
      ctx.addIssue({
        code: "custom",
        message: "image-url requires imageUrl",
        path: ["imageUrl"],
      });
    }
    if (val.mode === "api-url" && !val.apiUrl) {
      ctx.addIssue({
        code: "custom",
        message: "api-url requires apiUrl",
        path: ["apiUrl"],
      });
    }
    // bing-daily has no required fields.
  });

export type WallpaperConfig = z.infer<typeof wallpaperConfigSchema>;

/**
 * Single normalize entry: used by server GET/bootstrap optional path + web apply.
 * Handles legacy plain-string wallpaper values gracefully.
 */
export function normalizeWallpaper(raw: unknown): WallpaperConfig {
  if (raw == null) return { mode: "none" };
  if (typeof raw === "string") {
    // legacy: plain URL string -> image-url if https, else none
    // Guard: reject excessively long strings (DoS prevention)
    if (raw.length > 2048) return { mode: "none" };
    if (isHttpsAbsoluteUrl(raw)) {
      return { mode: "image-url", imageUrl: raw, dim: 0.35, ambient: true };
    }
    return { mode: "none" };
  }
  const parsed = wallpaperConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : { mode: "none" };
}
