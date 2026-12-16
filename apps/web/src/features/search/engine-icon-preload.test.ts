/**
 * Engine favicon preloading.
 *
 * This module had no tests, which is how a real bug survived: it warmed the first
 * TWO sources and set `crossOrigin = "anonymous"` on cross-origin ones. Once the
 * same-origin proxy became source 1, source 2 was a third-party `/favicon.ico` —
 * and a CORS-gated preload to a host with no `Access-Control-Allow-Origin` logs a
 * console error even though nothing renders it. Three errors per page load, for
 * hints that were never usable.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { preloadEngineIcons, resetWarmedIcons } from "./engine-icon-preload";
import { ENGINE_ICON_SIZE } from "./engine-icon";

const ENGINES = [
  { icon: null, urlTemplate: "https://www.google.com/search?q={q}" },
  { icon: null, urlTemplate: "https://www.baidu.com/s?wd={q}" },
  { icon: null, urlTemplate: "https://duckduckgo.com/?q={q}" },
];

/** Minimal Document stand-in recording appended <link> elements. */
function fakeDoc() {
  const links: Array<Record<string, unknown>> = [];
  return {
    links,
    doc: {
      createElement: () => ({}) as unknown as HTMLLinkElement,
      head: {
        appendChild: (el: unknown) => {
          links.push(el as Record<string, unknown>);
          return el;
        },
      },
    } as unknown as Document,
  };
}

beforeEach(() => {
  resetWarmedIcons();
});

describe("preloadEngineIcons", () => {
  it("only ever hints SAME-ORIGIN urls", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(ENGINES, ENGINE_ICON_SIZE, doc);

    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const href = String(link.href);
      expect(href.startsWith("/api/icon?")).toBe(true);
      // Relative == same-origin: must not parse as absolute.
      expect(() => new URL(href)).toThrow();
    }
  });

  it("never sets crossOrigin (a plain <img> fetch is not CORS-gated)", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(ENGINES, ENGINE_ICON_SIZE, doc);

    for (const link of links) {
      expect(link.crossOrigin).toBeUndefined();
    }
  });

  it("hints exactly one url per engine", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(ENGINES, ENGINE_ICON_SIZE, doc);
    expect(links).toHaveLength(ENGINES.length);
  });

  it("marks each link as an image preload", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(ENGINES.slice(0, 1), ENGINE_ICON_SIZE, doc);
    expect(links[0]!.rel).toBe("preload");
    expect(links[0]!.as).toBe("image");
  });

  it("does not re-hint a url already warmed this session", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(ENGINES, ENGINE_ICON_SIZE, doc);
    const first = links.length;
    preloadEngineIcons(ENGINES, ENGINE_ICON_SIZE, doc);
    expect(links).toHaveLength(first);
  });

  it("skips engines with an explicit Lucide icon (nothing to fetch)", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(
      [{ icon: "Search", urlTemplate: "https://example.com/s?q={q}" }],
      ENGINE_ICON_SIZE,
      doc,
    );
    expect(links).toHaveLength(0);
  });

  it("skips unparseable templates instead of throwing", () => {
    const { links, doc } = fakeDoc();
    expect(() =>
      preloadEngineIcons([{ icon: null, urlTemplate: "garbage" }], ENGINE_ICON_SIZE, doc),
    ).not.toThrow();
    expect(links).toHaveLength(0);
  });

  it("is a no-op without a document (SSR)", () => {
    expect(() =>
      preloadEngineIcons(ENGINES, ENGINE_ICON_SIZE, undefined),
    ).not.toThrow();
  });

  it("requests the icon at the engine-chip size", () => {
    const { links, doc } = fakeDoc();
    preloadEngineIcons(ENGINES.slice(0, 1), ENGINE_ICON_SIZE, doc);
    expect(String(links[0]!.href)).toContain(`sz=${ENGINE_ICON_SIZE}`);
  });
});
