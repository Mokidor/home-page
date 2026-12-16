/**
 * Motion token constants + reduced-motion helpers (design.md §6.2).
 * Requirements: 28.1, 28.2, 28.4
 */

/** Allowed UI transition / animation durations in milliseconds. */
export const HP_DURATION_MS = [150, 300, 600] as const;
export type HpDurationMs = (typeof HP_DURATION_MS)[number];

/** CSS duration tokens matching --hp-duration-* in motion.css. */
export const HP_DURATION_CSS = {
  fast: "150ms",
  base: "300ms",
  slow: "600ms",
} as const;

/**
 * The single product-wide easing (must equal --hp-ease).
 * R28.2 allows exactly one curve — no second easing may be introduced.
 */
export const HP_EASE_CSS = "cubic-bezier(0.16, 1, 0.3, 1)" as const;

/** Forced duration under prefers-reduced-motion: reduce. */
export const HP_REDUCED_MOTION_DURATION = "0.01ms" as const;

/**
 * Continuous backdrop drift only — not a UI feedback duration.
 * design.md §6.5 fixes the drift period at exactly 60s.
 */
export const HP_BACKDROP_DRIFT_DURATION = "60s" as const;

/** Set of allowed UI duration strings (with or without spaces). */
export const HP_DURATION_SET: ReadonlySet<string> = new Set([
  "150ms",
  "300ms",
  "600ms",
  "0.15s",
  "0.3s",
  "0.6s",
]);

export function isAllowedUiDuration(value: string): boolean {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "").replace(/^\./, "0.");
  if (HP_DURATION_SET.has(normalized)) return true;
  // bare numbers interpreted as ms only when exact ladder members
  if (/^\d+(\.\d+)?$/.test(normalized)) {
    const n = Number(normalized);
    return (HP_DURATION_MS as readonly number[]).includes(n);
  }
  return false;
}

export function isAllowedEasing(value: string): boolean {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "");
  const expected = HP_EASE_CSS.toLowerCase().replace(/\s+/g, "");
  if (normalized === expected) return true;
  if (normalized === "var(--hp-ease)") return true;
  // var(--hp-ease, cubic-bezier(...)) with product curve only
  if (
    normalized.startsWith("var(--hp-ease,") &&
    normalized.endsWith(")") &&
    normalized.includes(expected)
  ) {
    return true;
  }
  return false;
}

/**
 * Effective duration when reduced-motion preference is applied.
 * Any original UI duration collapses to 0.01ms under reduce.
 */
export function effectiveDuration(
  originalCssDuration: string,
  prefersReducedMotion: boolean,
): string {
  if (prefersReducedMotion) return HP_REDUCED_MOTION_DURATION;
  return originalCssDuration.trim();
}

/**
 * Backdrop drift play state under reduced-motion.
 */
export function backdropPlayState(
  prefersReducedMotion: boolean,
): "running" | "paused" {
  return prefersReducedMotion ? "paused" : "running";
}
