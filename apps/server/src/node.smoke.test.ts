/**
 * Task 8.3 — Node entry process-level smoke tests.
 * Temp file DB: migrate before listen, health reachable, missing AUTH_PEPPER → non-zero exit.
 * Requirements: 2.5, 2.8, 29.5
 */

import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(serverRoot, "../..");
const nodeEntry = path.join(__dirname, "node.ts");
const workerEntry = path.join(__dirname, "worker.ts");

const SMOKE_PEPPER = "smoke-test-auth-pepper-not-for-production";
const START_TIMEOUT_MS = 60_000;
const HEALTH_POLL_MS = 150;

const children: ChildProcess[] = [];

afterEach(async () => {
  while (children.length > 0) {
    const child = children.pop();
    if (!child || child.exitCode !== null || child.killed) continue;
    child.kill("SIGTERM");
    await waitForExit(child, 5_000).catch(() => {
      child.kill("SIGKILL");
    });
  }
});

describe("node entry smoke (task 8.3)", () => {
  it("exits non-zero when AUTH_PEPPER is missing", async () => {
    const env = baseEnv();
    delete env.AUTH_PEPPER;

    const { code, stderr } = await runToExit(nodeEntry, env, 30_000);

    expect(code).not.toBe(0);
    expect(code).toBe(1);
    expect(stderr).toMatch(/AUTH_PEPPER is required/i);
  });

  it("migrates before listen and serves GET /api/health", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "beacon-node-smoke-"));
    const dbFile = path.join(tmpDir, "beacon.db").replace(/\\/g, "/");
    const databaseUrl = `file:${dbFile}`;
    const port = await getFreePort();

    const env = {
      ...baseEnv(),
      AUTH_PEPPER: SMOKE_PEPPER,
      DATABASE_URL: databaseUrl,
      PORT: String(port),
    };

    const child = spawnTsx(nodeEntry, env);
    children.push(child);

    const output = { stdout: "", stderr: "" };
    child.stdout?.on("data", (chunk: Buffer) => {
      output.stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      output.stderr += chunk.toString();
    });

    const earlyExit = waitForExit(child, START_TIMEOUT_MS).then((code) => {
      throw new Error(
        `node.ts exited early code=${code}\nstdout:\n${output.stdout}\nstderr:\n${output.stderr}`
      );
    });

    await Promise.race([
      waitForLog(output, /migrate_seed_ok/, START_TIMEOUT_MS),
      earlyExit,
    ]);

    // migrate marker must appear before the listen marker (R2 AC8).
    await Promise.race([
      waitForLog(output, /listening on http:\/\/localhost:/, START_TIMEOUT_MS),
      earlyExit,
    ]);

    const migrateIdx = output.stdout.indexOf("migrate_seed_ok");
    const listenIdx = output.stdout.search(/listening on http:\/\/localhost:/);
    expect(migrateIdx).toBeGreaterThanOrEqual(0);
    expect(listenIdx).toBeGreaterThan(migrateIdx);

    const health = await pollHealth(port, START_TIMEOUT_MS);
    expect(health.status).toBe(200);
    expect(health.body).toEqual(
      expect.objectContaining({
        status: expect.any(String),
        schemaVersion: 1,
      })
    );

    // Migration applied to the temp file DB (programmatic runner).
    expect(fs.existsSync(dbFile)).toBe(true);
    const dbStat = fs.statSync(dbFile);
    expect(dbStat.size).toBeGreaterThan(0);
  }, 90_000);
});

describe("worker entry isolation (task 8.1)", () => {
  it("worker.ts does not import migrate", () => {
    expect(fs.existsSync(workerEntry)).toBe(true);
    const source = fs.readFileSync(workerEntry, "utf8");

    // Same isolation scan as packages/db migrate.test.ts (import forms only).
    expect(source).not.toMatch(/from\s+["']@beacon\/db\/migrate["']/);
    expect(source).not.toMatch(/import\s*\(\s*["']@beacon\/db\/migrate["']\s*\)/);
    expect(source).not.toMatch(/require\s*\(\s*["']@beacon\/db\/migrate["']\s*\)/);
    expect(source).not.toMatch(/from\s+["'][^"']*\/migrate(?:\.ts)?["']/);
  });

  it("wrangler.jsonc points migrations_dir at packages/db/migrations", () => {
    const wranglerPath = path.join(repoRoot, "wrangler.jsonc");
    expect(fs.existsSync(wranglerPath)).toBe(true);
    const text = fs.readFileSync(wranglerPath, "utf8");
    expect(text).toMatch(/"migrations_dir"\s*:\s*"packages\/db\/migrations"/);
    expect(text).toMatch(/"directory"\s*:\s*"apps\/web\/dist"/);
    expect(text).toMatch(/"main"\s*:\s*"apps\/server\/src\/worker\.ts"/);
    expect(text).toMatch(/"binding"\s*:\s*"DB"/);
  });
});

function baseEnv(): NodeJS.ProcessEnv {
  // Strip host pepper so tests control it explicitly.
  const env = { ...process.env };
  delete env.AUTH_PEPPER;
  return env;
}

function spawnTsx(entry: string, env: NodeJS.ProcessEnv): ChildProcess {
  // Load the same TypeScript entry directly. The tsx CLI's extra IPC socket
  // is unnecessary for a one-shot server and unavailable in some CI runners.
  return spawn(process.execPath, ["--import", "tsx", entry], {
    cwd: serverRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function runToExit(
  entry: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const child = spawnTsx(entry, env);
  children.push(child);

  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const code = await waitForExit(child, timeoutMs);
  // Already exited — remove from kill list.
  const idx = children.indexOf(child);
  if (idx >= 0) children.splice(idx, 1);
  return { code, stdout, stderr };
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null) {
      resolve(child.exitCode);
      return;
    }
    const timer = setTimeout(() => {
      reject(new Error(`process did not exit within ${timeoutMs}ms`));
    }, timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    child.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForLog(
  output: { stdout: string; stderr: string },
  pattern: RegExp,
  timeoutMs: number
): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (pattern.test(output.stdout) || pattern.test(output.stderr)) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(
          new Error(
            `timeout waiting for ${pattern}\nstdout:\n${output.stdout}\nstderr:\n${output.stderr}`
          )
        );
        return;
      }
      setTimeout(tick, HEALTH_POLL_MS);
    };
    tick();
  });
}

async function pollHealth(
  port: number,
  timeoutMs: number
): Promise<{ status: number; body: unknown }> {
  const start = Date.now();
  let lastErr: unknown;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      const body: unknown = await res.json();
      return { status: res.status, body };
    } catch (err) {
      lastErr = err;
      await sleep(HEALTH_POLL_MS);
    }
  }
  throw new Error(`health poll timed out: ${String(lastErr)}`);
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("failed to allocate free port"));
        return;
      }
      const { port } = addr;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
    server.on("error", reject);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
