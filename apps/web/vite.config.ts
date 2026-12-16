import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Chunking strategy (design.md §10.1 / task 17.1).
 *
 * IRON RULE: manualChunks does NOT control load timing — static vs dynamic
 * import in the SOURCE does. A chunk is preloaded in index.html iff the entry
 * reaches it through a STATIC import. Forcing a lazy leaf and its static wrapper
 * into one named chunk (the old rules bucketed all of /features/settings/ and
 * /features/setup/, and both Setup* files) made the static wrapper drag the
 * heavy lazy panel onto first paint. Measured cost: codemirror (148KB gzip),
 * dnd-kit (54KB), settings (10KB) and setup (17KB) all downloaded before first
 * paint, for features a guest never touches.
 *
 * So this now splits ONLY vendor node_modules that are (a) large and (b) on the
 * critical path, for long-term cache stability. Everything else — every
 * `import()` boundary (SettingsPanel, SetupWizard, CssCodeEditor, the dnd
 * sorters, CommandPalette) — is left to Rollup's automatic per-dynamic-import
 * splitting, which keeps each off first paint and co-locates its exclusive deps
 * (so @codemirror rides with CssCodeEditor, @dnd-kit with the drag sorters).
 */
function manualChunks(id: string): string | undefined {
  const norm = id.replace(/\\/g, "/");
  if (!norm.includes("node_modules")) {
    // App code: never force a chunk. Let Rollup honour the import() boundaries.
    return undefined;
  }

  // react-router drives first-paint routing — keep it with the app shell.
  if (norm.includes("/react-router")) return undefined;

  // React core: big, rarely changes, always on first paint -> its own chunk.
  if (
    norm.includes("/react-dom") ||
    norm.includes("/react/") ||
    norm.includes("/scheduler/")
  ) {
    return "vendor-react";
  }

  // Query client is on the critical path (bootstrap). Separate for caching.
  if (norm.includes("/@tanstack/react-query")) return "vendor-query";

  /*
   * @dnd-kit and @codemirror are deliberately NOT named here. Bucketing a
   * vendor lib does not defer it; only a purely-dynamic import path does. Left
   * unbucketed, each lands in the dynamic chunk of the feature that imports it
   * (drag sorters / Css editor), so it stays off first paint. Naming them would
   * just reintroduce an eager chunk the moment any static importer appears.
   */
  return undefined;
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        // Keep browser Host (localhost:5173) so origin middleware sees
        // Origin host === Host. changeOrigin:true rewrites Host to :8080
        // and causes ORIGIN_MISMATCH on login/setup writes.
        changeOrigin: false,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
