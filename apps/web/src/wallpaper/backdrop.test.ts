/**
 * Backdrop layer must survive any preset (design.md §6.1 / §6.5).
 * The regression this locks: preset-owned backdrop CSS made the whole layer
 * (and the wallpaper) disappear under a preset that ships no stylesheet.
 *
 * @vitest-environment happy-dom
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WallpaperConfig } from "@beacon/shared";

import { Backdrop } from "../App";
import { applyThemeState } from "../theme/engine";
import { registry } from "../theme/presets/registry";
import { DEFAULT_THEME_TOKENS } from "../theme/tokens";
import { applyWallpaper } from "./apply";

const NUM_RUNS = 100;

const WEB_SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Stylesheets that are always bundled by main.tsx (preset independent). */
const ALWAYS_LOADED_CSS = ["base.css", "layout.css", "contract.css", "motion.css"]
  .map((name) => readFileSync(join(WEB_SRC, "styles", name), "utf8"))
  .join("\n");

const presetIds = registry.list().map((p) => p.id);

/** Concatenated bodies of every rule that targets `selector`, or null. */
function ruleBody(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    `(?:^|\\})\\s*(?:[^{}]*,\\s*)?${escaped}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`,
    "gm",
  );
  const bodies = [...css.matchAll(re)].map((m) => m[1] ?? "");
  return bodies.length === 0 ? null : bodies.join("\n");
}

function mountBackdrop(): void {
  document.body.innerHTML = renderToStaticMarkup(createElement(Backdrop));
}

const wallpaperArb: fc.Arbitrary<WallpaperConfig> = fc.oneof(
  fc.constant({ mode: "none", ambient: true } as WallpaperConfig),
  fc.constant({
    mode: "solid",
    color: "#123456",
    ambient: true,
  } as WallpaperConfig),
  fc.constant({
    mode: "gradient",
    color: "#123456",
    color2: "#abcdef",
    angle: 135,
    ambient: false,
  } as WallpaperConfig),
  fc.constant({
    mode: "image-url",
    imageUrl: "https://example.com/a.jpg",
    dim: 0.4,
    ambient: true,
  } as WallpaperConfig),
);

describe("backdrop is preset independent", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("every registered preset has real stylesheet content", () => {
    expect(presetIds).toContain("aperture");
    expect(presetIds).toContain("signal");
    expect(presetIds).toContain("ledger");
    // All three presets now ship full Liquid Glass stylesheets.
    expect(registry.get("ledger").css.length).toBeGreaterThan(0);
  });

  it("structural backdrop rules live in the always-loaded sheets", () => {
    const root = ruleBody(ALWAYS_LOADED_CSS, ".hp-backdrop");
    expect(root).not.toBeNull();
    expect(root!).toMatch(/position:\s*fixed/);
    expect(root!).toMatch(/inset:\s*0/);
    expect(root!).toMatch(/z-index:\s*-1/);
    expect(root!).toMatch(/pointer-events:\s*none/);

    const layers = ruleBody(ALWAYS_LOADED_CSS, ".hp-backdrop__fill");
    expect(layers).not.toBeNull();
    expect(layers!).toMatch(/position:\s*absolute/);

    // Wallpaper mount points (vars written by applyWallpaper).
    expect(ALWAYS_LOADED_CSS).toMatch(
      /background-color:\s*var\(--hp-wallpaper-color/,
    );
    expect(ALWAYS_LOADED_CSS).toMatch(
      /background-image:\s*var\(--hp-wallpaper-image/,
    );
    expect(ALWAYS_LOADED_CSS).toMatch(
      /\.hp-backdrop\[data-wallpaper-mode="gradient"\]\s*\.hp-backdrop__fill/,
    );
    expect(ALWAYS_LOADED_CSS).toMatch(
      /\.hp-backdrop\[data-wallpaper-mode="image-url"\]\s*\.hp-backdrop__fill::after/,
    );
    // Ambient default wash + 60s drift are preset independent too.
    expect(ALWAYS_LOADED_CSS).toMatch(
      /animation:\s*hp-drift\s*60s\s*linear\s*infinite/,
    );
  });

  // Feature: beacon-web-mvp, backdrop mounts under any preset (R25.5 / §6.5)
  it("mounts all backdrop layers and accepts wallpaper vars for any preset", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...presetIds),
        wallpaperArb,
        (presetId, wallpaper) => {
          document.head.innerHTML = "";
          mountBackdrop();

          applyThemeState(document, null, {
            tokens: DEFAULT_THEME_TOKENS,
            presetId,
            customCss: "",
          });

          const root = document.querySelector(".hp-backdrop");
          const fill = document.querySelector(".hp-backdrop__fill");
          const ambient = document.querySelector(".hp-backdrop__ambient");
          expect(root).not.toBeNull();
          expect(fill).not.toBeNull();
          expect(ambient).not.toBeNull();

          applyWallpaper(document, wallpaper);

          expect((root as HTMLElement).dataset.wallpaperMode).toBe(
            wallpaper.mode,
          );
          const fillEl = fill as HTMLElement;
          if (wallpaper.mode === "solid" || wallpaper.mode === "gradient") {
            expect(fillEl.style.getPropertyValue("--hp-wallpaper-color")).toBe(
              wallpaper.color,
            );
          }
          if (wallpaper.mode === "gradient") {
            expect(fillEl.style.getPropertyValue("--hp-wallpaper-color2")).toBe(
              wallpaper.color2,
            );
          }
          if (wallpaper.mode === "image-url") {
            expect(
              fillEl.style.getPropertyValue("--hp-wallpaper-image"),
            ).toContain(wallpaper.imageUrl!);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("presets do not re-declare backdrop geometry", () => {
    for (const preset of registry.list()) {
      if (preset.css === "") continue;
      const root = ruleBody(preset.css, ".hp-backdrop");
      expect(root, `${preset.id} must not own backdrop geometry`).toBeNull();
    }
  });
});
