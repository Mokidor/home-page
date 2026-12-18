import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  PLACEHOLDER_D1_ID,
  buildResolvedWranglerConfig,
  buildSecretsFileJson,
  collectSecretsToSync,
  hasRemoteSecret,
  isPlaceholderAuthPepper,
  isPlaceholderDatabaseId,
  parseCreatedD1Id,
  parseCustomDomains,
  parseD1ListJson,
  parseDeployArgs,
  parseSecretListJson,
  parseWranglerJsonc,
  preflightAuthPepper,
  resolveDeployTarget,
  resolveDeployedHealthUrl,
  stripJsoncComments,
  validateAuthPepper,
  verifyDeployedHealth,
  verifyOrResolveD1Target,
  withTemporarySecretsFile,
} from "./cf-deploy.mjs";
import {
  REPO_ROOT,
  buildCloudflareEnv,
  resolveWranglerCommand,
} from "./cf-wrangler.mjs";

const UPSTREAM_DEPLOY_BUTTON_URL =
  "https://deploy.workers.cloudflare.com/?url=https://github.com/snakejohn/home-page";

const BASE_WRANGLER_CFG = {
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

  it("parses D1 UUIDs, verifies D1 name<->ID pairing, and parses remote secret lists", () => {
    const listOut = `noise before\n[{"uuid":"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","name":"beacon"},{"uuid":"11111111-2222-3333-4444-555555555555","name":"beacon-preview"}]\n`;
    expect(parseD1ListJson(listOut, "beacon")).toBe(
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    );
    expect(parseD1ListJson(listOut, "other")).toBeNull();

    // Exact match passes
    expect(
      verifyOrResolveD1Target({
        databaseName: "beacon",
        databaseId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        d1ListStdout: listOut,
      }),
    ).toEqual({
      resolvedDatabaseId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      needsCreate: false,
    });

    // Mismatched name vs UUID (e.g. test DB name paired with production DB UUID) fails BEFORE writes!
    expect(() =>
      verifyOrResolveD1Target({
        databaseName: "beacon-test",
        databaseId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        d1ListStdout: listOut,
      }),
    ).toThrow(/belongs to remote D1 database "beacon", not configured database_name "beacon-test"/);

    // Unknown UUID fails BEFORE writes!
    expect(() =>
      verifyOrResolveD1Target({
        databaseName: "beacon",
        databaseId: "99999999-9999-9999-9999-999999999999",
        d1ListStdout: listOut,
      }),
    ).toThrow(/was not found in this Cloudflare account/);

    // Placeholder UUID resolves by name or flags needsCreate
    expect(
      verifyOrResolveD1Target({
        databaseName: "beacon-preview",
        databaseId: PLACEHOLDER_D1_ID,
        d1ListStdout: listOut,
      }),
    ).toEqual({
      resolvedDatabaseId: "11111111-2222-3333-4444-555555555555",
      needsCreate: false,
    });
    expect(
      verifyOrResolveD1Target({
        databaseName: "brand-new-db",
        databaseId: PLACEHOLDER_D1_ID,
        d1ListStdout: listOut,
      }),
    ).toEqual({
      resolvedDatabaseId: null,
      needsCreate: true,
    });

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

    const secretJson = `[{"name":"AUTH_PEPPER","type":"secret_text"},{"name":"OPENWEATHER_API_KEY","type":"secret_text"}]`;
    expect(parseSecretListJson(secretJson)).toEqual([
      "AUTH_PEPPER",
      "OPENWEATHER_API_KEY",
    ]);
    expect(hasRemoteSecret(secretJson, "AUTH_PEPPER")).toBe(true);
    expect(hasRemoteSecret("[]", "AUTH_PEPPER")).toBe(false);
  });

  it("selects target sets per environment and rejects cross-wired D1, Worker, domain, or health URL configs", () => {
    const prodEnv = {
      CLOUDFLARE_WORKER_NAME: "beacon",
      CLOUDFLARE_D1_NAME: "beacon",
      CLOUDFLARE_D1_DATABASE_ID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      CLOUDFLARE_CUSTOM_DOMAIN: "home.example.com",
      CLOUDFLARE_DEPLOY_URL: "https://home.example.com",
    };

    // 1) Coherent production target passes
    expect(resolveDeployTarget({}, prodEnv, BASE_WRANGLER_CFG)).toEqual({
      target: "production",
      workerName: "beacon",
      databaseName: "beacon",
      databaseId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      customDomains: ["home.example.com"],
      explicitHealthUrl: "https://home.example.com",
    });

    // 2) Preview target NEVER inherits production D1 ID, custom domain, health URL, or wrangler.jsonc routes!
    const cfgWithProdRoutesAndDbId = {
      ...BASE_WRANGLER_CFG,
      routes: [{ pattern: "home.example.com", custom_domain: true }],
      d1_databases: [
        {
          ...BASE_WRANGLER_CFG.d1_databases[0]!,
          database_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        },
      ],
    };
    expect(
      resolveDeployTarget({ target: "preview" }, prodEnv, cfgWithProdRoutesAndDbId),
    ).toEqual({
      target: "preview",
      workerName: "beacon-preview",
      databaseName: "beacon-preview",
      databaseId: PLACEHOLDER_D1_ID,
      customDomains: [],
      explicitHealthUrl: "",
    });

    // 3) Overriding --database-name while production CLOUDFLARE_D1_DATABASE_ID is set MUST fail fast!
    expect(() =>
      resolveDeployTarget(
        { databaseName: "beacon-test-db" },
        prodEnv,
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/--database-name "beacon-test-db" overrides "beacon", but D1 database_id/);

    // 4) Setting CLOUDFLARE_D1_NAME != wrangler.jsonc database_name while wrangler.jsonc pins a real UUID MUST fail!
    expect(() =>
      resolveDeployTarget(
        {},
        { CLOUDFLARE_D1_NAME: "beacon-other" },
        cfgWithProdRoutesAndDbId,
      ),
    ).toThrow(/CLOUDFLARE_D1_NAME="beacon-other" differs from wrangler\.jsonc/);

    // 5) Overriding --worker-name without D1 override or while inheriting custom domain / health URL MUST fail!
    expect(() =>
      resolveDeployTarget(
        { workerName: "beacon-test" },
        {},
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/without specifying a dedicated D1 database/);

    expect(() =>
      resolveDeployTarget(
        {
          workerName: "beacon-test",
          databaseName: "beacon-test-db",
          databaseId: "11111111-2222-3333-4444-555555555555",
        },
        prodEnv,
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/while still inheriting custom domain/);

    // 6) Mismatched health URL host vs custom domain or worker name MUST fail!
    expect(() =>
      resolveDeployTarget(
        {},
        {
          ...prodEnv,
          CLOUDFLARE_DEPLOY_URL: "https://wrong-host.example.com",
        },
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/does not match configured custom domain/);

    expect(() =>
      resolveDeployTarget(
        { target: "preview" },
        {
          ...prodEnv,
          CLOUDFLARE_PREVIEW_DEPLOY_URL: "https://beacon.acct.workers.dev",
        },
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/points to Worker "beacon", not target Worker "beacon-preview"/);

    // 7) Preview colliding with production Worker, D1 name, D1 UUID, or custom domain MUST fail!
    expect(() =>
      resolveDeployTarget(
        { target: "preview" },
        {
          ...prodEnv,
          CLOUDFLARE_PREVIEW_D1_DATABASE_ID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        },
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/Preview target collision: preview D1 database_id/);

    expect(() =>
      resolveDeployTarget(
        { target: "preview" },
        {
          ...prodEnv,
          CLOUDFLARE_PREVIEW_CUSTOM_DOMAIN: "home.example.com",
        },
        BASE_WRANGLER_CFG,
      ),
    ).toThrow(/Preview target collision: preview custom domain/);
  });

  it("rebases Wrangler paths and strips inherited routes when replaceRoutes is active", () => {
    const baseWithRoutes = {
      ...BASE_WRANGLER_CFG,
      routes: [{ pattern: "prod.example.com", custom_domain: true }],
    };

    const resolvedProd = buildResolvedWranglerConfig(baseWithRoutes, {
      repoRoot: "/repo",
      configDir: "/repo/.wrangler",
      workerName: "my-beacon",
      databaseName: "my-beacon-db",
      databaseId: "12345678-1234-1234-1234-1234567890ab",
      customDomains: parseCustomDomains("https://home.example.com/, nav.example.com"),
      replaceRoutes: true,
    });

    expect(resolvedProd.name).toBe("my-beacon");
    expect(resolvedProd.main).toBe("../apps/server/src/worker.ts");
    expect(resolvedProd.assets.directory).toBe("../apps/web/dist");
    expect(resolvedProd.d1_databases[0]).toEqual({
      binding: "DB",
      database_name: "my-beacon-db",
      database_id: "12345678-1234-1234-1234-1234567890ab",
      migrations_dir: "../packages/db/migrations",
    });
    expect(resolvedProd.routes).toEqual([
      { pattern: "home.example.com", custom_domain: true },
      { pattern: "nav.example.com", custom_domain: true },
    ]);

    const resolvedPreview = buildResolvedWranglerConfig(baseWithRoutes, {
      repoRoot: "/repo",
      configDir: "/repo/.wrangler",
      workerName: "beacon-preview",
      databaseName: "beacon-preview",
      databaseId: PLACEHOLDER_D1_ID,
      customDomains: [],
      replaceRoutes: true,
    });
    expect(resolvedPreview.routes).toBeUndefined();
  });

  it("rejects missing, too-short, or example-placeholder AUTH_PEPPER values", () => {
    expect(isPlaceholderAuthPepper("change-me-to-a-long-random-secret")).toBe(true);
    expect(isPlaceholderAuthPepper("your-long-random-secret")).toBe(true);
    expect(isPlaceholderAuthPepper("9f8e7d6c5b4a39281726354433221100")).toBe(false);

    expect(() => validateAuthPepper("", { required: true })).toThrow(
      /Missing required AUTH_PEPPER/,
    );
    expect(() =>
      collectSecretsToSync({ AUTH_PEPPER: "   " }, { requireAuthPepper: true }),
    ).toThrow(/Missing required AUTH_PEPPER/);
    expect(() => collectSecretsToSync({ AUTH_PEPPER: "too-short" })).toThrow(
      /AUTH_PEPPER is too short/,
    );
    expect(() =>
      collectSecretsToSync(
        { AUTH_PEPPER: "change-me-to-a-long-random-secret" },
        { requireAuthPepper: true },
      ),
    ).toThrow(/example placeholder/);

    expect(
      collectSecretsToSync(
        {
          AUTH_PEPPER: "a-very-long-random-pepper-secret",
          CAIYUN_WEATHER_TOKEN: "  ",
          QWEATHER_API_KEY: "qw-key-456",
          OPENWEATHER_API_KEY: "ow-key-123",
          ALLOWED_ORIGINS: "https://nav.example.com",
        },
        { requireAuthPepper: true },
      ),
    ).toEqual([
      ["AUTH_PEPPER", "a-very-long-random-pepper-secret"],
      ["QWEATHER_API_KEY", "qw-key-456"],
      ["OPENWEATHER_API_KEY", "ow-key-123"],
      ["ALLOWED_ORIGINS", "https://nav.example.com"],
    ]);
  });

  it("writes 0600 JSON secrets files preserving literal $ and guarantees cleanup", async () => {
    const secrets: [string, string][] = [
      ["AUTH_PEPPER", "pepper-with-$LITERAL-${DOLLAR}-12345"],
      ["OPENWEATHER_API_KEY", "ow-abc"],
    ];
    expect(JSON.parse(buildSecretsFileJson(secrets))).toEqual({
      AUTH_PEPPER: "pepper-with-$LITERAL-${DOLLAR}-12345",
      OPENWEATHER_API_KEY: "ow-abc",
    });

    let capturedPath = "";
    await withTemporarySecretsFile(secrets, async (filePath: string) => {
      capturedPath = filePath;
      expect(existsSync(filePath)).toBe(true);
      if (process.platform !== "win32") {
        expect(statSync(filePath).mode & 0o777).toBe(0o600);
      }
      expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({
        AUTH_PEPPER: "pepper-with-$LITERAL-${DOLLAR}-12345",
        OPENWEATHER_API_KEY: "ow-abc",
      });
    });
    expect(existsSync(capturedPath)).toBe(false);

    let errPath = "";
    await expect(
      withTemporarySecretsFile(secrets, async (filePath: string) => {
        errPath = filePath;
        throw new Error("simulated deploy failure");
      }),
    ).rejects.toThrow(/simulated deploy failure/);
    expect(existsSync(errPath)).toBe(false);
  });

  it("confirms the workspace-locked Wrangler CLI supports deploy --secrets-file", () => {
    const { cmd, prefixArgs } = resolveWranglerCommand(REPO_ROOT);
    expect(cmd).toMatch(/wrangler/);
    const helpRes = spawnSync(cmd, [...prefixArgs, "deploy", "--help"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    expect(helpRes.status).toBe(0);
    expect(helpRes.stdout).toContain("--secrets-file");
  });

  it("preflights AUTH_PEPPER before any remote D1 or Worker write", async () => {
    const checkNeverCalled = vi.fn();

    await expect(
      preflightAuthPepper({
        apply: true,
        syncSecrets: true,
        workerName: "beacon-test",
        vars: {},
        baseConfig: {},
        checkRemoteWorker: checkNeverCalled,
      }),
    ).rejects.toThrow(/Missing required AUTH_PEPPER/);
    expect(checkNeverCalled).not.toHaveBeenCalled();

    await expect(
      preflightAuthPepper({
        apply: true,
        syncSecrets: false,
        workerName: "beacon-new",
        vars: {},
        baseConfig: {},
        checkRemoteWorker: async () => ({
          workerExists: false,
          hasAuthPepper: false,
        }),
      }),
    ).rejects.toThrow(/does not exist yet \(initial deploy\)/);

    await expect(
      preflightAuthPepper({
        apply: true,
        syncSecrets: false,
        workerName: "beacon-misconfigured",
        vars: {},
        baseConfig: {},
        checkRemoteWorker: async () => ({
          workerExists: true,
          hasAuthPepper: false,
        }),
      }),
    ).rejects.toThrow(/does not have secret AUTH_PEPPER configured/);

    const existingOk = await preflightAuthPepper({
      apply: true,
      syncSecrets: false,
      workerName: "beacon-prod",
      vars: {},
      baseConfig: {},
      checkRemoteWorker: async () => ({
        workerExists: true,
        hasAuthPepper: true,
      }),
    });
    expect(existingOk.workerExists).toBe(true);
    expect(existingOk.remoteHasAuthPepper).toBe(true);

    const initialOk = await preflightAuthPepper({
      apply: true,
      syncSecrets: true,
      workerName: "beacon-new",
      vars: { AUTH_PEPPER: "9f8e7d6c5b4a39281726354433221100" },
      baseConfig: {},
      checkRemoteWorker: async () => ({
        workerExists: false,
        hasAuthPepper: false,
      }),
    });
    expect(initialOk.workerExists).toBe(false);
    expect(initialOk.secretsToSync).toEqual([
      ["AUTH_PEPPER", "9f8e7d6c5b4a39281726354433221100"],
    ]);
  });

  it("resolves and verifies mandatory post-deploy /api/health URLs", async () => {
    expect(
      resolveDeployedHealthUrl({
        explicitUrl: "https://nav.example.com/",
      }),
    ).toBe("https://nav.example.com/api/health");

    expect(
      resolveDeployedHealthUrl({
        deployOutput:
          "\x1b[32mDeployed beacon-tmp triggers (0.52 sec)\x1b[0m\n  https://beacon-tmp.acct.workers.dev\n",
      }),
    ).toBe("https://beacon-tmp.acct.workers.dev/api/health");

    expect(
      resolveDeployedHealthUrl({
        deployOutput: "Deployed beacon triggers\n  home.example.org (custom domain)\n",
      }),
    ).toBe("https://home.example.org/api/health");

    expect(() => resolveDeployedHealthUrl({ deployOutput: "Uploaded only" })).toThrow(
      /Mandatory post-deploy \/api\/health check could not determine/,
    );

    let calls = 0;
    const mockFetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('{"error":"edge warming"}', { status: 503 });
      }
      return new Response('{"status":"ok","schemaVersion":0}', { status: 200 });
    });

    const ok = await verifyDeployedHealth("https://beacon-tmp.acct.workers.dev/api/health", {
      fetchImpl: mockFetch as unknown as typeof fetch,
      maxAttempts: 3,
      retryDelayMs: 1,
      sleepImpl: async () => {},
    });
    expect(ok.attempts).toBe(2);
    expect(ok.body).toEqual({ status: "ok", schemaVersion: 0 });

    const brokenFetch = vi.fn(async () =>
      new Response('{"error":"Server misconfigured"}', { status: 500 }),
    );
    await expect(
      verifyDeployedHealth("https://beacon-tmp.acct.workers.dev/api/health", {
        fetchImpl: brokenFetch as unknown as typeof fetch,
        maxAttempts: 2,
        retryDelayMs: 1,
        sleepImpl: async () => {},
      }),
    ).rejects.toThrow(/Mandatory post-deploy health check failed after 2 attempts/);
  });

  it("defaults CLI to dry-run unless --apply is explicitly passed", () => {
    expect(parseDeployArgs([])).toMatchObject({
      dryRun: true,
      apply: false,
    });

    expect(
      parseDeployArgs([
        "--target",
        "preview",
        "--apply",
        "--skip-build-if-present",
        "--create-db",
        "--sync-secrets",
        "--worker-name",
        "beacon-stage",
        "--database-name",
        "beacon-stage-db",
        "--health-url",
        "https://nav-stage.example.com",
        "--env",
        "staging",
      ]),
    ).toMatchObject({
      dryRun: false,
      apply: true,
      target: "preview",
      skipBuildIfPresent: true,
      createDb: true,
      syncSecrets: true,
      workerName: "beacon-stage",
      databaseName: "beacon-stage-db",
      healthUrl: "https://nav-stage.example.com",
      envName: "staging",
    });

    expect(() => parseDeployArgs(["--dry-run", "--apply"])).toThrow(
      /Cannot combine --dry-run and --apply/,
    );
    expect(() => parseDeployArgs(["--bogus"])).toThrow(/Unknown option/);
  });

  it("keeps Deploy-to-Cloudflare buttons pointed at upstream, workflow paired by target_env, and health check mandatory", () => {
    for (const rel of ["README.md", "docs/cloudflare-deploy.md"]) {
      const content = readFileSync(path.join(REPO_ROOT, rel), "utf8");
      const matches = [
        ...content.matchAll(
          /https:\/\/deploy\.workers\.cloudflare\.com\/\?url=[^\s)]+/g,
        ),
      ].map((m) => m[0]);
      expect(matches.length, `${rel} deploy button`).toBeGreaterThan(0);
      for (const url of matches) {
        expect(url).toBe(UPSTREAM_DEPLOY_BUTTON_URL);
      }
    }

    const workflow = readFileSync(
      path.join(REPO_ROOT, ".github", "workflows", "deploy-cloudflare.yml"),
      "utf8",
    );
    expect(workflow).toMatch(/target_env:\s*\n(?:\s+.*\n)*?\s+default:\s*preview/);
    expect(workflow).toMatch(/dry_run:\s*\n(?:\s+.*\n)*?\s+default:\s*true/);
    expect(workflow).not.toContain("inputs.d1_database_name");
    expect(workflow).not.toContain("inputs.worker_name");
    expect(workflow).toContain("CLOUDFLARE_PREVIEW_D1_DATABASE_ID");
    expect(workflow).toContain("TRIMMED_PEPPER");
    expect(workflow).toContain("--apply");
    expect(workflow).not.toContain("&& vars.CLOUDFLARE_DEPLOY_URL != ''");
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
