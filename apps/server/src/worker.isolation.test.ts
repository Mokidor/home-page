/**
 * G5 / task 18 fallback — source-level worker isolation smoke (Node vitest).
 *
 * Real workerd pool tests live in `*.workerd.test.ts` + vitest.workerd.config.ts.
 * On this Windows host the pool fails to start (`cloudflare:test-internal`);
 * this suite still guards migrate isolation and worker entry shape so CI/default
 * `pnpm test` stays green without workerd.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(serverRoot, "../..");
const workerPath = path.join(__dirname, "worker.ts");
const wranglerPath = path.join(repoRoot, "wrangler.jsonc");
const workerdWranglerPath = path.join(serverRoot, "wrangler.workerd-test.jsonc");

/** Import forms that would pull programmatic migrate into the Worker bundle. */
const MIGRATE_IMPORT_PATTERNS: RegExp[] = [
  /from\s+["']@beacon\/db\/migrate["']/,
  /import\s*\(\s*["']@beacon\/db\/migrate["']\s*\)/,
  /require\s*\(\s*["']@beacon\/db\/migrate["']\s*\)/,
  /from\s+["'][^"']*\/migrate(?:\.ts)?["']/,
];

describe("worker isolation smoke (G5 source-level)", () => {
  it("worker.ts exists and does not import programmatic migrate", () => {
    expect(fs.existsSync(workerPath)).toBe(true);
    const source = fs.readFileSync(workerPath, "utf8");

    for (const re of MIGRATE_IMPORT_PATTERNS) {
      expect(source).not.toMatch(re);
    }
  });

  it("worker.ts uses drizzle-orm/d1 and createApp; no node: or db.transaction", () => {
    const source = fs.readFileSync(workerPath, "utf8");

    expect(source).toMatch(/from\s+["']drizzle-orm\/d1["']/);
    expect(source).toMatch(/from\s+["']\.\/app["']/);
    expect(source).toMatch(/createApp\s*\(/);
    expect(source).toMatch(/export\s+default\s*\{/);
    expect(source).toMatch(/async\s+fetch\s*\(/);

    // Runtime-exclusive Node APIs must stay out of the Worker entry.
    expect(source).not.toMatch(/from\s+["']node:/);
    expect(source).not.toMatch(/require\s*\(\s*["']node:/);

    // Iron rule: no interactive transactions (D1 throws at runtime).
    expect(source).not.toMatch(/\.transaction\s*\(/);
  });

  it("production wrangler.jsonc points main + D1 migrations_dir correctly", () => {
    expect(fs.existsSync(wranglerPath)).toBe(true);
    const text = fs.readFileSync(wranglerPath, "utf8");
    expect(text).toMatch(/"main"\s*:\s*"apps\/server\/src\/worker\.ts"/);
    expect(text).toMatch(/"migrations_dir"\s*:\s*"packages\/db\/migrations"/);
    expect(text).toMatch(/"binding"\s*:\s*"DB"/);
  });

  it("workerd test wrangler config is API-only (no assets) and binds DB", () => {
    expect(fs.existsSync(workerdWranglerPath)).toBe(true);
    const text = fs.readFileSync(workerdWranglerPath, "utf8");
    expect(text).toMatch(/"main"\s*:\s*"src\/worker\.ts"/);
    expect(text).toMatch(/"binding"\s*:\s*"DB"/);
    expect(text).toMatch(/"migrations_dir"\s*:\s*"\.\.\/\.\.\/packages\/db\/migrations"/);
    // Keep smoke config free of Static Assets so tests do not need web dist.
    expect(text).not.toMatch(/"assets"\s*:/);
  });

  it("workerd pool config + smoke files are present (best-effort on Linux/CI)", () => {
    const configPath = path.join(serverRoot, "vitest.workerd.config.ts");
    const smokePath = path.join(__dirname, "worker.smoke.workerd.test.ts");
    const setupPath = path.join(__dirname, "test", "apply-d1-migrations.ts");
    expect(fs.existsSync(configPath)).toBe(true);
    expect(fs.existsSync(smokePath)).toBe(true);
    expect(fs.existsSync(setupPath)).toBe(true);

    const config = fs.readFileSync(configPath, "utf8");
    expect(config).toMatch(/@cloudflare\/vitest-pool-workers\/config/);
    expect(config).toMatch(/readD1Migrations/);
    expect(config).toMatch(/AUTH_PEPPER/);
  });
});
