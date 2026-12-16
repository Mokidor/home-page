/**
 * Focus trap helpers for SettingsPanel (Requirement 23.1 / 23.4).
 */

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => {
      if (el.getAttribute("aria-hidden") === "true") return false;
      // offsetParent null for fixed elements still counts as visible if not hidden
      const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
      if (style && (style.visibility === "hidden" || style.display === "none")) {
        return false;
      }
      return true;
    },
  );
}

/**
 * Cycle Tab / Shift+Tab within root. Returns true if the event was handled.
 */
export function trapTabKey(
  root: HTMLElement,
  event: { key: string; shiftKey: boolean; preventDefault: () => void },
  active: Element | null,
): boolean {
  if (event.key !== "Tab") return false;
  const focusable = getFocusableElements(root);
  if (focusable.length === 0) {
    event.preventDefault();
    return true;
  }
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (event.shiftKey) {
    if (active === first || !root.contains(active)) {
      event.preventDefault();
      last.focus();
      return true;
    }
  } else if (active === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export function focusFirstInteractive(root: HTMLElement): void {
  const focusable = getFocusableElements(root);
  focusable[0]?.focus();
}
