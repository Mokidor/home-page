/**
 * Theme engine shared types (design.md §4.7).
 */

export type ThemePresetId = "aperture" | "signal" | "ledger";

export type ThemePresetVariant = "dark" | "light";

export interface ThemePreset {
  id: ThemePresetId;
  label: string;
  variants: ThemePresetVariant[];
  /** Preset stylesheet text; Signal/Ledger are empty placeholders this round. */
  css: string;
}

/**
 * Snapshot applied into the three style nodes.
 * `tokens` keys omit the `--hp-` prefix (e.g. `{ accent: "#3ee0c0" }`).
 */
export interface ThemeEngineState {
  tokens: Record<string, string>;
  presetId: ThemePresetId;
  customCss: string;
}
