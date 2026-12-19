import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";

import { useUpdateSettingsMutation } from "../api/mutations";
import { useBootstrapQuery } from "../api/queries";
import type { CopyKey } from "../copy";

export const CARD_SCALE_MIN = 0.75;
export const CARD_SCALE_MAX = 1.5;
export const CARD_SCALE_STEP = 0.05;
export const DEFAULT_CARD_SCALE = 1;
export const CARD_SCALE_STORAGE_KEY = "beacon:card-scale";
export const CARD_SCALE_TOKEN_KEY = "card-scale";

export interface CardScaleState {
  cardScale: number;
  setCardScale: (scale: number) => void;
}

export const useCardScaleStore = create<CardScaleState>((set) => ({
  cardScale: DEFAULT_CARD_SCALE,
  setCardScale: (scale) => set({ cardScale: clampCardScale(scale) }),
}));

export const CARD_SCALE_PRESETS: ReadonlyArray<{
  value: number;
  labelKey: CopyKey;
}> = [
  { value: 0.85, labelKey: "cardSize.compact" },
  { value: 1, labelKey: "cardSize.standard" },
  { value: 1.2, labelKey: "cardSize.large" },
  { value: 1.4, labelKey: "cardSize.xl" },
];

/** Clamp and round card scale to 2 decimal places within [0.75, 1.5]. */
export function clampCardScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CARD_SCALE;
  const clamped = Math.min(CARD_SCALE_MAX, Math.max(CARD_SCALE_MIN, value));
  return Math.round(clamped * 100) / 100;
}

/** Parse a stored scale value from theme_tokens or localStorage. */
export function parseCardScale(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return clampCardScale(raw);
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return clampCardScale(parsed);
  }
  return null;
}

function readStoredScale(): number | null {
  if (typeof window === "undefined") return null;
  try {
    return parseCardScale(window.localStorage.getItem(CARD_SCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredScale(scale: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CARD_SCALE_STORAGE_KEY, String(scale));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

/** Apply `--hp-card-scale` directly on the root element for zero-jank resizing. */
export function applyCardScaleToDocument(scale: number): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty(
    "--hp-card-scale",
    String(clampCardScale(scale)),
  );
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
 * Root sync hook (mounted in App): hydrates card scale from bootstrap
 * theme_tokens or localStorage and keeps `--hp-card-scale` applied on `:root`.
 */
export function useCardScaleSync(): void {
  const { data } = useBootstrapQuery();
  const cardScale = useCardScaleStore((s) => s.cardScale);
  const setCardScale = useCardScaleStore((s) => s.setCardScale);
  const hydratedRef = useRef(false);

  // Hydrate once from localStorage immediately on mount so guests see no jump.
  useEffect(() => {
    const local = readStoredScale();
    if (local !== null) {
      setCardScale(local);
      applyCardScaleToDocument(local);
    }
  }, [setCardScale]);

  // Sync from server theme_tokens when bootstrap resolves (unless user already moved locally).
  useEffect(() => {
    const settings = data?.settings as Record<string, unknown> | undefined;
    if (!settings) return;
    const tokens = readServerTokenMap(settings);
    const fromServer = parseCardScale(tokens[CARD_SCALE_TOKEN_KEY]);
    if (fromServer !== null && !hydratedRef.current) {
      hydratedRef.current = true;
      const local = readStoredScale();
      const chosen = local ?? fromServer;
      setCardScale(chosen);
      applyCardScaleToDocument(chosen);
    }
  }, [data?.settings, setCardScale]);

  // Mirror every live store change to CSS immediately.
  useEffect(() => {
    applyCardScaleToDocument(cardScale);
  }, [cardScale]);
}

/**
 * Interactive card-size controller shared by the footer quick control and
 * SettingsPanel. Updates immediately for everyone (including guests) and
 * debounces backend persistence via `theme_tokens["card-scale"]` for admins.
 */
export function useCardScaleController() {
  const { data } = useBootstrapQuery();
  const scale = useCardScaleStore((s) => s.cardScale);
  const setCardScale = useCardScaleStore((s) => s.setCardScale);
  const updateSettings = useUpdateSettingsMutation();
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const authenticated = data?.authenticated === true;

  useEffect(() => {
    return () => {
      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
      }
    };
  }, []);

  const setScale = useCallback(
    (nextRaw: number, immediatePersist = false) => {
      const next = clampCardScale(nextRaw);
      setCardScale(next);
      applyCardScaleToDocument(next);
      writeStoredScale(next);

      if (!authenticated) return;
      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }

      const commit = () => {
        const currentTokens = readServerTokenMap(
          data?.settings as Record<string, unknown> | undefined,
        );
        updateSettings.mutate({
          theme_tokens: {
            ...currentTokens,
            [CARD_SCALE_TOKEN_KEY]: String(next),
          },
        });
      };

      if (immediatePersist) {
        commit();
      } else {
        persistTimerRef.current = setTimeout(() => {
          persistTimerRef.current = null;
          commit();
        }, 350);
      }
    },
    [authenticated, data?.settings, setCardScale, updateSettings],
  );

  const resetScale = useCallback(() => {
    setScale(DEFAULT_CARD_SCALE, true);
  }, [setScale]);

  return {
    scale,
    percent: Math.round(scale * 100),
    setScale,
    resetScale,
    isPending: updateSettings.isPending,
  };
}
