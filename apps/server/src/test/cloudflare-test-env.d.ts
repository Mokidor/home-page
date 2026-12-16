/**
 * Ambient ProvidedEnv for cloudflare:test in workerd smoke suite.
 * Matches worker Env + test-only migration binding.
 */

import type { D1Migration } from "cloudflare:test";

import type { CloudflareD1Database } from "../worker";

declare module "cloudflare:test" {
  interface ProvidedEnv {
    DB: CloudflareD1Database & D1Database;
    AUTH_PEPPER: string;
    TEST_MIGRATIONS: D1Migration[];
  }
}
