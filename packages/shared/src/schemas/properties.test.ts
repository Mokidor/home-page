import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  isHttpOrHttpsAbsoluteUrl,
  isValidUrlTemplate,
  linkIconTypeSchema,
  linkSizeSchema,
} from "./common";
import { linkUrlFieldSchema } from "./link.schema";
import { engineUrlTemplateFieldSchema } from "./engine.schema";

const NUM_RUNS = 100;

/** Build a syntactically valid absolute http(s) URL (no punycode edge hosts). */
function httpUrlArbitrary(): fc.Arbitrary<string> {
  // DNS labels: start alnum, then alnum/hyphen, end alnum; length 1–12
  const label = fc.stringMatching(/^[a-z]([a-z0-9-]{0,10}[a-z0-9])?$/);
  return fc
    .record({
      protocol: fc.constantFrom("http", "https"),
      labels: fc.array(label, { minLength: 1, maxLength: 2 }),
      tld: fc.constantFrom("com", "org", "net", "io", "dev"),
      path: fc.array(fc.stringMatching(/^[a-z0-9_-]{1,8}$/), {
        maxLength: 3,
      }),
      queryKey: fc.option(fc.stringMatching(/^[a-z]{1,6}$/), {
        nil: undefined,
      }),
      queryVal: fc.stringMatching(/^[a-zA-Z0-9_-]{0,12}$/),
    })
    .map(({ protocol, labels, tld, path, queryKey, queryVal }) => {
      const host = [...labels, tld].join(".");
      const pathPart = path.length ? `/${path.join("/")}` : "";
      const queryPart =
        queryKey !== undefined ? `?${queryKey}=${queryVal}` : "";
      return `${protocol}://${host}${pathPart}${queryPart}`;
    })
    .filter((url) => {
      try {
        const u = new URL(url);
        return u.protocol === "http:" || u.protocol === "https:";
      } catch {
        return false;
      }
    });
}

// Feature: beacon-web-mvp, Property 9: link.url 协议限定
describe("Property 9: link.url protocol restriction", () => {
  it("accepts iff the string is an absolute http/https URL", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        const schemaOk = linkUrlFieldSchema.safeParse(value).success;
        const helperOk = isHttpOrHttpsAbsoluteUrl(value);
        expect(schemaOk).toBe(helperOk);

        if (helperOk) {
          const parsed = new URL(value);
          expect(parsed.protocol === "http:" || parsed.protocol === "https:").toBe(
            true,
          );
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("always accepts generated valid http(s) absolute URLs", () => {
    fc.assert(
      fc.property(httpUrlArbitrary(), (url) => {
        expect(linkUrlFieldSchema.safeParse(url).success).toBe(true);
        expect(isHttpOrHttpsAbsoluteUrl(url)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("rejects non-http(s) schemes and non-URLs", () => {
    const invalids = [
      "ftp://example.com/file",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "mailto:a@b.com",
      "not a url",
      "",
      "//example.com/path",
      "example.com",
      "http//broken",
    ];
    for (const value of invalids) {
      expect(linkUrlFieldSchema.safeParse(value).success).toBe(false);
      expect(isHttpOrHttpsAbsoluteUrl(value)).toBe(false);
    }
  });
});

// Feature: beacon-web-mvp, Property 10: engine.urlTemplate 占位符校验
describe("Property 10: engine.urlTemplate placeholder validation", () => {
  it("accepts iff the string is http(s) URL containing literal {q}", () => {
    fc.assert(
      fc.property(fc.string(), (value) => {
        const schemaOk = engineUrlTemplateFieldSchema.safeParse(value).success;
        const helperOk = isValidUrlTemplate(value);
        expect(schemaOk).toBe(helperOk);

        if (helperOk) {
          expect(value.includes("{q}")).toBe(true);
          expect(isHttpOrHttpsAbsoluteUrl(value)).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("always accepts valid templates with {q}", () => {
    const templateArbitrary = httpUrlArbitrary().map((base) => {
      // inject {q} into query or path
      if (base.includes("?")) {
        return `${base}&q={q}`;
      }
      return `${base}?q={q}`;
    });

    fc.assert(
      fc.property(templateArbitrary, (tpl) => {
        expect(engineUrlTemplateFieldSchema.safeParse(tpl).success).toBe(true);
        expect(isValidUrlTemplate(tpl)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("rejects http(s) URLs missing {q} and non-http templates", () => {
    const invalids = [
      "https://example.com/search?q=test",
      "https://example.com/",
      "http://a.com/{query}",
      "ftp://example.com/?q={q}",
      "{q}",
      "not-a-url{q}",
      "",
    ];
    for (const value of invalids) {
      expect(engineUrlTemplateFieldSchema.safeParse(value).success).toBe(false);
      expect(isValidUrlTemplate(value)).toBe(false);
    }
  });
});

// Feature: beacon-web-mvp, Property 11: 枚举字段取值限定
describe("Property 11: enum field value restriction", () => {
  const VALID_SIZES = ["1x", "2x"] as const;
  const VALID_ICON_TYPES = ["favicon", "lucide", "custom"] as const;

  it("link.size accepts iff value is in {1x, 2x}", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        const ok = linkSizeSchema.safeParse(value).success;
        const expected =
          typeof value === "string" &&
          (VALID_SIZES as readonly string[]).includes(value);
        expect(ok).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("link.iconType accepts iff value is in {favicon, lucide, custom}", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        const ok = linkIconTypeSchema.safeParse(value).success;
        const expected =
          typeof value === "string" &&
          (VALID_ICON_TYPES as readonly string[]).includes(value);
        expect(ok).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("accepts every valid enum member", () => {
    for (const size of VALID_SIZES) {
      expect(linkSizeSchema.safeParse(size).success).toBe(true);
    }
    for (const iconType of VALID_ICON_TYPES) {
      expect(linkIconTypeSchema.safeParse(iconType).success).toBe(true);
    }
  });
});
