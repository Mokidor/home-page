/**
 * Node/Docker entry — design §3.2.
 * Runtime-only APIs (process.env, fs, @hono/node-server) stay in this file.
 * Migrates + seeds before listen; never used on Cloudflare Workers.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "@beacon/db";
import { migrate } from "@beacon/db/migrate";
import { seed } from "@beacon/db/seed";

import { createApp } from "./app";

const authPepper = process.env.AUTH_PEPPER;
if (!authPepper) {
  console.error("AUTH_PEPPER is required");
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL ?? "file:./data/beacon.db";
const port = Number(process.env.PORT ?? 8080);

// COOKIE_SECURE: default false on Node (plain HTTP local/Docker); set 1/true for HTTPS.
const cookieSecure =
  process.env.COOKIE_SECURE === "1" ||
  process.env.COOKIE_SECURE === "true";
// TRUST_PROXY: only trust X-Forwarded-For when behind a reverse proxy.
const trustForwarded =
  process.env.TRUST_PROXY === "1" || process.env.TRUST_PROXY === "true";

// ALLOWED_ORIGINS: comma-separated (e.g. http://localhost:5173 for Vite dev).
// When unset, default local Vite origins so login works via :5173 to :8080.
const allowedOrigins = (
  process.env.ALLOWED_ORIGINS ??
  "http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const client = createClient({ url: databaseUrl });
const db = drizzle(client, { schema });

// R2 AC8: migration must finish before the process accepts connections.
await migrate(db);
await seed(db);
console.log("migrate_seed_ok");

const app = createApp({
  db,
  authPepper,
  caiyunToken: process.env.CAIYUN_WEATHER_TOKEN,
  qweatherKey: process.env.QWEATHER_API_KEY,
  qweatherHost: process.env.QWEATHER_API_HOST,
  openWeatherKey: process.env.OPENWEATHER_API_KEY,
  cookieSecure,
  trustForwarded,
  allowedOrigins,
});

const webRoot = resolveWebRoot();
if (webRoot) {
  app.use("*", serveStatic({ root: webRoot }));
  // SPA fallback: non-file GETs serve index.html when present.
  app.get("*", serveStatic({ root: webRoot, path: "index.html" }));
}

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`listening on http://localhost:${info.port}`);
});

/**
 * Prefer monorepo apps/web/dist relative to CWD (absolute paths unsupported by serveStatic).
 * Returns null when dist is missing so API-only smoke tests still work.
 */
function resolveWebRoot(): string | null {
  const candidates = ["apps/web/dist", "../web/dist", "web/dist", "./web"];
  for (const candidate of candidates) {
    const indexHtml = path.join(process.cwd(), candidate, "index.html");
    if (fs.existsSync(indexHtml)) {
      return candidate;
    }
  }

  // Resolve from this file: apps/server/src -> apps/web/dist, then relativize to CWD.
  const fromEntry = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../web/dist"
  );
  if (fs.existsSync(path.join(fromEntry, "index.html"))) {
    const rel = path.relative(process.cwd(), fromEntry);
    // serveStatic rejects absolute roots; empty rel means CWD is the dist itself.
    return rel === "" ? "." : rel;
  }

  return null;
}
