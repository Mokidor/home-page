/**
 * Shared controller for the one-click dark/light theme toggle (design v3 §D).
 *
 * Backs both the top-bar `ThemeToggle` button and the global `T` shortcut so
 * they stay in sync. Reads the effective variant from bootstrap settings +
 * system preference, and persists a flip via the optimistic settings mutation
 * (`useUpdateSettingsMutation` patches the bootstrap cache, so the theme engine
 * re-applies immediately — instant + persisted).
 *
 * Admin-only: guests cannot write settings, so `toggle()` is a no-op for them.
 * (Guest client-only override is deferred to a later round — design v3 §D P2.)
 */

import { useCallback, useEffect, useState } from "react";

import { useUpdateSettingsMutation } from "../api/mutations";
import { useBootstrapQuery } from "../api/queries";
import {
  resolveColorVariant,
  subscribePrefersColorScheme,
  type ColorSchemeSetting,
} from "../theme/engine";
import { nextColorSchemeToggle } from "../theme/toggle";
import type { ColorVariant } from "../theme/tokens";

function toColorScheme(value: unknown): ColorSchemeSetting {
  return value === "dark" || value === "light" || value === "auto"
    ? value
    : "auto";
}

export interface ThemeToggleOverrides {
  /** Force authenticated (tests). Defaults to bootstrap.authenticated. */
  authenticated?: boolean;
  /** Force color scheme (tests). Defaults to bootstrap settings.color_scheme. */
  colorScheme?: ColorSchemeSetting;
  /** Force system dark preference (tests). Defaults to matchMedia (client). */
  systemPrefersDark?: boolean;
}

export interface ThemeToggleController {
  authenticated: boolean;
  /** Current effective variant (what the page shows right now). */
  variant: ColorVariant;
  /** True while the persist mutation is in flight. */
  isPending: boolean;
  /** Flip to the opposite explicit variant + persist. No-op for guests. */
  toggle: () => void;
}

export function useThemeToggle(
  overrides?: ThemeToggleOverrides,
): ThemeToggleController {
  const { data } = useBootstrapQuery();
  const updateSettings = useUpdateSettingsMutation();

  const sysOverride = overrides?.systemPrefersDark;
  const [sysDark, setSysDark] = useState(sysOverride ?? false);
  useEffect(() => {
    // Test override pins the value; otherwise track the OS preference live so
    // the icon stays correct while scheme is `auto`.
    if (sysOverride !== undefined) return;
    return subscribePrefersColorScheme(setSysDark);
  }, [sysOverride]);

  const authenticated = overrides?.authenticated ?? data?.authenticated === true;
  const scheme =
    overrides?.colorScheme ?? toColorScheme(data?.settings?.color_scheme);
  const systemPrefersDark = sysOverride ?? sysDark;
  const variant = resolveColorVariant(scheme, systemPrefersDark);

  const toggle = useCallback(() => {
    if (!authenticated) return;
    updateSettings.mutate({
      color_scheme: nextColorSchemeToggle(scheme, systemPrefersDark),
    });
  }, [authenticated, scheme, systemPrefersDark, updateSettings]);

  return {
    authenticated,
    variant,
    isPending: updateSettings.isPending,
    toggle,
  };
}
