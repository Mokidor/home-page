/**
 * Theme token types and Aperture defaults (design.md §6.3).
 * Keys omit the `--hp-` prefix (e.g. `accent`, not `--hp-accent`).
 * Requirements: 24.7, 25.1, 25.2, 25.3
 */

/** Known token keys matching HP_VAR (without `--hp-` prefix). */
export type ThemeTokenKey =
  | "bg"
  | "surface"
  | "surfaceHi"
  | "elevated"
  | "text"
  | "muted"
  | "accent"
  | "radius"
  | "blur"
  | "ease";

/** Full token map used by the theme engine (`settings.theme_tokens` shape). */
export type ThemeTokens = Record<ThemeTokenKey, string>;

/** Loose token map (settings may carry partial / extra keys). */
export type ThemeTokenMap = Record<string, string>;

export type ColorVariant = "dark" | "light";

/** Shared easing curve for the whole product (design.md §6.2). */
export const HP_EASE = "cubic-bezier(0.16, 1, 0.3, 1)" as const;

/** Aperture dark variant — default (iOS 26 Liquid Glass). */
export const APERTURE_DARK_TOKENS: ThemeTokens = {
  bg: "#0a0a0f",
  surface: "rgba(255,255,255,0.06)",
  surfaceHi: "rgba(255,255,255,0.12)",
  elevated: "rgba(30,32,40,0.85)",
  text: "#f5f5f7",
  muted: "#989da8",
  accent: "#40e8c8",
  radius: "20px",
  blur: "24px",
  ease: HP_EASE,
};

/**
 * Aperture light variant.
 * design.md §6.3 / R25.3: opaque white card surface with a 1px hairline
 * REPLACING the blur — `blur` is 0px on purpose in this variant.
 */
export const APERTURE_LIGHT_TOKENS: ThemeTokens = {
  bg: "#f2f2f7",
  surface: "#ffffff",
  surfaceHi: "rgba(0,0,0,0.04)",
  elevated: "#eef1f4",
  text: "#1c1c1e",
  muted: "#636366",
  accent: "#0b9e86",
  radius: "20px",
  blur: "0px",
  ease: HP_EASE,
};

/** Signal dark variant — Warm Amber Liquid Glass. */
export const SIGNAL_DARK_TOKENS: ThemeTokens = {
  bg: "#080810",
  surface: "rgba(255,255,255,0.05)",
  surfaceHi: "rgba(255,255,255,0.1)",
  elevated: "rgba(24,26,38,0.88)",
  text: "#f0ece4",
  muted: "#8a8698",
  accent: "#f0a030",
  radius: "16px",
  blur: "20px",
  ease: HP_EASE,
};

/**
 * Signal light variant — Warm Amber Liquid Glass.
 * Surface opacity and muted ink are tuned so muted text keeps ≥4.6:1 (R25.7).
 */
export const SIGNAL_LIGHT_TOKENS: ThemeTokens = {
  bg: "#f5f0e8",
  surface: "rgba(255,255,255,0.82)",
  surfaceHi: "rgba(255,255,255,0.95)",
  elevated: "rgba(255,252,245,0.92)",
  text: "#2a2520",
  muted: "#736b61",
  accent: "#c07818",
  radius: "16px",
  blur: "20px",
  ease: HP_EASE,
};

/** Ledger dark variant — Cool Slate Precision Glass. */
export const LEDGER_DARK_TOKENS: ThemeTokens = {
  bg: "#0c0e14",
  surface: "rgba(255,255,255,0.04)",
  surfaceHi: "rgba(255,255,255,0.08)",
  elevated: "rgba(18,22,32,0.9)",
  text: "#e8ecf4",
  muted: "#7c8494",
  accent: "#4c9eff",
  radius: "12px",
  blur: "16px",
  ease: HP_EASE,
};

/**
 * Ledger light variant — Cool Slate Precision Glass.
 * Muted ink tuned for ≥4.6:1 contrast on light surface (R25.7).
 */
export const LEDGER_LIGHT_TOKENS: ThemeTokens = {
  bg: "#f0f2f6",
  surface: "rgba(255,255,255,0.72)",
  surfaceHi: "rgba(255,255,255,0.88)",
  elevated: "rgba(255,255,255,0.92)",
  text: "#1a1e28",
  muted: "#5c6474",
  accent: "#2470cc",
  radius: "12px",
  blur: "16px",
  ease: HP_EASE,
};

/** Product default tokens: Aperture dark. */
export const DEFAULT_THEME_TOKENS: ThemeTokens = APERTURE_DARK_TOKENS;

/** Tokens for a given Aperture color variant. */
export function apertureTokensFor(variant: ColorVariant): ThemeTokens {
  return variant === "light" ? APERTURE_LIGHT_TOKENS : APERTURE_DARK_TOKENS;
}

/** Tokens for a given Signal color variant. */
export function signalTokensFor(variant: ColorVariant): ThemeTokens {
  return variant === "light" ? SIGNAL_LIGHT_TOKENS : SIGNAL_DARK_TOKENS;
}

/** Tokens for a given Ledger color variant. */
export function ledgerTokensFor(variant: ColorVariant): ThemeTokens {
  return variant === "light" ? LEDGER_LIGHT_TOKENS : LEDGER_DARK_TOKENS;
}
