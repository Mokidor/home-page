import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import { buildSearchUrl, parseBang, type BangEngine } from "./bang";

const NUM_RUNS = 100;

interface TestEngine extends BangEngine {
  id: number;
  name: string;
  urlTemplate: string;
}

/** Bang tokens: alphanumeric, no spaces or `!`. */
const bangTokenArb = fc
  .stringMatching(/^[a-z][a-z0-9]{0,7}$/)
  .filter((s) => s.length >= 1);

const queryTextArb = fc.string({ minLength: 0, maxLength: 40 });

function uniqueBangs(tokens: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tokens) {
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

const engineListArb = fc
  .array(bangTokenArb, { minLength: 1, maxLength: 6 })
  .map((tokens) => uniqueBangs(tokens))
  .filter((tokens) => tokens.length >= 1)
  .map((tokens) =>
    tokens.map(
      (bang, i): TestEngine => ({
        id: i + 1,
        name: `Engine-${bang}`,
        bang,
        urlTemplate: `https://search.example/${bang}?q={q}`,
      })
    )
  );

describe("bang", () => {
  // Feature: beacon-web-mvp, Property 48: bang 解析
  it("Property 48: matching !<bang> <text> selects engine and remainder", () => {
    fc.assert(
      fc.property(engineListArb, queryTextArb, (engines, remainder) => {
        const current = engines[0]!;
        const target = engines[engines.length - 1]!;
        const input = `!${target.bang} ${remainder}`;
        const result = parseBang(input, engines, current);
        expect(result.engine).toBe(target);
        expect(result.query).toBe(remainder);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 48: bang 解析
  it("Property 48: non-match (unknown bang, missing space, or plain text) keeps current + full input", () => {
    fc.assert(
      fc.property(
        engineListArb,
        fc.string({ minLength: 0, maxLength: 32 }),
        fc.constantFrom("plain", "unknownBang", "noSpace", "bangOnly") as fc.Arbitrary<
          "plain" | "unknownBang" | "noSpace" | "bangOnly"
        >,
        (engines, raw, mode) => {
          const current = engines[0]!;
          const known = new Set(engines.map((e) => e.bang).filter(Boolean));

          let input: string;
          switch (mode) {
            case "plain":
              // Avoid accidental `!known ` prefixes.
              input = raw.startsWith("!") ? `x${raw}` : raw || "hello";
              break;
            case "unknownBang": {
              const fake = "zzq9";
              fc.pre(!known.has(fake));
              input = `!${fake} ${raw}`;
              break;
            }
            case "noSpace": {
              const bang = engines[0]!.bang!;
              // No space after bang token.
              input = `!${bang}${raw}`;
              // If raw happens to start with space, that would match — skip.
              fc.pre(!raw.startsWith(" "));
              break;
            }
            case "bangOnly": {
              const bang = engines[0]!.bang!;
              input = `!${bang}`;
              break;
            }
          }

          const result = parseBang(input, engines, current);
          expect(result.engine).toBe(current);
          expect(result.query).toBe(input);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 48: bang 解析
  it("Property 48: null-bang engines never match; longest bang wins", () => {
    const short: TestEngine = {
      id: 1,
      name: "Short",
      bang: "g",
      urlTemplate: "https://g.example/?q={q}",
    };
    const longer: TestEngine = {
      id: 2,
      name: "Longer",
      bang: "go",
      urlTemplate: "https://go.example/?q={q}",
    };
    const noBang: TestEngine = {
      id: 3,
      name: "None",
      bang: null,
      urlTemplate: "https://none.example/?q={q}",
    };
    const engines = [short, longer, noBang];

    expect(parseBang("!go rust", engines, short).engine).toBe(longer);
    expect(parseBang("!go rust", engines, short).query).toBe("rust");
    expect(parseBang("!g rust", engines, longer).engine).toBe(short);
    expect(parseBang("!g rust", engines, longer).query).toBe("rust");
  });

  // Feature: beacon-web-mvp, Property 47: 搜索 URL 构造
  it("Property 47: buildSearchUrl replaces {q} with encodeURIComponent(query) only", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 48 }),
        fc
          .tuple(
            fc.string({ minLength: 0, maxLength: 24 }),
            fc.string({ minLength: 0, maxLength: 24 })
          )
          .map(([left, right]) => {
            // Keep template free of accidental `{q}` outside the placeholder slot.
            const scrub = (s: string) => s.split("{q}").join("{x}");
            return `https://engine.test/${scrub(left)}?q={q}${scrub(right)}`;
          }),
        (query, template) => {
          const encoded = encodeURIComponent(query);
          const result = buildSearchUrl(template, query);

          // Exactly one placeholder in our generated templates.
          expect(template.includes("{q}")).toBe(true);
          expect(result).toBe(template.split("{q}").join(encoded));

          // No leftover `{q}` when original had placeholders.
          if (!encoded.includes("{q}")) {
            expect(result.includes("{q}")).toBe(false);
          }

          // Non-placeholder segments preserved character-wise.
          const parts = template.split("{q}");
          let cursor = 0;
          for (let i = 0; i < parts.length; i++) {
            const part = parts[i]!;
            expect(result.slice(cursor, cursor + part.length)).toBe(part);
            cursor += part.length;
            if (i < parts.length - 1) {
              expect(result.slice(cursor, cursor + encoded.length)).toBe(encoded);
              cursor += encoded.length;
            }
          }
          expect(cursor).toBe(result.length);
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("unit: seed-style bangs", () => {
    const engines: TestEngine[] = [
      {
        id: 1,
        name: "Google",
        bang: "g",
        urlTemplate: "https://www.google.com/search?q={q}",
      },
      {
        id: 2,
        name: "Bing",
        bang: "b",
        urlTemplate: "https://www.bing.com/search?q={q}",
      },
    ];
    const current = engines[0]!;
    expect(parseBang("!b typescript", engines, current)).toEqual({
      engine: engines[1],
      query: "typescript",
    });
    expect(buildSearchUrl(engines[1]!.urlTemplate, "typescript")).toBe(
      "https://www.bing.com/search?q=typescript"
    );
  });
});
