/**
 * Static lint rules for Beacon monorepo.
 *
 * Rule A: forbid interactive transaction API calls (the literal formed by
 *         joining "db." with "transaction(") anywhere in scanned sources,
 *         including comments. Exit non-zero and print violating paths.
 * Rule B: forbid emoji code points and decorative Unicode (arrows,
 *         geometric shapes, dingbats, etc.). Exit non-zero and print
 *         path + line number.
 *
 * Scans monorepo workspace sources under apps/, packages/, scripts/.
 * Excludes node_modules, dist, build, VCS/cache dirs, and test files.
 *
 * Requirements: 4.3, 22.4, 31.5
 * Design: section 4.2 batch iron rule, section 12 constraint checklist
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** Forbidden substring, assembled so this file does not contain the literal. */
export const FORBIDDEN_TRANSACTION = "db." + "transaction(";

/** Directories never descended into. */
const IGNORE_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".git",
  ".turbo",
  "coverage",
  ".wrangler",
  ".cache",
  "data",
  ".superpowers",
  ".kiro",
  ".idea",
  ".vscode",
  ".pnpm-store",
]);

/** File name patterns excluded from scanning (tests / config). */
const IGNORE_FILE_RE =
  /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/i;

/** Extensions treated as text sources. */
const SCAN_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".css",
  ".scss",
  ".html",
  ".htm",
  ".md",
  ".mdx",
  ".txt",
  ".json",
  ".yml",
  ".yaml",
  ".svg",
]);

/**
 * Decorative Unicode ranges: arrows, geometric shapes, misc symbols,
 * dingbats, supplemental arrows, and misc symbols & arrows.
 * Emoji / pictographs are covered by Extended_Pictographic below plus
 * the broad supplemental blocks listed here for belt-and-suspenders.
 */
export const DECORATIVE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x2190, 0x21ff], // Arrows
  [0x25a0, 0x25ff], // Geometric Shapes
  [0x2600, 0x26ff], // Miscellaneous Symbols
  [0x2700, 0x27bf], // Dingbats
  [0x27f0, 0x27ff], // Supplemental Arrows-A
  [0x2900, 0x297f], // Supplemental Arrows-B
  [0x2b00, 0x2bff], // Miscellaneous Symbols and Arrows
  [0x1f000, 0x1f02f], // Mahjong Tiles
  [0x1f0a0, 0x1f0ff], // Playing Cards
  [0x1f100, 0x1f1ff], // Enclosed Alphanumeric Supplement + regional
  [0x1f200, 0x1f2ff], // Enclosed Ideographic Supplement
  [0x1f300, 0x1f5ff], // Misc Symbols and Pictographs
  [0x1f600, 0x1f64f], // Emoticons
  [0x1f680, 0x1f6ff], // Transport and Map
  [0x1f700, 0x1f77f], // Alchemical Symbols
  [0x1f780, 0x1f7ff], // Geometric Shapes Extended
  [0x1f800, 0x1f8ff], // Supplemental Arrows-C
  [0x1f900, 0x1f9ff], // Supplemental Symbols and Pictographs
  [0x1fa00, 0x1faff], // Chess + Symbols and Pictographs Extended-A
  [0x1fb00, 0x1fbff], // Symbols for Legacy Computing
];

/** Extended_Pictographic catches modern emoji sequences' base scalars. */
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

export type ViolationRule = "transaction" | "emoji";

export interface Violation {
  rule: ViolationRule;
  file: string;
  line: number;
  /** Human-readable detail (character / code point for emoji). */
  detail: string;
}

export interface LintResult {
  violations: Violation[];
  exitCode: number;
  report: string;
}

export function isBannedCodePoint(cp: number): boolean {
  for (const [lo, hi] of DECORATIVE_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  // Fallback for scalars classified as Extended_Pictographic outside ranges.
  try {
    return EXTENDED_PICTOGRAPHIC_RE.test(String.fromCodePoint(cp));
  } catch {
    return false;
  }
}

/**
 * Scan a single file's text content for both rules.
 * Paths in violations are absolute or as provided by the caller.
 */
export function scanText(content: string, filePath: string): Violation[] {
  const violations: Violation[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const lineNo = i + 1;

    if (line.includes(FORBIDDEN_TRANSACTION)) {
      violations.push({
        rule: "transaction",
        file: filePath,
        line: lineNo,
        detail: FORBIDDEN_TRANSACTION,
      });
    }

    // Iterate code points (handles surrogate pairs for emoji).
    for (const ch of line) {
      const cp = ch.codePointAt(0);
      if (cp === undefined) continue;
      if (isBannedCodePoint(cp)) {
        const hex = cp.toString(16).toUpperCase().padStart(4, "0");
        violations.push({
          rule: "emoji",
          file: filePath,
          line: lineNo,
          detail: `U+${hex} ${ch}`,
        });
        // One report per line is enough for CI readability once a banned
        // char is found; continue scanning other lines.
        break;
      }
    }
  }

  return violations;
}

function shouldScanFile(filePath: string): boolean {
  const base = path.basename(filePath);
  if (IGNORE_FILE_RE.test(base)) return false;
  if (base === "vitest.config.ts" || base === "vitest.config.js") return false;
  const ext = path.extname(filePath).toLowerCase();
  return SCAN_EXTENSIONS.has(ext);
}

/**
 * Recursively collect scannable files under `dir`.
 */
export function collectFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (IGNORE_DIRS.has(ent.name)) continue;
      out.push(...collectFiles(full));
      continue;
    }
    if (ent.isFile() && shouldScanFile(full)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Resolve which roots to walk.
 * - Monorepo (has pnpm-workspace.yaml): apps/, packages/, scripts/
 * - Otherwise (fixture / standalone tree): the given root itself
 */
export function resolveScanRoots(repoRoot: string): string[] {
  const workspaceMarker = path.join(repoRoot, "pnpm-workspace.yaml");
  if (fs.existsSync(workspaceMarker)) {
    const preferred = ["apps", "packages", "scripts"];
    const found = preferred
      .map((d) => path.join(repoRoot, d))
      .filter((p) => fs.existsSync(p) && fs.statSync(p).isDirectory());
    if (found.length > 0) return found;
  }
  return [repoRoot];
}

function formatViolation(v: Violation, displayRoot: string): string {
  const rel = path.relative(displayRoot, v.file).split(path.sep).join("/");
  if (v.rule === "transaction") {
    return `${rel}:${v.line}: forbidden pattern \`${v.detail}\``;
  }
  return `${rel}:${v.line}: banned unicode ${v.detail}`;
}

/**
 * Run both lint rules over a tree. Pure entry for tests and CLI.
 */
export function lintRoot(repoRoot: string): LintResult {
  const absRoot = path.resolve(repoRoot);
  const roots = resolveScanRoots(absRoot);
  const files = roots.flatMap((r) => collectFiles(r)).sort();
  const violations: Violation[] = [];

  for (const file of files) {
    let content: string;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    violations.push(...scanText(content, file));
  }

  const lines = violations.map((v) => formatViolation(v, absRoot));
  const report =
    lines.length === 0
      ? "lint:rules: ok\n"
      : `lint:rules: ${violations.length} violation(s)\n${lines.join("\n")}\n`;

  return {
    violations,
    exitCode: violations.length === 0 ? 0 : 1,
    report,
  };
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  const root = process.cwd();
  const result = lintRoot(root);
  process.stdout.write(result.report);
  process.exit(result.exitCode);
}
