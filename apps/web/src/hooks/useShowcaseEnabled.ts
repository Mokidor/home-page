import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";

import { useUpdateSettingsMutation } from "../api/mutations";
import { useBootstrapQuery } from "../api/queries";
import { useCardShowcaseStore } from "../features/cards/card-showcase-store";

export const DEFAULT_SHOWCASE_ENABLED = true;
export const SHOWCASE_ENABLED_STORAGE_KEY = "beacon:showcase-enabled";
export const SHOWCASE_ENABLED_TOKEN_KEY = "card-showcase";

export interface ShowcaseEnabledState {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export const useShowcaseEnabledStore = create<ShowcaseEnabledState>((set) => ({
  enabled: DEFAULT_SHOWCASE_ENABLED,
  setEnabled: (enabled) => set({ enabled }),
}));

/** Imperative getter for hover handlers and store guards (zero hook overhead). */
export function isShowcaseEnabled(): boolean {
  return useShowcaseEnabledStore.getState().enabled;
}

/** Parse a stored toggle value from theme_tokens or localStorage. */
export function parseShowcaseEnabled(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === "1" || trimmed === "true" || trimmed === "on") return true;
    if (trimmed === "0" || trimmed === "false" || trimmed === "off") return false;
  }
  return null;
}

function readStoredEnabled(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    return parseShowcaseEnabled(
      window.localStorage.getItem(SHOWCASE_ENABLED_STORAGE_KEY),
    );
  } catch {
    return null;
  }
}

function writeStoredEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SHOWCASE_ENABLED_STORAGE_KEY,
      enabled ? "1" : "0",
    );
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function readServerTokenMap(
  settings: Record<string, unknown> | undefined,
): Record<string, string> {
  const raw = settings?.theme_tokens;
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

/**
 * Root sync hook (mounted in App): hydrates hover showcase preference from
 * localStorage / bootstrap theme_tokens and dismisses active showcase if turned off.
 */
export function useShowcaseEnabledSync(): void {
  const { data } = useBootstrapQuery();
  const enabled = useShowcaseEnabledStore((s) => s.enabled);
  const setEnabled = useShowcaseEnabledStore((s) => s.setEnabled);
  const hydratedRef = useRef(false);

  useEffect(() => {
    const local = readStoredEnabled();
    if (local !== null) {
      setEnabled(local);
    }
  }, [setEnabled]);

  useEffect(() => {
    const settings = data?.settings as Record<string, unknown> | undefined;
    if (!settings) return;
    const tokens = readServerTokenMap(settings);
    const fromServer = parseShowcaseEnabled(tokens[SHOWCASE_ENABLED_TOKEN_KEY]);
    if (fromServer !== null && !hydratedRef.current) {
      hydratedRef.current = true;
      const local = readStoredEnabled();
      setEnabled(local ?? fromServer);
    }
  }, [data?.settings, setEnabled]);

  useEffect(() => {
    if (!enabled) {
      useCardShowcaseStore.getState().dismissImmediate();
    }
  }, [enabled]);
}

/**
 * Interactive hover showcase toggle shared by the footer control and SettingsPanel.
 * Updates instantly for guests (localStorage) and persists via theme_tokens for admins.
 */
export function useShowcaseEnabledController() {
  const { data } = useBootstrapQuery();
  const enabled = useShowcaseEnabledStore((s) => s.enabled);
  const setStoreEnabled = useShowcaseEnabledStore((s) => s.setEnabled);
  const updateSettings = useUpdateSettingsMutation();
  const authenticated = data?.authenticated === true;

  const setEnabled = useCallback(
    (next: boolean) => {
      setStoreEnabled(next);
      writeStoredEnabled(next);
      if (!next) {
        useCardShowcaseStore.getState().dismissImmediate();
      }
      if (!authenticated) return;
      const currentTokens = readServerTokenMap(
        data?.settings as Record<string, unknown> | undefined,
      );
      updateSettings.mutate({
        theme_tokens: {
          ...currentTokens,
          [SHOWCASE_ENABLED_TOKEN_KEY]: next ? "1" : "0",
        },
      });
    },
    [authenticated, data?.settings, setStoreEnabled, updateSettings],
  );

  const toggle = useCallback(() => {
    setEnabled(!enabled);
  }, [enabled, setEnabled]);

  return {
    enabled,
    setEnabled,
    toggle,
    isPending: updateSettings.isPending,
  };
}
