import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Image, Maximize, Minimize, Command } from "lucide-react";
import {
  BrowserRouter,
  Route,
  Routes,
  useNavigate,
  useParams,
} from "react-router-dom";

import { useBootstrapQuery } from "./api/queries";
import { SettingsEntry } from "./features/settings/SettingsEntry";
import { CardShowcaseToggle, CardSizeControl } from "./features/cards/CardSizeControl";
import { ThemeToggle } from "./features/theme/ThemeToggle";
import { WeatherWidget } from "./features/weather/WeatherWidget";
import { useT } from "./copy";
import { lucideIconProps } from "./lib/lucide";
import { useCardScaleSync } from "./hooks/useCardScale";
import { useShowcaseEnabledSync } from "./hooks/useShowcaseEnabled";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useLocaleFromBootstrap } from "./hooks/useLocaleFromBootstrap";
import { useLocaleToggle } from "./hooks/useLocaleToggle";
import { useThemeFromBootstrap } from "./hooks/useThemeFromBootstrap";
import { useThemeToggle } from "./hooks/useThemeToggle";
import { useWallpaperFromBootstrap } from "./hooks/useWallpaperFromBootstrap";
import { useUiStore } from "./hooks/useUiStore";
import { NotFoundRedirect } from "./routes/NotFoundRedirect";
import { PageRoute } from "./routes/PageRoute";
import { SetupRoute } from "./routes/SetupRoute";

const CommandPalette = lazy(() =>
  import("./features/palette/CommandPalette").then((m) => ({
    default: m.CommandPalette,
  })),
);

/**
 * Shell-level chrome: settings entry + global keyboard shortcuts.
 * Kept thin so feature chunks stay lazy (SettingsPanel on click).
 */
function AppChrome({ wallpaper }: { wallpaper: ReturnType<typeof useWallpaperFromBootstrap> }) {
  const { data } = useBootstrapQuery();
  const navigate = useNavigate();
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const storeSlug = useUiStore((s) => s.activePageSlug);

  const pageSlugs = useMemo(
    () =>
      (data?.pages ?? [])
        .slice()
        .sort((a, b) => a.position - b.position)
        .map((p) => p.slug),
    [data?.pages],
  );

  const currentSlug =
    (routeSlug && pageSlugs.includes(routeSlug) ? routeSlug : null) ??
    storeSlug ??
    pageSlugs[0] ??
    null;

  // Shared with the top-bar ThemeToggle button; self-guards for guests.
  const { toggle: toggleTheme } = useThemeToggle();
  // `L` locale flip (guests: client-side only) + Ctrl/Cmd+K palette (v3 §F).
  const toggleLocale = useLocaleToggle();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [focus, setFocus] = useState(false);
  const t = useT();
  const FocusIcon = focus ? Minimize : Maximize;
  const focusLabel = t(focus ? "home.exitFocus" : "home.focus");
  useEffect(() => {
    if (!focus) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setFocus(false); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus]);

  useKeyboardShortcuts({
    enabled: !focus,
    pageSlugs,
    currentSlug,
    onNavigate: (slug) => navigate(`/p/${slug}`),
    onToggleTheme: toggleTheme,
    onToggleLocale: toggleLocale,
    onOpenPalette: () => setPaletteOpen(true),
  });

  return (
    <div className="hp-home" data-focus={focus}>
      <PageRoute actions={
        <>
          <WeatherWidget />
          <ThemeToggle />
          <SettingsEntry />
        </>
      } />
      <footer className="hp-foot">
        <div className="hp-scenes">
          <Image {...lucideIconProps(16)} aria-hidden />
          <span aria-live="polite">{wallpaper.isBing ? t("wallpaper.mode.bing") :
            wallpaper.scene !== "bing" && t(`home.${wallpaper.scene}`)}</span>
          <button aria-label={t("home.prev")} onClick={() => wallpaper.move(-1)}><ChevronLeft {...lucideIconProps(16)} aria-hidden /></button>
          <button aria-label={t("home.next")} onClick={() => wallpaper.move(1)}><ChevronRight {...lucideIconProps(16)} aria-hidden /></button>
        </div>
        <CardShowcaseToggle />
        <CardSizeControl />
        <button className="hp-command" aria-label={t("palette.aria")} onClick={() => setPaletteOpen(true)}>
          <Command {...lucideIconProps(16)} aria-hidden />{t("home.command")}<kbd>Ctrl K</kbd>
        </button>
        <button className="hp-focus" title={focusLabel} aria-label={focusLabel}
          aria-pressed={focus} onClick={() => setFocus(!focus)}>
          <FocusIcon {...lucideIconProps(20)} aria-hidden />
        </button>
      </footer>
      {paletteOpen ? (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

/**
 * Backdrop layers (design.md §6.1 / §6.5).
 * Structure is preset independent: geometry, stacking and the wallpaper mount
 * points come from styles/layout.css, so the layer renders under every preset
 * (including one that ships no CSS at all). Presets only tint it.
 */
export function Backdrop() {
  return (
    <div
      className="hp-backdrop"
      aria-hidden="true"
      data-wallpaper-mode="beacon"
      data-ambient="true"
    >
      <div className="hp-backdrop__fill" />
      <div className="hp-backdrop__ambient" />
      <div className="hp-sky" />
    </div>
  );
}

/**
 * Shell only (design.md §1.3 / §6.4): grid layout + backdrop.
 * Settings entry dynamically loads SettingsPanel; shortcuts are always on.
 */
export function App() {
  // Theme_Engine driven by bootstrap settings (tokens / preset / custom CSS).
  useThemeFromBootstrap();
  // UI language driven by bootstrap settings.locale (design §B).
  useLocaleFromBootstrap();
  // Wallpaper driven by bootstrap settings.wallpaper (normalize + apply).
  const wallpaper = useWallpaperFromBootstrap();
  // Adjustable bookmark card scale (localStorage + bootstrap theme_tokens).
  useCardScaleSync();
  // Hover 360-degree showcase toggle (localStorage + bootstrap theme_tokens).
  useShowcaseEnabledSync();

  return (
    <BrowserRouter>
      <Backdrop />
      <div className="hp-shell">
        <Routes>
          <Route path="/setup" element={<SetupRoute />} />
          <Route path="/p/:slug" element={<AppChrome wallpaper={wallpaper} />} />
          <Route path="*" element={<NotFoundRedirect />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
