import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["**/*.test.ts"],
    // Run from repo root: vitest --config scripts/vitest.config.ts
    // Config file dir is the test root so includes resolve under scripts/.
    root: import.meta.dirname,
  },
});
