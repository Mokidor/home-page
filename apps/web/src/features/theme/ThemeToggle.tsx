/**
 * Top-bar one-click dark/light toggle (design v3 §D).
 *
 * Admin-only (guests cannot persist settings), rendered beside the settings
 * gear in the shell chrome. Reuses the `.bs-settings-entry` glass button style.
 * The flip is instant + persisted via `useThemeToggle` (optimistic settings
 * mutation re-applies the theme engine synchronously).
 */

import { Moon, Sun } from "lucide-react";

import { useT } from "../../copy";
import {
  useThemeToggle,
  type ThemeToggleOverrides,
} from "../../hooks/useThemeToggle";
import "../settings/settings-panel.css";

export type ThemeToggleProps = ThemeToggleOverrides;

export function ThemeToggle(props: ThemeToggleProps) {
  const { authenticated, variant, isPending, toggle } = useThemeToggle(props);
  const t = useT();

  // Guests get no persistable control (client-only override is a later round).
  if (!authenticated) return null;

  const goingToLight = variant === "dark";
  const Icon = goingToLight ? Sun : Moon;
  const label = goingToLight ? t("theme.toLight") : t("theme.toDark");

  return (
    <button
      type="button"
      className="bs-settings-entry bs-theme-toggle"
      aria-label={label}
      title={label}
      data-theme-toggle="true"
      data-variant={variant}
      disabled={isPending}
      onClick={toggle}
    >
      <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
}

export default ThemeToggle;
