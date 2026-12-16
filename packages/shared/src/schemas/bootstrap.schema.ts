import { z } from "zod";
import { engineSchema } from "./engine.schema";
import { groupSchema } from "./group.schema";
import { linkSchema } from "./link.schema";
import { pageSchema } from "./page.schema";
import { settingsResponseSchema } from "./settings.schema";

/** GET /api/bootstrap response (R6). */
export const bootstrapResponseSchema = z.object({
  pages: z.array(pageSchema),
  groups: z.array(groupSchema),
  links: z.array(linkSchema),
  engines: z.array(engineSchema),
  settings: settingsResponseSchema,
  authenticated: z.boolean(),
  initialized: z.boolean(),
});

/** GET /api/health response. */
export const healthResponseSchema = z.object({
  status: z.string().min(1),
  schemaVersion: z.union([z.number(), z.string()]),
});
