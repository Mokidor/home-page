import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

import {
  PLACEHOLDER_D1_ID,
  buildResolvedWranglerConfig,
  collectSecretsToSync,
  isPlaceholderDatabaseId,
  parseCreatedD1Id,
  parseCustomDomains,
  parseD1ListJson,
  parseDeployArgs,
  parseWranglerJsonc,
  stripJsoncComments,
} from "./cf-deploy.mjs";
import {
  REPO_ROOT,
  buildCloudflareEnv,
  resolveWranglerCommand,
} from "./cf-wrangler.mjs";

describe("cf-deploy helpers", () => {
  it("strips JSONC line/block comments and trailing commas without mangling URLs", () => {
    const raw = `
      // leading comment
      {
        "name": "beacon", /* inline block */
        "url": "https://example.com/a//b",
        "list": [1, 2,],
      }
    `;
    const parsed = parseWranglerJsonc(raw);
    expect(parsed).toEqual({
      name: "beacon",
      url: "https://example.com/a//b",
      list: [1, 2],
    });
    expect(stripJsoncComments(`{"a":"http://x"}`)).toBe(`{"a":"http://x"}`);
  });

  it("parses repository root wrangler.jsonc cleanly", () => {
    const raw = readFileSync(path.join(REPO_ROOT, "wrangler.jsonc"), "utf8");
    const cfg = parseWranglerJsonc(raw);
    expect(cfg.name).toBe("beacon");
    expect(cfg.main).toBe("apps/server/src/worker.ts");
    expect(cfg.assets?.directory).toBe("apps/web/dist");
    expect(cfg.d1_databases?.[0]?.binding).toBe("DB");
    expect(isPlaceholderDatabaseId(cfg.d1_databases?.[0]?.database_id)).toBe(true);
  });

  it("detects placeholder vs real D1 database ids", () => {
    expect(isPlaceholderDatabaseId(PLACEHOLDER_D1_ID)).toBe(true);
    expect(isPlaceholderDatabaseId("")).toBe(true);
    expect(isPlaceholderDatabaseId(undefined)).toBe(true);
    expect(
      isPlaceholderDatabaseId("11111111-2222-3333-4444-555555555555"),
    ).toBe(false);
  });

  it("parses D1 UUIDs from wrangler d1 list and d1 create outputs", () => {
    const listOut = `noise before\n[{"uuid":"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","name":"beacon"}]\n`;
    expect(parseD1ListJson(listOut, "beacon")).toBe(
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    );
    expect(parseD1ListJson(listOut, "other")).toBeNull();

    const createJsonc = `
      "database_name": "beacon",
      "database_id": "12345678-1234-1234-1234-1234567890ab"
    `;
    expect(parseCreatedD1Id(createJsonc)).toBe(
      "12345678-1234-1234-1234-1234567890ab",
    );

    const createToml = `database_id = "abcdef12-3456-7890-abcd-ef1234567890"`;
    expect(parseCreatedD1Id(createToml)).toBe(
      "abcdef12-3456-7890-abcd-ef1234567890",
    );
  });

  it("rebases Wrangler paths when emitting .wrangler/deploy.json", () => {
    const base = {
      name: "beacon",
      main: "apps/server/src/worker.ts",
      assets: { directory: "apps/web/dist", binding: "ASSETS" },
      d1_databases: [
        {
          binding: "DB",
          database_name: "beacon",
          database_id: PLACEHOLDER_D1_ID,
          migrations_dir: "packages/db/migrations",
        },
      ],
    };

    const resolved = buildResolvedWranglerConfig(base, {
      repoRoot: "/repo",
      configDir: "/repo/.wrangler",
      workerName: "my-beacon",
      databaseName: "my-beacon-db",
      databaseId: "12345678-1234-1234-1234-1234567890ab",
      customDomains: parseCustomDomains("https://home.example.com/, nav.example.com"),
    });

    expect(resolved.name).toBe("my-beacon");
    expect(resolved.main).toBe("../apps/server/src/worker.ts");
    expect(resolved.assets.directory).toBe("../apps/web/dist");
    expect(resolved.d1_databases[0]).toEqual({
      binding: "DB",
      database_name: "my-beacon-db",
      database_id: "12345678-1234-1234-1234-1234567890ab",
      migrations_dir: "../packages/db/migrations",
    });
    expect(resolved.routes).toEqual([
      { pattern: "home.example.com", custom_domain: true },
      { pattern: "nav.example.com", custom_domain: true },
    ]);
  });

  it("collects non-empty secrets and validates AUTH_PEPPER length", () => {
    expect(() => collectSecretsToSync({ AUTH_PEPPER: "too-short" })).toThrow(
      /AUTH_PEPPER is too short/,
    );
    expect(
      collectSecretsToSync({
        AUTH_PEPPER: "a-very-long-random-pepper-secret",
        CAIYUN_WEATHER_TOKEN: "  ",
        OPENWEATHER_API_KEY: "ow-key-123",
        ALLOWED_ORIGINS: "https://nav.example.com",
      }),
    ).toEqual([
      ["AUTH_PEPPER", "a-very-long-random-pepper-secret"],
      ["OPENWEATHER_API_KEY", "ow-key-123"],
      ["ALLOWED_ORIGINS", "https://nav.example.com"],
    ]);
  });

  it("parses CLI deploy flags and rejects unknown options", () => {
    expect(
      parseDeployArgs([
        "--dry-run",
        "--skip-build-if-present",
        "--create-db",
        "--sync-secrets",
        "--worker-name",
        "beacon-prod",
        "--env",
        "production",
      ]),
    ).toMatchObject({
      dryRun: true,
      skipBuildIfPresent: true,
      createDb: true,
      syncSecrets: true,
      workerName: "beacon-prod",
      envName: "production",
    });

    expect(() => parseDeployArgs(["--bogus"])).toThrow(/Unknown option/);
  });

  it("resolves workspace wrangler and merges Cloudflare env fallbacks safely", () => {
    const resolved = resolveWranglerCommand(REPO_ROOT);
    expect(resolved.cmd).toMatch(/wrangler/);

    const env = buildCloudflareEnv(
      { CLOUDFLARE_API_TOKEN: "from-ci" },
      { CLOUDFLARE_API_TOKEN: "from-file", CLOUDFLARE_ACCOUNT_ID: "acc-123" },
    );
    expect(env.CLOUDFLARE_API_TOKEN).toBe("from-ci");
    expect(env.CLOUDFLARE_ACCOUNT_ID).toBe("acc-123");
  });
});
