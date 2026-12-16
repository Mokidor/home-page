import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  LUCIDE_SIZES,
  LUCIDE_STROKE_WIDTH,
  hasNonEmptyAriaLabel,
  isAllowedLucideSize,
  lucideIconProps,
  needsIconButtonAriaLabel,
} from "./lucide";

const NUM_RUNS = 100;
const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_SRC = join(__dirname, "..");

function walkTsx(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsx(full, out);
    else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

/** Rough extraction of JSX opening tags for elements named Icon-like or with size= strokeWidth=. */
const ICON_JSX_RE =
  /<([A-Z][A-Za-z0-9]*)\b([^>]*?)(\/>|>)/g;

const STROKE_RE = /strokeWidth\s*=\s*\{?\s*([0-9.]+)\s*\}?/;
const SIZE_RE = /\bsize\s*=\s*\{?\s*([0-9]+)\s*\}?/;

const BUTTON_RE =
  /<button\b([\s\S]*?)>([\s\S]*?)<\/button>/gi;

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("lucide conventions", () => {
  it("helper locks strokeWidth 1.5 and size ladder", () => {
    expect(LUCIDE_STROKE_WIDTH).toBe(1.5);
    expect(LUCIDE_SIZES).toEqual([16, 20, 24]);
    expect(lucideIconProps(16).strokeWidth).toBe(1.5);
    expect(lucideIconProps(20).size).toBe(20);
    expect(isAllowedLucideSize(18)).toBe(false);
  });

  // Feature: beacon-web-mvp, Property 72: 图标规范合规
  it("Property 72: generated Lucide props always use stroke 1.5 and size in {16,20,24}", () => {
    // Validates: Requirements 31.2, 31.3
    fc.assert(
      fc.property(fc.constantFrom(...LUCIDE_SIZES), (size) => {
        const props = lucideIconProps(size);
        expect(props.strokeWidth).toBe(1.5);
        expect(props.size).toBe(size);
        expect(isAllowedLucideSize(props.size as number)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );

    fc.assert(
      fc.property(
        fc
          .integer({ min: 1, max: 64 })
          .filter((n) => !(LUCIDE_SIZES as readonly number[]).includes(n)),
        (bad) => {
          expect(isAllowedLucideSize(bad)).toBe(false);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 72: 图标规范合规
  it("Property 72: product TSX Lucide usages keep strokeWidth 1.5 and size ladder", () => {
    // Validates: Requirements 31.2, 31.3
    const files = walkTsx(WEB_SRC);
    const violations: string[] = [];

    for (const file of files) {
      const rel = relative(WEB_SRC, file).replace(/\\/g, "/");
      const source = stripComments(readFileSync(file, "utf8"));

      for (const m of source.matchAll(
        /lucideIconProps\s*\(\s*(\d+)\s*(?:,|\))/g,
      )) {
        const size = Number(m[1]);
        if (!isAllowedLucideSize(size)) {
          violations.push(`${rel}: lucideIconProps(${size})`);
        }
      }

      for (const match of source.matchAll(ICON_JSX_RE)) {
        const name = match[1] ?? "";
        const attrs = match[2] ?? "";
        if (/lucideIconProps\s*\(/.test(attrs)) continue;

        const strokeConst = /strokeWidth\s*=\s*\{\s*LUCIDE_STROKE_WIDTH\s*\}/.test(
          attrs,
        );
        const strokeM = attrs.match(STROKE_RE);
        const sizeM = attrs.match(SIZE_RE);
        if (!strokeM && !strokeConst && !sizeM) continue;

        if (
          /^(div|span|section|header|main|nav|button|input|form|label|a|img|p|h[1-6]|Fragment)$/i.test(
            name,
          )
        ) {
          continue;
        }

        if (strokeM && !strokeConst) {
          const sw = Number(strokeM[1]);
          if (Number.isFinite(sw) && sw !== LUCIDE_STROKE_WIDTH) {
            violations.push(`${rel}: <${name}> strokeWidth=${sw}`);
          }
        }

        if (sizeM) {
          const size = Number(sizeM[1]);
          if (!isAllowedLucideSize(size)) {
            violations.push(`${rel}: <${name}> size=${size}`);
          }
        }
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });

  // Feature: beacon-web-mvp, Property 65: 图标按钮 aria-label 覆盖
  it("Property 65: icon-only buttons require non-empty aria-label (model)", () => {
    // Validates: Requirements 27.7
    fc.assert(
      fc.property(
        fc.record({
          hasVisibleText: fc.boolean(),
          hasAriaLabel: fc.boolean(),
          hasAriaLabelledBy: fc.boolean(),
          hasVisuallyHiddenText: fc.boolean(),
          label: fc.string({ minLength: 0, maxLength: 24 }),
        }),
        (opts) => {
          const needs = needsIconButtonAriaLabel(opts);
          if (needs) {
            // must supply non-empty label to pass coverage
            expect(hasNonEmptyAriaLabel(opts.label)).toBe(
              opts.label.trim().length > 0,
            );
          }
          if (
            !opts.hasVisibleText &&
            !opts.hasVisuallyHiddenText &&
            !opts.hasAriaLabelledBy
          ) {
            if (opts.hasAriaLabel) {
              // when aria-label present, coverage depends on non-empty value
              const ok = hasNonEmptyAriaLabel(opts.label);
              expect(ok).toBe(opts.label.trim().length > 0);
            }
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 65: 图标按钮 aria-label 覆盖
  it("Property 65: product icon-only buttons expose non-empty aria-label or sr text", () => {
    // Validates: Requirements 27.7
    const files = walkTsx(WEB_SRC);
    const violations: string[] = [];

    for (const file of files) {
      const rel = relative(WEB_SRC, file).replace(/\\/g, "/");
      const source = stripComments(readFileSync(file, "utf8"));

      for (const match of source.matchAll(BUTTON_RE)) {
        const attrs = match[1] ?? "";
        const body = match[2] ?? "";
        // Any aria-label= binding (string, template, or expression) counts.
        const hasAriaLabelAttr = /aria-label\s*=/.test(attrs);
        const literalLabel = attrs.match(
          /aria-label\s*=\s*(?:"([^"]*)"|'([^']*)')/,
        );
        const hasAriaLabelledBy = /aria-labelledby\s*=/.test(attrs);
        const hasVisuallyHidden =
          /visually-hidden|sr-only/.test(body) ||
          /className=\{?["'][^"']*visually-hidden/.test(body);
        const textOnly = body
          .replace(/<[^>]+>/g, " ")
          .replace(/\{[^}]+\}/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const hasVisibleText = /[A-Za-z\u4e00-\u9fff]/.test(textOnly);
        const hasIconChild =
          /<[A-Z][A-Za-z0-9]*\b/.test(body) ||
          /strokeWidth|lucide/i.test(body);

        if (!hasIconChild) continue;
        if (hasVisibleText || hasVisuallyHidden || hasAriaLabelledBy) continue;

        if (!hasAriaLabelAttr) {
          violations.push(
            `${rel}: icon-only <button> missing aria-label`,
          );
          continue;
        }
        // If a string literal is used, it must be non-empty.
        if (literalLabel) {
          const labelValue = literalLabel[1] ?? literalLabel[2] ?? "";
          if (!hasNonEmptyAriaLabel(labelValue)) {
            violations.push(
              `${rel}: icon-only <button> empty aria-label literal`,
            );
          }
        }
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });
});
