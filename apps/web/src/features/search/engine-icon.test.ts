import { describe, expect, it } from "vitest";

import {
  ENGINE_ICON_SIZE,
  engineFaviconSources,
  resolveEngineIcon,
} from "./engine-icon";

describe("engineFaviconSources", () => {
  it("derives sources from a {q} template (same-origin proxy first)", () => {
    const sources = engineFaviconSources("https://duckduckgo.com/?q={q}");
    expect(sources.length).toBeGreaterThan(0);
    /*
     * The proxy leads. Engine hosts are exactly the ones that broke: a
     * cross-origin <img> to google.com / baidu.com / duckduckgo.com's own
     * /favicon.ico is refused for lack of an Access-Control-Allow-Origin header,
     * so leading with it logged a CORS error per engine chip on every load.
     */
    expect(sources[0]).toContain("/api/icon?domain=duckduckgo.com");
    expect(sources[0]).toContain(`sz=${ENGINE_ICON_SIZE}`);
    expect(sources[1]).toBe("https://duckduckgo.com/favicon.ico");
  });

  it("handles {q} inside the path, not just the query", () => {
    const sources = engineFaviconSources("https://en.wikipedia.org/wiki/{q}");
    expect(sources[0]).toContain("/api/icon?domain=en.wikipedia.org");
    expect(sources[1]).toBe("https://en.wikipedia.org/favicon.ico");
  });

  it("returns [] for an unparseable template instead of throwing", () => {
    expect(engineFaviconSources("not a url {q}")).toEqual([]);
    expect(engineFaviconSources("")).toEqual([]);
  });
});

describe("resolveEngineIcon", () => {
  it("prefers an explicit Lucide name", () => {
    const icon = resolveEngineIcon({
      icon: "Search",
      urlTemplate: "https://example.com/s?q={q}",
    });
    expect(icon).toEqual({ kind: "lucide", name: "Search" });
  });

  it("falls back to the derived favicon when no icon is set", () => {
    for (const value of [null, undefined, "", "   "]) {
      const icon = resolveEngineIcon({
        icon: value,
        urlTemplate: "https://example.com/s?q={q}",
      });
      expect(icon.kind, `icon=${JSON.stringify(value)}`).toBe("image");
      if (icon.kind === "image") {
        expect(icon.sources[0]).toContain("/api/icon?domain=example.com");
        expect(icon.sources[1]).toBe("https://example.com/favicon.ico");
      }
    }
  });

  it("reports none when the template yields no host", () => {
    expect(resolveEngineIcon({ icon: null, urlTemplate: "garbage" })).toEqual({
      kind: "none",
    });
  });
});
