import { useEffect, useMemo, useState } from "react";
import { normalizeWallpaper, type WallpaperConfig } from "@beacon/shared";

import { useBootstrapQuery } from "../api/queries";
import { applyWallpaper } from "../wallpaper/apply";
import {
  measureImageLuminance,
  polarityForColorWallpaper,
  polarityForImageWallpaper,
  type TextPolarity,
} from "../wallpaper/luminance";
import { DEFAULT_REFRESH_HOURS, resolveWallpaperImageUrl } from "../wallpaper/resolve";

/**
 * Text polarity attribute read by CSS to keep copy legible over the wallpaper
 * regardless of the color scheme (a dark photo under the light scheme used to
 * leave near-black text on a near-black backdrop).
 */
const POLARITY_ATTR = "data-hp-wallpaper-polarity";

function applyPolarity(doc: Document, polarity: TextPolarity | null): void {
  if (polarity === null) {
    doc.documentElement.removeAttribute(POLARITY_ATTR);
    return;
  }
  doc.documentElement.setAttribute(POLARITY_ATTR, polarity);
}

/** Polarity for the local (non-remote) modes, without touching the network. */
function localPolarity(config: WallpaperConfig): TextPolarity | null {
  if (config.mode === "solid") {
    return polarityForColorWallpaper([config.color]);
  }
  if (config.mode === "gradient") {
    return polarityForColorWallpaper([config.color, config.color2]);
  }
  // `none` keeps the scheme's own colors; image modes are resolved async.
  return null;
}

const scenes = ["ridge", "fjord", "sky", "bing"] as const;
type Scene = (typeof scenes)[number] | "site";
const SCENE_KEY = "beacon.scene";
const RETRY_MS = 5 * 60_000;
const LOAD_TIMEOUT_MS = 30_000;

function preloadImage(url: string, signal: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    const img = new Image();
    const fail = () => finish(false);
    const timeout = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    function finish(loaded: boolean) {
      window.clearTimeout(timeout);
      signal.removeEventListener("abort", fail);
      img.onload = img.onerror = null;
      resolve(loaded);
    }
    signal.addEventListener("abort", fail, { once: true });
    img.onload = () => finish(true);
    img.onerror = fail;
    img.src = url;
  });
}

/** Only store the local override. A change to the site's settings takes precedence. */
export function useWallpaperFromBootstrap() {
  const { data } = useBootstrapQuery();
  const raw = data?.settings?.wallpaper;
  const config = useMemo(() => normalizeWallpaper(raw ?? { mode: "beacon" }), [raw]);
  const [choice, setChoice] = useState<string | null>(() => {
    try { return localStorage.getItem(SCENE_KEY); } catch { return null; }
  });
  const options: readonly Scene[] = config.mode === "beacon" ? scenes
    : [...scenes.filter(s => !(s === "bing" && config.mode === "bing-daily")), "site"];
  const scene = options.find(s => choice === `${config.mode}:${s}`) ??
    (config.mode === "beacon" ? "ridge" : "site");
  const move = (direction: number) => {
    const next = options[(options.indexOf(scene) + direction + options.length) % options.length]!;
    const value = `${config.mode}:${next}`;
    setChoice(value);
    try { localStorage.setItem(SCENE_KEY, value); } catch { /* session only */ }
  };

  useEffect(() => {
    const backdrop = document.querySelector<HTMLElement>(".hp-backdrop");
    if (!backdrop) return;
    const chosen: WallpaperConfig = scene === "site" ? config :
      scene === "bing" ? { mode: "bing-daily" } : { mode: "beacon", ambient: config.ambient };
    const controller = new AbortController();
    const { signal } = controller;
    const preload = (url: string) => preloadImage(url, signal);
    let timer: number | undefined;
    let displayedImage = 0;
    const remote = chosen.mode === "bing-daily" || chosen.mode === "api-url";
    const image = remote || chosen.mode === "image-url";
    backdrop.dataset.scene = scene;
    applyWallpaper(document, image ? { mode: "beacon", ambient: chosen.ambient } : chosen);
    applyPolarity(document, image || chosen.mode === "beacon" ? "light-on-dark" : localPolarity(chosen));

    async function refresh() {
      // Keep the last complete scene until the image itself has loaded.
      const url = remote
        ? await resolveWallpaperImageUrl(chosen, { preload, signal })
        : chosen.imageUrl;
      if (signal.aborted) return;
      if (remote) {
        const period = (chosen.refreshEveryHours ?? DEFAULT_REFRESH_HOURS) * 3_600_000;
        timer = window.setTimeout(refresh, url ? period : RETRY_MS);
      }
      if (!url) return;
      if (!remote && !(await preload(url))) return;
      if (signal.aborted) return;
      const version = ++displayedImage;
      const dim = chosen.dim ?? 0.35;
      applyWallpaper(document, { mode: "image-url", imageUrl: url, dim, ambient: chosen.ambient });
      // A CORS probe for the previous wallpaper can finish after the next refresh.
      applyPolarity(document, polarityForImageWallpaper(null, dim));
      const lum = await measureImageLuminance(url);
      if (!signal.aborted && displayedImage === version) {
        applyPolarity(document, polarityForImageWallpaper(lum, dim));
      }
    }
    if (image) {
      void refresh();
    } else if (chosen.mode === "beacon") {
      const sceneFile = scene === "fjord" || scene === "sky" ? scene : "ridge";
      void measureImageLuminance(`/scenes/${sceneFile}.webp`).then((lum) => {
        if (!signal.aborted && lum !== null) {
          applyPolarity(document, polarityForImageWallpaper(lum, 0.24));
        }
      });
    }
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [config, scene]);
  return { scene, move, isBing: scene === "bing" || (scene === "site" && config.mode === "bing-daily") };
}

