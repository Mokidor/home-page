/**
 * Automated Cloudflare Workers + D1 deployment script for Beacon.
 *
 * Safety invariants:
 *   1. Dry-run by default: running without `--apply` only bundles the Worker and
 *      validates configuration locally — zero remote D1 or Worker mutations.
 *   2. Fail-fast secret preflight: when `--apply` is passed, `AUTH_PEPPER` is
 *      validated BEFORE any remote write (`d1 create`, `d1 migrations apply`,
 *      `wrangler deploy`, or `wrangler secret put`). A missing/short/placeholder
 *      `AUTH_PEPPER` can never leave remote D1 migrated while `/api/*` returns 500.
 *   3. Never dirties tracked `wrangler.jsonc` (writes temporary overrides to
 *      gitignored `.wrangler/deploy.json`).
 *
 * Usage:
 *   node scripts/cf-deploy.mjs [options]
 *
 * Options:
 *   --dry-run                Bundle Worker and validate config locally (default)
 *   --apply                  Execute remote D1 migrations, Worker deploy, and optional secret sync
 *   --skip-build             Skip `pnpm build`
 *   --skip-build-if-present  Skip `pnpm build` when apps/web/dist/index.html already exists
 *   --skip-migrations        Skip `wrangler d1 migrations apply DB --remote`
 *   --create-db              Auto-create the D1 database if no real database_id is found
 *   --sync-secrets           Upload AUTH_PEPPER (and optional weather/origin vars) as secrets
 *   --worker-name <name>     Override Worker name (or env CLOUDFLARE_WORKER_NAME)
 *   --database-name <name>   Override D1 database name (or env CLOUDFLARE_D1_NAME)
 *   --database-id <uuid>     Override D1 database ID (or env CLOUDFLARE_D1_DATABASE_ID)
 *   --custom-domain <hosts>  Comma-separated custom domain(s) (or env CLOUDFLARE_CUSTOM_DOMAIN)
 *   --env <name>             Wrangler environment name
 *   --help                   Show this message
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import {
  REPO_ROOT,
  buildCloudflareEnv,
  loadOptionalDevVars,
  resolveWranglerCommand,
} from "./cf-wrangler.mjs";

export const PLACEHOLDER_D1_ID = "00000000-0000-0000-0000-000000000000";
export const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const MIN_AUTH_PEPPER_LENGTH = 16;

const PLACEHOLDER_PEPPER_VALUES = new Set([
  "change-me",
  "change-me-to-a-long-random-secret",
  "your-long-random-secret",
  "replace-with-a-long-random-secret",
]);

const SECRET_KEYS = [
  "AUTH_PEPPER",
  "CAIYUN_WEATHER_TOKEN",
  "QWEATHER_API_KEY",
  "QWEATHER_API_HOST",
  "OPENWEATHER_API_KEY",
  "ALLOWED_ORIGINS",
  "COOKIE_SECURE",
];

/**
 * Strip `//` and `/* ... *\/` comments and trailing commas from JSONC text
 * while keeping string literals intact.
 */
export function stripJsoncComments(raw) {
  let out = "";
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    out += ch;
  }

  // Remove trailing commas before closing `}` or `]`.
  return out.replace(/,(\s*[}\]])/g, "$1");
}

/** Parse a Wrangler `.jsonc` file into a plain JS object. */
export function parseWranglerJsonc(raw) {
  return JSON.parse(stripJsoncComments(raw));
}

/** True when a D1 database_id is empty or the repo's all-zero placeholder. */
export function isPlaceholderDatabaseId(id) {
  if (typeof id !== "string") return true;
  const trimmed = id.trim();
  return trimmed === "" || trimmed === PLACEHOLDER_D1_ID;
}

/** True when AUTH_PEPPER is an example placeholder from docs / .dev.vars.example. */
export function isPlaceholderAuthPepper(value) {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return (
    PLACEHOLDER_PEPPER_VALUES.has(normalized) ||
    normalized.startsWith("change-me")
  );
}

