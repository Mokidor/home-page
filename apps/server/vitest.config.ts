/**
 * Default Node/libsql vitest suite for @beacon/server.
 * Workerd pool tests use vitest.workerd.config.ts + `test:workerd`.
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Keep workerd-only files out of the Node pool (they import cloudflare:test).
    exclude: ["**/node_modules/**", "src/**/*.workerd.test.ts"],
  },
});
