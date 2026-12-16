/**
 * Missing self-hosted font warning + system-stack fallback
 * (Property 62 / R26.5, with R26.2 / R26.3 as the fallback contract).
 *
 * Two failure modes must both warn: a HEAD response that is not OK, and a
 * fetch that rejects. The fallback itself is CSS, so the stack declared in
 * `styles/base.css` is parsed and asserted here rather than mocked.
 */

import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  SELF_HOSTED_FONT_PATHS,
  checkSelfHostedFonts,
  missingFontWarning,
} from "./fonts";

const NUM_RUNS = 100;

/** System CJK/body stack required by R26.3, in order. */
const SYSTEM_STACK = [
  "-apple-system",
  "PingFang SC",
  "HarmonyOS Sans SC",
  "MiSans",
  "Microsoft YaHei UI",
  "Microsoft YaHei",
  "Noto Sans CJK SC",
  "sans-serif",
] as const;

const here = dirname(fileURLToPath(import.meta.url));
const baseCss = readFileSync(join(here, "..", "styles", "base.css"), "utf8");

interface FontFace {
  url: string;
  display: string | null;
}

/** `@font-face` family -> declared woff2 url + font-display, from base.css. */
function fontFaceSources(css: string): Map<string, FontFace> {
  const out = new Map<string, FontFace>();
  for (const block of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = block[1] ?? "";
    const family = /font-family:\s*"([^"]+)"/.exec(body)?.[1];
    const url = /src:\s*url\("([^"]+)"\)/.exec(body)?.[1];
    const display = /font-display:\s*([a-z-]+)/.exec(body)?.[1] ?? null;
    if (family && url) out.set(family, { url, display });
  }
  return out;
}

/** Custom property declarations from the `:root` block. */
function customProperties(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const decl of css.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) {
    out.set(decl[1]!, decl[2]!.trim());
  }
  return out;
}

/** Resolve `var(--x)` references and split a font stack into family names. */
function resolveStack(name: string, decls: Map<string, string>): string[] {
  const raw = decls.get(name);
  if (raw === undefined) return [];
  const flat = raw.replace(/var\((--[a-z0-9-]+)\)/g, (_all, ref: string) =>
    resolveStack(ref, decls).join(", "),
  );
  return flat
    .split(",")
    .map((part) => part.trim().replace(/^"|"$/g, ""))
    .filter((part) => part.length > 0);
}

const faceSources = fontFaceSources(baseCss);
const rootProps = customProperties(baseCss);
const bodyStack = resolveStack("--hp-font-body", rootProps);
const displayStack = resolveStack("--hp-font-display", rootProps);

/** Families whose only source is `path`, i.e. families that path can break. */
function familiesFor(path: string): string[] {
  return [...faceSources.entries()]
    .filter(([, face]) => face.url === path)
    .map(([family]) => family);
}

/** Every system family follows `family` in `stack`, ending at sans-serif. */
function fallsBackToSystemStack(stack: string[], family: string): boolean {
  const at = stack.indexOf(family);
  if (at < 0) return true; // family unused in this stack
  const rest = stack.slice(at + 1);
  let cursor = -1;
  for (const system of SYSTEM_STACK) {
    const idx = rest.indexOf(system, cursor + 1);
    if (idx <= cursor) return false;
    cursor = idx;
  }
  return true;
}

/** Arbitrary font path: structured public paths plus free-form strings. */
const fontPathArb = fc.oneof(
  fc
    .stringMatching(/^[a-zA-Z0-9_-]{1,12}$/)
    .map((name) => `/fonts/${name}.woff2`),
  fc.constantFrom(...SELF_HOSTED_FONT_PATHS),
  fc.string({ minLength: 1, maxLength: 40 }),
);

type FetchImpl = typeof fetch;

function notOkFetch(status: number): FetchImpl {
  return (() =>
    Promise.resolve({ ok: false, status } as Response)) as unknown as FetchImpl;
}

function throwingFetch(message: string): FetchImpl {
  return (() => Promise.reject(new TypeError(message))) as unknown as FetchImpl;
}

