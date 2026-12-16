/**
 * Upload AUTH_PEPPER from `.dev.vars` as a Worker secret.
 *
 * `wrangler secret put` reads the value from stdin, so this pipes it in rather
 * than putting it on a command line. The value is never printed — only its
 * length, so a truncated or CRLF-polluted pepper is still detectable.
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

import { parseDevVars } from "./cf-run.mjs";

const vars = parseDevVars(
  readFileSync(new URL("../.dev.vars", import.meta.url), "utf8"),
);

const token = vars.CLOUDFLARE_API_TOKEN;
const pepper = vars.AUTH_PEPPER;

if (!token) {
  console.error("ERROR: CLOUDFLARE_API_TOKEN missing from .dev.vars");
  process.exit(1);
}
if (!pepper || pepper.length < 16) {
  console.error(
    `ERROR: AUTH_PEPPER missing or too short (${pepper ? pepper.length : 0} chars; want 16+).`,
  );
  process.exit(1);
}
console.log(`AUTH_PEPPER length ${pepper.length} - uploading as a Worker secret`);

const child = spawn("npx", ["wrangler", "secret", "put", "AUTH_PEPPER"], {
  stdio: ["pipe", "inherit", "inherit"],
  shell: process.platform === "win32",
  env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CI: "1" },
});

child.stdin.write(pepper);
child.stdin.end();

child.on("exit", (code) => process.exit(code ?? 0));
child.on("error", (err) => {
  console.error(`failed to start wrangler: ${err.message}`);
  process.exit(1);
});
