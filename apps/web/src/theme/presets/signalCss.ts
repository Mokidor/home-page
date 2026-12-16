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
  --hp-control-bg-hover: rgba(255, 208, 128, 0.12);
  --hp-control-bg-active: rgba(255, 208, 128, 0.18);
  --hp-control-border: rgba(255, 255, 255, 0.12);
  --hp-control-border-strong: rgba(255, 208, 128, 0.3);
  --hp-control-glow: rgba(255, 220, 160, 0.22);
  --hp-control-glow-strong: rgba(255, 220, 160, 0.34);
  --hp-scrim: rgba(0, 0, 0, 0.55);
  --hp-panel-bg: rgba(20, 20, 30, 0.85);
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
  --hp-control-bg: rgba(255, 255, 255, 0.9);
  --hp-control-bg-hover: rgba(120, 90, 40, 0.08);
  --hp-control-bg-active: rgba(120, 90, 40, 0.14);
  --hp-control-border: rgba(60, 45, 25, 0.2);
  --hp-control-border-strong: rgba(60, 45, 25, 0.32);
  --hp-control-glow: rgba(60, 45, 25, 0.07);
  --hp-control-glow-strong: rgba(60, 45, 25, 0.12);
  --hp-scrim: rgba(38, 30, 20, 0.35);
  --hp-panel-bg: rgba(255, 252, 245, 0.95);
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
