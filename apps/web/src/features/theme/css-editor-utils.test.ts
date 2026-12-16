import { describe, expect, it } from "vitest";

import {
  MAX_CSS_LENGTH,
  cssExportFilename,
  formatRevisionTime,
  isCssDirty,
  validateCss,
} from "./css-editor-utils";

describe("validateCss", () => {
  it("accepts balanced, ordinary CSS", () => {
    expect(validateCss("").ok).toBe(true);
    expect(validateCss(".hp-card { color: red }").ok).toBe(true);
    expect(
      validateCss("@media (max-width: 600px) { .a { b: c } }").ok,
    ).toBe(true);
  });

  it("rejects unbalanced braces (they swallow every later rule)", () => {
    const missingClose = validateCss(".a { color: red");
    expect(missingClose.ok).toBe(false);
    if (!missingClose.ok) expect(missingClose.reason).toBe("unbalanced-braces");

    const extraClose = validateCss(".a { color: red } }");
    expect(extraClose.ok).toBe(false);
    if (!extraClose.ok) expect(extraClose.reason).toBe("unbalanced-braces");
  });

  it("ignores braces inside comments and strings", () => {
    expect(validateCss("/* { not a rule */ .a { b: c }").ok).toBe(true);
    expect(validateCss(`.a { content: "{" }`).ok).toBe(true);
    expect(validateCss(`.a { content: '}' }`).ok).toBe(true);
    // Escaped quote must not end the string early.
    expect(validateCss(`.a { content: "\\" {" }`).ok).toBe(true);
  });

  it("rejects CSS beyond the stored-length limit", () => {
    const tooLong = "a".repeat(MAX_CSS_LENGTH + 1);
    const res = validateCss(tooLong);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("too-long");
      expect(res.detail).toContain(String(MAX_CSS_LENGTH));
    }
    // Exactly at the limit is allowed.
    expect(validateCss("a".repeat(MAX_CSS_LENGTH)).ok).toBe(true);
  });
});

describe("cssExportFilename", () => {
  it("uses a compact date stamp and .css extension", () => {
    expect(cssExportFilename(new Date("2026-07-31T12:00:00Z"))).toBe(
      "beacon-theme-20260731.css",
    );
  });
});

describe("formatRevisionTime", () => {
  it("formats to local minute precision", () => {
    const d = new Date(2026, 6, 31, 9, 5);
    expect(formatRevisionTime(d.getTime())).toBe("2026-07-31 09:05");
  });
});

describe("isCssDirty", () => {
  it("is true only when the buffer differs from the saved value", () => {
    expect(isCssDirty("a", "a")).toBe(false);
    expect(isCssDirty("", "")).toBe(false);
    expect(isCssDirty("a", "b")).toBe(true);
    // Whitespace is a real difference — it is part of the stored stylesheet.
    expect(isCssDirty("a ", "a")).toBe(true);
  });
});
