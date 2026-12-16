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
 * texture + tight radius + restrained specular. Precision over ornament.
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
  --hp-radius: 12px;
  --hp-radius-sm: 8px;
  --hp-blur: 16px;
  --hp-saturate: 1.5;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --hp-border-subtle: color-mix(in srgb, #fff 7%, transparent);
  --hp-specular: color-mix(in srgb, #a0c8ff 12%, transparent);
  --hp-specular-hi: color-mix(in srgb, #a0c8ff 22%, transparent);
  --hp-shadow-card: 0 4px 20px rgba(0, 0, 0, 0.35), 0 1px 6px rgba(0, 0, 0, 0.2);
  --hp-shadow-elevated: 0 12px 40px rgba(0, 0, 0, 0.5), 0 3px 10px rgba(0, 0, 0, 0.3);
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
  --hp-radius: 12px;
  --hp-radius-sm: 8px;
  --hp-blur: 16px;
  --hp-saturate: 1.4;
  --hp-ease: cubic-bezier(0.16, 1, 0.3, 1);
  --hp-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --hp-border-subtle: color-mix(in srgb, #000 8%, transparent);
  --hp-specular: color-mix(in srgb, #fff 60%, transparent);
  --hp-specular-hi: color-mix(in srgb, #fff 80%, transparent);
  --hp-shadow-card: 0 2px 12px rgba(0, 0, 0, 0.06), 0 1px 3px rgba(0, 0, 0, 0.04);
  --hp-shadow-elevated: 0 6px 24px rgba(0, 0, 0, 0.1), 0 2px 6px rgba(0, 0, 0, 0.06);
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
/* Backdrop — BEM sub-layers                                                   */
/* L0: html/body --hp-bg                                                       */
/* L1: .hp-backdrop__fill (wallpaper: solid/gradient/image-url)                */
/* L2: .hp-backdrop__ambient (geometric grid + subtle glow + vignette)         */
/* Root .hp-backdrop geometry lives in styles/layout.css (always loaded).      */
/* -------------------------------------------------------------------------- */

/* Wallpaper fill layer — driven by CSS vars set via applyWallpaper() */
.hp-backdrop__fill {
  position: absolute;
  inset: 0;
  background-color: var(--hp-wallpaper-color, transparent);
  background-image: var(--hp-wallpaper-image, none);
  background-size: cover;
  background-position: center;
}

.hp-backdrop[data-wallpaper-mode="gradient"] .hp-backdrop__fill {
  background-image: linear-gradient(
    var(--hp-wallpaper-angle, 135deg),
    var(--hp-wallpaper-color),
    var(--hp-wallpaper-color2)
  );
}

.hp-backdrop[data-wallpaper-mode="image-url"] .hp-backdrop__fill::after {
  content: "";
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, var(--hp-wallpaper-dim, 0.35));
}

/* Ambient layer — geometric grid texture + cool central glow + vignette */
.hp-backdrop__ambient {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(
      ellipse at 50% 30%,
      color-mix(in srgb, var(--hp-accent) 8%, transparent),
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
  opacity: 0.025;
  pointer-events: none;
  background-image:
    linear-gradient(rgba(160, 200, 255, 0.3) 1px, transparent 1px),
    linear-gradient(90deg, rgba(160, 200, 255, 0.3) 1px, transparent 1px);
  background-size: 48px 48px;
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

.hp-backdrop[data-ambient="false"] .hp-backdrop__ambient {
  opacity: 0;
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
