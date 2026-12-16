/**
 * Gzip size report + core JS budget gate (tasks 17.2 / 17.3).
 *
 * After `pnpm --filter @beacon/web build`, scans `apps/web/dist` and:
 * - prints raw + gzip sizes for each asset
 * - classifies JS as core (first paint) vs deferred by reading which chunks the
 *   built index.html actually loads eagerly (entry <script> + modulepreload)
 * - asserts core JS gzip total < 150 KiB
 * - asserts self-hosted fonts total raw size <= 200 KiB
 * - writes `apps/web/dist/gzip-report.json` for tests / CI
 *
 * The core/deferred split is HTML-driven ON PURPOSE. An earlier version guessed
 * from chunk names (a hardcoded "dnd-kit / settings / setup / codemirror" list),
 * which silently broke the moment a chunk was renamed — e.g. the CodeMirror
 * editor chunk (~144 KB gzip) became "CssCodeEditor" and was miscounted as core,
 * blowing the budget even though it is not on first paint. "On first paint" is
 * exactly "referenced by index.html as the entry or a modulepreload", so that is
 * what we measure, and it can never drift from reality.
 *
 * Requirements: 30.1, 30.2, 26.4
 * Design: section 10.1 chunk boundaries
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

/** Core JS gzip budget (R30.1): 150 KiB. */
export const CORE_JS_GZIP_BUDGET = 150 * 1024;

/** Self-hosted font raw-byte budget (R26.4): 200 KiB. */
export const FONT_RAW_BUDGET = 200 * 1024;

export type AssetKind = "js" | "css" | "other";

export interface AssetRow {
  file: string;
  kind: AssetKind;
  rawBytes: number;
  gzipBytes: number;
  /** Only set for JS; false for deferred (not on first paint). */
  coreJs: boolean | null;
}

export interface GzipReport {
  generatedAt: string;
  distDir: string;
  assets: AssetRow[];
  coreJsGzipTotal: number;
  deferredJsGzipTotal: number;
  allJsGzipTotal: number;
  fontsRawTotal: number;
  fontFiles: { file: string; rawBytes: number }[];
  budgets: {
    coreJsGzip: number;
    fontsRaw: number;
  };
  ok: {
    coreJs: boolean;
    fonts: boolean;
  };
}

export function repoRootFrom(metaUrl: string = import.meta.url): string {
  // scripts/report-gzip.ts -> repo root
  return path.resolve(path.dirname(fileURLToPath(metaUrl)), "..");
}

export function defaultDistDir(root: string = repoRootFrom()): string {
  return path.join(root, "apps", "web", "dist");
}

/**
 * Basename without Vite content hash: `vendor-react-CXvBskV6.js` -> `vendor-react`.
 */
export function chunkBaseName(fileName: string): string {
  const base = path.basename(fileName);
  // Vite content hashes are alphanumeric (not pure hex), e.g. CXvBskV6.
  return base
    .replace(/-[A-Za-z0-9]{6,8}\.(m?js|css)$/i, "")
    .replace(/\.(m?js|css)$/i, "");
}

/**
 * JS chunk basenames the built index.html loads on first paint: the entry
 * `<script type="module" src>` plus every `<link rel="modulepreload" href>`.
 * These, and only these, count against the core budget.
 */
