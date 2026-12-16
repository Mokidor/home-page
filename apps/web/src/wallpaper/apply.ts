import type { WallpaperConfig } from "@beacon/shared";

/**
 * CSS custom properties managed by the wallpaper system.
 * All cleared before each apply to prevent mode-switch residuals (KD-24).
 */
const WALLPAPER_VARS = [
  "--hp-wallpaper-color",
  "--hp-wallpaper-color2",
  "--hp-wallpaper-angle",
  "--hp-wallpaper-image",
  "--hp-wallpaper-dim",
] as const;

function clearWallpaperVars(fill: HTMLElement) {
  for (const v of WALLPAPER_VARS) fill.style.removeProperty(v);
}

/**
 * Escape a URL string for safe use inside CSS url("...").
 * Input is already validated as https absolute URL by schema.
 */
function cssEscapeForUrl(url: string): string {
  return url
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\a ")
    .replace(/\)/g, "\\)");
}

/**
 * Apply wallpaper configuration to the DOM backdrop element.
 * Pure side-effect function: clears all wallpaper vars first, then writes
 * only the vars relevant to the current mode (KD-24: no residuals).
 */
export function applyWallpaper(doc: Document, config: WallpaperConfig): void {
  const root = doc.querySelector(".hp-backdrop");
  const fill = doc.querySelector(".hp-backdrop__fill");
  if (!(root instanceof HTMLElement) || !(fill instanceof HTMLElement)) return;

  root.dataset.wallpaperMode = config.mode;
  root.dataset.ambient = String(config.ambient ?? true);

  // ALWAYS remove inactive vars first (prevents mode-switch residuals)
  clearWallpaperVars(fill);

  switch (config.mode) {
    case "none":
      break;
    case "solid":
      fill.style.setProperty("--hp-wallpaper-color", config.color!);
      break;
    case "gradient":
      fill.style.setProperty("--hp-wallpaper-color", config.color!);
      fill.style.setProperty("--hp-wallpaper-color2", config.color2!);
      fill.style.setProperty(
        "--hp-wallpaper-angle",
        `${config.angle ?? 135}deg`,
      );
      break;
    case "image-url":
      fill.style.setProperty(
        "--hp-wallpaper-image",
        `url("${cssEscapeForUrl(config.imageUrl!)}")`,
      );
      fill.style.setProperty(
        "--hp-wallpaper-dim",
        String(config.dim ?? 0.35),
      );
      break;
  }
}
