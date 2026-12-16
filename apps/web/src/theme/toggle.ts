/**
 * One-click dark/light toggle logic (design v3 §D).
 *
 * Pure and DOM-free: given the persisted `color_scheme` setting and the current
 * system dark preference, return the explicit variant to switch *to* — always
 * the opposite of the current effective variant. Callers persist the result via
 * `putSetting({ color_scheme })`, which optimistically re-applies the theme.
 *
 * Toggling from `auto` intentionally lands on an explicit `dark`/`light` (the
 * opposite of whatever `auto` currently resolves to), matching a manual switch.
 */

import { resolveColorVariant, type ColorSchemeSetting } from "./engine";
import type { ColorVariant } from "./tokens";

export function nextColorSchemeToggle(
  colorScheme: ColorSchemeSetting,
  systemPrefersDark: boolean,
): ColorVariant {
  const current = resolveColorVariant(colorScheme, systemPrefersDark);
  return current === "dark" ? "light" : "dark";
}