/**
 * Validate AUTH_PEPPER without ever embedding its value in error messages.
 * Returns the trimmed pepper string when present and valid, or `null` when
 * omitted and `required` is false.
 */
export function validateAuthPepper(raw, { required = false } = {}) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "") {
    if (required) {
      throw new Error(
        `Missing required AUTH_PEPPER (require ${MIN_AUTH_PEPPER_LENGTH}+ characters). ` +
          `Set AUTH_PEPPER in environment or .dev.vars before syncing secrets.`,
      );
    }
    return null;
  }
  if (value.length < MIN_AUTH_PEPPER_LENGTH) {
    throw new Error(
      `AUTH_PEPPER is too short (${value.length} chars; require ${MIN_AUTH_PEPPER_LENGTH}+ characters).`,
    );
  }
  if (isPlaceholderAuthPepper(value)) {
    throw new Error(
      "AUTH_PEPPER is still set to an example placeholder; replace it with a real random secret (e.g. `openssl rand -hex 32`).",
    );
  }
  return value;
}

/**
 * Find an existing D1 database UUID by exact name from `wrangler d1 list --json`.
 */
export function parseD1ListJson(stdout, targetName) {
  const start = stdout.indexOf("[");
  const end = stdout.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return null;
  const list = JSON.parse(stdout.slice(start, end + 1));
  if (!Array.isArray(list)) return null;
  const match = list.find(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      entry.name === targetName &&
      typeof entry.uuid === "string" &&
      !isPlaceholderDatabaseId(entry.uuid),
  );
  return match ? match.uuid : null;
}

/**
 * Parse secret names returned by `wrangler secret list --format json`.
 */
export function parseSecretListJson(stdout) {
  if (typeof stdout !== "string") return [];
  const start = stdout.indexOf("[");
  const end = stdout.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return [];
  const list = JSON.parse(stdout.slice(start, end + 1));
  if (!Array.isArray(list)) return [];
  return list
    .filter((entry) => entry && typeof entry === "object" && typeof entry.name === "string")
    .map((entry) => entry.name);
}

/** True when `wrangler secret list --format json` output contains `secretName`. */
export function hasRemoteSecret(stdout, secretName = "AUTH_PEPPER") {
  return parseSecretListJson(stdout).includes(secretName);
}

/**
 * Extract the created D1 UUID from `wrangler d1 create <name>` stdout.
 */
export function parseCreatedD1Id(stdout) {
  const explicit = stdout.match(
    /database_id["'\s:=]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i,
  );
  if (explicit?.[1]) return explicit[1];
  const fallback = stdout.match(UUID_RE);
  return fallback?.[0] ?? null;
}

/**
 * Parse comma-separated custom domain hostnames, stripping any leading scheme.
 */
export function parseCustomDomains(raw) {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((entry) =>
      entry
        .trim()
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, ""),
    )
    .filter(Boolean);
}

/**
 * Rebase a repo-root-relative path so it remains valid from `configDir`.
 */
function rebasePath(relPath, repoRoot, configDir) {
  if (typeof relPath !== "string" || relPath.trim() === "") return relPath;
  const abs = path.resolve(repoRoot, relPath);
  return path.relative(configDir, abs).split(path.sep).join("/");
}

/**
 * Build a resolved Wrangler JSON config suitable for writing into `.wrangler/`
 * without modifying tracked `wrangler.jsonc`.
 */
