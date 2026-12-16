/**
 * Best-effort workerd smoke runner.
 *
 * Windows + @cloudflare/vitest-pool-workers currently fails at runtime start
 * with: No such module "cloudflare:test-internal" (workers-sdk #14214-class).
 * workerd binary itself installs; the Vitest pool cannot boot here.
 *
 * Default on win32: skip full pool (exit 0) after printing the note.
 * FORCE_WORKERD=1 forces the pool run on any OS (expect fail on this host).
 */

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");
const force = process.env.FORCE_WORKERD === "1";
const isWin = process.platform === "win32";

if (isWin && !force) {
  console.log(
    [
      "[test:workerd] SKIP full workerd pool on win32.",
      "  Reason: @cloudflare/vitest-pool-workers fails to start workerd with",
      '  "No such module cloudflare:test-internal" (Windows host).',
      "  workerd binary is installed; pool boot still fails.",
      "  Source-level isolation runs via default vitest (worker.isolation.test.ts).",
      "  Override: FORCE_WORKERD=1 pnpm --filter @beacon/server run test:workerd",
      "  Linux/CI: run this script without FORCE_WORKERD to execute the pool suite.",
    ].join("\n")
  );
  process.exit(0);
}

const result = spawnSync(
  process.execPath,
  [
    path.join(serverRoot, "node_modules/vitest/vitest.mjs"),
    "run",
    "--config",
    "vitest.workerd.config.ts",
  ],
  {
    cwd: serverRoot,
    stdio: "inherit",
    env: process.env,
    shell: false,
  }
);

// Fallback if package-local vitest path differs (pnpm layout).
if (result.error || result.status === null) {
  const viaNpx = spawnSync("npx", ["vitest", "run", "--config", "vitest.workerd.config.ts"], {
    cwd: serverRoot,
    stdio: "inherit",
    env: process.env,
    shell: true,
  });
  process.exit(viaNpx.status ?? 1);
}

process.exit(result.status ?? 1);
