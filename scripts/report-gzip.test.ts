/**
 * Gzip budget helpers + example assertions (task 17.3).
 *
 * Pure classification always runs. Live dist / gzip-report.json assertions
 * run when a prior `pnpm --filter @beacon/web build` + `budget:gzip` exists.
 *
 * Requirements: 30.1, 26.4
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CORE_JS_GZIP_BUDGET,
  FONT_RAW_BUDGET,
  chunkBaseName,
  criticalJsFromHtml,
  criticalJsSet,
  defaultDistDir,
  formatReport,
  measureDist,
  readReportJson,
  reportFromRows,
  writeReportJson,
  type AssetRow,
} from "./report-gzip.js";

const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTemp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beacon-gzip-"));
  tmpDirs.push(dir);
  return dir;
}

const SAMPLE_HTML = `<!doctype html>
<html><head>
  <script type="module" crossorigin src="/assets/index-Cny_dTn5.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/rolldown-runtime-Bh1tDfsg.js">
  <link rel="modulepreload" crossorigin href="/assets/vendor-query-WpDFakUV.js">
  <link rel="modulepreload" crossorigin href="/assets/vendor-react-DeSTib7m.js">
  <link rel="modulepreload" crossorigin href="/assets/copy-BObL0l1g.js">
  <link rel="stylesheet" crossorigin href="/assets/index-DJtBPfow.css">
</head><body><div id="root"></div></body></html>`;

describe("critical-chunk detection (design §10.1)", () => {
  it("strips Vite content hashes from basenames", () => {
    expect(chunkBaseName("vendor-react-CXvBskV6.js")).toBe("vendor-react");
    expect(chunkBaseName("index-DMS6C1Im.js")).toBe("index");
    expect(chunkBaseName("CssCodeEditor-mB7Wl94C.js")).toBe("CssCodeEditor");
    expect(chunkBaseName("DragSorter-OGM7j6PE.js")).toBe("DragSorter");
  });

  it("reads the entry + modulepreloads out of index.html", () => {
    const critical = criticalJsFromHtml(SAMPLE_HTML);
    // Entry script and every modulepreload are first paint.
    expect(critical.has("index-Cny_dTn5.js")).toBe(true);
    expect(critical.has("vendor-react-DeSTib7m.js")).toBe(true);
    expect(critical.has("vendor-query-WpDFakUV.js")).toBe(true);
    expect(critical.has("copy-BObL0l1g.js")).toBe(true);
    expect(critical.has("rolldown-runtime-Bh1tDfsg.js")).toBe(true);
    // CSS is not JS.
    expect(critical.has("index-DJtBPfow.css")).toBe(false);
  });

  it("does NOT treat a dynamically-imported chunk as critical", () => {
    // CssCodeEditor / DragSorter are import()-only, so they never appear as an
    // entry script or a modulepreload -> not on first paint, not core.
    const critical = criticalJsFromHtml(SAMPLE_HTML);
    expect(critical.has("CssCodeEditor-mB7Wl94C.js")).toBe(false);
    expect(critical.has("DragSorter-OGM7j6PE.js")).toBe(false);
    expect(critical.has("SettingsPanel-DZM66tte.js")).toBe(false);
    expect(critical.has("SetupWizard-Btl8hk68.js")).toBe(false);
  });

  it("handles href-before-rel modulepreload ordering", () => {
    const html = `<link crossorigin href="/assets/a-123456.js" rel="modulepreload">`;
    expect(criticalJsFromHtml(html).has("a-123456.js")).toBe(true);
  });

  it("criticalJsSet returns null when index.html is absent", () => {
    const dir = makeTemp();
    expect(criticalJsSet(dir)).toBeNull();
  });

  it("measureDist bills only preloaded chunks to the core budget", () => {
    const dir = makeTemp();
    const assets = path.join(dir, "assets");
    fs.mkdirSync(assets);
    // Entry (core) + a fat lazy chunk (deferred).
    fs.writeFileSync(path.join(assets, "index-Cny_dTn5.js"), "x".repeat(1000));
    fs.writeFileSync(
      path.join(assets, "CssCodeEditor-mB7Wl94C.js"),
      "y".repeat(400_000),
    );
    fs.writeFileSync(path.join(dir, "index.html"), SAMPLE_HTML);

    const report = measureDist(dir);
    const editor = report.assets.find((a) =>
      a.file.startsWith("CssCodeEditor"),
    );
    const entry = report.assets.find((a) => a.file.startsWith("index-"));
    expect(entry?.coreJs).toBe(true);
    // The heavy editor is import()-only: deferred, never counted as core.
    expect(editor?.coreJs).toBe(false);
    expect(report.coreJsGzipTotal).toBeLessThan(report.deferredJsGzipTotal);
  });
});

describe("budget example assertions (task 17.3)", () => {
  it("passes when core JS gzip is under 150 KiB", () => {
    const assets: AssetRow[] = [
      {
        file: "vendor-react-aaa111.js",
        kind: "js",
        rawBytes: 200_000,
        gzipBytes: 60_000,
        coreJs: true,
      },
      {
        file: "vendor-query-bbb222.js",
        kind: "js",
        rawBytes: 40_000,
        gzipBytes: 12_000,
        coreJs: true,
      },
      {
        file: "index-ccc333.js",
        kind: "js",
        rawBytes: 40_000,
        gzipBytes: 13_000,
        coreJs: true,
      },
      {
        file: "dnd-kit-ddd444.js",
        kind: "js",
        rawBytes: 65_000,
        gzipBytes: 21_000,
        coreJs: false,
      },
      {
        file: "settings-eee555.js",
        kind: "js",
        rawBytes: 80_000,
        gzipBytes: 21_000,
        coreJs: false,
      },
      {
        file: "setup-fff666.js",
        kind: "js",
        rawBytes: 45_000,
        gzipBytes: 16_000,
        coreJs: false,
      },
    ];
    const report = reportFromRows(assets, [
      { file: "Inter-Variable.woff2", rawBytes: 48_256 },
      { file: "SpaceGrotesk-Variable.woff2", rawBytes: 49_256 },
    ]);

    expect(report.coreJsGzipTotal).toBe(85_000);
    expect(report.coreJsGzipTotal).toBeLessThan(CORE_JS_GZIP_BUDGET);
    expect(report.deferredJsGzipTotal).toBe(58_000);
    expect(report.fontsRawTotal).toBe(97_512);
    expect(report.fontsRawTotal).toBeLessThanOrEqual(FONT_RAW_BUDGET);
    expect(report.ok.coreJs).toBe(true);
    expect(report.ok.fonts).toBe(true);
    expect(formatReport(report)).toMatch(/core JS gzip/);
  });

  it("fails core budget when sum reaches 150 KiB", () => {
    const report = reportFromRows([
      {
        file: "index-big.js",
        kind: "js",
        rawBytes: 400_000,
        gzipBytes: CORE_JS_GZIP_BUDGET,
        coreJs: true,
      },
    ]);
    // Budget is strict less-than 150 KiB.
    expect(report.ok.coreJs).toBe(false);
    expect(report.coreJsGzipTotal).toBe(CORE_JS_GZIP_BUDGET);
  });

  it("excludes deferred chunks from the core total", () => {
    const report = reportFromRows([
      {
        file: "index-a.js",
        kind: "js",
        rawBytes: 10,
        gzipBytes: 100,
        coreJs: true,
      },
      {
        file: "settings-b.js",
        kind: "js",
        rawBytes: 10,
        gzipBytes: CORE_JS_GZIP_BUDGET,
        coreJs: false,
      },
    ]);
    expect(report.coreJsGzipTotal).toBe(100);
    expect(report.ok.coreJs).toBe(true);
  });

  it("fails font budget above 200 KiB", () => {
    const report = reportFromRows([], [
      { file: "huge.woff2", rawBytes: FONT_RAW_BUDGET + 1 },
    ]);
    expect(report.ok.fonts).toBe(false);
  });

  it("round-trips gzip-report.json", () => {
    const dir = makeTemp();
    const assets: AssetRow[] = [
      {
        file: "index-x.js",
        kind: "js",
        rawBytes: 1000,
        gzipBytes: 400,
        coreJs: true,
      },
    ];
    const report = reportFromRows(assets);
    const out = path.join(dir, "gzip-report.json");
    writeReportJson(report, out);
    const loaded = readReportJson(out);
    expect(loaded.coreJsGzipTotal).toBe(400);
    expect(loaded.ok.coreJs).toBe(true);
    expect(loaded.budgets.coreJsGzip).toBe(CORE_JS_GZIP_BUDGET);
  });
});

describe("live dist measurement (optional)", () => {
  const dist = defaultDistDir();
  const hasAssets =
    fs.existsSync(dist) &&
    (fs.existsSync(path.join(dist, "assets")) ||
      fs.readdirSync(dist).some((f) => f.endsWith(".js")));

  it.skipIf(!hasAssets)(
    "core JS gzip of real build is under 150 KiB",
    () => {
      const report = measureDist(dist);
      expect(report.assets.some((a) => a.kind === "js" && a.coreJs)).toBe(
        true,
      );
      expect(report.coreJsGzipTotal).toBeLessThan(CORE_JS_GZIP_BUDGET);
      expect(report.ok.coreJs).toBe(true);
      // Every core chunk must be one index.html actually preloads.
      const critical = criticalJsSet(dist);
      if (critical) {
        for (const a of report.assets) {
          if (a.kind !== "js" || !a.coreJs) continue;
          expect(critical.has(a.file)).toBe(true);
        }
      }
    },
  );

  it.skipIf(!hasAssets)(
    "self-hosted fonts in dist stay under 200 KiB",
    () => {
      const report = measureDist(dist);
      expect(report.fontsRawTotal).toBeGreaterThan(0);
      expect(report.fontsRawTotal).toBeLessThanOrEqual(FONT_RAW_BUDGET);
      expect(report.ok.fonts).toBe(true);
    },
  );

  const reportPath = path.join(dist, "gzip-report.json");
  it.skipIf(!fs.existsSync(reportPath))(
    "reads gzip-report.json and asserts budgets",
    () => {
      const report = readReportJson(reportPath);
      expect(report.coreJsGzipTotal).toBeLessThan(report.budgets.coreJsGzip);
      expect(report.fontsRawTotal).toBeLessThanOrEqual(report.budgets.fontsRaw);
      expect(report.ok.coreJs && report.ok.fonts).toBe(true);
    },
  );
});
