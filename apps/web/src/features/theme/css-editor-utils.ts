/**
 * Pure helpers for the custom-CSS editor (kept out of the component so the
 * rules are unit-testable without a DOM or CodeMirror).
 */

/** Mirrors settingsValueSchemas.custom_css — reject before hitting the API. */
export const MAX_CSS_LENGTH = 65536;

/** Client-side guard on imported .css files. */
export const MAX_CSS_FILE_BYTES = 512 * 1024;

export type CssValidation =
  | { ok: true }
  | { ok: false; reason: "too-long" | "unbalanced-braces"; detail?: string };

/**
 * Cheap sanity checks before saving.
 *
 * Deliberately NOT a CSS parser: the browser already ignores rules it cannot
 * parse, so rejecting on strict syntax would block valid-but-novel CSS. These
 * catch the two mistakes that actually produce a broken stylesheet — exceeding
 * the stored-length limit, and unbalanced braces (which silently swallow every
 * following rule).
 */
export function validateCss(css: string): CssValidation {
  if (css.length > MAX_CSS_LENGTH) {
    return {
      ok: false,
      reason: "too-long",
      detail: `${css.length} / ${MAX_CSS_LENGTH}`,
    };
  }

  let depth = 0;
  let inBlockComment = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < css.length; i++) {
    const ch = css[i]!;
    const next = css[i + 1];

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") i++; // skip escaped char
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth < 0) {
        return { ok: false, reason: "unbalanced-braces", detail: "}" };
      }
    }
  }

  if (depth !== 0) {
    return { ok: false, reason: "unbalanced-braces", detail: "{" };
  }
  return { ok: true };
}

/** Filename for an exported stylesheet: `beacon-theme-YYYYMMDD.css`. */
export function cssExportFilename(now: Date = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  return `beacon-theme-${date}.css`;
}

/** Human-readable revision timestamp (local, minute precision). */
export function formatRevisionTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

/**
 * Whether the buffer differs from what is stored (drives the dirty indicator
 * and whether Save/Discard are enabled).
 */
export function isCssDirty(buffer: string, saved: string): boolean {
  return buffer !== saved;
}
