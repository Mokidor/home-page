import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  DEFAULT_FAVICON_SIZE,
  deriveFaviconSources,
  deriveFaviconUrl,
  hostnameFromUrl,
} from "./favicon";

const NUM_RUNS = 100;

/** DNS-like label: starts with letter, alphanumeric/hyphen, not all-numeric. */
const labelArb = fc
  .tuple(
    fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz".split("")),
    fc.string({
      unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789-".split("")),
      minLength: 0,
      maxLength: 10,
    })
  )
  .map(([head, rest]) => `${head}${rest}`.replace(/-+$/g, "") || head)
  .filter((s) => s.length >= 1 && !s.endsWith("-"));

const tldArb = fc.constantFrom("com", "org", "net", "dev", "io", "app");

const hostnameArb = fc
  .tuple(labelArb, fc.option(labelArb, { nil: undefined }), tldArb)
  .map(([a, b, tld]) => (b ? `${a}.${b}.${tld}` : `${a}.${tld}`));

const pathArb = fc.string({
  unit: fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789/-_.".split("")),
  minLength: 0,
  maxLength: 24,
});

const httpUrlArb = fc
  .record({
    protocol: fc.constantFrom("http:", "https:"),
    hostname: hostnameArb,
    path: pathArb,
  })
  .map(({ protocol, hostname, path }) => {
    const pathPart =
      path === "" ? "" : path.startsWith("/") ? path : `/${path}`;
    return `${protocol}//${hostname}${pathPart}`;
  })
  .filter((url) => {
    try {
      // eslint-disable-next-line no-new
      new URL(url);
      return true;
    } catch {
      return false;
    }
  });

describe("favicon", () => {
  // Feature: beacon-web-mvp, Property 38: favicon 地址派生
  it("Property 38: derived URL is deterministic from hostname", () => {
    fc.assert(
      fc.property(httpUrlArb, fc.integer({ min: 16, max: 256 }), (url, size) => {
        const host = hostnameFromUrl(url);
        const derived = deriveFaviconUrl(url, size);
        const again = deriveFaviconUrl(url, size);

        expect(derived).toBe(again);
        expect(derived).toContain(encodeURIComponent(host));
        expect(derived).toContain(`sz=${size}`);
        expect(derived.startsWith("https://www.google.com/s2/favicons?")).toBe(
          true
        );

        // Same hostname → same derived address (path/protocol ignored for host).
        const sameHostAlt = `https://${host}/other/path?q=1`;
        expect(deriveFaviconUrl(sameHostAlt, size)).toBe(derived);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 38: favicon 地址派生
  it("Property 38: equal hostnames from different full URLs share one favicon URL", () => {
    fc.assert(
      fc.property(hostnameArb, pathArb, pathArb, (hostname, pathA, pathB) => {
        const a = `https://${hostname}${pathA.startsWith("/") || pathA === "" ? pathA : `/${pathA}`}`;
        const b = `http://${hostname}${pathB.startsWith("/") || pathB === "" ? pathB : `/${pathB}`}`;
        expect(hostnameFromUrl(a)).toBe(hostname);
        expect(hostnameFromUrl(b)).toBe(hostname);
        expect(deriveFaviconUrl(a)).toBe(deriveFaviconUrl(b));
        expect(deriveFaviconUrl(a)).toBe(
          `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=${DEFAULT_FAVICON_SIZE}`
        );
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("unit: known host", () => {
    expect(deriveFaviconUrl("https://example.com/foo")).toBe(
      `https://www.google.com/s2/favicons?domain=example.com&sz=${DEFAULT_FAVICON_SIZE}`
    );
  });

  /*
   * The FIRST source must be same-origin. Every cross-origin candidate is an
   * <img> load against a host that may send no Access-Control-Allow-Origin
   * header — google.com, baidu.com and duckduckgo.com all omit it — so leading
   * with one logged a CORS error per icon and wasted a request before the
   * fallback chain could run. Leading with the proxy also keeps the visitor's IP
   * away from the icon providers.
   */
  it("the proxy leads so no cross-origin request is made first", () => {
    fc.assert(
      fc.property(httpUrlArb, fc.integer({ min: 16, max: 256 }), (url, size) => {
        const sources = deriveFaviconSources(url, size);
        const host = hostnameFromUrl(url);

        expect(sources[0]).toBe(
          `/api/icon?domain=${encodeURIComponent(host)}&sz=${size}`
        );
        // Relative == same-origin: it must not parse as an absolute URL.
        expect(() => new URL(sources[0]!)).toThrow();
        // Fallbacks are still present, so a dead proxy is not a dead icon.
        expect(sources.length).toBeGreaterThan(1);
        expect(sources.slice(1).every((s) => s.startsWith("https://"))).toBe(true);
        // No duplicates: each retry should be a genuinely different source.
        expect(new Set(sources).size).toBe(sources.length);
      }),
      { numRuns: NUM_RUNS }
    );
  });
});