export function buildResolvedWranglerConfig(
  baseConfig,
  {
    repoRoot = REPO_ROOT,
    configDir = path.join(REPO_ROOT, ".wrangler"),
    workerName,
    databaseName,
    databaseId,
    customDomains = [],
  } = {},
) {
  const next = structuredClone(baseConfig);

  if (workerName) {
    next.name = workerName;
  }
  if (typeof next.main === "string") {
    next.main = rebasePath(next.main, repoRoot, configDir);
  }
  if (next.assets && typeof next.assets.directory === "string") {
    next.assets.directory = rebasePath(next.assets.directory, repoRoot, configDir);
  }
  if (Array.isArray(next.d1_databases)) {
    next.d1_databases = next.d1_databases.map((db) => {
      const updated = { ...db };
      if (typeof updated.migrations_dir === "string") {
        updated.migrations_dir = rebasePath(
          updated.migrations_dir,
          repoRoot,
          configDir,
        );
      }
      if (updated.binding === "DB") {
        if (databaseName) updated.database_name = databaseName;
        if (databaseId) updated.database_id = databaseId;
      }
      return updated;
    });
  }
  if (customDomains.length > 0) {
    next.routes = customDomains.map((pattern) => ({
      pattern,
      custom_domain: true,
    }));
  }

  return next;
}

/**
 * Select non-empty Worker secrets to upload. Validates AUTH_PEPPER length and
 * placeholder status; requires AUTH_PEPPER when `requireAuthPepper` is true.
 * Never returns secret values in error messages.
 */
export function collectSecretsToSync(vars, { requireAuthPepper = false } = {}) {
  const validatedPepper = validateAuthPepper(vars?.AUTH_PEPPER, {
    required: requireAuthPepper,
  });

  const out = [];
  if (validatedPepper !== null) {
    out.push(["AUTH_PEPPER", validatedPepper]);
  }

  for (const key of SECRET_KEYS) {
    if (key === "AUTH_PEPPER") continue;
    const raw = vars?.[key];
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    if (value === "") continue;
    out.push([key, value]);
  }
  return out;
}

/**
 * Preflight AUTH_PEPPER BEFORE any remote D1 or Worker write.
 *
 * - Always validates any locally provided AUTH_PEPPER (and requires it whenever
 *   `syncSecrets` is enabled).
 * - On live deploys (`apply === true`):
 *   - Probes read-only remote Worker secret metadata (`checkRemoteWorker`) so we
 *     know whether the Worker already exists and whether `AUTH_PEPPER` is already
 *     configured remotely.
 *   - If `syncSecrets` is false and the remote Worker either does not exist yet
 *     (initial deploy) or lacks `AUTH_PEPPER`, aborts BEFORE `d1 create`,
 *     `d1 migrations apply --remote`, or `wrangler deploy`.
 */
export async function preflightAuthPepper({
  apply,
  syncSecrets,
  workerName,
  vars,
  baseConfig,
  checkRemoteWorker,
}) {
  const secretsToSync = collectSecretsToSync(vars, {
    requireAuthPepper: syncSecrets,
  });

  if (!apply) {
    return {
      secretsToSync,
      workerExists: false,
      remoteHasAuthPepper: false,
    };
  }

  const configPepper = validateAuthPepper(baseConfig?.vars?.AUTH_PEPPER, {
    required: false,
  });

  const remote = await checkRemoteWorker();

  if (!syncSecrets && !remote.hasAuthPepper && configPepper === null) {
    const reason = remote.workerExists
      ? `remote Worker "${workerName}" does not have secret AUTH_PEPPER configured`
      : `remote Worker "${workerName}" does not exist yet (initial deploy)`;
    throw new Error(
      `Refusing to run remote D1 migrations or deploy Worker: ${reason}, and --sync-secrets was not enabled.\n` +
        `Set a real AUTH_PEPPER (16+ chars) in environment or .dev.vars and rerun with --apply --sync-secrets, ` +
        `or configure AUTH_PEPPER on Worker "${workerName}" first.`,
    );
  }

  return {
    secretsToSync,
    workerExists: remote.workerExists,
    remoteHasAuthPepper: remote.hasAuthPepper,
  };
}

/**
 * Parse CLI arguments for `cf-deploy.mjs`.
 * Defaults to `dryRun: true` (`apply: false`) unless `--apply` is passed.
 */
