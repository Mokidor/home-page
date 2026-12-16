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
  --hp-control-bg-hover: rgba(255, 255, 255, 0.11);
  --hp-control-bg-active: rgba(255, 255, 255, 0.14);
  --hp-control-border: rgba(255, 255, 255, 0.12);
  --hp-control-border-strong: rgba(255, 255, 255, 0.18);
  --hp-control-glow: rgba(255, 255, 255, 0.25);
  --hp-control-glow-strong: rgba(255, 255, 255, 0.35);
  --hp-scrim: rgba(0, 0, 0, 0.5);
  --hp-panel-bg: rgba(22, 24, 30, 0.82);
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
  --hp-control-bg-hover: rgba(0, 0, 0, 0.05);
  --hp-control-bg-active: rgba(0, 0, 0, 0.08);
  --hp-control-border: rgba(0, 0, 0, 0.18);
  --hp-control-border-strong: rgba(0, 0, 0, 0.28);
  --hp-control-glow: rgba(0, 0, 0, 0.06);
  --hp-control-glow-strong: rgba(0, 0, 0, 0.1);
  --hp-scrim: rgba(18, 21, 26, 0.35);
  --hp-panel-bg: rgba(255, 255, 255, 0.94);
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
