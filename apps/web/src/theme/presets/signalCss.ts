/**
 * Signal preset stylesheet as an injectable string for #hp-preset.
 * Mirrors `signal.css` (kept for the design tree path); tests assert equality.
 * Vitest strips Vite `?raw` CSS imports to empty string, so we ship the text here.
 */

export const signalCss = `/**
 * Signal preset — Warm Amber Liquid Glass design language.
 * Applied via #hp-preset. Variant selected by html[data-hp-scheme].
 *
 * Signal: warm metallic glass + golden specular refraction + high saturate
 * backdrop-filter. Compact radius, single product easing (R28.2).
 * Backdrop geometry and the wallpaper mount points are structural and live in
 * styles/layout.css; this sheet only overrides colors, gradients and material.
 */

/* -------------------------------------------------------------------------- */
/* Token defaults — dark (default when data-hp-scheme is absent or "dark")     */
/* -------------------------------------------------------------------------- */

:root,
:root[data-hp-scheme="dark"] {
  --hp-bg: #080810;
  --hp-surface: rgba(255, 255, 255, 0.05);
  --hp-surface-hi: rgba(255, 255, 255, 0.1);
  --hp-elevated: rgba(24, 26, 38, 0.88);
  --hp-text: #f0ece4;
  --hp-muted: #8a8698;
  --hp-accent: #f0a030;
  --hp-sun: #ff9c4a;
  --hp-radius: 16px;
  --hp-radius-sm: 11px;
  --hp-blur: 20px;
  --hp-saturate: 2;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-border-subtle: color-mix(in srgb, #fff 9%, transparent);
  --hp-specular: color-mix(in srgb, #ffd080 16%, transparent);
  --hp-specular-hi: color-mix(in srgb, #ffd080 28%, transparent);
  --hp-shadow-card: 0 8px 32px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.25);
  --hp-shadow-elevated: 0 16px 48px rgba(0, 0, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.35);
  --hp-control-bg: rgba(255, 255, 255, 0.06);
  --hp-control-bg-hover: rgba(255, 208, 128, 0.14);
  --hp-control-bg-active: rgba(255, 208, 128, 0.22);
  --hp-control-border: rgba(255, 212, 148, 0.2);
  --hp-control-border-strong: rgba(255, 208, 128, 0.38);
  --hp-control-glow: rgba(255, 220, 160, 0.22);
  --hp-control-glow-strong: rgba(255, 220, 160, 0.34);
  --hp-scrim: rgba(0, 0, 0, 0.55);
  --hp-panel-bg: rgba(30, 20, 16, 0.88);
  color-scheme: dark;
}

:root[data-hp-scheme="light"] {
  --hp-bg: #f5f0e8;
  --hp-surface: rgba(255, 255, 255, 0.82);
  --hp-surface-hi: rgba(255, 255, 255, 0.95);
  --hp-elevated: rgba(255, 252, 245, 0.92);
  --hp-text: #2a2520;
  --hp-muted: #736b61;
  --hp-accent: #c07818;
  --hp-sun: #c07818;
  --hp-radius: 16px;
  --hp-radius-sm: 11px;
  --hp-blur: 20px;
  --hp-saturate: 1.8;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-border-subtle: color-mix(in srgb, #000 12%, transparent);
  --hp-specular: color-mix(in srgb, #fff 55%, transparent);
  --hp-specular-hi: color-mix(in srgb, #fff 75%, transparent);
  --hp-shadow-card: 0 4px 16px rgba(0, 0, 0, 0.07), 0 1px 4px rgba(0, 0, 0, 0.05);
  --hp-shadow-elevated: 0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.07);
  --hp-control-bg: rgba(255, 252, 245, 0.92);
  --hp-control-bg-hover: rgba(192, 120, 24, 0.1);
  --hp-control-bg-active: rgba(192, 120, 24, 0.16);
  --hp-control-border: rgba(110, 74, 28, 0.22);
  --hp-control-border-strong: rgba(110, 74, 28, 0.36);
  --hp-control-glow: rgba(110, 74, 28, 0.08);
  --hp-control-glow-strong: rgba(110, 74, 28, 0.14);
  --hp-scrim: rgba(38, 30, 20, 0.35);
  --hp-panel-bg: rgba(255, 250, 242, 0.96);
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

/* Ambient layer — warm central glow + vignette, 60s drift (design.md §6.5) */
.hp-backdrop__ambient {
  background:
    radial-gradient(
      circle at 50% 25%,
      color-mix(in srgb, var(--hp-accent) 14%, transparent),
      transparent 50%
    ),
    radial-gradient(
      circle at 25% 75%,
      color-mix(in srgb, var(--hp-accent) 10%, transparent),
      transparent 45%
    ),
    radial-gradient(
      circle at 75% 60%,
      color-mix(in srgb, #ff8040 8%, transparent),
      transparent 40%
    ),
    radial-gradient(
      ellipse at 50% 50%,
      transparent 50%,
      rgba(0, 0, 0, 0.1) 100%
    );
  background-size: 100% 100%, 100% 100%, 100% 100%, 100% 100%;
  animation: hp-signal-drift 60s linear infinite;
}

/* Cinematic grain — slightly more texture than Aperture */
.hp-backdrop__ambient::after {
  content: "";
  position: absolute;
  inset: 0;
  opacity: 0.035;
  pointer-events: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='150' height='150'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
  background-size: 150px 150px;
}

/* Warm sunset observatory tint visible even over photo wallpapers */
.hp-sky {
  background:
    radial-gradient(ellipse 74% 48% at 50% 14%, rgba(240, 160, 48, 0.24), transparent 64%),
    radial-gradient(ellipse 62% 44% at 82% 78%, rgba(255, 118, 56, 0.18), transparent 60%),
    linear-gradient(180deg, rgba(48, 22, 8, 0.18), rgba(30, 14, 10, 0.24));
}

/* -------------------------------------------------------------------------- */
/* Signal signature surfaces (warm amber observatory + sculpted squircle)     */
/* -------------------------------------------------------------------------- */

.hp-clock .hp-clock-time {
  font-weight: 520;
  text-shadow:
    0 6px 34px rgba(52, 22, 4, 0.44),
    0 0 32px rgba(240, 160, 48, 0.26);
}

.hp-search,
:root[data-hp-scheme="light"][data-hp-wallpaper-polarity="light-on-dark"] .hp-search:not(:focus-within) {
  color: var(--hp-hero-ink);
  border-radius: 20px;
  border-color: rgba(255, 208, 128, 0.46);
  background:
    linear-gradient(110deg, rgba(88, 48, 20, 0.64), rgba(48, 24, 16, 0.6)),
    rgba(32, 18, 12, 0.62);
  box-shadow:
    0 10px 34px rgba(26, 10, 4, 0.36),
    inset 0 1px rgba(255, 224, 168, 0.28);
}

.hp-search:focus-within {
  background-color: rgba(38, 20, 12, 0.88);
  border-color: #f0a030;
  box-shadow:
    0 0 0 4px rgba(240, 160, 48, 0.28),
    0 10px 30px rgba(24, 10, 4, 0.4);
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-search:not(:focus-within),
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-search:not(:focus-within) {
  color: #302014;
  border-color: rgba(192, 120, 24, 0.38);
  background: rgba(255, 250, 240, 0.92);
  box-shadow: 0 8px 28px rgba(72, 42, 12, 0.16);
}

.hp-search .hp-search-submit {
  border-radius: 14px;
  background: linear-gradient(145deg, #ffd480, #e67e22);
  color: #2b1606;
  box-shadow:
    0 4px 16px rgba(240, 140, 40, 0.44),
    inset 0 1px 1px rgba(255, 248, 224, 0.72);
}

.hp-group {
  --hp-card-wash: rgba(46, 26, 18, 0.62);
  --hp-card-edge: rgba(255, 212, 138, 0.36);
  --hp-icon-bed: #3a2114;
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-group,
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-group {
  --hp-card-wash: rgba(255, 249, 238, 0.84);
  --hp-card-edge: rgba(192, 120, 24, 0.28);
  --hp-icon-bed: #fff4df;
  --hp-icon-ink: #4a2a0a;
}

.hp-group-header .hp-group-title {
  letter-spacing: 0.16em;
}

.hp-group-rule {
  height: 2px;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--hp-accent) 72%, transparent),
    transparent
  );
}

.hp-card-icon-wrap {
  border-radius: 22%;
}

.hp-tab {
  border-radius: 12px;
}

.hp-tab[data-active] {
  background: color-mix(in srgb, var(--hp-accent) 20%, transparent);
  border-color: color-mix(in srgb, var(--hp-accent) 48%, transparent);
}

.hp-actions :is(.bs-settings-entry, .hp-edit-toggle-btn) {
  border-radius: 12px;
}

@keyframes hp-signal-drift {
  0% {
    background-position: 0% 0%, 100% 100%, 50% 50%, 0% 0%;
  }
  50% {
    background-position: 8% 4%, 92% 96%, 55% 45%, 0% 0%;
  }
  100% {
    background-position: 0% 0%, 100% 100%, 50% 50%, 0% 0%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hp-backdrop__ambient {
    animation-play-state: paused;
  }
}
`;
