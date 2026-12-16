import { z } from "zod";
import { themePresetIdSchema } from "./common";

/** POST /api/auth/setup — password length [10, 128] (R7.3 / R7.8). */
export const setupRequestSchema = z.object({
  password: z.string().min(10).max(128),
  preset: themePresetIdSchema.optional(),
  visitor_mode: z.boolean().optional(),
});

/** POST /api/auth/login */
export const loginRequestSchema = z.object({
  password: z.string().min(1),
});

/** GET /api/auth/session */
export const sessionResponseSchema = z.object({
  authenticated: z.boolean(),
  initialized: z.boolean(),
  expiresAt: z.number().int().nonnegative().nullable(),
});

/** Setup / login success body (cookie is set via Set-Cookie). */
export const authSuccessResponseSchema = z.object({
  ok: z.literal(true),
});