describe("self-hosted font checks (R26.5)", () => {
  // Feature: beacon-web-mvp, Property 62: 缺失字体回退警告路径
  it("Property 62: any missing path is warned with its exact string (HEAD not OK)", async () => {
    // Validates: Requirements 26.5
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fontPathArb, { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 400, max: 599 }),
        async (paths, status) => {
          const warnings: string[] = [];
          const requested: Array<[string, string | undefined]> = [];

          const fetchImpl = ((input: string, init?: RequestInit) => {
            requested.push([input, init?.method]);
            return Promise.resolve({ ok: false, status } as Response);
          }) as unknown as FetchImpl;

          const missing = await checkSelfHostedFonts(paths, fetchImpl, (m) => {
            warnings.push(m);
          });

          expect([...missing].sort()).toEqual([...paths].sort());
          expect(warnings).toHaveLength(paths.length);
          for (const path of paths) {
            expect(warnings).toContain(missingFontWarning(path));
            // Exact path substring, no truncation or normalization.
            expect(
              warnings.some((w) => w.includes(path)),
            ).toBe(true);
            expect(requested).toContainEqual([path, "HEAD"]);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 62: 缺失字体回退警告路径
  it("Property 62: a rejected fetch warns with the same exact path", async () => {
    // Validates: Requirements 26.5
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fontPathArb, { minLength: 1, maxLength: 5 }),
        fc.string({ minLength: 0, maxLength: 20 }),
        async (paths, errMessage) => {
          const warnings: string[] = [];
          const missing = await checkSelfHostedFonts(
            paths,
            throwingFetch(errMessage),
            (m) => {
              warnings.push(m);
            },
          );

          expect([...missing].sort()).toEqual([...paths].sort());
          for (const path of paths) {
            expect(warnings).toContain(`Self-hosted font missing: ${path}`);
          }
          // Network error text never replaces the path in the warning.
          expect(warnings.every((w) => paths.some((p) => w.endsWith(p)))).toBe(
            true,
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 62: 缺失字体回退警告路径
  it("Property 62: every missing self-hosted file still renders via the system stack", async () => {
    // Validates: Requirements 26.5
    await fc.assert(
      fc.asyncProperty(
        fc.subarray<string>([...SELF_HOSTED_FONT_PATHS], { minLength: 1 }),
        fc.boolean(),
        async (missingPaths, reject) => {
          const warnings: string[] = [];
          const missingSet = new Set<string>(missingPaths);
          const fetchImpl = ((input: string) => {
            const isMissing = missingSet.has(input);
            if (!isMissing) return Promise.resolve({ ok: true } as Response);
            return reject
              ? Promise.reject(new TypeError("offline"))
              : Promise.resolve({ ok: false, status: 404 } as Response);
          }) as unknown as FetchImpl;

          const missing = await checkSelfHostedFonts(
            SELF_HOSTED_FONT_PATHS,
            fetchImpl,
            (m) => {
              warnings.push(m);
            },
          );

          expect([...missing].sort()).toEqual([...missingPaths].sort());
          expect(warnings.sort()).toEqual(
            missingPaths.map(missingFontWarning).sort(),
          );

          // Each broken family degrades to the system stack in both stacks.
          for (const path of missingPaths) {
            const families = familiesFor(path);
            expect(families.length).toBeGreaterThan(0);
            for (const family of families) {
              expect(fallsBackToSystemStack(bodyStack, family)).toBe(true);
              expect(fallsBackToSystemStack(displayStack, family)).toBe(true);
            }
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("unit: all files present warns nothing and reports no missing paths", async () => {
    const warnings: string[] = [];
    const missing = await checkSelfHostedFonts(
      SELF_HOSTED_FONT_PATHS,
      (() => Promise.resolve({ ok: true } as Response)) as unknown as FetchImpl,
      (m) => {
        warnings.push(m);
      },
    );
    expect(missing).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("unit: only the failing file of a mixed pair is reported", async () => {
    const warnings: string[] = [];
    const [first, second] = SELF_HOSTED_FONT_PATHS;
    const missing = await checkSelfHostedFonts(
      SELF_HOSTED_FONT_PATHS,
      ((input: string) =>
        Promise.resolve({ ok: input !== second } as Response)) as unknown as FetchImpl,
      (m) => {
        warnings.push(m);
      },
    );
    expect(missing).toEqual([second]);
    expect(warnings).toEqual([missingFontWarning(second)]);
    expect(warnings[0]).not.toContain(first);
  });

  it("unit: base.css declares the checked files with font-display: swap", () => {
    expect([...faceSources.values()].map((f) => f.url).sort()).toEqual(
      [...SELF_HOSTED_FONT_PATHS].sort(),
    );
    for (const [family, face] of faceSources) {
      expect(face.display, `${family} font-display`).toBe("swap");
    }
  });

  it("unit: body and display stacks end with the system CJK chain", () => {
    expect(bodyStack.slice(-SYSTEM_STACK.length)).toEqual([...SYSTEM_STACK]);
    expect(displayStack.slice(-SYSTEM_STACK.length)).toEqual([...SYSTEM_STACK]);
    expect(bodyStack[0]).toBe("Inter");
    expect(displayStack[0]).toBe("Space Grotesk");
  });
});
