/**
 * Copy map entry point (design doc §B).
 *
 * Runtime locale lookup over per-locale dictionaries with the same key set.
 * - `translate(locale, key, params?)` — pure lookup (used by tests + `t`/`useT`).
 * - `t(key, params?, locale?)` — non-reactive helper for non-React callers
 *   (format-time, login-errors, …). Locale defaults to the current UI store
 *   value, so it follows a language switch on the next render.
 * - `useT()` — React hook that subscribes to the store locale and re-renders
 *   components when the language changes.
 *
 * Not a full i18n framework (design KD-2): adding a locale is another dictionary
 * with the same keys plus an entry in `dictionaries`.
 */

import { useCallback } from "react";

import { useUiStore } from "../hooks/useUiStore";
import { en } from "./en";
import { zhCN, type CopyKey } from "./zh-CN";

export { zhCN, en };
export type { CopyKey };

/** Supported UI locales. */
export type Locale = "zh-CN" | "en";

export const LOCALES: readonly Locale[] = ["zh-CN", "en"];
export const DEFAULT_LOCALE: Locale = "zh-CN";

const dictionaries: Record<Locale, Record<CopyKey, string>> = {
  "zh-CN": zhCN,
  en,
};

/** Narrow an unknown value (e.g. bootstrap settings.locale) to a Locale. */
export function isLocale(value: unknown): value is Locale {
  return value === "zh-CN" || value === "en";
}

/** Replace `{param}` placeholders with stringified values. */
function interpolate(
  text: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return text;
  let out = text;
  for (const [k, v] of Object.entries(params)) {
    out = out.replace(`{${k}}`, String(v));
  }
  return out;
}

/**
 * Pure lookup for an explicit locale. Falls back to the default locale's string
 * (then the key itself) if a locale somehow lacks the key.
 */
export function translate(
  locale: Locale,
  key: CopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE];
  const text = dict[key] ?? dictionaries[DEFAULT_LOCALE][key] ?? key;
  return interpolate(text, params);
}

/**
 * Look up a copy string. Non-reactive: reads the current store locale unless an
 * explicit locale is passed. Prefer `useT()` inside React components so they
 * re-render on a language switch.
 */
export function t(
  key: CopyKey,
  params?: Record<string, string | number>,
  locale: Locale = useUiStore.getState().locale,
): string {
  return translate(locale, key, params);
}

export type TFunction = (
  key: CopyKey,
  params?: Record<string, string | number>,
) => string;

/**
 * React hook: returns a `t` bound to the current store locale. Components using
 * it re-render when `setLocale` runs.
 */
export function useT(): TFunction {
  const locale = useUiStore((s) => s.locale);
  return useCallback(
    (key: CopyKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  );
}

export default zhCN;
