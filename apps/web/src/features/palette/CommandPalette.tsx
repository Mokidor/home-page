/**
 * Command palette — Ctrl/Cmd+K quick actions + fuzzy link search (design v3 §F).
 *
 * Lazily mounted from AppChrome; owns its own Esc/arrow/Enter handling while
 * open. Items come from the pure builder in palette-items.ts; matching from
 * lib/fuzzy.ts. Settings-writing commands are admin-gated in the builder.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useNavigate } from "react-router-dom";
import type { Engine, Link, Page } from "@beacon/shared";

import { useUpdateSettingsMutation } from "../../api/mutations";
import { useBootstrapQuery } from "../../api/queries";
import { useT } from "../../copy";
import { nextLocale, useLocaleToggle } from "../../hooks/useLocaleToggle";
import { useThemeToggle } from "../../hooks/useThemeToggle";
import { useUiStore } from "../../hooks/useUiStore";
import { fuzzyFilter } from "../../lib/fuzzy";
import {
  writeStoredEngineId,
} from "../search/engine-storage";
import {
  buildPaletteItems,
  paletteItemTexts,
  type PaletteItem,
} from "./palette-items";
import "./palette.css";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  /** Test overrides (SSR tests run without bootstrap data). */
  pages?: readonly Page[];
  links?: readonly Link[];
  engines?: readonly Engine[];
  authenticated?: boolean;
}

export function CommandPalette({
  open,
  onClose,
  pages: pagesProp,
  links: linksProp,
  engines: enginesProp,
  authenticated: authenticatedProp,
}: CommandPaletteProps) {
  const t = useT();
  const navigate = useNavigate();
  const { data } = useBootstrapQuery();
  const locale = useUiStore((s) => s.locale);
  const setSelectedEngineId = useUiStore((s) => s.setSelectedEngineId);
  const { variant, toggle: toggleTheme } = useThemeToggle();
  const toggleLocale = useLocaleToggle();
  const updateSettings = useUpdateSettingsMutation();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const authenticated = authenticatedProp ?? data?.authenticated === true;
  const pages = pagesProp ?? data?.pages ?? [];
  const links = linksProp ?? data?.links ?? [];
  const engines = enginesProp ?? data?.engines ?? [];

  const items = useMemo(
    () =>
      buildPaletteItems({
        t,
        authenticated,
        pages,
        links,
        engines,
        variant,
        nextLocale: nextLocale(locale),
        navigateToPage: (slug) => navigate(`/p/${slug}`),
        toggleTheme,
        toggleLocale,
        setPreset: (id) => updateSettings.mutate({ preset: id }),
        setWallpaperMode: (mode) =>
          updateSettings.mutate({ wallpaper: { mode } }),
        selectEngine: (id) => {
          setSelectedEngineId(id);
          writeStoredEngineId(id);
        },
        openUrl: (url) => window.location.assign(url),
      }),
    // eslint-style exhaustive deps are intentional here; builders are cheap.
    [
      t,
      authenticated,
      pages,
      links,
      engines,
      variant,
      locale,
      navigate,
      toggleTheme,
      toggleLocale,
      updateSettings,
      setSelectedEngineId,
    ],
  );

  const filtered = useMemo(
    () => fuzzyFilter(query, items, paletteItemTexts),
    [query, items],
  );

  // Reset state on every open; focus the input after mount.
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  // Clamp active index when the filtered list shrinks.
  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const runItem = useCallback(
    (item: PaletteItem) => {
      item.run();
      onClose();
    },
    [onClose],
  );

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" || e.key === "Esc") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const item = filtered[activeIndex];
      if (item) runItem(item);
    }
  };

  if (!open) return null;

  const activeId = filtered[activeIndex]
    ? `hp-palette-item-${filtered[activeIndex].id}`
    : undefined;

  return (
    <div
      className="hp-dialog-backdrop hp-palette-backdrop"
      role="presentation"
      data-palette-open="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="hp-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.aria")}
      >
        <input
          ref={inputRef}
          className="hp-input hp-palette-input"
          type="text"
          value={query}
          placeholder={t("palette.placeholder")}
          aria-label={t("palette.aria")}
          role="combobox"
          aria-expanded="true"
          aria-controls="hp-palette-list"
          aria-activedescendant={activeId}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul
          id="hp-palette-list"
          className="hp-palette-list"
          role="listbox"
          aria-label={t("palette.aria")}
        >
          {filtered.length === 0 ? (
            <li className="hp-palette-empty" role="presentation">
              {t("palette.empty")}
            </li>
          ) : (
            filtered.map((item, index) => (
              <li
                key={item.id}
                id={`hp-palette-item-${item.id}`}
                className="hp-palette-item"
                role="option"
                aria-selected={index === activeIndex}
                data-active={index === activeIndex ? "true" : undefined}
                data-section={item.section}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(e) => {
                  // mousedown (not click) so backdrop mousedown-close cannot
                  // race the selection.
                  e.preventDefault();
                  runItem(item);
                }}
              >
                {item.label}
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}

export default CommandPalette;