export function parseDeployArgs(argv) {
  let explicitDryRun = false;
  let explicitApply = false;

  const opts = {
    dryRun: true,
    apply: false,
    skipBuild: false,
    skipBuildIfPresent: false,
    skipMigrations: false,
    createDb: false,
    syncSecrets: false,
    workerName: undefined,
    databaseName: undefined,
    databaseId: undefined,
    customDomain: undefined,
    envName: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      explicitDryRun = true;
    } else if (arg === "--apply") {
      explicitApply = true;
    } else if (arg === "--skip-build") {
      opts.skipBuild = true;
    } else if (arg === "--skip-build-if-present") {
      opts.skipBuildIfPresent = true;
    } else if (arg === "--skip-migrations") {
      opts.skipMigrations = true;
    } else if (arg === "--create-db") {
      opts.createDb = true;
    } else if (arg === "--sync-secrets") {
      opts.syncSecrets = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--worker-name") {
      opts.workerName = argv[++i];
    } else if (arg === "--database-name") {
      opts.databaseName = argv[++i];
    } else if (arg === "--database-id") {
      opts.databaseId = argv[++i];
    } else if (arg === "--custom-domain") {
      opts.customDomain = argv[++i];
    } else if (arg === "--env" || arg === "-e") {
      opts.envName = argv[++i];
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (explicitDryRun && explicitApply) {
    throw new Error("Cannot combine --dry-run and --apply.");
  }

  opts.apply = explicitApply;
  opts.dryRun = !explicitApply;
  return opts;
}

function runCommand(cmd, args, { env, cwd = REPO_ROOT, capture = false, stdinText } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env,
      shell: process.platform === "win32",
      stdio: [
        stdinText !== undefined ? "pipe" : "inherit",
        capture ? "pipe" : "inherit",
        capture ? "pipe" : "inherit",
      ],
    });

    let stdout = "";
    let stderr = "";
    if (capture) {
      child.stdout?.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr?.on("data", (chunk) => {
        stderr += chunk.toString();
      });
    }

    if (stdinText !== undefined && child.stdin) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }

    child.on("error", (err) => reject(err));
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new Error(`Command ${cmd} terminated by signal ${signal}`));
        return;
      }
      if ((code ?? 0) !== 0) {
        const detail = capture && (stderr || stdout) ? `\n${stderr || stdout}` : "";
        const err = new Error(
          `Command failed (${code}): ${cmd} ${args.join(" ")}${detail}`,
        );
        err.stdout = stdout;
        err.stderr = stderr;
        err.exitCode = code;
        reject(err);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function runWrangler(args, options) {
  const { cmd, prefixArgs } = resolveWranglerCommand(REPO_ROOT);
  return runCommand(cmd, [...prefixArgs, ...args], options);
}

async function inspectRemoteWorkerSecrets(workerName, envName, cfEnv) {
  const secretListArgs = ["secret", "list", "--format", "json", "--name", workerName];
  if (envName) {
    secretListArgs.push("--env", envName);
  }
  try {
    const res = await runWrangler(secretListArgs, {
      env: cfEnv,
      capture: true,
    });
    return {
      workerExists: true,
      hasAuthPepper: hasRemoteSecret(res.stdout, "AUTH_PEPPER"),
    };
  } catch (err) {
    const combined = `${err?.stderr ?? ""}\n${err?.stdout ?? ""}\n${err?.message ?? ""}`;
    if (/not found|10007|does not exist/i.test(combined)) {
      return {
        workerExists: false,
        hasAuthPepper: false,
      };
    }
    throw err;
  }
}

async function uploadSecrets(secrets, configArgs, cfEnv) {
  for (const [key, value] of secrets) {
    console.log(
      `[cf-deploy] Uploading Worker secret ${key} (length ${value.length})...`,
    );
    await runWrangler(["secret", "put", key, ...configArgs], {
      env: cfEnv,
      stdinText: value,
    });
  }
}

function printHelp() {
  console.log(`Beacon Cloudflare Workers + D1 deploy helper

Usage: node scripts/cf-deploy.mjs [options]

Default mode is --dry-run (no remote D1 or Worker changes). Pass --apply to deploy.

Options:
  --dry-run                Bundle Worker and check config locally (default; no remote writes)
  --apply                  Execute remote D1 migrations, Worker deploy, and optional secret sync
  --skip-build             Skip workspace build step
  --skip-build-if-present  Skip build when apps/web/dist/index.html already exists
  --skip-migrations        Skip remote D1 migrations
  --create-db              Auto-create D1 database when missing (requires --apply)
  --sync-secrets           Upload AUTH_PEPPER & optional Worker secrets (validated before writes)
  --worker-name <name>     Override Worker name (env: CLOUDFLARE_WORKER_NAME)
  --database-name <name>   Override D1 database name (env: CLOUDFLARE_D1_NAME)
  --database-id <uuid>     Override D1 database ID (env: CLOUDFLARE_D1_DATABASE_ID)
  --custom-domain <hosts>  Comma-separated custom domain(s) (env: CLOUDFLARE_CUSTOM_DOMAIN)
  --env <name>             Wrangler environment name
  --help                   Show this help text`);
}

async function main() {
  const opts = parseDeployArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const devVars = loadOptionalDevVars(REPO_ROOT);
  const combinedVars = { ...devVars, ...process.env };
  const cfEnv = {
    ...buildCloudflareEnv(process.env, devVars),
    CI: process.env.CI ?? "1",
  };

  const wranglerPath = path.join(REPO_ROOT, "wrangler.jsonc");
  const baseConfig = parseWranglerJsonc(readFileSync(wranglerPath, "utf8"));
  const dbBinding = Array.isArray(baseConfig.d1_databases)
    ? baseConfig.d1_databases.find((db) => db.binding === "DB")
    : undefined;

  if (!dbBinding) {
    throw new Error("wrangler.jsonc is missing a D1 binding named DB.");
  }

  const workerName =
    opts.workerName || combinedVars.CLOUDFLARE_WORKER_NAME || baseConfig.name;
  const databaseName =
    opts.databaseName || combinedVars.CLOUDFLARE_D1_NAME || dbBinding.database_name;
  let databaseId =
    opts.databaseId || combinedVars.CLOUDFLARE_D1_DATABASE_ID || dbBinding.database_id;
  const customDomains = parseCustomDomains(
    opts.customDomain || combinedVars.CLOUDFLARE_CUSTOM_DOMAIN || "",
  );
  const createDb =
    opts.createDb ||
    combinedVars.CLOUDFLARE_CREATE_D1 === "1" ||
    combinedVars.CLOUDFLARE_CREATE_D1 === "true";

  // 0) Preflight secret validation BEFORE any build or remote D1/Worker write!
  if (opts.apply) {
    console.log(
      `[cf-deploy] Preflight checking AUTH_PEPPER for Worker "${workerName}"...`,
    );
  }
  const preflight = await preflightAuthPepper({
    apply: opts.apply,
    syncSecrets: opts.syncSecrets,
    workerName,
    vars: combinedVars,
    baseConfig,
    checkRemoteWorker: () =>
      inspectRemoteWorkerSecrets(workerName, opts.envName, cfEnv),
  });

  // 1) Build web assets unless skipped.
  const distIndex = path.join(REPO_ROOT, "apps", "web", "dist", "index.html");
  const shouldBuild =
    !opts.skipBuild && !(opts.skipBuildIfPresent && existsSync(distIndex));
  if (shouldBuild) {
    console.log("[cf-deploy] Building workspace assets...");
    const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
    await runCommand(pnpmCmd, ["build"], { env: cfEnv });
  } else {
    console.log("[cf-deploy] Using existing apps/web/dist build.");
  }

  // 2) Resolve D1 database_id only on live deploy (--apply). Dry-run never calls remote D1 APIs.
  if (opts.apply && isPlaceholderDatabaseId(databaseId)) {
    console.log(
      `[cf-deploy] Looking up existing D1 database "${databaseName}"...`,
    );
    const listRes = await runWrangler(["d1", "list", "--json"], {
      env: cfEnv,
      capture: true,
    });
    const foundId = parseD1ListJson(listRes.stdout, databaseName);
    if (foundId) {
      databaseId = foundId;
      console.log(`[cf-deploy] Found D1 database "${databaseName}" (${databaseId}).`);
    } else if (createDb) {
      console.log(`[cf-deploy] Creating D1 database "${databaseName}"...`);
      const createRes = await runWrangler(["d1", "create", databaseName], {
        env: cfEnv,
        capture: true,
      });
      const createdId = parseCreatedD1Id(createRes.stdout);
      if (!createdId) {
        throw new Error(
          `Created D1 database "${databaseName}", but could not parse database_id from Wrangler output.`,
        );
      }
      databaseId = createdId;
      console.log(
        `[cf-deploy] Created D1 database "${databaseName}" (${databaseId}).`,
      );
    } else {
      throw new Error(
        `D1 database "${databaseName}" not found and wrangler.jsonc still has the placeholder database_id.\n` +
          `Set CLOUDFLARE_D1_DATABASE_ID, update wrangler.jsonc, or rerun with --apply --create-db.`,
      );
    }
  }

  // 3) Generate a temporary resolved Wrangler config only when overriding values.
  const needsOverrideConfig =
    workerName !== baseConfig.name ||
    databaseName !== dbBinding.database_name ||
    databaseId !== dbBinding.database_id ||
    customDomains.length > 0;

  let configPath = wranglerPath;
  if (needsOverrideConfig) {
    const configDir = path.join(REPO_ROOT, ".wrangler");
    mkdirSync(configDir, { recursive: true });
    configPath = path.join(configDir, "deploy.json");
    const resolved = buildResolvedWranglerConfig(baseConfig, {
      repoRoot: REPO_ROOT,
      configDir,
      workerName,
      databaseName,
      databaseId,
      customDomains,
    });
    writeFileSync(configPath, `${JSON.stringify(resolved, null, 2)}\n`, "utf8");
    console.log(
      `[cf-deploy] Wrote resolved Wrangler config to ${path.relative(REPO_ROOT, configPath)}.`,
    );
  }

  const configArgs = ["--config", configPath];
  if (opts.envName) {
    configArgs.push("--env", opts.envName);
  }

  // 4) Default dry-run stops after validating the Worker bundle and bindings locally.
  if (opts.dryRun) {
    console.log("[cf-deploy] Running Wrangler dry-run bundle check (no remote changes)...");
    await runWrangler(["deploy", "--dry-run", ...configArgs], { env: cfEnv });
    console.log(
      "[cf-deploy] Dry-run completed cleanly (no remote changes made). Pass --apply to deploy to Cloudflare.",
    );
    return;
  }

  // 5) When the Worker already exists and --sync-secrets is requested, sync
  //    already-validated secrets BEFORE running remote D1 migrations or code deploy.
  let secretsUploaded = false;
  if (opts.syncSecrets && preflight.workerExists) {
    await uploadSecrets(preflight.secretsToSync, configArgs, cfEnv);
    secretsUploaded = true;
  }

  // 6) Apply remote D1 migrations against binding name DB.
  if (!opts.skipMigrations) {
    console.log("[cf-deploy] Applying remote D1 migrations (binding: DB)...");
    await runWrangler(
      ["d1", "migrations", "apply", "DB", "--remote", ...configArgs],
      { env: cfEnv },
    );
  }

  // 7) Deploy Worker + Static Assets (keep dashboard-configured plain vars intact).
  console.log(`[cf-deploy] Deploying Worker "${workerName}"...`);
  await runWrangler(["deploy", "--keep-vars", ...configArgs], { env: cfEnv });

  // 8) For brand-new Workers created in step 7, immediately attach the secrets
  //    that were already validated in step 0 preflight.
  if (opts.syncSecrets && !secretsUploaded) {
    await uploadSecrets(preflight.secretsToSync, configArgs, cfEnv);
  }

  console.log("[cf-deploy] Deployment complete.");
}

const isMain = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;

if (isMain) {
  main().catch((err) => {
    console.error(`[cf-deploy] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