export function criticalJsFromHtml(html: string): Set<string> {
  const critical = new Set<string>();
  const patterns = [
    /<script[^>]+\bsrc=["']([^"']+\.m?js)["']/gi,
    /<link[^>]+\brel=["']modulepreload["'][^>]*\bhref=["']([^"']+\.m?js)["']/gi,
    // href before rel is equally valid HTML — match that ordering too.
    /<link[^>]+\bhref=["']([^"']+\.m?js)["'][^>]*\brel=["']modulepreload["']/gi,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      critical.add(path.basename(m[1]!));
    }
  }
  return critical;
}

/**
 * Read the critical JS set from a dist directory's index.html.
 * Returns null when there is no index.html (caller decides the fallback).
 */
export function criticalJsSet(distDir: string): Set<string> | null {
  const htmlPath = path.join(distDir, "index.html");
  if (!fs.existsSync(htmlPath)) return null;
  return criticalJsFromHtml(fs.readFileSync(htmlPath, "utf8"));
}

export function gzipSize(buf: Buffer): number {
  return gzipSync(buf).length;
}

function kindOf(fileName: string): AssetKind {
  if (/\.(m?js)$/i.test(fileName)) return "js";
  if (/\.css$/i.test(fileName)) return "css";
  return "other";
}

/**
 * Measure assets under dist/assets (or dist root if assets missing).
 *
 * A JS chunk is core iff index.html references it as the entry or a
 * modulepreload. If index.html is absent (unexpected in a real build), every JS
 * chunk is conservatively counted as core so the budget can only over-report,
 * never silently pass.
 */
export function measureDist(distDir: string): GzipReport {
  if (!fs.existsSync(distDir)) {
    throw new Error(
      `Build output not found: ${distDir}\nRun: pnpm --filter @beacon/web build`,
    );
  }

  const critical = criticalJsSet(distDir);
  const isCore = (file: string): boolean =>
    critical === null ? true : critical.has(path.basename(file));

  const assetsDir = path.join(distDir, "assets");
  const scanDir = fs.existsSync(assetsDir) ? assetsDir : distDir;
  const names = fs
    .readdirSync(scanDir)
    .filter((n) => /\.(m?js|css)$/i.test(n))
    .sort();

  const assets: AssetRow[] = [];
  let coreJsGzipTotal = 0;
  let deferredJsGzipTotal = 0;
  let allJsGzipTotal = 0;

  for (const file of names) {
    const full = path.join(scanDir, file);
    const buf = fs.readFileSync(full);
    const rawBytes = buf.length;
    const gzipBytes = gzipSize(buf);
    const kind = kindOf(file);
    let coreJs: boolean | null = null;
    if (kind === "js") {
      const core = isCore(file);
      coreJs = core;
      allJsGzipTotal += gzipBytes;
      if (core) coreJsGzipTotal += gzipBytes;
      else deferredJsGzipTotal += gzipBytes;
    }
    assets.push({ file, kind, rawBytes, gzipBytes, coreJs });
  }

  const fontsDir = path.join(distDir, "fonts");
  const fontFiles: { file: string; rawBytes: number }[] = [];
  let fontsRawTotal = 0;
  if (fs.existsSync(fontsDir)) {
    for (const file of fs.readdirSync(fontsDir).sort()) {
      const full = path.join(fontsDir, file);
      if (!fs.statSync(full).isFile()) continue;
      const rawBytes = fs.statSync(full).size;
      fontFiles.push({ file, rawBytes });
      fontsRawTotal += rawBytes;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    distDir,
    assets,
    coreJsGzipTotal,
    deferredJsGzipTotal,
    allJsGzipTotal,
    fontsRawTotal,
    fontFiles,
    budgets: {
      coreJsGzip: CORE_JS_GZIP_BUDGET,
      fontsRaw: FONT_RAW_BUDGET,
    },
    ok: {
      coreJs: coreJsGzipTotal < CORE_JS_GZIP_BUDGET,
      fonts: fontsRawTotal <= FONT_RAW_BUDGET,
    },
  };
}

/** Build a report from pre-measured rows (for unit tests / fixtures). */
export function reportFromRows(
  assets: AssetRow[],
  fontFiles: { file: string; rawBytes: number }[] = [],
  distDir = "(fixture)",
): GzipReport {
  let coreJsGzipTotal = 0;
  let deferredJsGzipTotal = 0;
  let allJsGzipTotal = 0;
  for (const a of assets) {
    if (a.kind !== "js") continue;
    allJsGzipTotal += a.gzipBytes;
    if (a.coreJs) coreJsGzipTotal += a.gzipBytes;
    else deferredJsGzipTotal += a.gzipBytes;
  }
  const fontsRawTotal = fontFiles.reduce((s, f) => s + f.rawBytes, 0);
  return {
    generatedAt: new Date().toISOString(),
    distDir,
    assets,
    coreJsGzipTotal,
    deferredJsGzipTotal,
    allJsGzipTotal,
    fontsRawTotal,
    fontFiles,
    budgets: {
      coreJsGzip: CORE_JS_GZIP_BUDGET,
      fontsRaw: FONT_RAW_BUDGET,
    },
    ok: {
      coreJs: coreJsGzipTotal < CORE_JS_GZIP_BUDGET,
      fonts: fontsRawTotal <= FONT_RAW_BUDGET,
    },
  };
}

export function formatReport(report: GzipReport): string {
  const lines: string[] = [];
  lines.push("=== Beacon gzip budget report ===");
  lines.push(`dist: ${report.distDir}`);
  lines.push("");
  lines.push(
    pad("file", 36) +
      pad("kind", 8) +
      pad("raw", 12) +
      pad("gzip", 12) +
      "class",
  );
  lines.push("-".repeat(80));
  for (const a of report.assets) {
    const cls =
      a.kind === "js" ? (a.coreJs ? "core" : "deferred") : "-";
    lines.push(
      pad(a.file, 36) +
        pad(a.kind, 8) +
        pad(String(a.rawBytes), 12) +
        pad(String(a.gzipBytes), 12) +
        cls,
    );
  }
  lines.push("-".repeat(80));
  lines.push(
    `core JS gzip:     ${report.coreJsGzipTotal} / ${report.budgets.coreJsGzip}  ${report.ok.coreJs ? "OK" : "FAIL"}`,
  );
  lines.push(`deferred JS gzip: ${report.deferredJsGzipTotal}`);
  lines.push(`all JS gzip:      ${report.allJsGzipTotal}`);
  lines.push("");
  if (report.fontFiles.length > 0) {
    lines.push("fonts:");
    for (const f of report.fontFiles) {
      lines.push(`  ${f.file}: ${f.rawBytes}`);
    }
  }
  lines.push(
    `fonts raw total:  ${report.fontsRawTotal} / ${report.budgets.fontsRaw}  ${report.ok.fonts ? "OK" : "FAIL"}`,
  );
  lines.push("=================================");
  return lines.join("\n");
}

function pad(s: string, n: number): string {
  if (s.length >= n) return s + " ";
  return s + " ".repeat(n - s.length);
}

export function writeReportJson(report: GzipReport, outPath: string): void {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
}

export function readReportJson(reportPath: string): GzipReport {
  const raw = fs.readFileSync(reportPath, "utf8");
  return JSON.parse(raw) as GzipReport;
}

export function main(argv: string[] = process.argv.slice(2)): number {
  const root = repoRootFrom();
  let distDir = defaultDistDir(root);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dist" && argv[i + 1]) {
      distDir = path.resolve(argv[++i]!);
    }
  }

  let report: GzipReport;
  try {
    report = measureDist(distDir);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return 1;
  }

  console.log(formatReport(report));

  const jsonPath = path.join(distDir, "gzip-report.json");
  writeReportJson(report, jsonPath);
  console.log(`wrote ${jsonPath}`);

  if (!report.ok.coreJs) {
    console.error(
      `FAIL: core JS gzip ${report.coreJsGzipTotal} >= budget ${report.budgets.coreJsGzip}`,
    );
  }
  if (!report.ok.fonts) {
    console.error(
      `FAIL: fonts raw ${report.fontsRawTotal} > budget ${report.budgets.fontsRaw}`,
    );
  }

  return report.ok.coreJs && report.ok.fonts ? 0 : 1;
}

const isDirect =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  process.exit(main());
}
