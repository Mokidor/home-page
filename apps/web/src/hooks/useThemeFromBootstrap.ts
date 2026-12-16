/**
 * Apply Theme_Engine from bootstrap settings (design.md §1.3 / §4.7).
 * Single place that maps settings.preset / color_scheme / theme_tokens / custom_css
 * into the three style nodes.
 */

import { useEffect, useRef } from "react";

import { useBootstrapQuery } from "../api/queries";
import {
  applyColorSchemeAttribute,
  applyThemeState,
  createThemeEngineState,
  getSystemPrefersDark,
  resolveColorVariant,
  subscribePrefersColorScheme,
  type ColorSchemeSetting,
  type ThemeEngineState,
  type ThemePresetId,
} from "../theme/engine";
import {
  apertureTokensFor,
  ledgerTokensFor,
  signalTokensFor,
  type ColorVariant,
  type ThemeTokenMap,
} from "../theme/tokens";
import { isSafeCssModeFromLocation } from "../theme/safe-css";

const PRESET_IDS = new Set<ThemePresetId>(["aperture", "signal", "ledger"]);

function asPresetId(value: unknown): ThemePresetId {
  if (typeof value === "string" && PRESET_IDS.has(value as ThemePresetId)) {
    return value as ThemePresetId;
  }
  return "aperture";
}

function asColorScheme(value: unknown): ColorSchemeSetting {
  if (value === "auto" || value === "dark" || value === "light") return value;
  return "auto";
}

function asTokenMap(value: unknown): ThemeTokenMap | null {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const out: ThemeTokenMap = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function asCustomCss(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function baseTokensFor(
  presetId: ThemePresetId,
  variant: ColorVariant,
): ThemeTokenMap {
  switch (presetId) {
    case "signal":
      return signalTokensFor(variant);
    case "ledger":
      return ledgerTokensFor(variant);
    default:
      return apertureTokensFor(variant);
  }
}

function buildState(
  settings: Record<string, unknown> | undefined,
  variant: ColorVariant,
): ThemeEngineState {
  const presetId = asPresetId(settings?.preset);
  const custom = asTokenMap(settings?.theme_tokens);
  const base = baseTokensFor(presetId, variant);
  const tokens: ThemeTokenMap = { ...base, ...(custom ?? {}) };
  return createThemeEngineState({
    tokens,
    presetId,
    // `?safecss` withholds custom CSS for this page load so a rule that hides
    // or covers the UI cannot lock the operator out of the settings panel.
    // The stored value is untouched — see theme/safe-css.ts.
    customCss: isSafeCssModeFromLocation() ? "" : asCustomCss(settings?.custom_css),
  });
}

/**
 * Side-effect hook: keeps document theme nodes in sync with bootstrap settings
 * and system color-scheme when `color_scheme` is `auto`.
 */
export function useThemeFromBootstrap(): void {
  const { data } = useBootstrapQuery();
  const prevRef = useRef<ThemeEngineState | null>(null);
  const schemeRef = useRef<ColorSchemeSetting>("auto");

  // Keep scheme in a ref so the matchMedia listener always reads latest.
  schemeRef.current = asColorScheme(data?.settings?.color_scheme);

  useEffect(() => {
    if (typeof document === "undefined") return;

    const apply = (systemPrefersDark: boolean) => {
      const scheme = schemeRef.current;
      const variant = resolveColorVariant(scheme, systemPrefersDark);
      applyColorSchemeAttribute(document, variant);
      const next = buildState(
        data?.settings as Record<string, unknown> | undefined,
        variant,
      );
      applyThemeState(document, prevRef.current, next);
      prevRef.current = next;
    };

    apply(getSystemPrefersDark(window.matchMedia("(prefers-color-scheme: dark)")));

    return subscribePrefersColorScheme((prefersDark) => {
      if (schemeRef.current === "auto") {
        apply(prefersDark);
      }
    });
  }, [data?.settings]);
}
