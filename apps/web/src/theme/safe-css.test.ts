import { describe, expect, it } from "vitest";

import { isSafeCssMode, isSafeCssModeFromLocation } from "./safe-css";

describe("isSafeCssMode", () => {
  it("detects the bare flag with or without a leading ?", () => {
    expect(isSafeCssMode("?safecss")).toBe(true);
    expect(isSafeCssMode("safecss")).toBe(true);
    expect(isSafeCssMode("?safe-css")).toBe(true);
  });

  it("detects the flag alongside other params", () => {
    expect(isSafeCssMode("?foo=1&safecss&bar=2")).toBe(true);
    expect(isSafeCssMode("?foo=1&safecss=1")).toBe(true);
  });

  it("is off when absent", () => {
    expect(isSafeCssMode("")).toBe(false);
    expect(isSafeCssMode("?")).toBe(false);
    expect(isSafeCssMode("?foo=1")).toBe(false);
    // Must not match a different param that merely contains the word.
    expect(isSafeCssMode("?notsafecss=1")).toBe(false);
  });

  it("only an explicit falsy value opts back out", () => {
    expect(isSafeCssMode("?safecss=0")).toBe(false);
    expect(isSafeCssMode("?safecss=false")).toBe(false);
    expect(isSafeCssMode("?safecss=off")).toBe(false);
    // A typo must still protect the operator rather than silently do nothing.
    expect(isSafeCssMode("?safecss=yes")).toBe(true);
    expect(isSafeCssMode("?safecss=true")).toBe(true);
  });

  it("reads from a location-like object and is safe when absent", () => {
    expect(isSafeCssModeFromLocation({ search: "?safecss" })).toBe(true);
    expect(isSafeCssModeFromLocation({ search: "" })).toBe(false);
    expect(isSafeCssModeFromLocation(undefined)).toBe(false);
  });
});
