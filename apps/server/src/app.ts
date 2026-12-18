/**
 * createApp(deps) factory — runtime-agnostic Hono app (design §3.1).
 * Web standard APIs only (no node:*, no Workers-only APIs).
 *
 * Middleware order (R29 AC6): body-limit -> error -> origin -> session.
 * Error path: app.onError(errorHandler) + errorBoundary middleware
 * (Hono compose routes Error throws to onError before middleware catch).
 */

import { Hono } from "hono";
import type { DrizzleDB } from "@beacon/db";

import {
  sessionResolver,
  type SessionVariables,
} from "./middleware/auth";
import { bodyLimitMiddleware } from "./middleware/body-limit";
import { errorBoundary, errorHandler } from "./middleware/error";
import { createOriginCheck } from "./middleware/origin";
import { authRoutes } from "./routes/auth";
import { bootstrapRoutes } from "./routes/bootstrap";
import { enginesRoutes } from "./routes/engines";
import { exportRoutes } from "./routes/export";
import { groupsRoutes } from "./routes/groups";
import { healthRoutes } from "./routes/health";
import { iconRoutes } from "./routes/icon";
import { importRoutes } from "./routes/import";
import { linksRoutes } from "./routes/links";
import { pagesRoutes } from "./routes/pages";
import { reorderRoutes } from "./routes/reorder";
import { settingsRoutes } from "./routes/settings";
import { themeRoutes } from "./routes/theme";
import { vaultRoutes } from "./routes/vault";
import { wallpaperRoutes } from "./routes/wallpaper";
import { weatherRoutes } from "./routes/weather";

export interface AppDeps {
  db: DrizzleDB;
  authPepper: string;
  caiyunToken?: string;
  qweatherKey?: string;
  qweatherHost?: string;
  openWeatherKey?: string;
  /** Injectable clock; defaults to Date.now for production. */
  now?: () => number;
  /**
   * Session cookie Secure flag (default true).
   * Plain-HTTP Docker/local should pass false via COOKIE_SECURE=0 (R8-H1).
   */
  cookieSecure?: boolean;
  /**
   * Trust X-Forwarded-For when CF-Connecting-IP is absent (default true).
   * Bare Node without a trusted proxy should pass false (R8-H2).
   */
  trustForwarded?: boolean;
  /**
   * Extra allowed browser Origins for write methods (e.g. Vite http://localhost:5173).
   * Same-origin Host match always allowed.
   */
  allowedOrigins?: readonly string[];
}

export type AppEnv = {
  Variables: SessionVariables;
};

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Hono Error throws go to onError; non-Error throws to errorBoundary.
  app.onError(errorHandler);

  app.use("*", bodyLimitMiddleware);
  app.use("*", errorBoundary);
  app.use("*", createOriginCheck({ allowedOrigins: deps.allowedOrigins }));
  app.use("*", sessionResolver(deps));

  // Harden image sources for the wallpaper feature (design §C): self, any https
  // host (favicons + wallpaper CDNs), and data: (inline noise SVG). No
  // default-src, so only image loading is constrained. Set on every response
  // (API JSON is unaffected; the SPA document served on Node is hardened).
  app.use("*", async (c, next) => {
    await next();
    try {
      c.res.headers.set(
        "Content-Security-Policy",
        "img-src 'self' https: data:",
      );
    } catch {
      // Some responses expose immutable headers; skip rather than throw.
    }
  });

  app.route("/api/health", healthRoutes(deps));
  app.route("/api/bootstrap", bootstrapRoutes(deps));
  app.route("/api/auth", authRoutes(deps));
  app.route("/api/pages", pagesRoutes(deps));
  app.route("/api/groups", groupsRoutes(deps));
  app.route("/api/links", linksRoutes(deps));
  app.route("/api/engines", enginesRoutes(deps));
  app.route("/api/reorder", reorderRoutes(deps));
  app.route("/api/settings", settingsRoutes(deps));
  app.route("/api/theme", themeRoutes(deps));
  app.route("/api/vault", vaultRoutes(deps));
  app.route("/api/wallpaper", wallpaperRoutes(deps));
  app.route("/api/weather", weatherRoutes(deps));
  app.route("/api/icon", iconRoutes(deps));
  app.route("/api/export", exportRoutes(deps));
  app.route("/api/import", importRoutes(deps));

  return app;
}
