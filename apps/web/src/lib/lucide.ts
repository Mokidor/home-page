/**
 * Lucide icon conventions (design.md §6.6 / R31.2–31.3).
 * strokeWidth 1.5; size ladder 16 / 20 / 24 only.
 */

import type { LucideProps } from "lucide-react";

/** Required stroke width for every Lucide icon in the product. */
export const LUCIDE_STROKE_WIDTH = 1.5 as const;

/** Allowed icon pixel sizes. */
export const LUCIDE_SIZES = [16, 20, 24] as const;
export type LucideSize = (typeof LUCIDE_SIZES)[number];

export type LucideSizeInput = LucideSize | `${LucideSize}`;

const SIZE_SET: ReadonlySet<number> = new Set(LUCIDE_SIZES);

export function isAllowedLucideSize(size: number): size is LucideSize {
  return SIZE_SET.has(size);
}

/**
 * Shared props for product Lucide icons.
 * Spread onto icon components: `<Search {...lucideIconProps(20)} />`.
 */
export function lucideIconProps(
  size: LucideSize = 20,
  extras?: Omit<LucideProps, "size" | "strokeWidth">,
): Pick<LucideProps, "size" | "strokeWidth"> &
  Omit<LucideProps, "size" | "strokeWidth"> {
  return {
    size,
    strokeWidth: LUCIDE_STROKE_WIDTH,
    ...extras,
  };
}

/**
 * Whether a control is treated as icon-only for aria-label checks:
 * has Lucide-like children and no visible text content in the source snippet.
 */
export function needsIconButtonAriaLabel(opts: {
  hasVisibleText: boolean;
  hasAriaLabel: boolean;
  hasAriaLabelledBy: boolean;
  hasVisuallyHiddenText: boolean;
}): boolean {
  if (opts.hasVisibleText || opts.hasVisuallyHiddenText) return false;
  if (opts.hasAriaLabel || opts.hasAriaLabelledBy) return false;
  return true;
}

export function hasNonEmptyAriaLabel(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}
