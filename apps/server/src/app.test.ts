/**
 * Tasks 6.1 + 6.2 — createApp factory + health integration tests.
 * Requirements: 2.1, 2.2, 2.7
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { healthResponseSchema } from "@beacon/shared";
import { ErrorCode } from "@beacon/shared";

import { createTestApp } from "./test/fixture";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Runtime-only modules / patterns forbidden in app.ts and routes/*.ts. */
const FORBIDDEN_RUNTIME_PATTERNS = [
  /from\s+["']node:/,
  /from\s+["']fs["']/,
  /from\s+["']path["']/,
  /from\s+["']process["']/,
  /require\s*\(\s*["']node:/,
  /@cloudflare\/workers-types/,
  /cloudflare:workers/,
  /from\s+["']@hono\/node-server/,
  /\bprocess\.env\b/,
  /\bprocess\.exit\b/,
];

function collectWebOnlySources(): string[] {
  const roots = [
    path.join(__dirname, "app.ts"),
    ...fs
      .readdirSync(path.join(__dirname, "routes"))
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => path.join(__dirname, "routes", f)),
  ];
  return roots;
}

describe("createApp factory", () => {
  it("GET /api/health returns 200 with status and schemaVersion", async () => {
    const ctx = await createTestApp();
    try {
      const res = await ctx.app.request("http://localhost/api/health", {
        method: "GET",
      });
      expect(res.status).toBe(200);

      const body: unknown = await res.json();
      expect(body).toEqual(
        expect.objectContaining({
          status: expect.any(String),
          schemaVersion: expect.anything(),
        })
      );

      // Both fields required (R2.7); missing either is invalid.
      const parsed = healthResponseSchema.safeParse(body);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.status.length).toBeGreaterThan(0);
        expect(parsed.data.schemaVersion).toBe(1); // seed schema_version
      }
    } finally {
      ctx.close();
    }
  });

  it("sets an img-src Content-Security-Policy header on responses (design §C)", async () => {
    const ctx = await createTestApp();
    try {
      const res = await ctx.app.request("http://localhost/api/health", {
        method: "GET",
      });
      expect(res.headers.get("content-security-policy")).toBe(
        "img-src 'self' https: data:",
      );
    } finally {
      ctx.close();
    }
  });

  it("registers middleware in body-limit → error → origin → session order", () => {
    const appSrc = fs.readFileSync(path.join(__dirname, "app.ts"), "utf8");
    // Only the createApp body — imports mention the same symbols earlier.
    const fnStart = appSrc.indexOf("export function createApp");
    expect(fnStart).toBeGreaterThanOrEqual(0);
    const body = appSrc.slice(fnStart);

    const markers = [
      "app.onError(errorHandler)",
      "app.use(\"*\", bodyLimitMiddleware)",
      "app.use(\"*\", errorBoundary)",
      "createOriginCheck",
      "app.use(\"*\", sessionResolver(deps))",
    ] as const;

    const indices = markers.map((m) => body.indexOf(m));
    for (let i = 0; i < markers.length; i++) {
      expect(indices[i], `missing marker: ${markers[i]}`).toBeGreaterThanOrEqual(
        0
      );
    }
    for (let i = 1; i < indices.length; i++) {
      expect(
        indices[i]! > indices[i - 1]!,
        `order violated: ${markers[i - 1]} must precede ${markers[i]}`
      ).toBe(true);
    }
  });

  it("app.ts and routes use Web standard APIs only (no runtime-specific modules)", () => {
    const files = collectWebOnlySources();
    expect(files.length).toBeGreaterThanOrEqual(10); // app + 9 routes

    for (const file of files) {
      const src = fs.readFileSync(file, "utf8");
      for (const re of FORBIDDEN_RUNTIME_PATTERNS) {
        expect(
          re.test(src),
          `${path.relative(__dirname, file)} matches forbidden pattern ${re}`
        ).toBe(false);
      }
    }
  });

  it("wires body-limit before origin (413 beats 403 on oversized write)", async () => {
    const ctx = await createTestApp();
    try {
      const oversize = BODY_OVERSIZE;
      const res = await ctx.app.request("http://localhost/api/health", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": String(oversize),
          // Missing / wrong Origin would be 403 if origin ran first
          host: "localhost",
        },
        body: null,
      });
      expect(res.status).toBe(413);
      const body = (await res.json()) as { code?: string };
      expect(body.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);
    } finally {
      ctx.close();
    }
  });

  it("origin middleware rejects cross-origin writes with 403 ORIGIN_MISMATCH", async () => {
    const ctx = await createTestApp();
    try {
      const res = await ctx.app.request("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": "2",
          host: "localhost",
          origin: "https://evil.example",
        },
        body: "{}",
      });
      // Skeleton has no login handler → if origin passes would be 404;
      // bad origin must short-circuit to 403 ORIGIN_MISMATCH.
      expect(res.status).toBe(403);
      const body = (await res.json()) as { code?: string; error?: string };
      expect(body.code).toBe(ErrorCode.ORIGIN_MISMATCH);
      expect(body.error).toBeDefined();
    } finally {
      ctx.close();
    }
  });
});

/** 1MB + 1 — exceeds BODY_LIMIT_BYTES without importing middleware (order test only). */
const BODY_OVERSIZE = 1024 * 1024 + 1;
