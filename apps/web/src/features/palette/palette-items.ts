/**
 * Command palette item construction (design v3 §F — pure, testable).
 *
 * The palette aggregates the v3 quick actions: page switch, dark/light, theme
 * preset, locale, search engine, wallpaper quick modes, and fuzzy link search.
 * Guest gating happens HERE: settings-writing commands (preset / wallpaper)
 * are admin-only; locale + engine selection are client-local and guest-safe.
 */

import type { Engine, Link, Page, ThemePresetId } from "@beacon/shared";

import type { Locale, TFunction } from "../../copy";

export type PaletteSection = "commands" | "links";

export interface PaletteItem {
  id: string;
  section: PaletteSection;
  label: string;
  /** Extra searchable strings (slug / url / bang …). */
  keywords: readonly string[];
  run: () => void;
}

export interface PaletteDeps {
  t: TFunction;
  authenticated: boolean;
  pages: readonly Page[];
  links: readonly Link[];
  engines: readonly Engine[];
  /** Effective color variant right now (decides the toggle label). */
  variant: "dark" | "light";
  /** Locale the toggle would switch TO (decides the label endonym). */
  nextLocale: Locale;
  navigateToPage: (slug: string) => void;
  toggleTheme: () => void;
  toggleLocale: () => void;
  setPreset: (id: ThemePresetId) => void;
  setWallpaperMode: (mode: "bing-daily" | "none") => void;
  selectEngine: (id: number) => void;
  openUrl: (url: string) => void;
}

const PRESET_LABELS: Record<ThemePresetId, string> = {
  aperture: "Aperture",
  signal: "Signal",
  ledger: "Ledger",
};

const LOCALE_ENDONYMS: Record<Locale, string> = {
  "zh-CN": "中文",
  en: "English",
};

/** All searchable texts for an item (label first, then keywords). */
export function paletteItemTexts(item: PaletteItem): readonly string[] {
  return [item.label, ...item.keywords];
}

export function buildPaletteItems(deps: PaletteDeps): PaletteItem[] {
  const { t } = deps;
  const items: PaletteItem[] = [];

  // Pages (everyone)
  for (const page of [...deps.pages].sort((a, b) => a.position - b.position)) {
    items.push({
      id: `page:${page.slug}`,
      section: "commands",
      label: t("palette.goPage", { name: page.name }),
      keywords: [page.name, page.slug],
      run: () => deps.navigateToPage(page.slug),
    });
  }

  // Dark/light toggle (admin — persisting; guests have no writable scheme)
  if (deps.authenticated) {
    items.push({
      id: "theme:toggle",
      section: "commands",
      label: deps.variant === "dark" ? t("theme.toLight") : t("theme.toDark"),
      keywords: ["theme", "dark", "light"],
      run: deps.toggleTheme,
    });

    for (const preset of ["aperture", "signal", "ledger"] as ThemePresetId[]) {
      items.push({
        id: `preset:${preset}`,
        section: "commands",
        label: t("palette.setPreset", { name: PRESET_LABELS[preset] }),
        keywords: [preset, "preset", "theme"],
        run: () => deps.setPreset(preset),
      });
    }

    items.push({
      id: "wallpaper:bing-daily",
      section: "commands",
      label: t("palette.wallpaperBing"),
      keywords: ["wallpaper", "bing", "壁纸"],
      run: () => deps.setWallpaperMode("bing-daily"),
    });
    items.push({
      id: "wallpaper:none",
      section: "commands",
      label: t("palette.wallpaperNone"),
      keywords: ["wallpaper", "none", "壁纸"],
      run: () => deps.setWallpaperMode("none"),
    });
  }

  // Locale toggle (everyone; guests switch client-side only)
  items.push({
    id: "locale:toggle",
    section: "commands",
    label: t("palette.setLocale", { name: LOCALE_ENDONYMS[deps.nextLocale] }),
    keywords: ["language", "locale", "语言"],
    run: deps.toggleLocale,
  });

  // Engines (everyone — client-local selection)
  for (const engine of [...deps.engines].sort(
    (a, b) => a.position - b.position,
  )) {
    items.push({
      id: `engine:${engine.id}`,
      section: "commands",
      label: t("palette.setEngine", { name: engine.name }),
      keywords: engine.bang ? [engine.name, engine.bang] : [engine.name],
      run: () => deps.selectEngine(engine.id),
    });
  }

  // Links (everyone) — fuzzy target
  for (const link of deps.links) {
    items.push({
      id: `link:${link.id}`,
      section: "links",
      label: t("palette.openLink", { title: link.title }),
      keywords: link.description
        ? [link.title, link.url, link.description]
        : [link.title, link.url],
      run: () => deps.openUrl(link.url),
    });
  }

  return items;
}
