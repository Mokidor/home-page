/**
 * Cloudflare Workers entry — design §3.2.
 * Injects drizzle-orm/d1 from env.DB; static assets via wrangler assets config.
 * Must NEVER import the programmatic Node migrator module
 * (CF migrations: wrangler d1 migrations apply only).
 */

import { drizzle } from "drizzle-orm/d1";

import * as schema from "@beacon/db";
import type { DrizzleDB } from "@beacon/db";

import { createApp } from "./app";

/**
 * Worker bindings from wrangler.jsonc.
 * AUTH_PEPPER is a secret (`wrangler secret put AUTH_PEPPER` / .dev.vars).
 * Local ambient D1 shape avoids a hard dep on @cloudflare/workers-types.
 */
export interface Env {
  DB: CloudflareD1Database;
  AUTH_PEPPER: string;
  CAIYUN_WEATHER_TOKEN?: string;
  QWEATHER_API_KEY?: string;
  QWEATHER_API_HOST?: string;
  OPENWEATHER_API_KEY?: string;
}

/** Subset of the Workers D1 API used by drizzle-orm/d1. */
export interface CloudflareD1Database {
  prepare(query: string): CloudflareD1PreparedStatement;
  batch<T extends CloudflareD1PreparedStatement>(
    statements: T[]
  ): Promise<unknown[]>;
  exec(query: string): Promise<unknown>;
}

export interface CloudflareD1PreparedStatement {
  bind(...values: unknown[]): CloudflareD1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  run(): Promise<unknown>;
  all(): Promise<unknown>;
  raw(): Promise<unknown>;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export default {
  async fetch(
    req: Request,
    env: Env,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    // ctx reserved for waitUntil-style work; keep signature design-aligned.
    void ctx;

    // Fail closed when pepper missing/empty (parity with node.ts; R4/R8).
    if (!env.AUTH_PEPPER || env.AUTH_PEPPER.length === 0) {
      return new Response(
        JSON.stringify({
          error: "Server misconfigured",
          code: "INTERNAL_ERROR",
        }),
        {
          status: 500,
          headers: { "content-type": "application/json; charset=utf-8" },
        },
      );
    }

    const db = drizzle(env.DB as Parameters<typeof drizzle>[0], {
      schema,
    }) as unknown as DrizzleDB;
    const app = createApp({
      db,
      authPepper: env.AUTH_PEPPER,
      caiyunToken: env.CAIYUN_WEATHER_TOKEN,
      qweatherKey: env.QWEATHER_API_KEY,
      qweatherHost: env.QWEATHER_API_HOST,
      openWeatherKey: env.OPENWEATHER_API_KEY,
      cookieSecure: true,
      trustForwarded: true,
    });
    // Hono accepts optional env/executionCtx; cast keeps Worker-local ctx type isolated.
    return app.fetch(req, env, ctx as never);
  },
};
