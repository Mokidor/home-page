/**
 * Global keyboard shortcuts (Requirements 27.1–27.4).
 * `/` focuses search; 1–9 switch pages by position order; Esc clears + blurs search.
 * Esc actions are independent (Property 64).
 */

import { useEffect, useRef } from "react";

/** Selector for the primary Search_Field input (SearchField.tsx). */
export const SEARCH_INPUT_SELECTOR = ".hp-search-input";

/**
 * Whether the event target is a text-entry control where `/` and digit
 * shortcuts must not fire (Requirement 27.1 / 27.2).
 * Duck-typed so property tests can run without a full DOM.
 */
export function isTextInputElement(target: EventTarget | null): boolean {
  if (target == null || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    type?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  };
  const tag = (el.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el.type || "text").toLowerCase();
    const nonText = new Set([
      "button",
      "submit",
      "reset",
      "checkbox",
      "radio",
      "file",
      "image",
      "range",
      "color",
      "hidden",
    ]);
    return !nonText.has(type);
  }
  if (el.isContentEditable === true) return true;
  const ce = el.getAttribute?.("contenteditable");
  return ce === "" || ce === "true";
}

/**
 * Property 63: map digit key n (1–9) + page total T -> next active slug.
 * When n ≤ T: nth page (1-based, position-sorted). When n > T: keep current.
 */
export function mapDigitKeyToActiveSlug(
  digit: number,
  sortedSlugs: readonly string[],
  currentSlug: string | null,
): string | null {
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) {
    return currentSlug;
  }
  const total = sortedSlugs.length;
  if (digit > total) {
    return currentSlug;
  }
  return sortedSlugs[digit - 1] ?? currentSlug;
}

/** 0-based page index for digit, or null when the press is a no-op (out of range). */
export function pageIndexForDigitKey(
  digit: number,
  pageCount: number,
): number | null {
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) return null;
  if (digit > pageCount) return null;
  return digit - 1;
}

export interface EscSearchActionResult {
  cleared: boolean;
  blurred: boolean;
}

/**
 * Property 64: Esc dual-action independence.
 * clearQuery and blur always both *attempted*; one throwing must not skip the other.
 */
export function runEscSearchActions(
  clearQuery: () => void,
  blur: () => void,
): EscSearchActionResult {
  let cleared = false;
  let blurred = false;
  try {
    clearQuery();
    cleared = true;
  } catch {
    // independent of blur
  }
  try {
    blur();
    blurred = true;
  } catch {
    // independent of clear
  }
  return { cleared, blurred };
}

/** Whether a key toggles dark/light — the `T` shortcut (design v3 §D). */
export function isThemeToggleKey(key: string): boolean {
  return key === "t" || key === "T";
}

/** Whether a key toggles the UI locale — the `L` shortcut (design v3 §F). */
export function isLocaleToggleKey(key: string): boolean {
  return key === "l" || key === "L";
}

/** Whether the event opens the command palette — Ctrl/Cmd+K (design v3 §F). */
export function isPaletteChord(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): boolean {
  return (
    (e.key === "k" || e.key === "K") &&
    (e.ctrlKey || e.metaKey) &&
    !e.altKey
  );
}

/** Parse digit from key (`"1"`…`"9"` or numpad). Returns null if not a page digit. */
export function digitFromKey(key: string, code?: string): number | null {
  if (key.length === 1 && key >= "1" && key <= "9") {
    return Number(key);
  }
  // Fallback when key is empty/Unidentified but code identifies a digit key
  if (code && (key === "" || key === "Unidentified")) {
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (m) return Number(m[1]);
  }
  return null;
}

export function getSearchInput(
  root: ParentNode = document,
): HTMLInputElement | null {
  const el = root.querySelector(SEARCH_INPUT_SELECTOR);
  return el instanceof HTMLInputElement ? el : null;
}

/**
 * Clear a controlled search input from outside React by updating the native
 * value and dispatching input/change so onChange handlers run.
 */
