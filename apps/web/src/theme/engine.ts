/**
 * Theme three-layer injection engine (design.md §4.7).
 * Style nodes (cascade order): #hp-tokens < #hp-preset < #hp-user.
 * Requirements: 24.1–24.5, 25.6
 */

import { HP_PRESET_ATTR, HP_SCHEME_ATTR, HP_STYLE_NODE_IDS } from "./contract";
import { registry } from "./presets/registry";
import type { ColorVariant } from "./tokens";
import type { ThemeEngineState, ThemePresetId } from "./types";

export type { ThemeEngineState, ThemePreset, ThemePresetId } from "./types";

const NODE_IDS = HP_STYLE_NODE_IDS;

export type ColorSchemeSetting = "auto" | "dark" | "light";

/**
 * Map settings.color_scheme + system preference -> effective variant.
 * When scheme is `auto`, system preference always wins (R25.6 / Property 60).
 */
export function resolveColorVariant(
  colorScheme: ColorSchemeSetting,
  systemPrefersDark: boolean
): ColorVariant {
  if (colorScheme === "auto") {
    return systemPrefersDark ? "dark" : "light";
  }
  return colorScheme;
}

/** Read current `prefers-color-scheme: dark` from a matchMedia-like target. */
export function getSystemPrefersDark(
  media: Pick<MediaQueryList, "matches"> | boolean
): boolean {
  if (typeof media === "boolean") return media;
  return media.matches;
}

/**
 * Subscribe to system color-scheme changes.
 * Returns an unsubscribe function. No-op when matchMedia is unavailable.
 */
export function subscribePrefersColorScheme(
  onChange: (prefersDark: boolean) => void,
  root: Pick<Window, "matchMedia"> | null = typeof window !== "undefined"
    ? window
    : null
): () => void {
  if (!root || typeof root.matchMedia !== "function") {
    return () => {};
  }
  const mql = root.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => onChange(mql.matches);
  handler();
  mql.addEventListener("change", handler);
  return () => mql.removeEventListener("change", handler);
}

/** Write `data-hp-scheme` on the document element for CSS variant selectors. */
export function applyColorSchemeAttribute(
  doc: Document,
  variant: ColorVariant
): void {
  doc.documentElement.setAttribute(HP_SCHEME_ATTR, variant);
}

/**
 * Ensure the three style nodes exist in head, in fixed cascade order.
 * Safe to call repeatedly (idempotent).
 */
export function ensureStyleNodes(doc: Document): void {
  for (const id of [NODE_IDS.tokens, NODE_IDS.preset, NODE_IDS.user]) {
    if (!doc.getElementById(id)) {
      const el = doc.createElement("style");
      el.id = id;
      doc.head.appendChild(el);
    }
  }
}

/**
 * Render a token map as `:root { --hp-<key>: <value>; ... }`.
 * Keys must not include the `--hp-` prefix.
 */
export function tokensToCss(tokens: Record<string, string>): string {
  const decls = Object.entries(tokens)
    .map(([k, v]) => `  --hp-${k}: ${v};`)
    .join("\n");
  return `:root {\n${decls}\n}`;
}

function setNodeText(doc: Document, id: string, text: string): void {
  const node = doc.getElementById(id);
  if (node && node.textContent !== text) {
    node.textContent = text;
  }
}

/**
 * Apply theme state with a diff against the previous snapshot.
 * Only style nodes whose content actually changed are rewritten.
 */
export function applyThemeState(
  doc: Document,
  prev: ThemeEngineState | null,
  next: ThemeEngineState
): void {
  ensureStyleNodes(doc);

  const tokensText = tokensToCss(next.tokens);
  if (!prev || tokensToCss(prev.tokens) !== tokensText) {
    setNodeText(doc, NODE_IDS.tokens, tokensText);
  }

  if (!prev || prev.presetId !== next.presetId) {
    const preset = registry.get(next.presetId);
    setNodeText(doc, NODE_IDS.preset, preset.css);
    doc.documentElement?.setAttribute(HP_PRESET_ATTR, next.presetId);
  }

  if (!prev || prev.customCss !== next.customCss) {
    setNodeText(doc, NODE_IDS.user, next.customCss);
  }
}

/** Build a ThemeEngineState from explicit fields (helper for callers). */
export function createThemeEngineState(input: {
  tokens: Record<string, string>;
  presetId?: ThemePresetId;
  customCss?: string;
}): ThemeEngineState {
  return {
    tokens: input.tokens,
    presetId: input.presetId ?? "aperture",
    customCss: input.customCss ?? "",
  };
}
