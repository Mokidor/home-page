/**
 * Setup wizard defaults (R7.6, R7.7).
 */

import type { ThemePresetId } from "@beacon/shared";

import { t } from "../../copy";

/** Preset options shown in SetupWizard (labels for UI). */
export const SETUP_PRESET_OPTIONS: ReadonlyArray<{
  id: ThemePresetId;
  label: string;
}> = [
  { id: "aperture", label: "Aperture" },
  { id: "signal", label: "Signal" },
  { id: "ledger", label: "Ledger" },
] as const;

export const SETUP_DEFAULT_PRESET: ThemePresetId = "aperture";
export const SETUP_DEFAULT_VISITOR_MODE = true;

export const PASSWORD_MIN_LEN = 10;
export const PASSWORD_MAX_LEN = 128;

/** Client-side password length check matching setupRequestSchema bounds. */
export function passwordLengthValid(password: string): boolean {
  const len = password.length;
  return len >= PASSWORD_MIN_LEN && len <= PASSWORD_MAX_LEN;
}

export function passwordLengthError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LEN) {
    return t("setup.passwordMin", { n: PASSWORD_MIN_LEN });
  }
  if (password.length > PASSWORD_MAX_LEN) {
    return t("setup.passwordMax", { n: PASSWORD_MAX_LEN });
  }
  return null;
}