export function clearSearchInputDom(input: HTMLInputElement): void {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  if (descriptor?.set) {
    descriptor.set.call(input, "");
  } else {
    input.value = "";
  }
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export interface KeyboardShortcutsOptions {
  /** Page slugs sorted by position ascending (1-based digit maps to index). */
  pageSlugs: readonly string[];
  /** Current active page slug (for boundary keep-current). */
  currentSlug: string | null;
  /** Navigate to a page slug (e.g. `/p/:slug`). */
  onNavigate: (slug: string) => void;
  /** Toggle dark/light on `T` (design v3 §D). Omit to disable the shortcut. */
  onToggleTheme?: () => void;
  /** Toggle zh-CN/en on `L` (design v3 §F). Omit to disable the shortcut. */
  onToggleLocale?: () => void;
  /** Open the command palette on Ctrl/Cmd+K (design v3 §F). */
  onOpenPalette?: () => void;
  /** Optional document root for tests. */
  root?: ParentNode;
  /** When false, listeners are not attached. Default true. */
  enabled?: boolean;
}

/**
 * Attach window-level shortcuts. Call from a component under the router.
 */
export function useKeyboardShortcuts(options: KeyboardShortcutsOptions): void {
  const {
    pageSlugs,
    currentSlug,
    onNavigate,
    onToggleTheme,
    onToggleLocale,
    onOpenPalette,
    root,
    enabled = true,
  } = options;

  const pageSlugsRef = useRef(pageSlugs);
  const currentSlugRef = useRef(currentSlug);
  const onNavigateRef = useRef(onNavigate);
  const onToggleThemeRef = useRef(onToggleTheme);
  const onToggleLocaleRef = useRef(onToggleLocale);
  const onOpenPaletteRef = useRef(onOpenPalette);

  pageSlugsRef.current = pageSlugs;
  currentSlugRef.current = currentSlug;
  onNavigateRef.current = onNavigate;
  onToggleThemeRef.current = onToggleTheme;
  onToggleLocaleRef.current = onToggleLocale;
  onOpenPaletteRef.current = onOpenPalette;

  useEffect(() => {
    if (!enabled) return;

    const docRoot: ParentNode =
      root ?? (typeof document !== "undefined" ? document : (null as unknown as ParentNode));
    if (!docRoot) return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd+K opens the palette — checked before the modifier bail and
      // even inside text inputs (matches command-palette conventions).
      if (onOpenPaletteRef.current && isPaletteChord(e)) {
        e.preventDefault();
        onOpenPaletteRef.current();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target;
      const search = getSearchInput(docRoot);
      const searchFocused =
        search != null &&
        typeof document !== "undefined" &&
        document.activeElement === search;

      // Esc on search: clear + blur independently (R27.4 / Property 64)
      if (e.key === "Escape" && searchFocused && search) {
        e.preventDefault();
        runEscSearchActions(
          () => clearSearchInputDom(search),
          () => {
            search.blur();
          },
        );
        return;
      }

      if (isTextInputElement(target)) return;

      // `T` toggles dark/light (design v3 §D). Ctrl/Meta/Alt already bailed
      // above, so browser `Ctrl/Cmd+T` (new tab) is never hijacked.
      if (onToggleThemeRef.current && isThemeToggleKey(e.key)) {
        e.preventDefault();
        onToggleThemeRef.current();
        return;
      }

      // `L` toggles the UI locale (design v3 §F).
      if (onToggleLocaleRef.current && isLocaleToggleKey(e.key)) {
        e.preventDefault();
        onToggleLocaleRef.current();
        return;
      }

      // `/` focuses search (R27.1)
      if (e.key === "/") {
        e.preventDefault();
        const input = getSearchInput(docRoot);
        input?.focus();
        return;
      }

      // Digits 1–9 switch pages (R27.2 / R27.3 / Property 63)
      const digit = digitFromKey(e.key, e.code);
      if (digit != null) {
        const next = mapDigitKeyToActiveSlug(
          digit,
          pageSlugsRef.current,
          currentSlugRef.current,
        );
        if (next != null && next !== currentSlugRef.current) {
          e.preventDefault();
          onNavigateRef.current(next);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, root]);
}
