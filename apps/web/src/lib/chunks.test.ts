import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(__dirname, "..", "..");
const VITE_CONFIG = join(WEB_ROOT, "vite.config.ts");
const DIST_HTML = join(WEB_ROOT, "dist", "index.html");

/**
 * Feature chunks that must never ride on first paint — each is behind a
 * dynamic import() and only an admin (or a fresh install) ever reaches it.
 * Matching is by chunk BASENAME, which Vite derives from the module file, so it
 * survives content-hash changes.
 */
const DEFERRED_CHUNKS = [
  "CssCodeEditor", // CodeMirror CSS editor (~144KB gzip) — admin, settings
  "SettingsPanel", // settings dialog — admin only
  "SetupWizard", // first-run wizard — fresh install only
  "DragSorter", // @dnd-kit reorder — edit mode only
  "EditableCardGrid", // link reorder shells — edit mode only
  "GroupDragSorter", // group reorder — edit mode only
  "PageDragSorter", // page reorder — edit mode only
  "CommandPalette", // Ctrl/Cmd+K palette — on demand
];

describe("vite manualChunks (task 17.1 / perf)", () => {
  it("splits react core for long-term caching, without force-bucketing lazy islands", () => {
    const src = readFileSync(VITE_CONFIG, "utf8");
    expect(src).toMatch(/manualChunks/);
    // React core stays its own chunk (big, rarely changes, always on first paint).
    expect(src).toMatch(/["']vendor-react["']/);
    /*
     * The lazy feature islands must NOT be hardcoded into eager named chunks.
     * manualChunks does not control load timing — a named chunk reachable from a
     * static import is preloaded regardless — so bucketing SettingsPanel / Setup*
     * / DragSorter by name is exactly what dragged them onto first paint before.
     * Leaving them unnamed lets Rollup honour the import() boundaries.
     */
    expect(src).not.toMatch(/return\s+["']settings["']/);
    expect(src).not.toMatch(/return\s+["']setup["']/);
    expect(src).not.toMatch(/return\s+["']dnd-kit["']/);
    expect(src).not.toMatch(/return\s+["']codemirror["']/);
  });

  it("the built entry HTML preloads none of the deferred feature chunks", () => {
    if (!existsSync(DIST_HTML)) {
      // Build artifact absent (unit run without a prior build). The config test
      // above still guards intent; this stronger check runs post-build in CI.
      return;
    }
    const html = readFileSync(DIST_HTML, "utf8");
    // Only <link rel="modulepreload"> + the entry <script> lines matter here.
    const preloadLines = html
      .split("\n")
      .filter((l) => l.includes("modulepreload") || l.includes("<script"));
    const preloaded = preloadLines.join("\n");

    for (const chunk of DEFERRED_CHUNKS) {
      expect(
        preloaded,
        `${chunk} must not be preloaded on first paint`,
      ).not.toContain(chunk);
    }
  });
});
