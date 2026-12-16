import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  DECORATIVE_RANGES,
  FORBIDDEN_TRANSACTION,
  isBannedCodePoint,
  lintRoot,
  scanText,
} from "./lint-rules.js";

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beacon-lint-"));
  tmpDirs.push(dir);
  return dir;
}

function writeFile(root: string, rel: string, content: string): string {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
  return full;
}

/**
 * Safe single-line ASCII context: no newlines (would shift line numbers),
 * no banned Unicode.
 */
const safeTextArb = fc.stringMatching(/^[A-Za-z0-9_ .,;:'"!?()-]{0,40}$/);/**
 * Arbitrary line number as leading blank/context lines (1-based target line).
 * Generates 0..12 leading lines so the violation lands on line leading+1.
 */
const leadingLinesArb = fc.integer({ min: 0, max: 12 });
// ---------------------------------------------------------------------------
// Feature: beacon-web-mvp, Property 7: db.transaction( text detection
// ---------------------------------------------------------------------------

describe("Property 7: transaction text detection", () => {
  // Feature: beacon-web-mvp, Property 7: db.transaction( text detection
  it("reports path and non-zero exit for any context wrapping the forbidden pattern", () => {
    // Validates: Requirements 4.3
    fc.assert(
      fc.property(
        leadingLinesArb,
        safeTextArb,
        safeTextArb,
        fc.stringMatching(/^[a-z][a-z0-9_-]{0,12}$/),
        (leadingCount, prefix, suffix, fileBase) => {
          const root = makeTempRoot();
          const leading = Array.from({ length: leadingCount }, () => "// ok").join(
            "\n",
          );
          const pad = leadingCount > 0 ? "\n" : "";
          // Assemble needle dynamically so the test source never embeds it as a
          // consecutive literal that product scanners might later pick up.
          const needle = "db." + "transaction(";
          const body = `${leading}${pad}${prefix}${needle}${suffix}`;
          const rel = `src/${fileBase}.ts`;
          writeFile(root, rel, body);

          const result = lintRoot(root);

          expect(result.exitCode).not.toBe(0);
          expect(result.violations.length).toBeGreaterThan(0);

          const tx = result.violations.filter((v) => v.rule === "transaction");
          expect(tx.length).toBeGreaterThan(0);

          const expectedLine = leadingCount + 1;
          for (const v of tx) {
            expect(v.file.replace(/\\/g, "/")).toContain(rel);
            expect(v.line).toBe(expectedLine);
            expect(v.detail).toBe(FORBIDDEN_TRANSACTION);
          }

          // Report must mention the file path (Requirement 4.3).
          const relPosix = rel.split(path.sep).join("/");
          expect(result.report).toContain(relPosix);
          expect(result.report).toMatch(/forbidden pattern/);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: beacon-web-mvp, Property 7: db.transaction( text detection
  it("accepts trees that never contain the forbidden pattern", () => {
    // Validates: Requirements 4.3
    fc.assert(
      fc.property(safeTextArb, safeTextArb, (a, b) => {
        // Guard: generated text must not accidentally include the needle.
        const content = `// ${a}\nexport const x = "${b}";\n`;
        fc.pre(!content.includes(FORBIDDEN_TRANSACTION));

        const root = makeTempRoot();
        writeFile(root, "src/clean.ts", content);
        const result = lintRoot(root);
        expect(result.exitCode).toBe(0);
        expect(result.violations.filter((v) => v.rule === "transaction")).toEqual(
          [],
        );
      }),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Feature: beacon-web-mvp, Property 56: banned emoji / decorative Unicode detection
// ---------------------------------------------------------------------------

/** Sample one code point from the configured decorative / emoji ranges. */
function bannedCodePointArb(): fc.Arbitrary<number> {
  const rangeArb = fc.constantFrom(...DECORATIVE_RANGES);
  return rangeArb.chain(([lo, hi]) => fc.integer({ min: lo, max: hi }));
}

describe("Property 56: banned emoji and decorative Unicode detection", () => {
  // Feature: beacon-web-mvp, Property 56: banned emoji / decorative Unicode detection
  it("reports path, line number, and non-zero exit for banned code points in context", () => {
    // Validates: Requirements 22.4, 31.5
    fc.assert(
      fc.property(
        leadingLinesArb,
        safeTextArb,
        safeTextArb,
        bannedCodePointArb(),
        fc.stringMatching(/^[a-z][a-z0-9_-]{0,12}$/),
        (leadingCount, prefix, suffix, cp, fileBase) => {
          // Skip lone surrogates — they are not valid Unicode scalar values
          // and cannot appear in well-formed JS strings as single chars.
          fc.pre(cp < 0xd800 || cp > 0xdfff);
          fc.pre(isBannedCodePoint(cp));

          const ch = String.fromCodePoint(cp);
          const root = makeTempRoot();
          const leading = Array.from({ length: leadingCount }, () => "const ok = 1;").join(
            "\n",
          );
          const pad = leadingCount > 0 ? "\n" : "";
          const body = `${leading}${pad}${prefix}${ch}${suffix}`;
          const rel = `ui/${fileBase}.tsx`;
          writeFile(root, rel, body);

          const result = lintRoot(root);

          expect(result.exitCode).not.toBe(0);
          const emojiHits = result.violations.filter((v) => v.rule === "emoji");
          expect(emojiHits.length).toBeGreaterThan(0);

          const expectedLine = leadingCount + 1;
          const hit = emojiHits[0]!;
          expect(hit.file.replace(/\\/g, "/")).toContain(rel);
          expect(hit.line).toBe(expectedLine);

          const hex = cp.toString(16).toUpperCase().padStart(4, "0");
          expect(hit.detail).toContain(`U+${hex}`);

          const relPosix = rel.split(path.sep).join("/");
          expect(result.report).toContain(relPosix);
          expect(result.report).toContain(String(expectedLine));
          expect(result.report).toMatch(/banned unicode/i);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: beacon-web-mvp, Property 56: banned emoji / decorative Unicode detection
  it("reports zero matches for pure safe ASCII source", () => {
    // Validates: Requirements 22.4, 31.5
    fc.assert(
      fc.property(safeTextArb, (text) => {
        const content = `export const msg = ${JSON.stringify(text)};\n`;
        // Double-check: no banned code points in generated payload.
        for (const c of content) {
          const cp = c.codePointAt(0)!;
          fc.pre(!isBannedCodePoint(cp));
        }

        const root = makeTempRoot();
        writeFile(root, "lib/safe.ts", content);
        const result = lintRoot(root);
        expect(result.violations.filter((v) => v.rule === "emoji")).toEqual([]);
        expect(result.exitCode).toBe(0);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: beacon-web-mvp, Property 56: banned emoji / decorative Unicode detection
  it("scanText line mapping is stable under arbitrary prefixes", () => {
    // Validates: Requirements 22.4, 31.5
    fc.assert(
      fc.property(
        fc.array(safeTextArb, { minLength: 0, maxLength: 10 }),
        bannedCodePointArb(),
        (prefixLines, cp) => {
          fc.pre(cp < 0xd800 || cp > 0xdfff);
          const ch = String.fromCodePoint(cp);
          const lines = [...prefixLines.map((l) => `// ${l}`), `x = '${ch}';`];
          const content = lines.join("\n");
          const hits = scanText(content, "virtual.ts").filter(
            (v) => v.rule === "emoji",
          );
          expect(hits.length).toBeGreaterThan(0);
          expect(hits[0]!.line).toBe(prefixLines.length + 1);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("lintRoot integration smoke", () => {
  it("exits 0 on an empty tree", () => {
    const root = makeTempRoot();
    const result = lintRoot(root);
    expect(result.exitCode).toBe(0);
    expect(result.violations).toEqual([]);
  });

  it("ignores node_modules even when they contain violations", () => {
    const root = makeTempRoot();
    writeFile(
      root,
      "node_modules/evil/index.js",
      `export const bad = () => ${"db." + "transaction("}[]);\n`,
    );
    writeFile(root, "src/ok.ts", "export const n = 1;\n");
    const result = lintRoot(root);
    expect(result.exitCode).toBe(0);
  });
});
