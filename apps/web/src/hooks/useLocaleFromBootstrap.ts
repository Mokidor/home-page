/**
 * Hydrate the UI store locale from bootstrap settings.locale (design §B).
 *
 * Mirrors useThemeFromBootstrap: the server value is the source of truth. A
 * language switch persists via putSetting({ locale }) (optimistic), which
 * updates the bootstrap cache and re-affirms the store here. Missing/invalid
 * values fall back to the default locale.
 */

import { useEffect } from "react";

import { useBootstrapQuery } from "../api/queries";
import { DEFAULT_LOCALE, isLocale } from "../copy";
import { useUiStore } from "./useUiStore";

export function useLocaleFromBootstrap(): void {
  const { data } = useBootstrapQuery();
  const setLocale = useUiStore((s) => s.setLocale);
  const rawLocale = data?.settings?.locale;

  useEffect(() => {
    setLocale(isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE);
  }, [rawLocale, setLocale]);
}
