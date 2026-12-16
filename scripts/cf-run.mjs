/**
 * Run a command with Cloudflare credentials injected from `.dev.vars`.
 *
 * Why this exists: sourcing `.dev.vars` from bash (`. ./.dev.vars`) keeps the
 * trailing \r that PowerShell writes on Windows, which corrupts the token
 * inside the Authorization header and fails with a confusing 400. This reads
 * the file with a CRLF-tolerant parser and passes values via the child's env,
 * so the secret never appears in a command line, shell history, or the repo.
 *
 * Usage: node scripts/cf-run.mjs npx wrangler d1 create beacon
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

/** Parse KEY=VALUE lines; tolerates CRLF, comments, and wrapping quotes. */
export function parseDevVars(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim().replace(/\r+$/, "");
    if (
      value.length > 1 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const argv = process.argv.slice(2);

/** True when this file is the entry point, not an import (parseDevVars reuse). */
const isMain = process.argv[1]
  ? import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, "/")}`).href ||
    process.argv[1].endsWith("cf-run.mjs")
  : false;

if (isMain) {
  if (argv.length === 0) {
    console.error("usage: node scripts/cf-run.mjs <command> [args...]");
    process.exit(1);
  }
  runWithCredentials(argv);
}

/** Spawn `[cmd, ...args]` with the token injected from .dev.vars. */
function runWithCredentials(args) {
  let vars = {};
  try {
    vars = parseDevVars(
      readFileSync(new URL("../.dev.vars", import.meta.url), "utf8"),
    );
  } catch {
    console.error("ERROR: .dev.vars not found in the repo root.");
    process.exit(1);
  }

  if (!vars.CLOUDFLARE_API_TOKEN) {
    console.error("ERROR: CLOUDFLARE_API_TOKEN missing from .dev.vars");
    process.exit(1);
  }

  const [cmd, ...rest] = args;
  const child = spawn(cmd, rest, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      CLOUDFLARE_API_TOKEN: vars.CLOUDFLARE_API_TOKEN,
      ...(vars.CLOUDFLARE_ACCOUNT_ID
        ? { CLOUDFLARE_ACCOUNT_ID: vars.CLOUDFLARE_ACCOUNT_ID }
        : {}),
      // Non-interactive: fail fast instead of hanging on a prompt.
      CI: process.env.CI ?? "1",
    },
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      console.error(`\n[cf-run] killed by ${signal}`);
      process.exit(1);
    }
    process.exit(code ?? 0);
  });
  child.on("error", (err) => {
    console.error(`[cf-run] failed to start: ${err.message}`);
    process.exit(1);
  });
}
