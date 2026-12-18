/**
 * Aperture preset stylesheet as an injectable string for #hp-preset.
 * Mirrors `aperture.css` (kept for the design tree path); tests assert equality.
 * Vitest strips Vite `?raw` CSS imports to empty string, so we ship the text here.
 */

export const apertureCss = `/**
 * Aperture preset — Liquid Glass design language (dark) / flat ink (light).
 * Applied via #hp-preset. Variant selected by html[data-hp-scheme].
 * Requirements: 25.1–25.5, 28.2
 *
 * Presets only override colors, gradients and material. Backdrop geometry,
 * stacking and the wallpaper mount points are structural and live in
 * styles/layout.css so the backdrop survives any preset (including empty CSS).
 */

/* -------------------------------------------------------------------------- */
/* Token defaults — dark (default when data-hp-scheme is absent or "dark")     */
/* -------------------------------------------------------------------------- */

:root,
:root[data-hp-scheme="dark"] {
  --hp-bg: #0a0a0f;
  --hp-surface: rgba(255, 255, 255, 0.06);
  --hp-surface-hi: rgba(255, 255, 255, 0.12);
  --hp-elevated: rgba(30, 32, 40, 0.85);
  --hp-text: #f5f5f7;
  --hp-muted: #989da8;
  --hp-accent: #40e8c8;
  --hp-sun: #40e8c8;
  --hp-radius: 20px;
  --hp-radius-sm: 14px;
  --hp-blur: 24px;
  --hp-saturate: 1.8;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-border-subtle: color-mix(in srgb, #fff 10%, transparent);
  --hp-specular: color-mix(in srgb, #fff 18%, transparent);
  --hp-specular-hi: color-mix(in srgb, #fff 30%, transparent);
  --hp-shadow-card: 0 8px 32px rgba(0, 0, 0, 0.4), 0 2px 8px rgba(0, 0, 0, 0.2);
  --hp-shadow-elevated: 0 16px 48px rgba(0, 0, 0, 0.5), 0 4px 12px rgba(0, 0, 0, 0.3);
  --hp-control-bg: rgba(255, 255, 255, 0.07);
  --hp-control-bg-hover: rgba(64, 232, 200, 0.13);
  --hp-control-bg-active: rgba(64, 232, 200, 0.2);
  --hp-control-border: rgba(255, 255, 255, 0.12);
  --hp-control-border-strong: rgba(64, 232, 200, 0.34);
  --hp-control-glow: rgba(128, 245, 224, 0.24);
  --hp-control-glow-strong: rgba(128, 245, 224, 0.38);
  --hp-scrim: rgba(0, 0, 0, 0.5);
  --hp-panel-bg: rgba(16, 26, 36, 0.86);
  color-scheme: dark;
}

/**
 * Light variant (design.md §6.3 / R25.3): white card surface with a 1px
 * #e4e8ee border REPLACING the blur — --hp-blur is 0px on purpose.
 */
:root[data-hp-scheme="light"] {
  --hp-bg: #f2f2f7;
  --hp-surface: #ffffff;
  --hp-surface-hi: rgba(0, 0, 0, 0.04);
  --hp-elevated: #eef1f4;
  --hp-text: #1c1c1e;
  --hp-muted: #636366;
  --hp-accent: #0b9e86;
  --hp-sun: #0b9e86;
  --hp-radius: 20px;
  --hp-radius-sm: 14px;
  --hp-blur: 0px;
  --hp-saturate: 1;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-border-subtle: #e4e8ee;
  --hp-specular: color-mix(in srgb, #fff 60%, transparent);
  --hp-specular-hi: color-mix(in srgb, #fff 80%, transparent);
  --hp-shadow-card: 0 4px 16px rgba(0, 0, 0, 0.06), 0 1px 4px rgba(0, 0, 0, 0.04);
  --hp-shadow-elevated: 0 8px 32px rgba(0, 0, 0, 0.1), 0 2px 8px rgba(0, 0, 0, 0.06);
  --hp-control-bg: rgba(255, 255, 255, 0.9);
  --hp-control-bg-hover: rgba(11, 158, 134, 0.08);
  --hp-control-bg-active: rgba(11, 158, 134, 0.14);
  --hp-control-border: rgba(0, 0, 0, 0.18);
  --hp-control-border-strong: rgba(11, 158, 134, 0.36);
  --hp-control-glow: rgba(0, 0, 0, 0.06);
  --hp-control-glow-strong: rgba(0, 0, 0, 0.1);
  --hp-scrim: rgba(18, 21, 26, 0.35);
  --hp-panel-bg: rgba(248, 253, 252, 0.95);
  color-scheme: light;
}

/* -------------------------------------------------------------------------- */
/* Base surfaces                                                               */
/* -------------------------------------------------------------------------- */

html {
  background-color: var(--hp-bg);
  color: var(--hp-text);
}

/* -------------------------------------------------------------------------- */
/* Backdrop — visual layer only (geometry lives in styles/layout.css)          */
/* L1 .hp-backdrop__fill = wallpaper · L2 __ambient = theme drift + grain      */
/* -------------------------------------------------------------------------- */

.hp-backdrop__ambient {
  background:
    radial-gradient(
      circle at 20% 30%,
      color-mix(in srgb, var(--hp-accent) 18%, transparent),
      transparent 55%
    ),
    radial-gradient(
      circle at 80% 70%,
      color-mix(in srgb, var(--hp-accent) 12%, transparent),
      transparent 50%
    ),
    radial-gradient(
      ellipse at 50% 50%,
      transparent 50%,
      rgba(0, 0, 0, 0.08) 100%
    );
  background-size: 100% 100%, 100% 100%, 100% 100%;
  animation: hp-drift 60s linear infinite;
}

/* Cinematic grain — programmatic SVG noise (frontend-design §3.4) */
.hp-backdrop__ambient::after {
  content: "";
  position: absolute;
  inset: 0;
  opacity: 0.028;
  pointer-events: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='150' height='150'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
  background-size: 150px 150px;
}

/* Aurora veil visible even over photo wallpapers */
.hp-sky {
  background:
    radial-gradient(ellipse 68% 46% at 18% 12%, rgba(64, 232, 200, 0.16), transparent 62%),
    radial-gradient(ellipse 56% 40% at 84% 82%, rgba(56, 189, 248, 0.12), transparent 60%);
}

/* -------------------------------------------------------------------------- */
/* Aperture signature surfaces (aurora cyan glass + organic pill geometry)    */
/* -------------------------------------------------------------------------- */

.hp-clock .hp-clock-time {
  text-shadow:
    0 6px 34px rgba(8, 42, 58, 0.34),
    0 0 28px rgba(64, 232, 200, 0.16);
}

.hp-search,
:root[data-hp-scheme="light"][data-hp-wallpaper-polarity="light-on-dark"] .hp-search:not(:focus-within) {
  color: var(--hp-hero-ink);
  border-radius: 999px;
  border-color: rgba(110, 247, 220, 0.36);
  background:
    linear-gradient(108deg, rgba(22, 66, 86, 0.56), rgba(14, 34, 62, 0.52)),
    rgba(8, 22, 38, 0.54);
  box-shadow:
    0 10px 32px rgba(5, 24, 38, 0.28),
    inset 0 1px rgba(168, 255, 240, 0.24);
}

.hp-search:focus-within {
  background-color: rgba(8, 26, 40, 0.84);
  border-color: var(--hp-accent);
  box-shadow:
    0 0 0 4px rgba(64, 232, 200, 0.22),
    0 10px 30px rgba(4, 24, 36, 0.34);
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-search:not(:focus-within),
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-search:not(:focus-within) {
  color: #0e2a28;
  border-color: rgba(11, 158, 134, 0.32);
  background: rgba(244, 253, 251, 0.9);
  box-shadow: 0 8px 28px rgba(8, 48, 44, 0.14);
}

.hp-search .hp-search-submit {
  border-radius: 50%;
  background: linear-gradient(145deg, #7cf8df, #14b8a6);
  color: #052826;
  box-shadow:
    0 4px 16px rgba(20, 184, 166, 0.38),
    inset 0 1px 1px rgba(255, 255, 255, 0.65);
}

.hp-group {
  --hp-card-wash: rgba(10, 34, 52, 0.56);
  --hp-card-edge: rgba(128, 242, 224, 0.3);
  --hp-icon-bed: #103248;
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-group,
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-group {
  --hp-card-wash: rgba(245, 253, 252, 0.8);
  --hp-card-edge: rgba(11, 158, 134, 0.24);
  --hp-icon-bed: #eefbf8;
  --hp-icon-ink: #0c403a;
}

.hp-group-rule {
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--hp-accent) 56%, var(--hp-text)),
    color-mix(in srgb, var(--hp-accent) 10%, transparent)
  );
}

.hp-card-icon-wrap {
  border-radius: 30%;
}

.hp-tab {
  border-radius: 999px;
}

.hp-tab[data-active] {
  background: color-mix(in srgb, var(--hp-accent) 16%, transparent);
  border-color: color-mix(in srgb, var(--hp-accent) 42%, transparent);
}

.hp-actions :is(.bs-settings-entry, .hp-edit-toggle-btn) {
  border-radius: 50%;
}

@keyframes hp-drift {
  0% {
    background-position: 0% 0%, 100% 100%, 0% 0%;
  }
  50% {
    background-position: 10% 5%, 90% 95%, 0% 0%;
  }
  100% {
    background-position: 0% 0%, 100% 100%, 0% 0%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hp-backdrop__ambient {
    animation-play-state: paused;
  }
}
`;
