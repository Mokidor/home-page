/**
 * One-key zh-CN/en locale toggle (design v3 §F keyboard layer).
 *
 * Flips the store locale instantly for everyone; persists via the optimistic
 * settings mutation only for admins (guests cannot write settings, so their
 * flip is session-local — still useful, and consistent with read-only mode).
 */

import { useCallback } from "react";

import { useUpdateSettingsMutation } from "../api/mutations";
import { useBootstrapQuery } from "../api/queries";
import type { Locale } from "../copy";
import { useUiStore } from "./useUiStore";

export function nextLocale(locale: Locale): Locale {
  return locale === "zh-CN" ? "en" : "zh-CN";
}

export function useLocaleToggle(): () => void {
  const { data } = useBootstrapQuery();
  const setLocale = useUiStore((s) => s.setLocale);
  const updateSettings = useUpdateSettingsMutation();

  const authenticated = data?.authenticated === true;

  return useCallback(() => {
    const next = nextLocale(useUiStore.getState().locale);
    setLocale(next); // instant for everyone
    if (authenticated) {
      updateSettings.mutate({ locale: next }); // persist (optimistic)
    }
  }, [authenticated, setLocale, updateSettings]);
}
