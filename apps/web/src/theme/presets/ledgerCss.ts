/**
 * Ledger preset stylesheet as an injectable string for #hp-preset.
 * Mirrors `ledger.css` (kept for the design tree path); tests assert equality.
 * Vitest strips Vite `?raw` CSS imports to empty string, so we ship the text here.
 */

export const ledgerCss = `/**
 * Ledger preset — Cool Slate Precision Glass design language.
 * Applied via #hp-preset. Variant selected by html[data-hp-scheme].
 *
 * Ledger: structured minimalism + cool blue-slate glass + geometric grid
 * texture + sharp architectural radius + restrained specular.
 * Backdrop geometry and wallpaper mount points live in styles/layout.css.
 */

/* -------------------------------------------------------------------------- */
/* Token defaults — dark (default when data-hp-scheme is absent or "dark")     */
/* -------------------------------------------------------------------------- */

:root,
:root[data-hp-scheme="dark"] {
  --hp-bg: #0c0e14;
  --hp-surface: rgba(255, 255, 255, 0.04);
  --hp-surface-hi: rgba(255, 255, 255, 0.08);
  --hp-elevated: rgba(18, 22, 32, 0.9);
  --hp-text: #e8ecf4;
  --hp-muted: #7c8494;
  --hp-accent: #4c9eff;
  --hp-sun: #4c9eff;
  --hp-radius: 8px;
  --hp-radius-sm: 6px;
  --hp-blur: 16px;
  --hp-saturate: 1.5;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --hp-border-subtle: color-mix(in srgb, #fff 7%, transparent);
  --hp-specular: color-mix(in srgb, #a0c8ff 12%, transparent);
  --hp-specular-hi: color-mix(in srgb, #a0c8ff 22%, transparent);
  --hp-shadow-card: 0 4px 20px rgba(0, 0, 0, 0.35), 0 1px 6px rgba(0, 0, 0, 0.2);
  --hp-shadow-elevated: 0 12px 40px rgba(0, 0, 0, 0.5), 0 3px 10px rgba(0, 0, 0, 0.3);
  --hp-control-bg: rgba(18, 24, 38, 0.72);
  --hp-control-bg-hover: rgba(76, 158, 255, 0.16);
  --hp-control-bg-active: rgba(76, 158, 255, 0.24);
  --hp-control-border: rgba(138, 184, 246, 0.24);
  --hp-control-border-strong: rgba(76, 158, 255, 0.48);
  --hp-control-glow: rgba(138, 184, 246, 0.18);
  --hp-control-glow-strong: rgba(138, 184, 246, 0.3);
  --hp-scrim: rgba(6, 10, 18, 0.58);
  --hp-panel-bg: rgba(14, 18, 28, 0.92);
  color-scheme: dark;
}

:root[data-hp-scheme="light"] {
  --hp-bg: #f0f2f6;
  --hp-surface: rgba(255, 255, 255, 0.72);
  --hp-surface-hi: rgba(255, 255, 255, 0.88);
  --hp-elevated: rgba(255, 255, 255, 0.92);
  --hp-text: #1a1e28;
  --hp-muted: #5c6474;
  --hp-accent: #2470cc;
  --hp-sun: #2470cc;
  --hp-radius: 8px;
  --hp-radius-sm: 6px;
  --hp-blur: 16px;
  --hp-saturate: 1.4;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --hp-border-subtle: color-mix(in srgb, #000 8%, transparent);
  --hp-specular: color-mix(in srgb, #fff 60%, transparent);
  --hp-specular-hi: color-mix(in srgb, #fff 80%, transparent);
  --hp-shadow-card: 0 2px 12px rgba(0, 0, 0, 0.06), 0 1px 3px rgba(0, 0, 0, 0.04);
  --hp-shadow-elevated: 0 6px 24px rgba(0, 0, 0, 0.1), 0 2px 6px rgba(0, 0, 0, 0.06);
  --hp-control-bg: rgba(246, 249, 254, 0.94);
  --hp-control-bg-hover: rgba(36, 112, 204, 0.08);
  --hp-control-bg-active: rgba(36, 112, 204, 0.14);
  --hp-control-border: rgba(36, 62, 108, 0.22);
  --hp-control-border-strong: rgba(36, 112, 204, 0.42);
  --hp-control-glow: rgba(36, 62, 108, 0.06);
  --hp-control-glow-strong: rgba(36, 62, 108, 0.12);
  --hp-scrim: rgba(14, 20, 32, 0.38);
  --hp-panel-bg: rgba(246, 249, 254, 0.97);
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
/* -------------------------------------------------------------------------- */

/* Ambient layer — geometric grid texture + cool central glow + vignette */
.hp-backdrop__ambient {
  background:
    radial-gradient(
      ellipse at 50% 30%,
      color-mix(in srgb, var(--hp-accent) 10%, transparent),
      transparent 55%
    ),
    radial-gradient(
      ellipse at 50% 50%,
      transparent 55%,
      rgba(0, 0, 0, 0.12) 100%
    );
  background-size: 100% 100%, 100% 100%;
  animation: hp-ledger-drift 60s linear infinite;
}

/* Geometric grid overlay — precision structure motif */
.hp-backdrop__ambient::before {
  content: "";
  position: absolute;
  inset: 0;
  opacity: 0.04;
  pointer-events: none;
  background-image:
    linear-gradient(rgba(160, 200, 255, 0.38) 1px, transparent 1px),
    linear-gradient(90deg, rgba(160, 200, 255, 0.38) 1px, transparent 1px);
  background-size: 40px 40px;
}

/* Subtle noise texture — finer than Aperture/Signal */
.hp-backdrop__ambient::after {
  content: "";
  position: absolute;
  inset: 0;
  opacity: 0.02;
  pointer-events: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
  background-size: 120px 120px;
}

/* Precision blueprint grid overlay visible even over photo wallpapers */
.hp-sky {
  background-image:
    linear-gradient(rgba(128, 184, 255, 0.09) 1px, transparent 1px),
    linear-gradient(90deg, rgba(128, 184, 255, 0.09) 1px, transparent 1px),
    radial-gradient(ellipse 70% 50% at 50% 20%, rgba(76, 158, 255, 0.14), transparent 65%);
  background-size: 36px 36px, 36px 36px, 100% 100%;
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-sky,
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-sky {
  background-image:
    linear-gradient(rgba(36, 112, 204, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(36, 112, 204, 0.08) 1px, transparent 1px),
    radial-gradient(ellipse 70% 50% at 50% 20%, rgba(36, 112, 204, 0.08), transparent 65%);
}

/* -------------------------------------------------------------------------- */
/* Ledger signature surfaces (sharp architectural slate + cobalt blueprint)   */
/* -------------------------------------------------------------------------- */

.hp-clock .hp-clock-time {
  font-weight: 420;
  letter-spacing: -0.02em;
  text-shadow: 0 4px 20px rgba(8, 14, 28, 0.4);
}

.hp-search,
:root[data-hp-scheme="light"][data-hp-wallpaper-polarity="light-on-dark"] .hp-search:not(:focus-within) {
  color: var(--hp-hero-ink);
  border-radius: 8px;
  border-color: rgba(130, 178, 245, 0.46);
  background: rgba(12, 17, 28, 0.78);
  box-shadow:
    0 8px 26px rgba(4, 8, 18, 0.42),
    inset 0 1px rgba(176, 212, 255, 0.22);
}

.hp-search:focus-within {
  background-color: rgba(10, 15, 26, 0.92);
  border-color: #4c9eff;
  box-shadow:
    0 0 0 3px rgba(76, 158, 255, 0.3),
    0 10px 26px rgba(4, 8, 18, 0.46);
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-search:not(:focus-within),
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-search:not(:focus-within) {
  color: #141c2b;
  border-color: rgba(36, 112, 204, 0.38);
  background: rgba(246, 249, 254, 0.94);
  box-shadow: 0 6px 22px rgba(16, 32, 64, 0.14);
}

.hp-search .hp-search-submit {
  border-radius: 6px;
  background: linear-gradient(150deg, #6cb4ff, #2563eb);
  color: #ffffff;
  box-shadow:
    0 3px 12px rgba(37, 99, 235, 0.4),
    inset 0 1px 1px rgba(255, 255, 255, 0.45);
}

.hp-group {
  --hp-card-wash: rgba(13, 18, 30, 0.76);
  --hp-card-edge: rgba(138, 184, 246, 0.38);
  --hp-icon-bed: #151f33;
}

:root[data-hp-scheme="light"]:not([data-hp-wallpaper-polarity="light-on-dark"]) .hp-group,
:root[data-hp-wallpaper-polarity="dark-on-light"] .hp-group {
  --hp-card-wash: rgba(246, 249, 255, 0.9);
  --hp-card-edge: rgba(36, 112, 204, 0.28);
  --hp-icon-bed: #e6eefc;
  --hp-icon-ink: #163366;
}

.hp-group-rule {
  height: 0;
  background: none;
  border-top: 1px dashed color-mix(in srgb, var(--hp-accent) 60%, var(--hp-text));
  opacity: 0.75;
}

.hp-card-icon-wrap {
  border-radius: 14%;
}

.hp-tab {
  border-radius: 6px;
}

.hp-tab[data-active] {
  background: color-mix(in srgb, var(--hp-accent) 14%, transparent);
  border-color: color-mix(in srgb, var(--hp-accent) 34%, transparent);
  border-bottom: 2px solid var(--hp-accent);
}

.hp-actions :is(.bs-settings-entry, .hp-edit-toggle-btn) {
  border-radius: 8px;
}

@keyframes hp-ledger-drift {
  0% {
    background-position: 0% 0%, 0% 0%;
  }
  50% {
    background-position: 2% 3%, 0% 0%;
  }
  100% {
    background-position: 0% 0%, 0% 0%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .hp-backdrop__ambient {
    animation-play-state: paused;
  }
}
`;
