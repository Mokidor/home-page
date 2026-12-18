/**
 * Theme contract constants (design.md §4.7).
 * Semantic `.hp-*` class names and `--hp-*` CSS variable names —
 * single source of truth for components and CSS (avoid spelling drift).
 * Requirements: 24.6, 24.7
 */

/** 12 semantic element classes under the Theme Contract. */
export const HP_CLASS = {
  clock: "hp-clock",
  tabs: "hp-tabs",
  tab: "hp-tab",
  search: "hp-search",
  engine: "hp-engine",
  group: "hp-group",
  groupTitle: "hp-group-title",
  card: "hp-card",
  cardIcon: "hp-card-icon",
  cardTitle: "hp-card-title",
  cardDescription: "hp-card-description",
  emptyState: "hp-empty-state",
} as const;

export type HpClassKey = keyof typeof HP_CLASS;
export type HpClassName = (typeof HP_CLASS)[HpClassKey];

/** 10 CSS custom property names (with `--hp-` prefix). */
export const HP_VAR = {
  bg: "--hp-bg",
  surface: "--hp-surface",
  surfaceHi: "--hp-surface-hi",
  elevated: "--hp-elevated",
  text: "--hp-text",
  muted: "--hp-muted",
  accent: "--hp-accent",
  radius: "--hp-radius",
  blur: "--hp-blur",
  ease: "--hp-ease",
} as const;

export type HpVarKey = keyof typeof HP_VAR;
export type HpVarName = (typeof HP_VAR)[HpVarKey];

/** Attribute written on `document.documentElement` for scheme-scoped CSS. */
export const HP_SCHEME_ATTR = "data-hp-scheme" as const;

/** Attribute written on `document.documentElement` for active theme preset. */
export const HP_PRESET_ATTR = "data-hp-preset" as const;

/** Style node ids in cascade order: tokens < preset < user (design.md §4.7). */
export const HP_STYLE_NODE_IDS = {
  tokens: "hp-tokens",
  preset: "hp-preset",
  user: "hp-user",
} as const;

export type HpStyleNodeId =
  (typeof HP_STYLE_NODE_IDS)[keyof typeof HP_STYLE_NODE_IDS];
